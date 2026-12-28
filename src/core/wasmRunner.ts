import { analyzeBloodSource, hasErrors, type BloodDiagnostic } from './diagnostics.ts';

export interface WasmTestResult {
  name: string;
  passed: boolean;
  error?: string;
  line?: number;
}

export interface WasmRunResult {
  supported: boolean;
  unsupportedReason?: string;
  compiled: boolean;
  passed: boolean;
  wasmBytes: number;
  compileMs: number;
  runMs: number;
  stdout: string[];
  stderr: string[];
  tests: WasmTestResult[];
  diagnostics: BloodDiagnostic[];
}

// ============================================================================
// 1. Minimal WebAssembly Binary Encoder (Wasm MVP 1.0)
// ============================================================================

const WASM_I32 = 0x7f;
const WASM_I64 = 0x7e;

const OP = {
  unreachable: 0x00,
  nop: 0x01,
  block: 0x02,
  loop: 0x03,
  if: 0x04,
  else: 0x05,
  end: 0x0b,
  br: 0x0c,
  br_if: 0x0d,
  return: 0x0f,
  call: 0x10,
  drop: 0x1a,
  local_get: 0x20,
  local_set: 0x21,
  local_tee: 0x22,
  global_get: 0x23,
  global_set: 0x24,
  i32_load: 0x28,
  i64_load: 0x29,
  i32_store: 0x36,
  i64_store: 0x37,
  i32_const: 0x41,
  i64_const: 0x42,
  i32_eqz: 0x45,
  i32_eq: 0x46,
  i32_ne: 0x47,
  i32_add: 0x6a,
  i32_and: 0x71,
  i32_or: 0x72,
  i64_eqz: 0x50,
  i64_eq: 0x51,
  i64_ne: 0x52,
  i64_lt_s: 0x53,
  i64_lt_u: 0x54,
  i64_gt_s: 0x55,
  i64_gt_u: 0x56,
  i64_le_s: 0x57,
  i64_le_u: 0x58,
  i64_ge_s: 0x59,
  i64_ge_u: 0x5a,
  i64_add: 0x7c,
  i64_sub: 0x7d,
  i64_mul: 0x7e,
  i64_div_s: 0x7f,
  i64_div_u: 0x80,
  i64_rem_s: 0x81,
  i64_rem_u: 0x82,
  i32_wrap_i64: 0xa7,
  i64_extend_i32_s: 0xac,
  i64_extend_i32_u: 0xad,
} as const;

const VOID_BLOCK = 0x40;

function encodeU32(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out.push(byte);
  } while (v !== 0);
  return out;
}

function encodeS32(value: number): number[] {
  const out: number[] = [];
  let v = value | 0;
  let more = true;
  while (more) {
    let byte = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (byte & 0x40) === 0) || (v === -1 && (byte & 0x40) !== 0)) {
      more = false;
    } else {
      byte |= 0x80;
    }
    out.push(byte);
  }
  return out;
}

function encodeS64(value: bigint): number[] {
  const out: number[] = [];
  let v = value;
  let more = true;
  while (more) {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if ((v === 0n && (byte & 0x40) === 0) || (v === -1n && (byte & 0x40) !== 0)) {
      more = false;
    } else {
      byte |= 0x80;
    }
    out.push(byte);
  }
  return out;
}

function encodeStr(str: string): number[] {
  const bytes = Array.from(new TextEncoder().encode(str));
  return [...encodeU32(bytes.length), ...bytes];
}

function encodeSection(id: number, payload: number[]): number[] {
  if (payload.length === 0) return [];
  return [id, ...encodeU32(payload.length), ...payload];
}

function encodeVec(items: number[][]): number[] {
  const out: number[] = [...encodeU32(items.length)];
  for (const item of items) out.push(...item);
  return out;
}

interface FuncTypeSig {
  params: number[];
  results: number[];
}

interface WasmImport {
  module: string;
  name: string;
  typeIdx: number;
}

interface WasmFuncDef {
  typeIdx: number;
  locals: number[];
  body: number[];
}

interface WasmExport {
  name: string;
  kind: number; // 0 = func, 2 = memory
  index: number;
}

interface WasmGlobal {
  valType: number;
  mutable: boolean;
  init: number[];
}

interface WasmDataSegment {
  offset: number;
  bytes: number[];
}

class WasmModuleBuilder {
  private types: FuncTypeSig[] = [];
  private imports: WasmImport[] = [];
  private funcs: WasmFuncDef[] = [];
  private exports: WasmExport[] = [];
  private globals: WasmGlobal[] = [];
  private dataSegments: WasmDataSegment[] = [];
  private dataOffset = 1024; // reserve 0..1023 as null/scratch guard

  addType(params: number[], results: number[]): number {
    const existing = this.types.findIndex(
      (t) =>
        t.params.length === params.length &&
        t.results.length === results.length &&
        t.params.every((p, i) => p === params[i]) &&
        t.results.every((r, i) => r === results[i])
    );
    if (existing !== -1) return existing;
    this.types.push({ params, results });
    return this.types.length - 1;
  }

  addImport(module: string, name: string, params: number[], results: number[]): number {
    const typeIdx = this.addType(params, results);
    this.imports.push({ module, name, typeIdx });
    return this.imports.length - 1;
  }

  addGlobal(valType: number, mutable: boolean, init: number[]): number {
    this.globals.push({ valType, mutable, init });
    return this.globals.length - 1;
  }

  addStaticBytes(text: string): { ptr: number; len: number } {
    const bytes = Array.from(new TextEncoder().encode(text));
    const ptr = this.dataOffset;
    this.dataSegments.push({ offset: ptr, bytes });
    this.dataOffset += bytes.length;
    // keep 8-byte alignment
    this.dataOffset = (this.dataOffset + 7) & ~7;
    return { ptr, len: bytes.length };
  }

  getHeapStart(): number {
    return (this.dataOffset + 15) & ~15;
  }

  reserveFunc(params: number[], results: number[]): { funcIdx: number; defIdx: number } {
    const typeIdx = this.addType(params, results);
    const defIdx = this.funcs.length;
    this.funcs.push({ typeIdx, locals: [], body: [OP.end] });
    return { funcIdx: this.imports.length + defIdx, defIdx };
  }

  defineFunc(defIdx: number, locals: number[], body: number[]): void {
    this.funcs[defIdx].locals = locals;
    this.funcs[defIdx].body = body;
  }

  addExport(name: string, kind: number, index: number): void {
    this.exports.push({ name, kind, index });
  }

  build(): Uint8Array {
    const typeSec = encodeSection(
      1,
      encodeVec(
        this.types.map((t) => [
          0x60,
          ...encodeU32(t.params.length),
          ...t.params,
          ...encodeU32(t.results.length),
          ...t.results,
        ])
      )
    );

    const importSec = encodeSection(
      2,
      encodeVec(
        this.imports.map((imp) => [
          ...encodeStr(imp.module),
          ...encodeStr(imp.name),
          0x00, // func import
          ...encodeU32(imp.typeIdx),
        ])
      )
    );

    const funcSec = encodeSection(
      3,
      encodeVec(this.funcs.map((f) => encodeU32(f.typeIdx)))
    );

    // Memory section: 1 memory, min 2 pages (128 KiB), max 16 pages
    const memSec = encodeSection(5, encodeVec([[0x01, ...encodeU32(2), ...encodeU32(16)]]));

    const globalSec = encodeSection(
      6,
      encodeVec(
        this.globals.map((g) => [g.valType, g.mutable ? 0x01 : 0x00, ...g.init, OP.end])
      )
    );

    const exportSec = encodeSection(
      7,
      encodeVec(this.exports.map((e) => [...encodeStr(e.name), e.kind, ...encodeU32(e.index)]))
    );

    const codeSec = encodeSection(
      10,
      encodeVec(
        this.funcs.map((f) => {
          // group consecutive identical local types
          const localDecls: number[][] = [];
          for (const t of f.locals) {
            const last = localDecls[localDecls.length - 1];
            if (last && last[1] === t) {
              last[0] += 1;
            } else {
              localDecls.push([1, t]);
            }
          }
          const encodedLocals = encodeVec(
            localDecls.map(([count, t]) => [...encodeU32(count), t])
          );
          const funcBytes = [...encodedLocals, ...f.body];
          return [...encodeU32(funcBytes.length), ...funcBytes];
        })
      )
    );

    const dataSec = encodeSection(
      11,
      encodeVec(
        this.dataSegments.map((seg) => [
          0x00, // active segment, memory 0
          OP.i32_const,
          ...encodeS32(seg.offset),
          OP.end,
          ...encodeU32(seg.bytes.length),
          ...seg.bytes,
        ])
      )
    );

    return new Uint8Array([
      0x00, 0x61, 0x73, 0x6d, // \0asm
      0x01, 0x00, 0x00, 0x00, // version 1
      ...typeSec,
      ...importSec,
      ...funcSec,
      ...memSec,
      ...globalSec,
      ...exportSec,
      ...codeSec,
      ...dataSec,
    ]);
  }
}

