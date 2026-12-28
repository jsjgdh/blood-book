import React, { useState } from 'react';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';

interface DiagnosticEntry {
  code: string;
  category: 'Ownership' | 'Effects' | 'Types' | 'Syntax';
  summary: string;
  brokenCode: string;
  why: string;
  fix: string;
  chapterId: string;
}

const diagnostics: DiagnosticEntry[] = [
  {
    code: 'live_view',
    category: 'Ownership',
    summary: 'Cannot mutate a place while a read-only view into it is still live.',
    brokenCode: `let names: Vec<str> = ["ada", "grace"]\nlet first = names[0]\nnames.push("linus")   // ERROR [live_view]\nassert first == "ada"`,
    why: 'Pushing to `names` may reallocate its heap buffer, which would leave `first` dangling.',
    fix: 'Finish using `first` before mutating `names` (loans end automatically at last use), or call `names[0].clone()`.',
    chapterId: 'origins-views',
  },
  {
    code: 'use_after_move',
    category: 'Ownership',
    summary: 'Used a non-Copy owner after transferring ownership with `move`.',
    brokenCode: `let buf = b"hello".to_vec()\nconsume(move buf)\nlet n = buf.len()     // ERROR [use_after_move]`,
    why: 'Once ownership moves into `consume`, `buf` is invalidated so it cannot be double-freed or read after drop.',
    fix: 'Borrow the parameter (`fn consume(b: [u8])`) if the caller still needs `buf`, or `.clone()` explicitly.',
    chapterId: 'origins-views',
  },
  {
    code: 'view_escapes',
    category: 'Ownership',
    summary: 'Returned a `view` borrowing a local variable that is destroyed on return.',
    brokenCode: `fn dangling() -> view str {\n    let s = "hello".clone()\n    s[0..2]           // ERROR [view_escapes]\n}`,
    why: '`s` lives on the function stack frame and is freed when `dangling` returns.',
    fix: 'Return an owned `str` (`s[0..2].clone()`) or borrow from a function parameter (`fn prefix(s: str) -> view str`).',
    chapterId: 'origins-views',
  },
  {
    code: 'linear_not_consumed',
    category: 'Ownership',
    summary: 'A `linear struct` (like `std.os.Fd` or `Task<T, E>`) was not consumed on every exit path.',
    brokenCode: `let fd = std.sys.Fs.open(path, .Truncate)?\nstd.sys.Fs.write_all(fd, line)?  // early ? skips close!\nstd.sys.Fs.close_quiet(move fd)`,
    why: 'If `write_all` fails and returns early via `?`, the linear file descriptor would leak.',
    fix: 'Register `defer std.sys.Fs.close_quiet(move fd)` immediately after acquiring `fd`.',
    chapterId: 'linear-arenas-defer',
  },
  {
    code: 'missing_mut_at_call',
    category: 'Syntax',
    summary: 'Passed a read-only borrow where the callee declared `mut` parameter.',
    brokenCode: `let count: u64 = 10\nbump(count)           // ERROR [missing_mut_at_call]`,
    why: 'Blood requires explicit `mut` at non-method call sites so hidden mutations across functions are impossible.',
    fix: 'Write `bump(mut count)` at the call site.',
    chapterId: 'bindings-mutability',
  },
  {
    code: 'unhandled_failure',
    category: 'Effects',
    summary: 'Called a failing function without declaring `fails { E }` or handling it.',
    brokenCode: `pub fn double_safe(x: u64) -> u64 {\n    checked(x)?       // ERROR [unhandled_failure: TooBig]\n}`,
    why: 'Every recoverable error in a callee `fails` row must be explicitly propagated, caught, or defaulted.',
    fix: 'Add `fails { TooBig }` after `-> u64`, or handle locally with `checked(x) ?? 0` or `try ... catch`.',
    chapterId: 'typed-failures',
  },
  {
    code: 'service_wiring',
    category: 'Effects',
    summary: 'Helper function attempted `provide { std.sys.Host }` or lacked a required service.',
    brokenCode: `fn helper() -> str {\n    provide { std.sys.Host } { std.sys.Fs.read_text("a.txt")? }\n}`,
    why: '`std.sys.Host` is roots-only (`main` and `test`) so dependencies cannot silently forge OS authority.',
    fix: 'Declare `needs { std.sys.Fs }` on `helper` and wire `provide` at `main` or in tests (`MemFs`).',
    chapterId: 'services-provide',
  },
  {
    code: 'non_exhaustive_match',
    category: 'Types',
    summary: 'A `match` expression does not cover every variant of an enum or refinement range.',
    brokenCode: `match s {\n    .Circle(r) => 3 * r * r,\n    .Rect { w, h } => w * h,\n} // ERROR: missing .Empty`,
    why: 'Unhandled enum variants would cause undefined behavior or silent fallthrough at runtime.',
    fix: 'Add the missing `.Empty => 0` arm (or use a refinement type like `Month` when narrowing numeric ranges).',
    chapterId: 'structs-enums',
  },
];

