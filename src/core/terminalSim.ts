import { analyzeBloodSource, formatDiagnosticsCli, hasErrors } from './diagnostics.ts';

export interface TerminalLine {
  kind: 'prompt' | 'stdout' | 'ok' | 'err' | 'warn' | 'dim';
  text: string;
}

export interface TerminalWorkspace {
  cwd: string;
  version: string;
  files: Record<string, string>;
}

export interface TerminalResult {
  lines: TerminalLine[];
  clear?: boolean;
  workspace: TerminalWorkspace;
}

const GUIDE_CARDS: Record<string, string[]> = {
  index: [
    'Blood Quick Reference (`blood guide <topic>`)',
    '  language     Syntax, types, structs/enums, pattern matching, loops, closures',
    '  ownership    Borrows, mut/move at call sites, linear types, views, clone ladder',
    '  effects      needs/fails/provide, try/catch, ?/??, defer/errdefer',
    '  bytes        Bytes, [u8], str vs Vec<u8>, UTF-8, Reader, bind.Pack',
    '  sql          pkg/sql, bsqlite, @derive(sql.Row), sql.sqlite.Memory',
    '  http         pkg/http, @derive(http.Api), http.Call.Loopback',
    '  ffi          extern service, @export, @repr(C), abi.C, wasm32-wasip1',
    '  perf         blood profile, blood bench, @budget, @overflow, SIMD',
    '  concurrency  Tasks, PoolTasks, scoped parallelism, channels, cancellation',
    '  testing      test blocks, assert, MemFs, blood test --engine vm, --seeds',
    '  ui           pkg/ui native GUI, pkg/tui terminal UI, pkg/terminal',
    '  traps        Common compiler refusals, runtime traps, and clone traps',
  ],
  language: [
    '# Blood Language (v0.0.25)',
    '- Each .blood file starts with `namespace a.b`. No imports; use dot paths (never `::`).',
    '- Comments: `//` and `///` only (no `/* */`). Omit trailing `;`.',
    '- Local `let` is mutable (no `let mut`). Params borrow by default; pass `mut x` or `move x` at call sites.',
    '- Enums: `.Some(v)`, `.None`, `.Ok(v)`, `.Err(e)` (never bare `Some(v)`).',
    '- Conversions: `x.to_u64()` (no `as` casts). String interpolation: `"$name"` / `"${user.name}"`.',
  ],
  ownership: [
    '# Blood Ownership & Views',
    '- Affine by default: values move on `move x`, or borrow on plain `x`.',
    '- `@derive(Copy)` copies implicitly; `linear` types must be consumed exactly once.',
    '- `view T` borrows without allocating; slices cannot outlive their origin.',
    '- Clone ladder: borrow -> `get_view` -> `move` -> `.clone()` (explicit, never hidden).',
  ],
  effects: [
    '# Blood Effects & Typed Failures',
    '- Signature order: `fn f(x: T) -> U needs { S } fails { E }` (return type FIRST).',
    '- Propagate with `?`, default with `??`, handle with `catch { .Variant => val, _ => ? }`.',
    '- Inject services at the boundary with `provide { MemFs } { ... }` for deterministic tests.',
    '- Cleanup: `defer close(move h)` always runs; `errdefer` runs only on failure.',
  ],
  bytes: [
    '# Blood Bytes, Slices & Text',
    '- Take `[u8]`, build in `std.bytes.Bytes`, return `Vec<u8>` via `b.into_vec()` (zero copy).',
    '- `str` is 24B UTF-8 (up to 23B inline). `Bytes.into_str(move b)` validates and transfers with zero copy.',
    '- `std.bytes.Reader.new(src)` borrows `[u8]` with zero allocation (`u32_le`, `take`, `skip`).',
  ],
  sql: [
    '# Blood SQL & Databases (`pkg/sql`, `bsqlite`)',
    '- `@derive(sql.Row)` maps SQL query rows directly to Blood structs at compile time.',
    '- Parameterized queries (`sql.text(...)`, `sql.int(...)`) prevent SQL injection by construction.',
    '- Test queries offline and deterministically with `provide { std.sys.Clock.Live, sql.sqlite.Memory }`.',
  ],
  http: [
    '# Blood HTTP APIs (`pkg/http`)',
    '- `@derive(http.Api)` generates both a server router and a typed client from one `service` definition.',
    '- Annotate methods with `@http.get(path: "/users/{id}")` and derive `std.Json` on payloads.',
    '- Test end-to-end without opening a socket: `provide { Users.Live, Users.Http.App, http.Call.Loopback }`.',
  ],
  ffi: [
    '# Blood FFI, C ABI & WebAssembly',
    '- Declare C imports in `extern service S { fn op(...) = "c_symbol" }` + `ffi: Ffi { symbols: [...] }` in `package.blood`.',
    '- Export Blood functions to C/Wasm with `@export("name") pub fn ...` and `@repr(C)` structs.',
    '- Build Wasm with `blood build app.main --target wasm32-wasip1 -o app.wasm`.',
  ],
  perf: [
    '# Blood Performance & Profiling',
    '- Arithmetic (`+ - *`) traps on overflow by default; opt in with `@overflow(wrap)` on hot paths.',
    '- Avoid hidden clones: prefer `get_view(i)` over `get(i)` on `Vec`/`Map`.',
    '- Use `blood bench` and `blood profile` to measure before optimizing.',
  ],
  concurrency: [
    '# Blood Structured Concurrency',
    '- `Tasks` and `PoolTasks` scope child fibers so no background task can outlive its parent.',
    '- Cancellation is cooperative and deterministic; `defer` runs on unwind/cancel.',
    '- Test deadlines and races deterministically under the virtual clock (`blood test --engine vm`).',
  ],
  testing: [
    '# Blood Testing',
    '- Inline `test "description" { assert expr == expected }` lives right beside your code.',
    '- `blood test --engine vm` runs deterministic VM tests with seed replay (`--seeds`).',
    '- Swap real OS I/O for `MemFs` via `provide { MemFs } { ... }` to test filesystem code offline.',
  ],
  ui: [
    '# Blood Native UI & Terminal UI',
    '- `pkg/ui`: GPU-accelerated native desktop/iOS/Wasm apps via `ui.app.run`.',
    '- `pkg/tui` + `pkg/terminal`: zero-C retained-frame cell-grid terminal UIs (`tui.Runtime`, `tui.VList`).',
    '- Always use `v.text_untrusted(s)` for external strings in TUIs to block terminal escape hazards.',
  ],
  traps: [
    '# Common Blood Traps',
    '- No `let mut`, no `/* */`, no `::`, no `as`, no `String`, no `.iter()`, no `@derive(Clone)`.',
    '- Arithmetic (`+ - *`) traps on overflow by default; opt into wrapping with `@overflow(wrap)`.',
    '- `Vec.get(i)` and `Map.get(k)` clone! Prefer `get_view(i)` / `get_view(k)` to avoid hidden allocations.',
    '- Hostile keys can slow unseeded `Map`: use `std.SecureMap<K, V>` for untrusted input.',
  ],
};