// ============================================================================
// 2. Blood Lexer
// ============================================================================

type TokenKind =
  | 'ident'
  | 'int'
  | 'string'
  | 'op'
  | 'punct'
  | 'eof';

interface Token {
  kind: TokenKind;
  value: string;
  line: number;
}

class CompileError extends Error {
  line?: number;
  unsupported?: boolean;
  constructor(message: string, line?: number, unsupported = false) {
    super(message);
    this.line = line;
    this.unsupported = unsupported;
  }
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line++;
      i++;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      const startLine = line;
      i++;
      let raw = '';
      while (i < n && source[i] !== '"') {
        if (source[i] === '\\' && i + 1 < n) {
          raw += source[i] + source[i + 1];
          i += 2;
        } else {
          if (source[i] === '\n') line++;
          raw += source[i++];
        }
      }
      if (i >= n) throw new CompileError('Unterminated string literal', startLine);
      i++; // closing "
      tokens.push({ kind: 'string', value: raw, line: startLine });
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = '';
      if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X' || source[i + 1] === 'b' || source[i + 1] === 'B')) {
        num += source[i] + source[i + 1];
        i += 2;
      }
      while (i < n && /[0-9a-fA-F_]/.test(source[i])) {
        num += source[i++];
      }
      tokens.push({ kind: 'int', value: num, line });
      continue;
    }
    if (/[a-zA-Z_@]/.test(ch)) {
      let id = ch;
      i++;
      while (i < n && /[a-zA-Z0-9_]/.test(source[i])) {
        id += source[i++];
      }
      tokens.push({ kind: 'ident', value: id, line });
      continue;
    }

    const three = source.slice(i, i + 3);
    if (three === '..=') {
      tokens.push({ kind: 'op', value: three, line });
      i += 3;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '->', '=>', '..', '??'].includes(two)) {
      tokens.push({ kind: 'op', value: two, line });
      i += 2;
      continue;
    }
    if ('+-*/%<>=!?'.includes(ch)) {
      tokens.push({ kind: 'op', value: ch, line });
      i++;
      continue;
    }
    if ('(){}[],:;.'.includes(ch)) {
      tokens.push({ kind: 'punct', value: ch, line });
      i++;
      continue;
    }
    throw new CompileError(`Unexpected character '${ch}'`, line);
  }
  tokens.push({ kind: 'eof', value: '', line });
  return tokens;
}

// ============================================================================
// 3. Blood AST & Parser
// ============================================================================

type BloodType =
  | { kind: 'u64' }
  | { kind: 'i64' }
  | { kind: 'bool' }
  | { kind: 'str' }
  | { kind: 'void' }
  | { kind: 'struct'; name: string }
  | { kind: 'enum'; name: string };

interface ParamDecl {
  name: string;
  isMut: boolean;
  type: BloodType;
  line: number;
}

interface FuncDecl {
  name: string;
  receiver?: string;
  params: ParamDecl[];
  returnType: BloodType;
  body: Stmt[];
  line: number;
}

interface TestDecl {
  name: string;
  body: Stmt[];
  line: number;
}

interface StructDecl {
  name: string;
  fields: { name: string; type: BloodType }[];
  line: number;
}

interface EnumDecl {
  name: string;
  variants: { name: string; payloadType?: BloodType }[];
  line: number;
}

interface Program {
  structs: StructDecl[];
  enums: EnumDecl[];
  funcs: FuncDecl[];
  tests: TestDecl[];
}

type Stmt =
  | { kind: 'let'; name: string; type?: BloodType; init: Expr; line: number }
  | { kind: 'assign'; target: Expr; op: string; value: Expr; line: number }
  | { kind: 'return'; value?: Expr; line: number }
  | { kind: 'assert'; expr: Expr; line: number }
  | { kind: 'for'; varName: string; start: Expr; end: Expr; inclusive: boolean; body: Stmt[]; line: number }
  | { kind: 'while'; cond: Expr; body: Stmt[]; line: number }
  | { kind: 'loop'; body: Stmt[]; line: number }
  | { kind: 'break'; line: number }
  | { kind: 'continue'; line: number }
  | { kind: 'expr'; expr: Expr; line: number };

type StrPart = { kind: 'lit'; text: string } | { kind: 'expr'; expr: Expr };

type Expr =
  | { kind: 'int'; value: bigint; line: number }
  | { kind: 'bool'; value: boolean; line: number }
  | { kind: 'str'; parts: StrPart[]; line: number }
  | { kind: 'ident'; name: string; line: number }
  | { kind: 'mut_arg'; name: string; line: number }
  | { kind: 'unary'; op: string; expr: Expr; line: number }
  | { kind: 'binary'; op: string; left: Expr; right: Expr; line: number }
  | { kind: 'call'; callee: Expr; args: Expr[]; line: number }
  | { kind: 'field'; object: Expr; field: string; line: number }
  | { kind: 'struct_lit'; name: string; fields: { name: string; value: Expr }[]; line: number }
  | { kind: 'enum_lit'; variant: string; payload?: Expr; line: number }
  | { kind: 'if'; cond: Expr; thenBody: Stmt[]; elseBody?: Stmt[]; line: number }
  | { kind: 'match'; scrutinee: Expr; arms: { variant: string; bind?: string; isWildcard?: boolean; expr: Expr }[]; line: number }
  | { kind: 'try'; expr: Expr; line: number };

function parseTypeName(name: string, structNames: Set<string>, enumNames: Set<string>): BloodType {
  switch (name) {
    case 'u64':
    case 'u32':
    case 'u16':
    case 'u8':
    case 'usize':
      return { kind: 'u64' };
    case 'i64':
    case 'i32':
    case 'i16':
    case 'i8':
    case 'isize':
      return { kind: 'i64' };
    case 'bool':
      return { kind: 'bool' };
    case 'str':
      return { kind: 'str' };
    default:
      if (structNames.has(name)) return { kind: 'struct', name };
      if (enumNames.has(name)) return { kind: 'enum', name };
      return { kind: 'u64' };
  }
}

class Parser {
  private pos = 0;
  private structNames = new Set<string>();
  private enumNames = new Set<string>();
  private tokens: Token[];

  constructor(tokens: Token[]) {
    this.tokens = tokens;
    // Pre-scan struct and enum names so forward references resolve cleanly.
    for (let i = 0; i < tokens.length - 1; i++) {
      if (tokens[i].kind === 'ident' && tokens[i].value === 'struct' && tokens[i + 1].kind === 'ident') {
        this.structNames.add(tokens[i + 1].value);
      }
      if (tokens[i].kind === 'ident' && tokens[i].value === 'enum' && tokens[i + 1].kind === 'ident') {
        this.enumNames.add(tokens[i + 1].value);
      }
    }
  }

  private peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  private match(value: string): boolean {
    if (this.peek().value === value) {
      this.pos++;
      return true;
    }
    return false;
  }

  private expect(value: string): Token {
    const t = this.peek();
    if (t.value !== value) {
      throw new CompileError(`Expected '${value}', got '${t.value || 'end of file'}'`, t.line);
    }
    return this.next();
  }

  private skipAttribute(): void {
    this.next(); // @name
    if (this.match('(')) {
      let depth = 1;
      while (depth > 0 && this.peek().kind !== 'eof') {
        const t = this.next();
        if (t.value === '(') depth++;
        else if (t.value === ')') depth--;
      }
    }
  }

  private skipBracedBlock(): void {
    this.expect('{');
    let depth = 1;
    while (depth > 0 && this.peek().kind !== 'eof') {
      const t = this.next();
      if (t.value === '{') depth++;
      else if (t.value === '}') depth--;
    }
  }

  private parseType(): BloodType {
    if (this.match('mut') || this.match('move') || this.match('view')) {
      // qualifier
    }
    const t = this.peek();
    if (t.value === '[') {
      throw new CompileError('Slice/array types are not supported in browser Wasm yet', t.line, true);
    }
    if (t.kind !== 'ident') {
      throw new CompileError(`Expected type name, got '${t.value}'`, t.line);
    }
    let name = this.next().value;
    while (this.match('.')) {
      name += '.' + this.next().value;
    }
    if (this.match('<')) {
      // generic type args
      let depth = 1;
      while (depth > 0 && this.peek().kind !== 'eof') {
        const g = this.next();
        if (g.value === '<') depth++;
        else if (g.value === '>') depth--;
      }
      if (name === 'Vec' || name === 'Map' || name === 'Set' || name === 'Option' || name === 'Result') {
        throw new CompileError(`Generic type '${name}<...>' is not supported in browser Wasm yet`, t.line, true);
      }
    }
    return parseTypeName(name, this.structNames, this.enumNames);
  }