export const ErrorLabView: React.FC<{
  onSelectChapter: (id: string) => void;
}> = ({ onSelectChapter }) => {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<string>('All');
  const cats = ['All', 'Ownership', 'Effects', 'Types', 'Syntax'];

  const filtered = diagnostics.filter((d) => {
    const matchCat = cat === 'All' || d.category === cat;
    const q = query.trim().toLowerCase();
    const matchQ =
      !q ||
      d.code.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q) ||
      d.why.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return (
    <main className="bb-wide-page">
      <div className="bb-chapter-eyebrow">COMPILER ERROR LAB · DIAGNOSTIC INDEX</div>
      <h1 className="bb-chapter-title">Compiler Diagnostics Lab</h1>
      <p className="bb-chapter-subtitle">
        Explore illustrated compiler errors. Read the failing line, predict a fix and compare it with the explanation.
      </p>

      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginTop: '18px' }}>
        <div className="bb-tab-bar" style={{ borderRadius: '6px', border: '1px solid var(--border-hairline)', flex: '0 1 auto', minWidth: 0 }}>
          {cats.map((c) => (
            <button
              key={c}
              type="button"
              className={`bb-tab ${c === cat ? 'is-active' : ''}`}
              onClick={() => setCat(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <input
          type="text"
          aria-label="Filter compiler errors"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by error code (e.g. live_view, linear_not_consumed)..."
          style={{
            flex: '1 1 240px', minWidth: 0,
            padding: '8px 12px',
            borderRadius: '6px',
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            color: 'var(--ink-primary)',
            fontSize: '13px',
          }}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', marginTop: '20px' }}>
        {filtered.length === 0 && (
          <div className="bb-card" style={{ padding: '18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--ink-secondary)', fontSize: '13.5px' }}>
              No diagnostics match “{query}”{cat !== 'All' ? ` in ${cat}` : ''}.
            </span>
            <button
              type="button"
              className="bb-btn"
              onClick={() => { setQuery(''); setCat('All'); }}
            >
              Clear filters
            </button>
          </div>
        )}
        {filtered.map((d) => (
          <article key={d.code} className="bb-card" style={{ padding: '18px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <code style={{ fontSize: '14px', fontWeight: 600, color: 'var(--accent-bright)' }}>
                ERROR [{d.code}]
              </code>
              <span className="bb-version-tag">{d.category}</span>
            </div>
            <p style={{ margin: '6px 0 12px', fontSize: '14px', color: 'var(--ink-primary)' }}>
              <RichText text={d.summary} />
            </p>
            <pre
              style={{
                margin: '0 0 12px',
                padding: '12px 14px',
                borderRadius: '6px',
                background: 'var(--bg-code)',
                border: '1px solid var(--border-hairline)',
                fontSize: '12.5px',
                lineHeight: 1.55,
                overflowX: 'auto',
              }}
            >
              {d.brokenCode.split('\n').map((l, i) => (
                <div key={i}>
                  <HighlightedLine line={l} />
                </div>
              ))}
            </pre>
            <details className="bb-challenge-note" style={{ marginTop: 0 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--ink-primary)' }}>
                Reveal explanation and fix
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%,240px), 1fr))', gap: '12px', fontSize: '13px', color: 'var(--ink-secondary)', marginTop: '10px' }}>
                <div>
                  <strong style={{ color: 'var(--ink-primary)' }}>Why refused: </strong>
                  <RichText text={d.why} />
                </div>
                <div>
                  <strong style={{ color: 'var(--ok)' }}>How to fix: </strong>
                  <RichText text={d.fix} />
                </div>
              </div>
            </details>
            <button
              type="button"
              className="bb-btn"
              style={{ marginTop: '12px' }}
              onClick={() => onSelectChapter(d.chapterId)}
            >
              Read full lesson
            </button>
          </article>
        ))}
      </div>
    </main>
  );
};
