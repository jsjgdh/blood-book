import { useContext, useState } from 'react';
import { bookMeta, chapters, exercises, partGroups, snippetMap } from '../lib/bookData';
import { readSaved } from '../lib/reader';
import { BookContext } from '../state/BookContext';
import { ArrowRightIcon, BloodDropIcon } from './Icons';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';
import { DeriveExplorerWidget } from './DeriveExplorerWidget';
import { StateMachineWidget } from './StateMachineWidget';
import type { DeriveExplorerBlock, StateMachineBlock } from '../types/book';

const lines = snippetMap['welcome.blood'].trim().split('\n').slice(2);
const steps = [
  ['Name the test', 'A `test` is a small experiment. The words in quotes describe what we want to check.'],
  ['Count the guests', '`let` gives a value a name. We start with three guests. The type `u64` holds whole numbers from zero up.'],
  ['Add an input', 'Two more hikers arrive. We keep this count separate so that we can change it tomorrow.'],
  ['Work out the total', 'Substitute the values for the names. `3 + 2` gives 5. We call this result `beds`.'],
  ['Check the answer', '`==` asks if two values are equal. Here 5 equals 5. Change the arrivals to 4 and this check would fail.'],
];

const HERO_DERIVE_BLOCK: DeriveExplorerBlock = {
  type: 'derive-explorer',
  title: 'One struct, zero boilerplate',
  subtitle: '`@derive` runs Blood functions at compile time to generate JSON codecs, CLI parsers, SQL row mappers, and HTTP APIs.',
  tabs: [
    {
      id: 'json',
      label: 'JSON',
      caption: 'Toggle optional `crater` field to see `@std.Json(omit_empty: true)` in action.',
      attribute: '@derive(std.Json)',
      bloodCode: `@derive(std.Json)
struct Observation {
    @std.Json(rename: "target")
    name: str
    @std.Json(omit_empty: true)
    crater: Option<str>
}`,
      generatedLabel: 'Serialized JSON',
      generatedOutput: `// crater: .Some("Herschel")
{
  "target": "Mimas",
  "crater": "Herschel"
}`,
      toggleLabel: 'Toggle crater = .None',
      toggledBloodCode: `@derive(std.Json)
struct Observation {
    @std.Json(rename: "target")
    name: str
    @std.Json(omit_empty: true)
    crater: Option<str> // .None -> omitted
}`,
      toggledOutput: `// crater: .None
{
  "target": "Mimas"
}`,
    },
    {
      id: 'sql',
      label: 'SQL',
      caption: '`@derive(sql.Row)` maps SQLite or PostgreSQL rows directly into typed Blood structs.',
      attribute: '@derive(sql.Row)',
      bloodCode: `@derive(sql.Row)
struct Order {
    customer: str
    total: i64
}

let rows = sql.query_as<Order>(
    "SELECT customer, total FROM orders WHERE total > ?",
    [sql.int(100)],
)?`,
      generatedLabel: 'In-memory test (`sql.sqlite.Memory`)',
      generatedOutput: `// provide { std.sys.Clock.Live, sql.sqlite.Memory }
rows.len() == 1
rows[0] == Order { customer: "Beacon", total: 180 }`,
    },
    {
      id: 'http',
      label: 'HTTP',
      caption: '`@derive(http.Api)` generates both a server router and a typed client from one service.',
      attribute: '@derive(http.Api)',
      bloodCode: `@derive(http.Api)
service Users {
    @http.get(path: "/users/{id}")
    fn get(id: i64) -> User
}`,
      generatedLabel: 'Loopback test (no open socket)',
      generatedOutput: `// provide { Users.Live, Users.Http.App, http.Call.Loopback }
GET /users/42 -> 200 OK
User { id: 42, name: "Ada" }`,
    },
    {
      id: 'cli',
      label: 'CLI',
      caption: '`@derive(cli.Args)` turns a struct into a flag parser with `--help` and typed errors.',
      attribute: '@derive(cli.Args)',
      bloodCode: `@derive(cli.Args)
struct SearchArgs {
    @cli.flag(short: 'i')
    ignore_case: bool
    query: str
    path: str
}`,
      generatedLabel: 'Parsed CLI invocation',
      generatedOutput: `$ bloodgrep -i pine notes.txt
SearchArgs {
  ignore_case: true,
  query: "pine",
  path: "notes.txt",
}`,
    },
  ],
};