  parseProgram(): Program {
    const structs: StructDecl[] = [];
    const enums: EnumDecl[] = [];
    const funcs: FuncDecl[] = [];
    const tests: TestDecl[] = [];

    while (this.peek().kind !== 'eof') {
      const t = this.peek();
      if (t.kind === 'ident' && t.value.startsWith('@')) {
        if (t.value === '@derive' || t.value === '@export' || t.value === '@repr') {
          this.skipAttribute();
          continue;
        }
        this.skipAttribute();
        continue;
      }
      if (t.value === 'namespace') {
        this.next();
        this.next();
        while (this.match('.')) this.next();
        continue;
      }
      if (t.value === 'extern' || t.value === 'service' || t.value === 'trait') {
        throw new CompileError(
          `\`${t.value}\` declarations require the native Blood compiler (not standalone Wasm)`,
          t.line,
          true
        );
      }
      if (t.value === 'pub' || t.value === 'priv') {
        this.next();
        continue;
      }
      if (t.value === 'linear') {
        this.next();
        continue;
      }
      if (t.value === 'struct') {
        structs.push(this.parseStruct());
        continue;
      }
      if (t.value === 'enum') {
        enums.push(this.parseEnum());
        continue;
      }
      if (t.value === 'fn') {
        funcs.push(this.parseFunc());
        continue;
      }
      if (t.value === 'test') {
        tests.push(this.parseTest());
        continue;
      }
      throw new CompileError(`Unsupported top-level item '${t.value}'`, t.line, true);
    }

    return { structs, enums, funcs, tests };
  }

  private parseStruct(): StructDecl {
    const start = this.expect('struct');
    const name = this.next().value;
    this.expect('{');
    const fields: { name: string; type: BloodType }[] = [];
    while (this.peek().value !== '}' && this.peek().kind !== 'eof') {
      if (this.peek().value === 'pub' || this.peek().value === 'priv') this.next();
      const fieldName = this.next().value;
      this.expect(':');
      const fieldType = this.parseType();
      fields.push({ name: fieldName, type: fieldType });
      this.match(',');
    }
    this.expect('}');
    return { name, fields, line: start.line };
  }

  private parseEnum(): EnumDecl {
    const start = this.expect('enum');
    const name = this.next().value;
    this.expect('{');
    const variants: { name: string; payloadType?: BloodType }[] = [];
    while (this.peek().value !== '}' && this.peek().kind !== 'eof') {
      const vName = this.next().value;
      let payloadType: BloodType | undefined;
      if (this.match('(')) {
        if (this.peek().value !== ')') {
          payloadType = this.parseType();
        }
        this.expect(')');
      }
      variants.push({ name: vName, payloadType });
      this.match(',');
    }
    this.expect('}');
    return { name, variants, line: start.line };
  }

  private parseFunc(): FuncDecl {
    const start = this.expect('fn');
    let name = this.next().value;
    let receiver: string | undefined;
    if (this.match('.')) {
      receiver = name;
      name = this.next().value;
    }
    if (this.match('<')) {
      throw new CompileError('Generic functions are not supported in browser Wasm yet', start.line, true);
    }
    this.expect('(');
    const params: ParamDecl[] = [];
    while (this.peek().value !== ')' && this.peek().kind !== 'eof') {
      const pLine = this.peek().line;
      let isMut = false;
      if (this.match('mut')) isMut = true;
      else if (this.match('move')) { /* owned */ }
      const pName = this.next().value;
      this.expect(':');
      const pType = this.parseType();
      params.push({ name: pName, isMut, type: pType, line: pLine });
      this.match(',');
    }
    this.expect(')');

    let returnType: BloodType = { kind: 'void' };
    if (this.match('->')) {
      returnType = this.parseType();
    }
    // Optional `needs { ... }` and `fails { ... }` clauses
    while (this.peek().value === 'needs' || this.peek().value === 'fails') {
      this.next();
      if (this.peek().value === '{') {
        this.skipBracedBlock();
      }
    }
    const body = this.parseBlock();
    return { name, receiver, params, returnType, body, line: start.line };
  }

  private parseTest(): TestDecl {
    const start = this.expect('test');
    const nameTok = this.next();
    if (nameTok.kind !== 'string') {
      throw new CompileError('Expected test name string', nameTok.line);
    }
    const body = this.parseBlock();
    return { name: nameTok.value, body, line: start.line };
  }

  private parseBlock(): Stmt[] {
    this.expect('{');
    const stmts: Stmt[] = [];
    while (this.peek().value !== '}' && this.peek().kind !== 'eof') {
      stmts.push(this.parseStmt());
      this.match(';');
    }
    this.expect('}');
    return stmts;
  }

  private parseStmt(): Stmt {
    const t = this.peek();
    if (t.value === 'let') {
      this.next();
      const name = this.next().value;
      let type: BloodType | undefined;
      if (this.match(':')) {
        type = this.parseType();
      }
      this.expect('=');
      const init = this.parseExpr();
      return { kind: 'let', name, type, init, line: t.line };
    }
    if (t.value === 'return') {
      this.next();
      if (this.peek().value === '}' || this.peek().value === ';') {
        return { kind: 'return', line: t.line };
      }
      return { kind: 'return', value: this.parseExpr(), line: t.line };
    }
    if (t.value === 'assert') {
      this.next();
      const expr = this.parseExpr();
      return { kind: 'assert', expr, line: t.line };
    }
    if (t.value === 'for') {
      this.next();
      const varName = this.next().value;
      this.expect('in');
      const start = this.parseAddSub();
      let inclusive = false;
      if (this.match('..=')) inclusive = true;
      else this.expect('..');
      const end = this.parseAddSub();
      const body = this.parseBlock();
      return { kind: 'for', varName, start, end, inclusive, body, line: t.line };
    }
    if (t.value === 'while') {
      this.next();
      const cond = this.parseExpr();
      const body = this.parseBlock();
      return { kind: 'while', cond, body, line: t.line };
    }
    if (t.value === 'loop') {
      this.next();
      const body = this.parseBlock();
      return { kind: 'loop', body, line: t.line };
    }
    if (t.value === 'break') {
      this.next();
      return { kind: 'break', line: t.line };
    }
    if (t.value === 'continue') {
      this.next();
      return { kind: 'continue', line: t.line };
    }
    if (t.value === 'provide' || t.value === 'defer' || t.value === 'errdefer') {
      throw new CompileError(
        `\`${t.value}\` host/effect blocks require the native Blood compiler`,
        t.line,
        true
      );
    }

    const expr = this.parseExpr();
    const nextOp = this.peek().value;
    if (['=', '+=', '-=', '*=', '/=', '%='].includes(nextOp)) {
      this.next();
      const value = this.parseExpr();
      return { kind: 'assign', target: expr, op: nextOp, value, line: t.line };
    }
    return { kind: 'expr', expr, line: t.line };
  }

  private parseExpr(): Expr {
    return this.parseOr();
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.match('||')) {
      const right = this.parseAnd();
      left = { kind: 'binary', op: '||', left, right, line: left.line };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseEquality();
    while (this.match('&&')) {
      const right = this.parseEquality();
      left = { kind: 'binary', op: '&&', left, right, line: left.line };
    }
    return left;
  }

  private parseEquality(): Expr {
    let left = this.parseComparison();
    while (this.peek().value === '==' || this.peek().value === '!=') {
      const op = this.next().value;
      const right = this.parseComparison();
      left = { kind: 'binary', op, left, right, line: left.line };
    }
    return left;
  }

  private parseComparison(): Expr {
    let left = this.parseAddSub();
    while (['<', '<=', '>', '>='].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseAddSub();
      left = { kind: 'binary', op, left, right, line: left.line };
    }
    return left;
  }

  private parseAddSub(): Expr {
    let left = this.parseMulDiv();
    while (this.peek().value === '+' || this.peek().value === '-') {
      const op = this.next().value;
      const right = this.parseMulDiv();
      left = { kind: 'binary', op, left, right, line: left.line };
    }
    return left;
  }

