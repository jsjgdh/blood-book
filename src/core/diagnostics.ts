import { tokenizeBloodLine } from '../utils/bloodHighlight.ts';

export type DiagnosticSeverity = 'error' | 'warning' | 'info' | 'ok';

export interface BloodDiagnostic {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  hint?: string;
  line?: number;
}

export interface DiagnosticRule {
  code: string;
  severity: Exclude<DiagnosticSeverity, 'ok'>;
  test: (strippedLine: string, rawLine: string, lineNum: number, allStripped: string[]) => boolean;
  message: string;
  hint?: string;
}

/**
 * Strip comments and string literals from a single Blood line so regex rules
 * never trigger false positives on quoted text or comments.
 */
export function stripStringsAndComments(rawLine: string): string {
  return tokenizeBloodLine(rawLine)
    .map((t) => (t.type === 'comment' || t.type === 'str' ? ' ' : t.text))
    .join('');
}

/**
 * Blood v0.0.25 static analysis rules derived from the official language guide
 * and `blood guide traps`. Pure, deterministic, and 100% browser-compatible.
 */
export const BLOOD_LINT_RULES: readonly DiagnosticRule[] = [
  {
    code: 'unexpected_let_mut',
    severity: 'error',
    test: (s) => /\blet\s+mut\b/.test(s),
    message: 'Blood has no `let mut`. Local `let` bindings are already mutable; pass `mut x` at call sites.',
    hint: 'Replace `let mut x = ...` with `let x = ...`.',
  },
  {
    code: 'block_comment_refused',
    severity: 'error',
    test: (s) => /\/\*|\*\//.test(s),
    message: 'Blood refuses `/* */` block comments. Use `//` or `///` line comments.',
    hint: 'Prefix each comment line with `//` (or `///` for doc comments).',
  },
  {
    code: 'rust_path_separator',
    severity: 'error',
    test: (s) => /::/.test(s),
    message: 'Blood uses dot paths (`.`), never `::`.',
    hint: 'Replace `Foo::bar` with `Foo.bar` (or `.Variant` for enum variants).',
  },
  {
    code: 'legacy_copy_struct',
    severity: 'error',
    test: (s) => /\bcopy\s+struct\b/.test(s),
    message: 'Use `@derive(Copy)` above `struct` instead of `copy struct`.',
    hint: 'Write `@derive(Copy) pub struct Name { ... }`.',
  },
  {
    code: 'effect_clause_order',
    severity: 'error',
    test: (s) => /\b(needs|fails)\s*\{[^}]*\}\s*->/.test(s),
    message: 'Return type `-> U` must come before `needs { ... }` and `fails { ... }`.',
    hint: 'Order signature as `fn name(...) -> U needs { ... } fails { ... }`.',
  },
  {
    code: 'legacy_recur',
    severity: 'error',
    test: (s) => /\brecur\s*\(/.test(s),
    message: 'Use `continue(...)` inside `loop (i: u64 = 0) { ... }` instead of `recur(...)`.',
    hint: 'Replace `recur(...)` with `continue(...)`.',
  },
  {
    code: 'forbidden_as_cast',
    severity: 'error',
    test: (s) => /\b[a-zA-Z0-9_)\]]+\s+as\s+(u8|u16|u32|u64|i8|i16|i32|i64|f32|f64|usize|isize|bool|str)\b/.test(s),
    message: 'Blood has no `as` cast operator. Use explicit conversion methods.',
    hint: 'Write `x.to_u64()`, `x.to_i32()`, or `std.num.clamp(x, 0, 255).to_u8()`.',
  },
  {
    code: 'unknown_string_type',
    severity: 'error',
    test: (s) => /(?::\s*|<|->\s*)String\b/.test(s),
    message: 'Blood has no `String` type. Use `str` for UTF-8 text or `std.bytes.Bytes` for mutable byte buffers.',
    hint: 'Replace `String` with `str` (or `std.bytes.Bytes` for raw bytes).',
  },
  {
    code: 'bare_option_or_result_variant',
    severity: 'error',
    test: (s) => /(^|[^.\w])(Some|Ok|Err)\s*\(/.test(s),
    message: 'Blood has no bare `Some(x)`, `Ok(x)`, or `Err(e)`. Use a leading dot or qualified path.',
    hint: 'Write `.Some(x)` / `Option.Some(x)` or `.Ok(x)` / `Result.Ok(x)`.',
  },
  {
    code: 'structural_trait_impl',
    severity: 'error',
    test: (s) => /\bimpl\b[^\{]*\b(std\.)?(Clone|Copy|Discard)\b/.test(s),
    message: 'Never `impl` structural traits (`std.Clone`, `std.Copy`, `Discard`). `.clone()` is built in; use `@derive(Copy)` for `Copy`.',
    hint: 'Remove the manual `impl` and use `@derive(Copy)` if the type should copy.',
  },
  {
    code: 'derive_clone_redundant',
    severity: 'error',
    test: (s) => /@derive\([^)]*\bClone\b/.test(s),
    message: '`.clone()` is built into Blood — never write `@derive(Clone)`.',
    hint: 'Remove `Clone` from `@derive(...)`.',
  },
  {
    code: 'unsupported_iter_method',
    severity: 'error',
    test: (s) => /\.iter\s*\(\s*\)/.test(s),
    message: 'Blood collections do not have `.iter()`.',
    hint: 'Use `for x in xs { ... }`, `for_each`, `keys_view()`, or `Vec.map`/`filter`/`fold`.',
  },
  {
    code: 'trailing_semicolon',
    severity: 'warning',
    test: (s) => /;\s*$/.test(s.trim()) && !/\bfor\b/.test(s),
    message: 'Blood uses one statement per line with no trailing `;`.',
    hint: 'Remove the trailing semicolon.',
  },
  {
    code: 'SilentCatch',
    severity: 'warning',
    test: (s) => /catch\s*\{\s*_\s*=>\s*\(\s*\)\s*\}/.test(s),
    message: 'Swallowing failures with `_ => ()` hides errors.',
    hint: 'Log the failure, return a fallback value, or re-raise with `_ => ?`.',
  },
  {
    code: 'rust_println_macro',
    severity: 'warning',
    test: (s) => /\b(println|eprintln|format|vec|panic)!\s*[(\[]/.test(s),
    message: 'Blood does not use Rust `!` macros.',
    hint: 'Use string interpolation (`"hello $name"`), `Vec` literals (`[1, 2, 3]`), or `std.sys.Stdio`.',
  },
];

/**
 * Analyze Blood source code and return structured diagnostics.
 */
export function analyzeBloodSource(code: string): BloodDiagnostic[] {
  if (!code.trim()) {
    return [
      {
        severity: 'error',
        code: 'empty',
        message: 'Enter a Blood program first.',
      },
    ];
  }

  const lines = code.split(/\r?\n/);
  const strippedLines = lines.map(stripStringsAndComments);
  const diagnostics: BloodDiagnostic[] = [];

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const stripped = strippedLines[idx];

    for (const rule of BLOOD_LINT_RULES) {
      if (rule.test(stripped, rawLine, lineNum, strippedLines)) {
        diagnostics.push({
          severity: rule.severity,
          code: rule.code,
          line: lineNum,
          message: rule.message,
          hint: rule.hint,
        });
      }
    }
  });

  if (diagnostics.length === 0) {
    diagnostics.push({
      severity: 'ok',
      code: 'lint_clean',
      message: 'No static lint issues found. Run `blood check` locally for full type, ownership, and effect verification.',
    });
  }

  return diagnostics;
}

export function hasErrors(diagnostics: readonly BloodDiagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}

/**
 * Format diagnostics in an authentic Blood CLI terminal style.
 */
export function formatDiagnosticsCli(filename: string, diagnostics: readonly BloodDiagnostic[]): string {
  const real = diagnostics.filter((d) => d.severity !== 'ok');
  if (real.length === 0) {
    return `ok  ${filename} (0 errors, 0 warnings)`;
  }

  const out: string[] = [];
  for (const d of real) {
    const loc = d.line ? `${filename}:${d.line}` : filename;
    const tag = d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info';
    out.push(`${tag}[${d.code}]: ${d.message}`);
    out.push(`  --> ${loc}`);
    if (d.hint) {
      out.push(`   = help: ${d.hint}`);
    }
  }
  const errors = real.filter((d) => d.severity === 'error').length;
  const warnings = real.filter((d) => d.severity === 'warning').length;
  out.push('');
  out.push(
    errors > 0
      ? `failed  ${filename} (${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'})`
      : `checked ${filename} (0 errors, ${warnings} warning${warnings === 1 ? '' : 's'})`
  );
  return out.join('\n');
}