const HERO_AIRLOCK_BLOCK: StateMachineBlock = {
  type: 'state-machine',
  title: 'Model checking built into tests',
  subtitle: 'The `verify` checker explores every reachable state of a finite model and prints the shortest counterexample when an invariant breaks.',
  modes: [
    {
      id: 'bug',
      label: 'BUG',
      verdictBadge: 'BOTH OPEN',
      verdictTone: 'error',
      verdictText: 'both checks ran before either door opened. both doors open in 4 steps.',
      code: `test "both doors must never be open together" {
    let lock = Airlock { interlock: false }
    let model = verify.spec<Airlock, State, Action>(lock)
    let report = model.try_explore(.{ name: "airlock" })
    assert report.verdict is verify.Proof.Proved { .. }
}`,
      steps: [
        {
          step: 1,
          action: 'Init',
          stateSummary: 'inner = Closed, outer = Closed',
          doors: [
            { name: 'inner', status: 'closed' },
            { name: 'outer', status: 'closed' },
          ],
          explanation: 'Both doors start sealed. Two independent controllers prepare to open.',
        },
        {
          step: 2,
          action: 'CheckOuterClear (Task A)',
          stateSummary: 'Task A observes outer == Closed',
          doors: [
            { name: 'inner', status: 'active' },
            { name: 'outer', status: 'closed' },
          ],
          explanation: 'Without an interlock, Task A reads that the outer door is closed and proceeds.',
        },
        {
          step: 3,
          action: 'CheckInnerClear (Task B)',
          stateSummary: 'Task B observes inner == Closed',
          doors: [
            { name: 'inner', status: 'active' },
            { name: 'outer', status: 'active' },
          ],
          explanation: 'Before Task A opens the inner door, Task B also sees both doors closed.',
        },
        {
          step: 4,
          action: 'OpenInner + OpenOuter',
          stateSummary: 'inner = Open, outer = Open (INVARIANT VIOLATED)',
          doors: [
            { name: 'inner', status: 'error' },
            { name: 'outer', status: 'error' },
          ],
          violation: 'BOTH OPEN',
          explanation: 'Both doors swing open together. `verify.spec` shrinks the trace to these exact 4 steps.',
        },
      ],
    },
    {
      id: 'fixed',
      label: 'FIXED',
      verdictBadge: 'PROVED',
      verdictTone: 'ok',
      verdictText: 'interlock serializes check + open. 0 violations across all reachable states.',
      code: `test "both doors must never be open together" {
    let lock = Airlock { interlock: true }
    let model = verify.spec<Airlock, State, Action>(lock)
    let report = model.try_explore(.{ name: "airlock" })
    assert report.verdict is verify.Proof.Proved { .. }
}`,
      steps: [
        {
          step: 1,
          action: 'Init',
          stateSummary: 'inner = Closed, outer = Closed, interlock = Free',
          doors: [
            { name: 'inner', status: 'closed' },
            { name: 'outer', status: 'closed' },
          ],
          explanation: 'Both doors start sealed and the hardware interlock is free.',
        },
        {
          step: 2,
          action: 'AcquireInterlock + OpenInner',
          stateSummary: 'inner = Open, outer = Locked',
          doors: [
            { name: 'inner', status: 'open' },
            { name: 'outer', status: 'locked' },
          ],
          explanation: 'Task A claims the interlock atomically and opens the inner door.',
        },
        {
          step: 3,
          action: 'TryOpenOuter (Task B)',
          stateSummary: 'Rejected while inner == Open',
          doors: [
            { name: 'inner', status: 'open' },
            { name: 'outer', status: 'locked' },
          ],
          explanation: 'Task B attempts to open the outer door, but the interlock refuses the transition.',
        },
        {
          step: 4,
          action: 'CloseInner + ReleaseInterlock',
          stateSummary: 'All reachable states satisfy !(inner.open && outer.open)',
          doors: [
            { name: 'inner', status: 'closed' },
            { name: 'outer', status: 'closed' },
          ],
          explanation: '`verify.spec` finishes exhaustive exploration and returns `Proof.Proved`.',
        },
      ],
    },
  ],
};