  private parseMulDiv(): Expr {
    let left = this.parseUnary();
    while (['*', '/', '%'].includes(this.peek().value)) {
      const op = this.next().value;
      const right = this.parseUnary();
      left = { kind: 'binary', op, left, right, line: left.line };
    }
    return left;
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (t.value === '!' || t.value === '-') {
      this.next();
      return { kind: 'unary', op: t.value, expr: this.parseUnary(), line: t.line };
    }
    if (t.value === 'mut') {
      this.next();
      const target = this.next();
      return { kind: 'mut_arg', name: target.value, line: t.line };
    }
    if (t.value === 'move') {
      this.next();
      return this.parsePostfix();
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (true) {
      if (this.match('(')) {
        const args: Expr[] = [];
        while (this.peek().value !== ')' && this.peek().kind !== 'eof') {
          args.push(this.parseExpr());
          this.match(',');
        }
        this.expect(')');
        expr = { kind: 'call', callee: expr, args, line: expr.line };
      } else if (
        this.peek().value === '.' &&
        !(this.peek().line > expr.line && this.peek(2).value === '=>')
      ) {
        this.next();
        const field = this.next().value;
        expr = { kind: 'field', object: expr, field, line: expr.line };
      } else if (this.match('?')) {
        expr = { kind: 'try', expr, line: expr.line };
      } else {
        break;
      }
    }
    return expr;
  }

  private parseInterpolatedString(raw: string, line: number): Expr {
    const parts: StrPart[] = [];
    let i = 0;
    let buf = '';
    const flush = () => {
      if (buf.length > 0) {
        parts.push({ kind: 'lit', text: buf });
        buf = '';
      }
    };
    while (i < raw.length) {
      if (raw[i] === '\\' && i + 1 < raw.length) {
        const esc = raw[i + 1];
        if (esc === 'n') buf += '\n';
        else if (esc === 't') buf += '\t';
        else if (esc === 'r') buf += '\r';
        else buf += esc;
        i += 2;
        continue;
      }
      if (raw[i] === '$' && i + 1 < raw.length) {
        if (raw[i + 1] === '{') {
          flush();
          let depth = 1;
          let j = i + 2;
          while (j < raw.length && depth > 0) {
            if (raw[j] === '{') depth++;
            else if (raw[j] === '}') depth--;
            j++;
          }
          const inner = raw.slice(i + 2, j - 1);
          const subParser = new Parser(tokenize(inner));
          subParser.structNames = this.structNames;
          subParser.enumNames = this.enumNames;
          parts.push({ kind: 'expr', expr: subParser.parseExpr() });
          i = j;
          continue;
        }
        if (/[a-zA-Z_]/.test(raw[i + 1])) {
          flush();
          let j = i + 1;
          while (j < raw.length && /[a-zA-Z0-9_]/.test(raw[j])) j++;
          const varName = raw.slice(i + 1, j);
          parts.push({ kind: 'expr', expr: { kind: 'ident', name: varName, line } });
          i = j;
          continue;
        }
      }
      buf += raw[i++];
    }
    flush();
    if (parts.length === 0) parts.push({ kind: 'lit', text: '' });
    return { kind: 'str', parts, line };
  }

  private parsePrimary(): Expr {
    const t = this.peek();
    if (t.kind === 'int') {
      this.next();
      const cleaned = t.value.replace(/_/g, '');
      return { kind: 'int', value: BigInt(cleaned), line: t.line };
    }
    if (t.kind === 'string') {
      this.next();
      return this.parseInterpolatedString(t.value, t.line);
    }
    if (t.value === 'true' || t.value === 'false') {
      this.next();
      return { kind: 'bool', value: t.value === 'true', line: t.line };
    }
    if (t.value === 'if') {
      return this.parseIf();
    }
    if (t.value === 'match') {
      return this.parseMatch();
    }
    if (t.value === '.') {
      this.next();
      const variant = this.next().value;
      let payload: Expr | undefined;
      if (this.match('(')) {
        if (this.peek().value !== ')') payload = this.parseExpr();
        this.expect(')');
      }
      return { kind: 'enum_lit', variant, payload, line: t.line };
    }
    if (t.value === '(') {
      this.next();
      const inner = this.parseExpr();
      this.expect(')');
      return inner;
    }
    if (t.kind === 'ident') {
      this.next();
      if (this.structNames.has(t.value) && this.peek().value === '{') {
        this.expect('{');
        const fields: { name: string; value: Expr }[] = [];
        while (this.peek().value !== '}' && this.peek().kind !== 'eof') {
          const fName = this.next().value;
          this.expect(':');
          const fVal = this.parseExpr();
          fields.push({ name: fName, value: fVal });
          this.match(',');
        }
        this.expect('}');
        return { kind: 'struct_lit', name: t.value, fields, line: t.line };
      }
      return { kind: 'ident', name: t.value, line: t.line };
    }
    throw new CompileError(`Unexpected token '${t.value || 'end of file'}'`, t.line);
  }

  private parseIf(): Expr {
    const start = this.expect('if');
    const cond = this.parseExpr();
    const thenBody = this.parseBlock();
    let elseBody: Stmt[] | undefined;
    if (this.match('else')) {
      if (this.peek().value === 'if') {
        elseBody = [{ kind: 'expr', expr: this.parseIf(), line: this.peek().line }];
      } else {
        elseBody = this.parseBlock();
      }
    }
    return { kind: 'if', cond, thenBody, elseBody, line: start.line };
  }

  private parseMatch(): Expr {
    const start = this.expect('match');
    const scrutinee = this.parseExpr();
    this.expect('{');
    const arms: { variant: string; bind?: string; isWildcard?: boolean; expr: Expr }[] = [];
    while (this.peek().value !== '}' && this.peek().kind !== 'eof') {
      if (this.match('_')) {
        this.expect('=>');
        const expr = this.parseExpr();
        arms.push({ variant: '_', isWildcard: true, expr });
      } else {
        this.match('.');
        const variant = this.next().value;
        let bind: string | undefined;
        if (this.match('(')) {
          bind = this.next().value;
          this.expect(')');
        }
        this.expect('=>');
        const expr = this.parseExpr();
        arms.push({ variant, bind, expr });
      }
      this.match(',');
    }
    this.expect('}');
    return { kind: 'match', scrutinee, arms, line: start.line };
  }
}

// ============================================================================
// 4. Blood -> WebAssembly Code Generator
// ============================================================================

function wasmValType(t: BloodType): number {
  switch (t.kind) {
    case 'bool':
    case 'str':
    case 'struct':
      return WASM_I32;
    case 'u64':
    case 'i64':
    case 'enum':
      return WASM_I64;
    case 'void':
      return WASM_I32;
  }
}

interface LocalSlot {
  index: number;
  type: BloodType;
  isMutRef: boolean; // if true, local holds an i32 linear-memory pointer to the value
}

interface CompiledFuncMeta {
  funcIdx: number;
  defIdx: number;
  decl: FuncDecl;
}

class BloodWasmCompiler {
  private mod = new WasmModuleBuilder();
  private structs = new Map<string, StructDecl>();
  private enumVariantTags = new Map<string, bigint>();
  private funcs = new Map<string, CompiledFuncMeta>();
  private heapGlobalIdx = 0;

  // Imported host helper function indices
  private impAssertFail = 0;
  private impWriteOut = 0;
  private impEprintln = 0;
  private impStrLit = 0;
  private impStrConcat = 0;
  private impStrEq = 0;
  private impStrLen = 0;
  private impIntToStr = 0;
  private impBoolToStr = 0;
  private impTrapDivZero = 0;
  private program: Program;

  constructor(program: Program) {
    this.program = program;
    for (const s of program.structs) this.structs.set(s.name, s);
    for (const e of program.enums) {
      e.variants.forEach((v, idx) => {
        this.enumVariantTags.set(v.name, BigInt(idx));
      });
    }
  }

  compile(): { bytes: Uint8Array; testExports: { exportName: string; testName: string }[]; hasMain: boolean } {
    // 1. Register host imports
    this.impAssertFail = this.mod.addImport('env', 'assert_fail', [WASM_I32, WASM_I32, WASM_I64, WASM_I64, WASM_I32], []);
    this.impWriteOut = this.mod.addImport('env', 'write_out', [WASM_I32], []);
    this.impEprintln = this.mod.addImport('env', 'eprintln', [WASM_I32], []);
    this.impStrLit = this.mod.addImport('env', 'str_lit', [WASM_I32, WASM_I32], [WASM_I32]);
    this.impStrConcat = this.mod.addImport('env', 'str_concat', [WASM_I32, WASM_I32], [WASM_I32]);
    this.impStrEq = this.mod.addImport('env', 'str_eq', [WASM_I32, WASM_I32], [WASM_I32]);
    this.impStrLen = this.mod.addImport('env', 'str_len', [WASM_I32], [WASM_I64]);
    this.impIntToStr = this.mod.addImport('env', 'int_to_str', [WASM_I64, WASM_I32], [WASM_I32]);
    this.impBoolToStr = this.mod.addImport('env', 'bool_to_str', [WASM_I32], [WASM_I32]);
    this.impTrapDivZero = this.mod.addImport('env', 'trap_div_zero', [WASM_I32], []);

    // Global 0: linear-memory bump allocator for structs & mut-ref stack slots
    // Initialized after all static string literals are placed; start at 32768 (32 KiB)
    this.heapGlobalIdx = this.mod.addGlobal(WASM_I32, true, [OP.i32_const, ...encodeS32(32768)]);

    // 2. Reserve all user functions
    for (const fn of this.program.funcs) {
      const key = fn.receiver ? `${fn.receiver}.${fn.name}` : fn.name;
      const paramTypes = fn.params.map((p) => (p.isMut ? WASM_I32 : wasmValType(p.type)));
      const resultTypes = fn.returnType.kind === 'void' ? [] : [wasmValType(fn.returnType)];
      const reserved = this.mod.reserveFunc(paramTypes, resultTypes);
      this.funcs.set(key, { ...reserved, decl: fn });
    }

    // 3. Reserve all test functions
    const testExports: { exportName: string; testName: string; defIdx: number; decl: TestDecl }[] = [];
    this.program.tests.forEach((t, idx) => {
      const reserved = this.mod.reserveFunc([], []);
      const exportName = `__test_${idx}`;
      this.mod.addExport(exportName, 0, reserved.funcIdx);
      testExports.push({ exportName, testName: t.name, defIdx: reserved.defIdx, decl: t });
    });

    // Export memory
    this.mod.addExport('memory', 2, 0);

    // Export main if present
    let hasMain = false;
    const mainMeta = this.funcs.get('main');
    if (mainMeta && mainMeta.decl.params.length === 0) {
      this.mod.addExport('main', 0, mainMeta.funcIdx);
      hasMain = true;
    }

    // 4. Emit function bodies
    for (const meta of this.funcs.values()) {
      this.compileFuncBody(meta.defIdx, meta.decl.params, meta.decl.returnType, meta.decl.body);
    }

    for (const te of testExports) {
      this.compileFuncBody(te.defIdx, [], { kind: 'void' }, te.decl.body);
    }

    return {
      bytes: this.mod.build(),
      testExports: testExports.map(({ exportName, testName }) => ({ exportName, testName })),
      hasMain,
    };
  }