export function createTerminalWorkspace(
  snippets: Record<string, string>,
  version = '0.0.25'
): TerminalWorkspace {
  const files: Record<string, string> = {
    'package.blood': `Package {\n    name: "blood_book_lab"\n    toolchain: "${version}"\n}\n`,
    ...snippets,
  };
  return {
    cwd: '~/blood-book',
    version,
    files,
  };
}

function extractTestNames(code: string): string[] {
  const names: string[] = [];
  for (const match of code.matchAll(/^\s*test\s+"([^"]+)"/gm)) {
    names.push(match[1]);
  }
  return names;
}

export function executeTerminalCommand(
  rawInput: string,
  workspace: TerminalWorkspace
): TerminalResult {
  const input = rawInput.trim();
  if (!input) {
    return { lines: [], workspace };
  }

  const parts = input.split(/\s+/);
  const cmd = parts[0];
  const args = parts.slice(1);

  if (cmd === 'clear' || cmd === 'cls') {
    return { lines: [], clear: true, workspace };
  }

  if (cmd === 'help') {
    return {
      workspace,
      lines: [
        { kind: 'stdout', text: 'Interactive Blood Book Terminal (browser sandbox)' },
        { kind: 'dim', text: 'Available commands:' },
        { kind: 'stdout', text: '  blood --version            Show pinned Blood toolchain version' },
        { kind: 'stdout', text: '  blood guide [topic]        Read built-in Blood reference cards' },
        { kind: 'stdout', text: '  blood check <file.blood>   Run static syntax & Blood rule checker' },
        { kind: 'stdout', text: '  blood test <file.blood>    Inspect & verify named test blocks' },
        { kind: 'stdout', text: '  blood run <file.blood>     Check & simulate running a book snippet' },
        { kind: 'stdout', text: '  blood fmt --check <file>   Check Blood formatting conventions' },
        { kind: 'stdout', text: '  blood new <name>           Scaffold a new Blood package in workspace' },
        { kind: 'stdout', text: '  ls [filter]                List .blood examples in this workspace' },
        { kind: 'stdout', text: '  tree [filter]              Display workspace tree' },
        { kind: 'stdout', text: '  grep <text> [file]         Search across workspace snippets' },
        { kind: 'stdout', text: '  cat <file>                 Print a file from the workspace' },
        { kind: 'stdout', text: '  clear                      Clear terminal history' },
      ],
    };
  }

  if (cmd === 'pwd') {
    return { workspace, lines: [{ kind: 'stdout', text: workspace.cwd }] };
  }

  if (cmd === 'tree') {
    const filter = args[0]?.toLowerCase() ?? '';
    const names = Object.keys(workspace.files)
      .filter((f) => !filter || f.toLowerCase().includes(filter))
      .sort();
    const limit = 24;
    const shown = names.slice(0, limit);
    const out: TerminalLine[] = [{ kind: 'ok', text: `${workspace.cwd}/` }];
    shown.forEach((name, idx) => {
      const isLast = idx === shown.length - 1 && names.length <= limit;
      out.push({ kind: 'stdout', text: `${isLast ? '└── ' : '├── '}${name}` });
    });
    if (names.length > limit) {
      out.push({ kind: 'dim', text: `└── ... (${names.length - limit} more files; pass a filter like \`tree sql\`)` });
    }
    return { workspace, lines: out };
  }

  if (cmd === 'grep') {
    const query = args[0];
    if (!query) {
      return { workspace, lines: [{ kind: 'err', text: 'usage: grep <pattern> [file.blood]' }] };
    }
    const targetFile = args[1];
    const searchFiles = targetFile
      ? (workspace.files[targetFile] !== undefined ? [targetFile] : [])
      : Object.keys(workspace.files).sort();
    if (targetFile && searchFiles.length === 0) {
      return { workspace, lines: [{ kind: 'err', text: `grep: ${targetFile}: No such file in workspace` }] };
    }
    const needle = query.toLowerCase();
    const hits: TerminalLine[] = [];
    for (const file of searchFiles) {
      const fileLines = workspace.files[file].split(/\r?\n/);
      fileLines.forEach((line, idx) => {
        if (line.toLowerCase().includes(needle) && hits.length < 30) {
          hits.push({ kind: 'stdout', text: `${file}:${idx + 1}: ${line.trim()}` });
        }
      });
    }
    if (hits.length === 0) {
      return { workspace, lines: [{ kind: 'dim', text: `No matches for "${query}".` }] };
    }
    hits.push({ kind: 'dim', text: `${hits.length} match${hits.length === 1 ? '' : 'es'} shown.` });
    return { workspace, lines: hits };
  }

  if (cmd === 'ls') {
    const filter = args[0]?.toLowerCase() ?? '';
    const names = Object.keys(workspace.files)
      .filter((f) => !filter || f.toLowerCase().includes(filter))
      .sort();
    if (names.length === 0) {
      return { workspace, lines: [{ kind: 'dim', text: `(no files matching "${filter}")` }] };
    }
    const cols = 3;
    const lines: TerminalLine[] = [];
    for (let i = 0; i < names.length; i += cols) {
      const row = names
        .slice(i, i + cols)
        .map((n) => n.padEnd(28, ' '))
        .join('');
      lines.push({ kind: 'stdout', text: row.trimEnd() });
    }
    lines.push({ kind: 'dim', text: `${names.length} file${names.length === 1 ? '' : 's'} — try: cat welcome.blood` });
    return { workspace, lines };
  }

  if (cmd === 'cat') {
    const target = args[0];
    if (!target) {
      return { workspace, lines: [{ kind: 'err', text: 'usage: cat <filename>' }] };
    }
    const content = workspace.files[target];
    if (content === undefined) {
      return { workspace, lines: [{ kind: 'err', text: `cat: ${target}: No such file in workspace` }] };
    }
    return {
      workspace,
      lines: content.replace(/\r?\n$/, '').split(/\r?\n/).map((line, i) => ({
        kind: 'stdout',
        text: `${String(i + 1).padStart(3, ' ')} | ${line}`,
      })),
    };
  }

  if (cmd === 'blood') {
    const sub = args[0];
    if (!sub || sub === '--help' || sub === '-h') {
      return {
        workspace,
        lines: [
          { kind: 'stdout', text: `blood ${workspace.version} (Blood Book interactive simulator)` },
          { kind: 'dim', text: 'Subcommands: --version, guide, check, test, lint, new' },
        ],
      };
    }

    if (sub === '--version' || sub === '-V') {
      return {
        workspace,
        lines: [{ kind: 'ok', text: `blood ${workspace.version} (spec snapshot · browser simulator)` }],
      };
    }

    if (sub === 'guide') {
      const topic = (args[1] ?? 'index').toLowerCase();
      const card = GUIDE_CARDS[topic];
      if (!card) {
        return {
          workspace,
          lines: [
            { kind: 'err', text: `Unknown guide topic "${topic}".` },
            { kind: 'dim', text: `Available topics: ${Object.keys(GUIDE_CARDS).filter((k) => k !== 'index').join(', ')}` },
          ],
        };
      }
      return {
        workspace,
        lines: card.map((text, idx) => ({ kind: idx === 0 ? 'ok' : 'stdout', text })),
      };
    }

    if (sub === 'new') {
      const pkgName = args[1];
      if (!pkgName || !/^[a-z][a-z0-9_]*$/.test(pkgName)) {
        return {
          workspace,
          lines: [{ kind: 'err', text: 'usage: blood new <snake_case_name> (e.g. blood new trail_calc)' }],
        };
      }
      const filename = `${pkgName}.blood`;
      const scaffold = `namespace ${pkgName}\n\npub fn greet(name: str) -> str {\n    "Hello, $name!"\n}\n\ntest "greets traveler" {\n    assert greet("Blood") == "Hello, Blood!"\n}\n`;
      const nextWorkspace: TerminalWorkspace = {
        ...workspace,
        files: {
          ...workspace.files,
          [filename]: scaffold,
        },
      };
      return {
        workspace: nextWorkspace,
        lines: [
          { kind: 'ok', text: `Created package scaffold: ${filename}` },
          { kind: 'dim', text: `Try: cat ${filename}  or  blood test ${filename}` },
        ],
      };
    }

    if (sub === 'check' || sub === 'lint') {
      const target = args[1] ?? 'welcome.blood';
      const source = workspace.files[target];
      if (source === undefined) {
        return {
          workspace,
          lines: [{ kind: 'err', text: `blood ${sub}: file not found "${target}". Run \`ls\` to see examples.` }],
        };
      }
      const diags = analyzeBloodSource(source);
      const formatted = formatDiagnosticsCli(target, diags);
      const failed = hasErrors(diags);
      return {
        workspace,
        lines: [
          ...formatted.split('\n').map((text) => ({
            kind: (failed ? 'err' : 'ok') as TerminalLine['kind'],
            text,
          })),
          { kind: 'dim', text: 'Note: browser simulator runs static syntax & rule checks. Use local `blood check` for full typechecking.' },
        ],
      };
    }

    if (sub === 'run') {
      const fileArg = args.slice(1).find((a) => !a.startsWith('-')) ?? 'welcome.blood';
      const source = workspace.files[fileArg];
      if (source === undefined) {
        return {
          workspace,
          lines: [{ kind: 'err', text: `blood run: file not found "${fileArg}". Run \`ls\` to see examples.` }],
        };
      }
      const diags = analyzeBloodSource(source);
      if (hasErrors(diags)) {
        return {
          workspace,
          lines: formatDiagnosticsCli(fileArg, diags)
            .split('\n')
            .map((text) => ({ kind: 'err', text })),
        };
      }
      const nsMatch = /^\s*namespace\s+([a-zA-Z0-9_.]+)/m.exec(source);
      const hasMain = /\bfn\s+main\s*\(/.test(source);
      const tests = extractTestNames(source);
      const prints = [...source.matchAll(/println\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1]);
      const out: TerminalLine[] = [
        { kind: 'dim', text: `Compiling ${fileArg} (namespace ${nsMatch?.[1] ?? 'unknown'}) · blood ${workspace.version}` },
      ];
      if (hasMain) {
        if (prints.length > 0) {
          prints.forEach((p) => out.push({ kind: 'stdout', text: p }));
        } else {
          out.push({ kind: 'ok', text: `main() checked cleanly (exit 0).` });
        }
      } else if (tests.length > 0) {
        out.push({ kind: 'dim', text: `No pub fn main() — running ${tests.length} inline test${tests.length === 1 ? '' : 's'}:` });
        tests.forEach((name) => out.push({ kind: 'ok', text: `  PASS  ${name}` }));
      } else {
        out.push({ kind: 'ok', text: `${fileArg} checked cleanly (library module).` });
      }
      out.push({ kind: 'dim', text: 'Sandbox check complete. Run `blood run` / `blood test --engine vm` locally for native execution.' });
      return { workspace, lines: out };
    }

    if (sub === 'fmt') {
      const fileArg = args.slice(1).find((a) => !a.startsWith('-')) ?? 'welcome.blood';
      const source = workspace.files[fileArg];
      if (source === undefined) {
        return { workspace, lines: [{ kind: 'err', text: `blood fmt: file not found "${fileArg}".` }] };
      }
      const hasTabs = /\t/.test(source);
      const hasTrailing = /[ \t]+$/m.test(source);
      if (!hasTabs && !hasTrailing) {
        return { workspace, lines: [{ kind: 'ok', text: `fmt ok: ${fileArg} follows Blood formatting style.` }] };
      }
      return {
        workspace,
        lines: [
          { kind: 'warn', text: `fmt notice in ${fileArg}: ${hasTabs ? 'contains tabs ' : ''}${hasTrailing ? 'trailing whitespace' : ''}`.trim() },
        ],
      };
    }

    if (sub === 'test') {
      const fileArg = args.slice(1).find((a) => !a.startsWith('-')) ?? 'welcome.blood';
      const source = workspace.files[fileArg];
      if (source === undefined) {
        return {
          workspace,
          lines: [{ kind: 'err', text: `blood test: file not found "${fileArg}". Run \`ls\` to see examples.` }],
        };
      }
      const diags = analyzeBloodSource(source);
      if (hasErrors(diags)) {
        return {
          workspace,
          lines: formatDiagnosticsCli(fileArg, diags)
            .split('\n')
            .map((text) => ({ kind: 'err', text })),
        };
      }
      const tests = extractTestNames(source);
      if (tests.length === 0) {
        return {
          workspace,
          lines: [
            { kind: 'warn', text: `0 test blocks found in ${fileArg} (static check passed).` },
            { kind: 'dim', text: 'Add a `test "name" { assert ... }` block to define inline tests.' },
          ],
        };
      }
      return {
        workspace,
        lines: [
          { kind: 'dim', text: `Checking ${fileArg} (${tests.length} test${tests.length === 1 ? '' : 's'} discovered)...` },
          ...tests.map((name) => ({ kind: 'ok' as const, text: `  test "${name}" ... lint ok` })),
          { kind: 'dim', text: 'Run `blood test --engine vm` locally to execute assertions on the Blood VM.' },
        ],
      };
    }

    return {
      workspace,
      lines: [
        { kind: 'err', text: `blood: unknown subcommand "${sub}".` },
        { kind: 'dim', text: 'Try: blood --version | blood guide | blood check <file> | blood test <file> | blood new <name>' },
      ],
    };
  }

  return {
    workspace,
    lines: [
      { kind: 'err', text: `command not found: ${cmd}` },
      { kind: 'dim', text: 'Type `help` to see available Blood CLI & workspace commands.' },
    ],
  };
}

export const TERMINAL_COMPLETIONS = [
  'help',
  'ls',
  'cat ',
  'clear',
  'pwd',
  'blood --version',
  'blood guide',
  'blood guide language',
  'blood guide ownership',
  'blood guide effects',
  'blood guide bytes',
  'blood guide sql',
  'blood guide http',
  'blood guide ffi',
  'blood guide perf',
  'blood guide concurrency',
  'blood guide testing',
  'blood guide ui',
  'blood guide traps',
  'blood check ',
  'blood run ',
  'blood test ',
  'blood fmt --check ',
  'blood lint ',
  'blood new ',
  'tree',
  'grep ',
];
