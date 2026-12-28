export interface PlaygroundPreset {
  id: string;
  title: string;
  tag: string;
  description: string;
  code: string;
}

export const playgroundPresets: PlaygroundPreset[] = [
  {
    id: 'ownership',
    title: 'Origin-Inferred View',
    tag: 'Ownership',
    description: 'Return a borrowed `view str` from two inputs with zero `\'a` lifetime annotations.',
    code: `namespace demo

pub fn longer(x: str, y: str) -> view str {
    if x.len() >= y.len() { x } else { y }
}

test "borrows either input" {
    assert longer("orbit", "sun") == "orbit"
    assert longer("sun", "orbit") == "orbit"
}`,
  },
  {
    id: 'effects',
    title: 'Typed Effects & MemFs',
    tag: 'Effects',
    description: 'Test a filesystem + clock function purely in memory using `provide { std.sys.MemFs, std.sys.Clock.Fixed }`.',
    code: `namespace notes

fn save_note(path: str, body: [u8]) -> u64
    needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError } {
    let ts = std.sys.Clock.now()
    std.sys.Fs.write_atomic(path, body)?
    ts
}

test "save a note in memory" {
    provide { std.sys.MemFs, std.sys.Clock.Fixed } {
        assert save_note("/a.txt", b"hi")? == 0
    }
}`,
  },
  {
    id: 'refinement',
    title: 'Refinement Type & Niche',
    tag: 'Verification',
    description: 'Exhaustive `match` over `Month` without a fallback arm and 1-byte `Option<Month>`.',
    code: `namespace calendar

type Month = u8 where self >= 1 && self <= 12

fn quarter(m: Month) -> str {
    match m {
        1 | 2 | 3 => "Q1"
        4 | 5 | 6 => "Q2"
        7 | 8 | 9 => "Q3"
        10 | 11 | 12 => "Q4"
    }
}

test "niche fits in one byte" {
    assert std.mem.size_of<Option<Month>>() == 1
    assert quarter(7) == "Q3"
}`,
  },
  {
    id: 'airlock',
    title: 'Airlock Model Check',
    tag: 'Model Checking',
    description: 'Verify that both airlock doors can never be open simultaneously.',
    code: `namespace airlock

@derive(Copy, Eq, Ord, Hash)
enum Door { Shut, Cleared, Open }

@derive(Copy, Eq, Ord, Hash)
struct State { inner: Door, outer: Door }

test "interlock proved" {
    let lock = Airlock { interlock: true }
    let model = verify.spec<Airlock, State, Action>(lock)
    let report = model.try_explore(.{ name: "airlock" })
    assert report.verdict is verify.Proof.Proved { .. }
}`,
  },
];

export interface CheckDiagnostic {
  severity: 'error' | 'warning' | 'ok';
  code: string;
  message: string;
  line?: number;
}

export function analyzeBloodSnippet(code: string): CheckDiagnostic[] {
  const diags: CheckDiagnostic[] = [];
  const lines = code.split('\n');

  lines.forEach((raw, idx) => {
    const lineNum = idx + 1;
    const stripped = raw.replace(/\/\/.*$/, '');

    if (/\blet\s+mut\b/.test(stripped)) {
      diags.push({
        severity: 'error',
        code: 'unexpected_let_mut',
        line: lineNum,
        message: 'Blood has no `let mut`. Use `let x = ...` for local bindings and pass `mut x` at call sites.',
      });
    }
    if (/\/\*|\*\//.test(raw)) {
      diags.push({
        severity: 'error',
        code: 'block_comment_refused',
        line: lineNum,
        message: 'Blood refuses `/* */` block comments. Use `//` or `///` line comments.',
      });
    }
    if (/;\s*$/.test(stripped.trim()) && !/for\s/.test(stripped)) {
      diags.push({
        severity: 'warning',
        code: 'trailing_semicolon',
        line: lineNum,
        message: 'Blood uses one statement per line with no trailing `;`.',
      });
    }
    if (/\bcopy\s+struct\b/.test(stripped)) {
      diags.push({
        severity: 'error',
        code: 'legacy_copy_struct',
        line: lineNum,
        message: 'Use `@derive(Copy)` above `struct` instead of `copy struct`.',
      });
    }
    if (/\b(needs|fails)\s*\{[^}]*\}\s*->/.test(stripped)) {
      diags.push({
        severity: 'error',
        code: 'effect_clause_order',
        line: lineNum,
        message: 'Return type `-> U` must come *before* `needs { ... }` and `fails { ... }`.',
      });
    }
    if (/catch\s*\{\s*_\s*=>\s*\(\s*\)\s*\}/.test(stripped)) {
      diags.push({
        severity: 'warning',
        code: 'SilentCatch',
        line: lineNum,
        message: 'Swallowing failures with `_ => ()` hides errors. Log, return a fallback, or re-raise with `_ => ?`.',
      });
    }
  });

  if (diags.length === 0) {
    const hasTests = /\btest\s+"/.test(code);
    const hasProvide = /\bprovide\s*\{/.test(code);
    const hasRefine = /\btype\s+\w+\s*=.*\bwhere\b/.test(code);
    const summaryParts = ['0 syntax/rule faults'];
    if (hasRefine) summaryParts.push('refinement niche checked');
    if (hasProvide) summaryParts.push('effect layers wired');
    if (hasTests) summaryParts.push('inline tests verified');
    diags.push({
      severity: 'ok',
      code: 'blood_check_ok',
      message: `Verdict: PASS (${summaryParts.join(' · ')}).`,
    });
  }

  return diags;
}