  private compileFuncBody(defIdx: number, params: ParamDecl[], returnType: BloodType, body: Stmt[]): void {
    const locals = new Map<string, LocalSlot>();
    const extraLocalTypes: number[] = [];

    params.forEach((p, idx) => {
      locals.set(p.name, { index: idx, type: p.type, isMutRef: p.isMut });
    });

    const allocLocal = (wasmType: number): number => {
      const idx = params.length + extraLocalTypes.length;
      extraLocalTypes.push(wasmType);
      return idx;
    };

    const code: number[] = [];

    const emitAllocBytes = (byteCount: number): number => {
      const ptrLocal = allocLocal(WASM_I32);
      code.push(
        OP.global_get, ...encodeU32(this.heapGlobalIdx),
        OP.local_tee, ...encodeU32(ptrLocal),
        OP.i32_const, ...encodeS32(byteCount),
        OP.i32_add,
        OP.global_set, ...encodeU32(this.heapGlobalIdx)
      );
      return ptrLocal;
    };

    const emitLoadFromPtr = (t: BloodType) => {
      if (wasmValType(t) === WASM_I64) {
        code.push(OP.i64_load, 0x03, 0x00);
      } else {
        code.push(OP.i32_load, 0x02, 0x00);
      }
    };

    const emitStoreToPtr = (t: BloodType) => {
      if (wasmValType(t) === WASM_I64) {
        code.push(OP.i64_store, 0x03, 0x00);
      } else {
        code.push(OP.i32_store, 0x02, 0x00);
      }
    };

    const emitToString = (expr: Expr): void => {
      const t = emitExpr(expr);
      if (t.kind === 'str') return;
      if (t.kind === 'u64' || t.kind === 'i64') {
        code.push(OP.i32_const, ...encodeS32(t.kind === 'i64' ? 1 : 0));
        code.push(OP.call, ...encodeU32(this.impIntToStr));
        return;
      }
      if (t.kind === 'bool') {
        code.push(OP.call, ...encodeU32(this.impBoolToStr));
        return;
      }
      throw new CompileError(`Cannot interpolate type '${t.kind}' into string`, expr.line, true);
    };

    const emitExpr = (expr: Expr): BloodType => {
      switch (expr.kind) {
        case 'int':
          code.push(OP.i64_const, ...encodeS64(expr.value));
          return { kind: 'u64' };
        case 'bool':
          code.push(OP.i32_const, ...encodeS32(expr.value ? 1 : 0));
          return { kind: 'bool' };
        case 'str': {
          expr.parts.forEach((part, idx) => {
            if (part.kind === 'lit') {
              const { ptr, len } = this.mod.addStaticBytes(part.text);
              code.push(
                OP.i32_const, ...encodeS32(ptr),
                OP.i32_const, ...encodeS32(len),
                OP.call, ...encodeU32(this.impStrLit)
              );
            } else {
              emitToString(part.expr);
            }
            if (idx > 0) {
              code.push(OP.call, ...encodeU32(this.impStrConcat));
            }
          });
          return { kind: 'str' };
        }
        case 'ident': {
          const slot = locals.get(expr.name);
          if (!slot) throw new CompileError(`Unknown identifier '${expr.name}'`, expr.line);
          code.push(OP.local_get, ...encodeU32(slot.index));
          if (slot.isMutRef) {
            emitLoadFromPtr(slot.type);
          }
          return slot.type;
        }
        case 'enum_lit': {
          const tag = this.enumVariantTags.get(expr.variant);
          if (tag === undefined) {
            throw new CompileError(`Unknown enum variant '.${expr.variant}'`, expr.line, true);
          }
          if (expr.payload) {
            throw new CompileError('Enum variants with payloads are not supported in browser Wasm yet', expr.line, true);
          }
          code.push(OP.i64_const, ...encodeS64(tag));
          return { kind: 'enum', name: '' };
        }
        case 'struct_lit': {
          const decl = this.structs.get(expr.name);
          if (!decl) throw new CompileError(`Unknown struct '${expr.name}'`, expr.line);
          const ptrLocal = emitAllocBytes(Math.max(8, decl.fields.length * 8));
          for (const fieldInit of expr.fields) {
            const fIdx = decl.fields.findIndex((f) => f.name === fieldInit.name);
            if (fIdx === -1) throw new CompileError(`Unknown field '${fieldInit.name}' on '${expr.name}'`, expr.line);
            const fType = decl.fields[fIdx].type;
            code.push(OP.local_get, ...encodeU32(ptrLocal));
            const valT = emitExpr(fieldInit.value);
            if (wasmValType(fType) === WASM_I64 && wasmValType(valT) === WASM_I32) {
              code.push(OP.i64_extend_i32_u);
            }
            if (wasmValType(fType) === WASM_I64) {
              code.push(OP.i64_store, 0x03, ...encodeU32(fIdx * 8));
            } else {
              code.push(OP.i32_store, 0x02, ...encodeU32(fIdx * 8));
            }
          }
          code.push(OP.local_get, ...encodeU32(ptrLocal));
          return { kind: 'struct', name: expr.name };
        }
        case 'field': {
          const objType = emitExpr(expr.object);
          if (objType.kind === 'struct') {
            const decl = this.structs.get(objType.name);
            if (!decl) throw new CompileError(`Unknown struct '${objType.name}'`, expr.line);
            const fIdx = decl.fields.findIndex((f) => f.name === expr.field);
            if (fIdx === -1) throw new CompileError(`Unknown field '${expr.field}' on '${objType.name}'`, expr.line);
            const fType = decl.fields[fIdx].type;
            if (wasmValType(fType) === WASM_I64) {
              code.push(OP.i64_load, 0x03, ...encodeU32(fIdx * 8));
            } else {
              code.push(OP.i32_load, 0x02, ...encodeU32(fIdx * 8));
            }
            return fType;
          }
          throw new CompileError(`Unsupported field access '.${expr.field}'`, expr.line, true);
        }
        case 'unary': {
          const t = emitExpr(expr.expr);
          if (expr.op === '!') {
            code.push(OP.i32_eqz);
            return { kind: 'bool' };
          }
          if (expr.op === '-') {
            const tmp = allocLocal(WASM_I64);
            code.push(OP.local_set, ...encodeU32(tmp));
            code.push(OP.i64_const, ...encodeS64(0n));
            code.push(OP.local_get, ...encodeU32(tmp));
            code.push(OP.i64_sub);
            return t;
          }
          return t;
        }
        case 'binary': {
          const leftT = emitExpr(expr.left);
          const rightT = emitExpr(expr.right);
          if (expr.op === '==' || expr.op === '!=') {
            if (leftT.kind === 'str' || rightT.kind === 'str') {
              code.push(OP.call, ...encodeU32(this.impStrEq));
              if (expr.op === '!=') code.push(OP.i32_eqz);
              return { kind: 'bool' };
            }
            if (wasmValType(leftT) === WASM_I32) {
              code.push(expr.op === '==' ? OP.i32_eq : OP.i32_ne);
            } else {
              code.push(expr.op === '==' ? OP.i64_eq : OP.i64_ne);
            }
            return { kind: 'bool' };
          }
          if (expr.op === '&&') {
            code.push(OP.i32_and);
            return { kind: 'bool' };
          }
          if (expr.op === '||') {
            code.push(OP.i32_or);
            return { kind: 'bool' };
          }
          const isSigned = leftT.kind === 'i64' || rightT.kind === 'i64';
          switch (expr.op) {
            case '+': code.push(OP.i64_add); return leftT;
            case '-': code.push(OP.i64_sub); return leftT;
            case '*': code.push(OP.i64_mul); return leftT;
            case '/': {
              const rhsTmp = allocLocal(WASM_I64);
              code.push(
                OP.local_tee, ...encodeU32(rhsTmp),
                OP.i64_eqz,
                OP.if, VOID_BLOCK,
                OP.i32_const, ...encodeS32(expr.line),
                OP.call, ...encodeU32(this.impTrapDivZero),
                OP.unreachable,
                OP.end,
                OP.local_get, ...encodeU32(rhsTmp),
                isSigned ? OP.i64_div_s : OP.i64_div_u
              );
              return leftT;
            }
            case '%': {
              const rhsTmp = allocLocal(WASM_I64);
              code.push(
                OP.local_tee, ...encodeU32(rhsTmp),
                OP.i64_eqz,
                OP.if, VOID_BLOCK,
                OP.i32_const, ...encodeS32(expr.line),
                OP.call, ...encodeU32(this.impTrapDivZero),
                OP.unreachable,
                OP.end,
                OP.local_get, ...encodeU32(rhsTmp),
                isSigned ? OP.i64_rem_s : OP.i64_rem_u
              );
              return leftT;
            }
            case '<': code.push(isSigned ? OP.i64_lt_s : OP.i64_lt_u); return { kind: 'bool' };
            case '<=': code.push(isSigned ? OP.i64_le_s : OP.i64_le_u); return { kind: 'bool' };
            case '>': code.push(isSigned ? OP.i64_gt_s : OP.i64_gt_u); return { kind: 'bool' };
            case '>=': code.push(isSigned ? OP.i64_ge_s : OP.i64_ge_u); return { kind: 'bool' };
          }
          throw new CompileError(`Unsupported binary operator '${expr.op}'`, expr.line);
        }
        case 'try': {
          return emitExpr(expr.expr);
        }
        case 'call': {
          // Check for built-in stdio calls: std.sys.Stdio.write_out(...), std.sys.Stdio.eprintln(...), println(...)
          const fullName = flattenPath(expr.callee);
          if (fullName === 'std.sys.Stdio.write_out' || fullName === 'println') {
            if (expr.args.length !== 1) throw new CompileError(`${fullName} expects 1 argument`, expr.line);
            emitToString(expr.args[0]);
            if (fullName === 'println') {
              const { ptr, len } = this.mod.addStaticBytes('\n');
              code.push(OP.i32_const, ...encodeS32(ptr), OP.i32_const, ...encodeS32(len), OP.call, ...encodeU32(this.impStrLit));
              code.push(OP.call, ...encodeU32(this.impStrConcat));
            }
            code.push(OP.call, ...encodeU32(this.impWriteOut));
            return { kind: 'void' };
          }
          if (fullName === 'std.sys.Stdio.eprintln') {
            if (expr.args.length !== 1) throw new CompileError('eprintln expects 1 argument', expr.line);
            emitToString(expr.args[0]);
            code.push(OP.call, ...encodeU32(this.impEprintln));
            return { kind: 'void' };
          }

          // Method call: receiver.method(args)
          if (expr.callee.kind === 'field') {
            const method = expr.callee.field;
            // Built-in str.len() or numeric conversions (.to_u64(), .to_i64())
            const recvExpr = expr.callee.object;
            if (method === 'len' && expr.args.length === 0) {
              const rt = emitExpr(recvExpr);
              if (rt.kind === 'str') {
                code.push(OP.call, ...encodeU32(this.impStrLen));
                return { kind: 'u64' };
              }
            }
            if ((method === 'to_u64' || method === 'to_i64' || method === 'to_usize') && expr.args.length === 0) {
              emitExpr(recvExpr);
              return method === 'to_i64' ? { kind: 'i64' } : { kind: 'u64' };
            }

            // Struct method call `r.area()` -> `Rect.area(r)`
            const recvType = inferExprType(recvExpr, locals, this.structs, this.funcs);
            if (recvType?.kind === 'struct') {
              const fnMeta = this.funcs.get(`${recvType.name}.${method}`);
              if (fnMeta) {
                return emitDirectCall(fnMeta, [recvExpr, ...expr.args], expr.line);
              }
            }
          }

          if (fullName && this.funcs.has(fullName)) {
            return emitDirectCall(this.funcs.get(fullName)!, expr.args, expr.line);
          }

          throw new CompileError(
            `Call to '${fullName ?? 'expression'}' is not supported in standalone browser Wasm`,
            expr.line,
            true
          );
        }
        case 'if': {
          const resultType = inferBlockType(expr.thenBody, locals, this.structs, this.funcs);
          emitExpr(expr.cond);
          const blockType = resultType.kind === 'void' ? VOID_BLOCK : wasmValType(resultType);
          code.push(OP.if, blockType);
          emitBlockBody(expr.thenBody, resultType.kind !== 'void');
          if (expr.elseBody) {
            code.push(OP.else);
            emitBlockBody(expr.elseBody, resultType.kind !== 'void');
          }
          code.push(OP.end);
          return resultType;
        }
        case 'match': {
          const scrutLocal = allocLocal(WASM_I64);
          emitExpr(expr.scrutinee);
          code.push(OP.local_set, ...encodeU32(scrutLocal));
          const armType = inferExprType(expr.arms[0]?.expr, locals, this.structs, this.funcs) ?? { kind: 'void' };
          const blockType = armType.kind === 'void' ? VOID_BLOCK : wasmValType(armType);

          const emitMatchArms = (idx: number) => {
            if (idx >= expr.arms.length) {
              code.push(OP.unreachable);
              return;
            }
            const arm = expr.arms[idx];
            if (arm.isWildcard || idx === expr.arms.length - 1) {
              emitExpr(arm.expr);
              return;
            }
            const tag = this.enumVariantTags.get(arm.variant);
            if (tag === undefined) {
              throw new CompileError(`Unknown match variant '.${arm.variant}'`, expr.line, true);
            }
            code.push(
              OP.local_get, ...encodeU32(scrutLocal),
              OP.i64_const, ...encodeS64(tag),
              OP.i64_eq,
              OP.if, blockType
            );
            emitExpr(arm.expr);
            code.push(OP.else);
            emitMatchArms(idx + 1);
            code.push(OP.end);
          };
          emitMatchArms(0);
          return armType;
        }
        case 'mut_arg': {
          const slot = locals.get(expr.name);
          if (!slot) throw new CompileError(`Unknown variable '${expr.name}'`, expr.line);
          code.push(OP.local_get, ...encodeU32(slot.index));
          return slot.type;
        }
      }
    };

    const emitDirectCall = (meta: CompiledFuncMeta, args: Expr[], line: number): BloodType => {
      if (args.length !== meta.decl.params.length) {
        throw new CompileError(
          `Function '${meta.decl.name}' expects ${meta.decl.params.length} args, got ${args.length}`,
          line
        );
      }
      // Track temporary linear-memory slots for `mut x` arguments so we copy back after the call!
      const writebacks: { targetSlot: LocalSlot; ptrLocal: number }[] = [];

      meta.decl.params.forEach((param, i) => {
        const arg = args[i];
        if (param.isMut) {
          const varName = arg.kind === 'mut_arg' ? arg.name : arg.kind === 'ident' ? arg.name : null;
          if (!varName) throw new CompileError(`Expected \`mut <var>\` for parameter '${param.name}'`, arg.line);
          const slot = locals.get(varName);
          if (!slot) throw new CompileError(`Unknown variable '${varName}'`, arg.line);
          if (slot.isMutRef) {
            // Already a linear-memory pointer; forward directly
            code.push(OP.local_get, ...encodeU32(slot.index));
          } else {
            // Spill local into 8-byte linear-memory slot, pass pointer, reload after call
            const ptrLocal = emitAllocBytes(8);
            code.push(OP.local_get, ...encodeU32(ptrLocal));
            code.push(OP.local_get, ...encodeU32(slot.index));
            emitStoreToPtr(slot.type);
            code.push(OP.local_get, ...encodeU32(ptrLocal));
            writebacks.push({ targetSlot: slot, ptrLocal });
          }
        } else {
          emitExpr(arg);
        }
      });

      code.push(OP.call, ...encodeU32(meta.funcIdx));

      // If there's a return value AND writebacks, stash return value temporarily
      let retTmp: number | null = null;
      if (writebacks.length > 0 && meta.decl.returnType.kind !== 'void') {
        retTmp = allocLocal(wasmValType(meta.decl.returnType));
        code.push(OP.local_set, ...encodeU32(retTmp));
      }

      for (const wb of writebacks) {
        code.push(OP.local_get, ...encodeU32(wb.ptrLocal));
        emitLoadFromPtr(wb.targetSlot.type);
        code.push(OP.local_set, ...encodeU32(wb.targetSlot.index));
      }

      if (retTmp !== null) {
        code.push(OP.local_get, ...encodeU32(retTmp));
      }

      return meta.decl.returnType;
    };

    const emitStmt = (stmt: Stmt, keepLastValue: boolean): void => {
      switch (stmt.kind) {
        case 'let': {
          const inferred = emitExpr(stmt.init);
          const finalType = stmt.type ?? inferred;
          const idx = allocLocal(wasmValType(finalType));
          code.push(OP.local_set, ...encodeU32(idx));
          locals.set(stmt.name, { index: idx, type: finalType, isMutRef: false });
          return;
        }
        case 'assign': {
          if (stmt.target.kind === 'ident') {
            const slot = locals.get(stmt.target.name);
            if (!slot) throw new CompileError(`Unknown variable '${stmt.target.name}'`, stmt.line);

            const emitUpdatedValue = () => {
              if (stmt.op === '=') {
                emitExpr(stmt.value);
              } else {
                // load current
                code.push(OP.local_get, ...encodeU32(slot.index));
                if (slot.isMutRef) emitLoadFromPtr(slot.type);
                emitExpr(stmt.value);
                const isSigned = slot.type.kind === 'i64';
                switch (stmt.op) {
                  case '+=': code.push(OP.i64_add); break;
                  case '-=': code.push(OP.i64_sub); break;
                  case '*=': code.push(OP.i64_mul); break;
                  case '/=': code.push(isSigned ? OP.i64_div_s : OP.i64_div_u); break;
                  case '%=': code.push(isSigned ? OP.i64_rem_s : OP.i64_rem_u); break;
                }
              }
            };

            if (slot.isMutRef) {
              code.push(OP.local_get, ...encodeU32(slot.index));
              emitUpdatedValue();
              emitStoreToPtr(slot.type);
            } else {
              emitUpdatedValue();
              code.push(OP.local_set, ...encodeU32(slot.index));
            }
            return;
          }
          if (stmt.target.kind === 'field') {
            const targetField = stmt.target.field;
            const objType = emitExpr(stmt.target.object);
            if (objType.kind !== 'struct') throw new CompileError('Field assignment requires a struct', stmt.line);
            const decl = this.structs.get(objType.name)!;
            const fIdx = decl.fields.findIndex((f) => f.name === targetField);
            if (fIdx === -1) throw new CompileError(`Unknown field '${targetField}'`, stmt.line);
            const fType = decl.fields[fIdx].type;
            emitExpr(stmt.value);
            if (wasmValType(fType) === WASM_I64) {
              code.push(OP.i64_store, 0x03, ...encodeU32(fIdx * 8));
            } else {
              code.push(OP.i32_store, 0x02, ...encodeU32(fIdx * 8));
            }
            return;
          }
          throw new CompileError('Unsupported assignment target', stmt.line);
        }
        case 'return': {
          if (stmt.value) emitExpr(stmt.value);
          code.push(OP.return);
          return;
        }
        case 'assert': {
          if (stmt.expr.kind === 'binary' && (stmt.expr.op === '==' || stmt.expr.op === '!=')) {
            const leftT = emitExpr(stmt.expr.left);
            const isStr = leftT.kind === 'str';
            const leftLocal = allocLocal(wasmValType(leftT));
            code.push(OP.local_set, ...encodeU32(leftLocal));

            const rightT = emitExpr(stmt.expr.right);
            const rightLocal = allocLocal(wasmValType(rightT));
            code.push(OP.local_set, ...encodeU32(rightLocal));

            // Compare
            code.push(OP.local_get, ...encodeU32(leftLocal), OP.local_get, ...encodeU32(rightLocal));
            if (isStr) {
              code.push(OP.call, ...encodeU32(this.impStrEq));
              if (stmt.expr.op === '!=') code.push(OP.i32_eqz);
            } else if (wasmValType(leftT) === WASM_I32) {
              code.push(stmt.expr.op === '==' ? OP.i32_eq : OP.i32_ne);
            } else {
              code.push(stmt.expr.op === '==' ? OP.i64_eq : OP.i64_ne);
            }

            // If false (eqz), report actual left & right values and trap!
            code.push(OP.i32_eqz, OP.if, VOID_BLOCK);
            code.push(OP.i32_const, ...encodeS32(stmt.line));
            code.push(OP.i32_const, ...encodeS32(stmt.expr.op === '==' ? 1 : 2));
            code.push(OP.local_get, ...encodeU32(leftLocal));
            if (wasmValType(leftT) === WASM_I32) code.push(OP.i64_extend_i32_u);
            code.push(OP.local_get, ...encodeU32(rightLocal));
            if (wasmValType(rightT) === WASM_I32) code.push(OP.i64_extend_i32_u);
            code.push(OP.i32_const, ...encodeS32(isStr ? 1 : leftT.kind === 'bool' ? 2 : 0));
            code.push(OP.call, ...encodeU32(this.impAssertFail));
            code.push(OP.unreachable, OP.end);
          } else {
            emitExpr(stmt.expr);
            code.push(
              OP.i32_eqz,
              OP.if, VOID_BLOCK,
              OP.i32_const, ...encodeS32(stmt.line),
              OP.i32_const, ...encodeS32(0),
              OP.i64_const, ...encodeS64(0n),
              OP.i64_const, ...encodeS64(0n),
              OP.i32_const, ...encodeS32(0),
              OP.call, ...encodeU32(this.impAssertFail),
              OP.unreachable,
              OP.end
            );
          }
          return;
        }
        case 'for': {
          const iIdx = allocLocal(WASM_I64);
          const endIdx = allocLocal(WASM_I64);
          emitExpr(stmt.start);
          code.push(OP.local_set, ...encodeU32(iIdx));
          emitExpr(stmt.end);
          code.push(OP.local_set, ...encodeU32(endIdx));

          const prev = locals.get(stmt.varName);
          locals.set(stmt.varName, { index: iIdx, type: { kind: 'u64' }, isMutRef: false });

          code.push(OP.block, VOID_BLOCK, OP.loop, VOID_BLOCK);
          // exit if i >= end (or i > end for inclusive)
          code.push(
            OP.local_get, ...encodeU32(iIdx),
            OP.local_get, ...encodeU32(endIdx),
            stmt.inclusive ? OP.i64_gt_u : OP.i64_ge_u,
            OP.br_if, ...encodeU32(1)
          );
          emitBlockBody(stmt.body, false);
          code.push(
            OP.local_get, ...encodeU32(iIdx),
            OP.i64_const, ...encodeS64(1n),
            OP.i64_add,
            OP.local_set, ...encodeU32(iIdx),
            OP.br, ...encodeU32(0),
            OP.end, OP.end
          );
          if (prev) locals.set(stmt.varName, prev);
          else locals.delete(stmt.varName);
          return;
        }
        case 'while': {
          code.push(OP.block, VOID_BLOCK, OP.loop, VOID_BLOCK);
          emitExpr(stmt.cond);
          code.push(OP.i32_eqz, OP.br_if, ...encodeU32(1));
          emitBlockBody(stmt.body, false);
          code.push(OP.br, ...encodeU32(0), OP.end, OP.end);
          return;
        }
        case 'loop': {
          code.push(OP.block, VOID_BLOCK, OP.loop, VOID_BLOCK);
          emitBlockBody(stmt.body, false);
          code.push(OP.br, ...encodeU32(0), OP.end, OP.end);
          return;
        }
        case 'break': {
          code.push(OP.br, ...encodeU32(1));
          return;
        }
        case 'continue': {
          code.push(OP.br, ...encodeU32(0));
          return;
        }
        case 'expr': {
          const t = emitExpr(stmt.expr);
          if (!keepLastValue && t.kind !== 'void') {
            code.push(OP.drop);
          }
          return;
        }
      }
    };

    const emitBlockBody = (stmts: Stmt[], keepValue: boolean): void => {
      stmts.forEach((s, idx) => {
        const isLast = idx === stmts.length - 1;
        emitStmt(s, keepValue && isLast);
      });
    };

    emitBlockBody(body, returnType.kind !== 'void');
    code.push(OP.end);
    this.mod.defineFunc(defIdx, extraLocalTypes, code);
  }
}

function flattenPath(expr: Expr): string | null {
  if (expr.kind === 'ident') return expr.name;
  if (expr.kind === 'field') {
    const left = flattenPath(expr.object);
    return left ? `${left}.${expr.field}` : null;
  }
  return null;
}

function inferExprType(
  expr: Expr | undefined,
  locals: Map<string, LocalSlot>,
  structs: Map<string, StructDecl>,
  funcs: Map<string, CompiledFuncMeta>
): BloodType | null {
  if (!expr) return { kind: 'void' };
  switch (expr.kind) {
    case 'int': return { kind: 'u64' };
    case 'bool': return { kind: 'bool' };
    case 'str': return { kind: 'str' };
    case 'enum_lit': return { kind: 'enum', name: '' };
    case 'struct_lit': return { kind: 'struct', name: expr.name };
    case 'ident': return locals.get(expr.name)?.type ?? null;
    case 'mut_arg': return locals.get(expr.name)?.type ?? null;
    case 'unary': return expr.op === '!' ? { kind: 'bool' } : inferExprType(expr.expr, locals, structs, funcs);
    case 'binary':
      if (['==', '!=', '<', '<=', '>', '>=', '&&', '||'].includes(expr.op)) return { kind: 'bool' };
      return inferExprType(expr.left, locals, structs, funcs);
    case 'field': {
      const ot = inferExprType(expr.object, locals, structs, funcs);
      if (ot?.kind === 'struct') {
        return structs.get(ot.name)?.fields.find((f) => f.name === expr.field)?.type ?? null;
      }
      return null;
    }
    case 'call': {
      const path = flattenPath(expr.callee);
      if (path === 'std.sys.Stdio.write_out' || path === 'std.sys.Stdio.eprintln' || path === 'println') {
        return { kind: 'void' };
      }
      if (path && funcs.has(path)) return funcs.get(path)!.decl.returnType;
      if (expr.callee.kind === 'field') {
        const rt = inferExprType(expr.callee.object, locals, structs, funcs);
        if (rt?.kind === 'struct') {
          const m = funcs.get(`${rt.name}.${expr.callee.field}`);
          if (m) return m.decl.returnType;
        }
      }
      return null;
    }
    case 'if':
      return inferBlockType(expr.thenBody, locals, structs, funcs);
    case 'match':
      return inferExprType(expr.arms[0]?.expr, locals, structs, funcs);
    case 'try':
      return inferExprType(expr.expr, locals, structs, funcs);
  }
}

function inferBlockType(
  stmts: Stmt[],
  locals: Map<string, LocalSlot>,
  structs: Map<string, StructDecl>,
  funcs: Map<string, CompiledFuncMeta>
): BloodType {
  const last = stmts[stmts.length - 1];
  if (!last || last.kind !== 'expr') return { kind: 'void' };
  return inferExprType(last.expr, locals, structs, funcs) ?? { kind: 'void' };
}

// ============================================================================
// 5. Public Runner: Compile Blood -> .wasm & Execute in WebAssembly.Instance
// ============================================================================

export async function runBloodWasm(source: string): Promise<WasmRunResult> {
  const diagnostics = analyzeBloodSource(source);
  if (hasErrors(diagnostics)) {
    return {
      supported: true,
      compiled: false,
      passed: false,
      wasmBytes: 0,
      compileMs: 0,
      runMs: 0,
      stdout: [],
      stderr: [],
      tests: [],
      diagnostics,
    };
  }

  const tCompileStart = performance.now();
  let compiled: { bytes: Uint8Array; testExports: { exportName: string; testName: string }[]; hasMain: boolean };
  try {
    const tokens = tokenize(source);
    const parser = new Parser(tokens);
    const program = parser.parseProgram();
    const compiler = new BloodWasmCompiler(program);
    compiled = compiler.compile();
  } catch (err) {
    const ce = err instanceof CompileError ? err : new CompileError(String(err));
    if (ce.unsupported) {
      return {
        supported: false,
        unsupportedReason: ce.message,
        compiled: false,
        passed: false,
        wasmBytes: 0,
        compileMs: Math.max(0, Math.round((performance.now() - tCompileStart) * 10) / 10),
        runMs: 0,
        stdout: [],
        stderr: [],
        tests: [],
        diagnostics,
      };
    }
    return {
      supported: true,
      compiled: false,
      passed: false,
      wasmBytes: 0,
      compileMs: Math.max(0, Math.round((performance.now() - tCompileStart) * 10) / 10),
      runMs: 0,
      stdout: [],
      stderr: [],
      tests: [],
      diagnostics: [
        {
          severity: 'error',
          code: 'wasm_parse_error',
          line: ce.line,
          message: ce.message,
        },
      ],
    };
  }
  const compileMs = Math.max(0.1, Math.round((performance.now() - tCompileStart) * 10) / 10);

  // Instantiate the real WebAssembly module
  const stdout: string[] = [];
  const stderr: string[] = [];
  const stringTable: string[] = [];
  let memory: WebAssembly.Memory | null = null;
  const trapState: { trap: { message: string; line?: number } | null } = { trap: null };

  const decoder = new TextDecoder();
  const readMemStr = (ptr: number, len: number) => {
    if (!memory) return '';
    return decoder.decode(new Uint8Array(memory.buffer, ptr, len));
  };

  const formatVal = (val: bigint, kindFlag: number) => {
    if (kindFlag === 1) return JSON.stringify(stringTable[Number(val)] ?? '');
    if (kindFlag === 2) return val === 0n ? 'false' : 'true';
    return val.toString();
  };

  const imports: WebAssembly.Imports = {
    env: {
      assert_fail: (line: number, cmpKind: number, left: bigint, right: bigint, valKind: number) => {
        if (cmpKind === 1) {
          trapState.trap = {
            line,
            message: `assertion failed on line ${line}: left (${formatVal(left, valKind)}) != right (${formatVal(right, valKind)})`,
          };
        } else if (cmpKind === 2) {
          trapState.trap = {
            line,
            message: `assertion failed on line ${line}: expected values to differ, both were ${formatVal(left, valKind)}`,
          };
        } else {
          trapState.trap = { line, message: `assertion failed on line ${line}` };
        }
      },
      write_out: (handle: number) => {
        const text = stringTable[handle] ?? '';
        const lines = text.replace(/\r\n/g, '\n').split('\n');
        // Avoid trailing empty line from final `\n`
        if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
        stdout.push(...lines);
      },
      eprintln: (handle: number) => {
        stderr.push(stringTable[handle] ?? '');
      },
      str_lit: (ptr: number, len: number) => {
        const s = readMemStr(ptr, len);
        stringTable.push(s);
        return stringTable.length - 1;
      },
      str_concat: (a: number, b: number) => {
        stringTable.push((stringTable[a] ?? '') + (stringTable[b] ?? ''));
        return stringTable.length - 1;
      },
      str_eq: (a: number, b: number) => (stringTable[a] === stringTable[b] ? 1 : 0),
      str_len: (a: number) => BigInt((stringTable[a] ?? '').length),
      int_to_str: (val: bigint, isSigned: number) => {
        const s = isSigned ? val.toString() : BigInt.asUintN(64, val).toString();
        stringTable.push(s);
        return stringTable.length - 1;
      },
      bool_to_str: (val: number) => {
        stringTable.push(val ? 'true' : 'false');
        return stringTable.length - 1;
      },
      trap_div_zero: (line: number) => {
        trapState.trap = { line, message: `division by zero on line ${line}` };
      },
    },
  };

  const tRunStart = performance.now();
  const tests: WasmTestResult[] = [];
  let allPassed = true;

  try {
    const { instance } = await WebAssembly.instantiate(
      compiled.bytes.buffer.slice(
        compiled.bytes.byteOffset,
        compiled.bytes.byteOffset + compiled.bytes.byteLength
      ) as ArrayBuffer,
      imports
    );
    memory = instance.exports.memory as WebAssembly.Memory;

    const getTrap = (): { message: string; line?: number } | null => trapState.trap;

    // Run `main()` if present
    if (compiled.hasMain && typeof instance.exports.main === 'function') {
      trapState.trap = null;
      try {
        (instance.exports.main as () => void)();
      } catch (trapErr) {
        allPassed = false;
        const trap = getTrap();
        const msg = trap?.message ?? `Wasm trap in main(): ${String(trapErr)}`;
        stderr.push(msg);
      }
    }

    // Run each `test "..."` export
    for (const te of compiled.testExports) {
      trapState.trap = null;
      const fn = instance.exports[te.exportName] as () => void;
      try {
        fn();
        tests.push({ name: te.testName, passed: true });
      } catch (trapErr) {
        allPassed = false;
        const trap = getTrap();
        const msg = trap?.message ?? `Wasm trap: ${String(trapErr)}`;
        tests.push({ name: te.testName, passed: false, error: msg, line: trap?.line });
      }
    }
  } catch (wasmErr) {
    return {
      supported: true,
      compiled: false,
      passed: false,
      wasmBytes: compiled.bytes.length,
      compileMs,
      runMs: 0,
      stdout,
      stderr,
      tests,
      diagnostics: [
        {
          severity: 'error',
          code: 'wasm_instantiate_error',
          message: `WebAssembly instantiation error: ${String(wasmErr)}`,
        },
      ],
    };
  }

  const runMs = Math.max(0.1, Math.round((performance.now() - tRunStart) * 10) / 10);

  return {
    supported: true,
    compiled: true,
    passed: allPassed,
    wasmBytes: compiled.bytes.length,
    compileMs,
    runMs,
    stdout,
    stderr,
    tests,
    diagnostics: [],
  };
}