function Tour() {
  const [step, set] = useState(0);
  const [copied, copy] = useState(false);
  const book = useContext(BookContext);

  return (
    <section className="tour">
      <div className="tour-heading">
        <div>
          <div className="kicker">STEP-BY-STEP MENTAL MODEL</div>
          <h2>Trace your first program</h2>
        </div>
        <a href="#ch/welcome">
          Read Chapter 1.1 <ArrowRightIcon size={16} />
        </a>
      </div>
      <div className="demo">
        <div className="listing" data-theme="dark">
          <div className="listing-bar">
            <span>
              <i />
              welcome.blood
            </span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {book && (
                <button
                  type="button"
                  className="bb-copy-btn"
                  style={{ width: 'auto', height: 'auto', padding: '4px 8px' }}
                  onClick={() => book.runInTerminal('blood run welcome.blood')}
                >
                  $ Run
                </button>
              )}
              <button
                type="button"
                aria-label="Copy example"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(snippetMap['welcome.blood']);
                    copy(true);
                    setTimeout(() => copy(false), 1500);
                  } catch {
                    window.prompt('Copy this example', snippetMap['welcome.blood']);
                  }
                }}
              >
                {copied ? (
                  'Copied'
                ) : (
                  <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" fill="none" strokeWidth="1.7">
                    <rect x="8" y="8" width="12" height="13" rx="2" />
                    <path d="M15 5V3H4v12h1" />
                  </svg>
                )}
              </button>
            </div>
          </div>
          <div className="demo-lines">
            {lines.map((l, i) => (
              <div key={i} className={i === step ? 'lit' : ''}>
                <span>{i + 1}</span>
                <code>
                  <HighlightedLine line={l} />
                </code>
              </div>
            ))}
          </div>
        </div>
        <div className="explain">
          <div aria-live="polite">
            <div className="kicker">
              Step {step + 1} of {steps.length}
            </div>
            <h3>{steps[step][0]}</h3>
            <p>
              <RichText text={steps[step][1]} />
            </p>
          </div>
          <div className="demo-actions">
            <div>
              {steps.map(([title], i) => (
                <button
                  key={title}
                  type="button"
                  aria-label={title}
                  aria-pressed={i === step}
                  onClick={() => set(i)}
                />
              ))}
            </div>
            <button type="button" className="step" onClick={() => set((step + 1) % steps.length)}>
              {step === steps.length - 1 ? 'Restart' : 'Next step'} <ArrowRightIcon size={16} />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Cover() {
  const book = useContext(BookContext);
  const last = chapters.find((c) => c.id === readSaved('blood-last'));
  const [setupMode, setSetupMode] = useState<'terminal' | 'agent'>('terminal');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const setupCmd =
    setupMode === 'terminal'
      ? 'curl -fsSL https://blood-lang.org/install.sh | sh && blood new hello && cd hello && blood test'
      : 'Set up Blood from https://github.com/anomalyco/blood and read its skill.';

  const links = [
    ['01 · First-time programmer', 'Start from zero: trace values, fix compiler errors, and build a guessing game.', 'welcome'],
    ['02 · Coming from Rust, C++ or Go', 'Jump straight into origin-inferred ownership, typed effects, and zero-mock services.', 'modes'],
    ['03 · Batteries included (SQL & HTTP)', 'Build typed SQLite queries, loopback-tested HTTP APIs, and the bloodgrep CLI.', 'sql-databases'],
  ];

  const handleCopySetup = async () => {
    try {
      await navigator.clipboard.writeText(setupCmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1500);
    } catch {
      window.prompt('Copy setup command', setupCmd);
    }
  };

  return (
    <main className="cover bb-cover-v2">
      <section className="bb-hero-terminal">
        <div className="bb-hero-brand">
          <BloodDropIcon size={34} />
          <span>BLOOD</span>
          <span className="bb-hero-ver">BOOK · v{bookMeta.specVersion}</span>
        </div>

        <h1 className="bb-hero-headline">
          Learn a <mark className="bb-hl-badge">FAST</mark> systems language from first principles.{' '}
          <mark className="bb-hl-badge">MEMORY-SAFE</mark> with{' '}
          <mark className="bb-hl-badge">TYPED EFFECTS</mark> and{' '}
          <mark className="bb-hl-badge">BUILT-IN VERIFICATION</mark>.
        </h1>

        <p className="bb-hero-sub">
          No garbage collector. No lifetime annotations. Interactive terminal, live diagnostics, and
          real-world projects from your first <code>assert</code> to SQL, HTTP, FFI, and model checking.
        </p>

        <div className="bb-setup-box">
          <div className="bb-strip-tabs" role="tablist" aria-label="Quickstart mode">
            <button
              type="button"
              role="tab"
              aria-selected={setupMode === 'terminal'}
              className={`bb-strip-tab ${setupMode === 'terminal' ? 'is-active' : ''}`}
              onClick={() => setSetupMode('terminal')}
            >
              TERMINAL
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={setupMode === 'agent'}
              className={`bb-strip-tab ${setupMode === 'agent' ? 'is-active' : ''}`}
              onClick={() => setSetupMode('agent')}
            >
              AGENT
            </button>
          </div>
          <div className="bb-setup-cmd">
            <span className="bb-term-cmd-prompt">{setupMode === 'terminal' ? '$' : '>'}</span>
            <code>{setupCmd}</code>
            <button type="button" className="bb-copy-btn" onClick={handleCopySetup}>
              {copiedCmd ? 'copied' : 'copy'}
            </button>
          </div>
        </div>

        <div className="hero-links">
          <a className="primary" href={'#ch/' + (last?.id ?? 'welcome')}>
            {last ? 'Continue reading' : 'Start Chapter 1'} <ArrowRightIcon size={18} />
          </a>
          <button
            type="button"
            className="bb-hero-btn"
            onClick={() => (book ? book.runInTerminal('blood guide') : (location.hash = 'terminal'))}
          >
            $ Open terminal <kbd>Ctrl `</kbd>
          </button>
          <a className="secondary" href="#index">
            All {partGroups.length} chapters
          </a>
        </div>

        <div className="bb-kpi-grid" aria-label="Blood Book overview">
          <div className="bb-kpi-card">
            <div className="bb-kpi-label"><i className="is-crimson" aria-hidden="true" /> Curriculum</div>
            <div className="bb-kpi-value">{partGroups.length} <small>chapters</small></div>
            <div className="bb-kpi-sub">{chapters.length - exercises.length} core · {exercises.length} practice lessons</div>
          </div>
          <div className="bb-kpi-card">
            <div className="bb-kpi-label"><i className="is-ok" aria-hidden="true" /> Memory &amp; Effects</div>
            <div className="bb-kpi-value">0 <small>GC pauses</small></div>
            <div className="bb-kpi-sub">
              Origin-inferred views · <code className="bb-inline-code">provide</code> &amp;{' '}
              <code className="bb-inline-code">MemFs</code>
            </div>
          </div>
          <div className="bb-kpi-card">
            <div className="bb-kpi-label"><i className="is-info" aria-hidden="true" /> Your Progress</div>
            <div className="bb-kpi-value">
              {book ? book.state.done.length : 0}
              <small> / {chapters.length} solved</small>
            </div>
            <div className="bb-kpi-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(((book ? book.state.done.length : 0) / chapters.length) * 100)}%` }} />
            </div>
          </div>
        </div>
      </section>

      <Tour />

      <section className="bb-cover-showcase">
        <div className="tour-heading">
          <div>
            <div className="kicker">COMPILE-TIME METAPROGRAMMING</div>
            <h2>Generate JSON, SQL, HTTP &amp; CLI at compile time</h2>
          </div>
          <a href="#ch/metaprogramming-derive">
            Read the chapter <ArrowRightIcon size={16} />
          </a>
        </div>
        <DeriveExplorerWidget block={HERO_DERIVE_BLOCK} />
      </section>

      <section className="bb-cover-showcase">
        <div className="tour-heading">
          <div>
            <div className="kicker">BUILT-IN VERIFICATION</div>
            <h2>Catch concurrency bugs before production</h2>
          </div>
          <a href="#ch/model-checking-derives">
            Read Model Checking <ArrowRightIcon size={16} />
          </a>
        </div>
        <StateMachineWidget block={HERO_AIRLOCK_BLOCK} />
      </section>

      <section className="paths">
        <h2>Choose your starting point</h2>
        <p>
          {partGroups.length} chapters ({chapters.length - exercises.length} core lessons and {exercises.length} practice lessons).
          Press <kbd>Ctrl</kbd>+<kbd>`</kbd> anytime for the interactive terminal, or <kbd>?</kbd> for
          all shortcuts. Progress stays on this device.
        </p>
        <div>
          {links.map(([title, body, id]) => (
            <a key={id} href={'#ch/' + id}>
              <strong>
                {title} <ArrowRightIcon size={16} />
              </strong>
              {body}
            </a>
          ))}
        </div>
      </section>

      <footer>
        Blood is early pre-alpha. Examples follow the {bookMeta.specVersion} snapshot.{' '}
        <a href="#roadmap">About this edition</a> ·{' '}
        <a href={bookMeta.bookRepository} target="_blank" rel="noopener noreferrer">
          GitHub
        </a>
      </footer>
    </main>
  );
}
