---
title: Model Checking, Shrinking & `@derive`
subtitle: Proving state-machine invariants exhaustively with `pkg/verify`, shrinking random counterexamples, and generating zero-boilerplate codecs with `@derive`.
readTime: 16 MIN READ
---

## Three Tiers of Verification {#verification-tiers}

Example-based unit tests are fast and readable, but they share a fundamental blind spot: they only test the exact scenarios you remembered to write down. Off-by-one bugs hide at boundary integers, and protocol bugs hide in four-step interleavings that no human thinks to script by hand.

Blood treats verification as a three-tier ladder. You start with ordinary `test "..."` blocks for concrete examples, step up to `verify.property` when your input space is vast or infinite, and reach for `verify.Model<S, A>` when a state machine has invariants that must hold across **every reachable sequence of actions**.

| Tier | Entry Point | What It Checks | Failure Output |
|---|---|---|---|
| **Unit tests** | `test "name" { ... }` | Concrete examples and isolated effects (`provide { std.sys.MemFs }`) | Assertion diff with both operands |
| **Property tests** | `verify.property(seed:, trials:) { mut t => ... }` | Algebraic laws over structured random inputs drawn from `std.Tape` | Automatically shrunken minimal input + `--replay bt1_...` token |
| **Model checking** | `impl verify.Model<S, A> for M` | Exhaustive exploration of every reachable state from `init` | Shortest counterexample trace of named actions |

Property tests and state-space model checking live in Blood's standard `verify` package. Add it as a test-only dependency so your production binaries never link verification code:

```terminal title="terminal" status="Test-Only Dependency" tone="info"
$ blood pkg add verify --test
added verify to test_deps in package.blood
```

## Exhaustive State-Space Exploration {#airlock-model}

When you verify a state machine—an airlock interlock, a lock-free queue, a consensus protocol, or a billing lifecycle—you do not want to guess which interleavings might break it. Instead, you implement `verify.Model<State, Action>` to describe four things: the starting states (`init`), which actions are legal in a given state (`actions`), how an action transitions to the next state (`step`), and which safety invariants must hold in every state (`check`).

Blood's explorer starts at `init` and explores the reachable state graph, deduplicating visited states by value. That is why `Door`, `State`, and `Action` carry `@derive(Copy, Eq, Ord, Hash)`: the explorer hashes and compares states to know when it has already seen a configuration, guaranteeing termination on finite state spaces. Implementing `verify.Named<Action>` gives each action a readable label (`"inner"`, `"outer"`) so any counterexample trace reads like an incident timeline.

Below is Blood's canonical **Airlock interlock** model. Two doors (`inner` and `outer`) move through `Shut -> Cleared -> Open -> Shut`. With `interlock: true`, `model.try_explore(...)` visits every reachable pair of door states and formally proves that both doors are never open simultaneously.

```widget:code
{
  "type": "code",
  "filename": "src/airlock.blood",
  "statusLabel": "Model example",
  "statusTone": "ok",
  "code": "namespace airlock\n\n@derive(Copy, Eq, Ord, Hash)\nenum Door { Shut, Cleared, Open }\n\n@derive(Copy, Eq, Ord, Hash)\nstruct State { inner: Door, outer: Door }\n\n@derive(Copy, Eq, Ord, Hash)\nenum Action { Inner, Outer }\n\n@derive(Copy)\nstruct Airlock { interlock: bool }\n\npriv fn advance(door: Door, other: Door, interlock: bool) -> Option<Door> {\n    match door {\n        Door.Shut => if other == Door.Open { .None } else { .Some(Door.Cleared) },\n        Door.Cleared => {\n            if interlock && other == Door.Open { return .None }\n            .Some(Door.Open)\n        },\n        Door.Open => .Some(Door.Shut),\n    }\n}\n\npriv fn next(m: Airlock, s: State, a: Action) -> Option<State> {\n    if a == Action.Inner {\n        let .Some(d) = advance(s.inner, s.outer, m.interlock) else { return .None }\n        return .Some(State { inner: d, outer: s.outer })\n    }\n    let .Some(d) = advance(s.outer, s.inner, m.interlock) else { return .None }\n    .Some(State { inner: s.inner, outer: d })\n}\n\nimpl verify.Named<Action> for Airlock {\n    fn action_name(_m: Self, a: Action) -> str {\n        if a == Action.Inner { \"inner\" } else { \"outer\" }\n    }\n}\n\nimpl verify.Model<State, Action> for Airlock {\n    fn init(_m: Self, mut out: Vec<State>) {\n        out.push(State { inner: .Shut, outer: .Shut })\n    }\n    fn actions(m: Self, s: State, mut out: Vec<Action>) {\n        if next(m, s, .Inner) is .Some(_) { out.push(Action.Inner) }\n        if next(m, s, .Outer) is .Some(_) { out.push(Action.Outer) }\n    }\n    fn step(m: Self, s: State, a: Action) -> Option<State> { next(m, s, a) }\n    fn check(_m: Self, s: State, mut broken: Vec<verify.FailureId>) {\n        if s.inner == Door.Open && s.outer == Door.Open {\n            broken.push(verify.FailureId.invariant(\"airlock\", verify.FailureKind.Custom(\"both open\")))\n        }\n    }\n}\n\ntest \"both doors must never be open together\" {\n    let lock = Airlock { interlock: true }\n    let model = verify.spec<Airlock, State, Action>(lock)\n    let report = model.try_explore(.{ name: \"airlock\" })\n    assert report.verdict is verify.Proof.Proved { .. }\n}",
  "timelineTitle": "AIRLOCK STATE SPACE (INTERLOCK = TRUE)",
  "timeline": [
    { "label": "(Shut, Shut)", "edge": "Inner", "status": "muted" },
    { "label": "(Cleared, Shut)", "edge": "Outer", "status": "active", "altBranch": { "edge": "Inner", "label": "(Open, Shut) -> Outer blocked" } },
    { "label": "(Cleared, Cleared)", "edge": "Inner", "status": "active" },
    { "label": "(Open, Cleared)", "edge": "Outer blocked", "status": "ok" },
    { "label": "(Open, Open)", "edge": "UNREACHABLE", "status": "error", "caption": "If `interlock: false`, the explorer finds the 4-step trace `inner -> outer -> inner -> outer` to `(Open, Open)`." }
  ]
}
```

Notice the subtle bug that `interlock: true` prevents. Starting from `(Shut, Shut)`, both doors can be cleared in sequence (`inner`, then `outer`) to reach `(Cleared, Cleared)` while neither door is open yet. From `(Cleared, Cleared)`, opening `inner` moves to `(Open, Cleared)`. Without the second check in `advance`, firing `outer` next would open both doors at once. Exhaustive exploration discovers that 4-step interleaving automatically—even if you never thought to test clearing both doors before opening either one.

```widget:state-machine
{
  "type": "state-machine",
  "title": "Interactive Airlock Counterexample (BUG vs FIXED)",
  "subtitle": "Toggle between `BUG` (`interlock: false`) and `FIXED` (`interlock: true`) and scrub each transition.",
  "modes": [
    {
      "id": "bug",
      "label": "BUG",
      "verdictBadge": "BOTH OPEN",
      "verdictTone": "error",
      "verdictText": "both checks ran before either door opened. both doors open in 4 steps.",
      "code": "let lock = Airlock { interlock: false }\nlet model = verify.spec<Airlock, State, Action>(lock)\nlet report = model.try_explore(.{ name: \"airlock\" })\n// Verdict: verify.Proof.Violated (4-step trace)",
      "steps": [
        {
          "step": 1,
          "action": "Init",
          "stateSummary": "(Shut, Shut)",
          "doors": [
            { "name": "inner", "status": "closed" },
            { "name": "outer", "status": "closed" }
          ],
          "explanation": "Both doors begin sealed."
        },
        {
          "step": 2,
          "action": "Action.Inner (clear)",
          "stateSummary": "(Cleared, Shut)",
          "doors": [
            { "name": "inner", "status": "active" },
            { "name": "outer", "status": "closed" }
          ],
          "explanation": "Inner checks that outer is not open and moves to `Cleared`."
        },
        {
          "step": 3,
          "action": "Action.Outer (clear)",
          "stateSummary": "(Cleared, Cleared)",
          "doors": [
            { "name": "inner", "status": "active" },
            { "name": "outer", "status": "active" }
          ],
          "explanation": "Outer also checks before inner finishes opening, so both reach `Cleared`."
        },
        {
          "step": 4,
          "action": "Open Inner + Open Outer",
          "stateSummary": "(Open, Open) — invariant broken",
          "doors": [
            { "name": "inner", "status": "error" },
            { "name": "outer", "status": "error" }
          ],
          "violation": "BOTH OPEN",
          "explanation": "Without the re-check in `Cleared`, both doors open simultaneously."
        }
      ]
    },
    {
      "id": "fixed",
      "label": "FIXED",
      "verdictBadge": "PROVED",
      "verdictTone": "ok",
      "verdictText": "re-checking `other == Door.Open` in `Cleared` blocks the second door across all reachable states.",
      "code": "let lock = Airlock { interlock: true }\nlet model = verify.spec<Airlock, State, Action>(lock)\nlet report = model.try_explore(.{ name: \"airlock\" })\nassert report.verdict is verify.Proof.Proved { .. }",
      "steps": [
        {
          "step": 1,
          "action": "Init",
          "stateSummary": "(Shut, Shut)",
          "doors": [
            { "name": "inner", "status": "closed" },
            { "name": "outer", "status": "closed" }
          ],
          "explanation": "Both doors start sealed."
        },
        {
          "step": 2,
          "action": "Action.Inner -> Cleared -> Open",
          "stateSummary": "(Open, Cleared)",
          "doors": [
            { "name": "inner", "status": "open" },
            { "name": "outer", "status": "locked" }
          ],
          "explanation": "Inner opens first; `interlock: true` now locks out `outer`."
        },
        {
          "step": 3,
          "action": "Action.Outer (blocked)",
          "stateSummary": "advance returns .None",
          "doors": [
            { "name": "inner", "status": "open" },
            { "name": "outer", "status": "locked" }
          ],
          "explanation": "Attempting to open `outer` from `Cleared` sees `other == Door.Open` and refuses."
        },
        {
          "step": 4,
          "action": "Exhaustive proof complete",
          "stateSummary": "0 invariant violations",
          "doors": [
            { "name": "inner", "status": "closed" },
            { "name": "outer", "status": "closed" }
          ],
          "explanation": "Every reachable state satisfies `!(inner == Open && outer == Open)`."
        }
      ]
    }
  ]
}
```

### Reading `verify.Proof` Verdicts {#proof-verdicts}

Bind a model once with `let model = verify.spec<M, S, A>(lock)` and run drivers such as `explore`, `liveness`, `conform` (against a real system-under-test `Sut<S, A>`), or `linearizable`. Each driver has a `try_*` twin: `model.explore(...)` asserts `.Proved` directly and fails the test otherwise, while `model.try_explore(...)` returns a report whose `verdict: verify.Proof<Action>` you can inspect yourself or assert with `report.verdict.assert_proved()`.

| Verdict | Meaning | When You See It |
|---|---|---|
| `verify.Proof.Proved` | Complete proof | Every reachable state from `init` was explored and `check` reported zero violations. |
| `verify.Proof.Bounded` | Partial exhaustive search | Exploration hit a configured depth or state budget before finishing the graph, with no violations found so far. |
| `verify.Proof.Sampled` | Randomized exploration | Random trials or simulations passed without finding a violation (used by `verify.property`, `verify.compare`, and sampled campaigns). |
| `verify.Proof.Violated` | Counterexample found | An invariant failed; the verdict carries the failing trace and `verify.FailureId`. |
| `verify.Proof.Unknown` | Inconclusive | The driver could not classify the run (for example, an aborted or degenerate search). |

```deep-dive label="MUTATION CHECKING" title="Proving Your Spec Actually Catches Bugs"
A model check that passes because `check` has a typo is worse than no test at all. Blood's `verify` package includes mutation helpers—`verify.breaks(mutant, proof, .{}).assert_caught()` and `verify.assert_all_break(checks)`—so you can pair your `.Proved` test for `Airlock { interlock: true }` with a mutant check proving that `Airlock { interlock: false }` produces `.Violated`.
```

## Property Tests & Automatic Shrinking {#property-shrinking}

Model checking shines when the state space is finite and discrete. When your function accepts arbitrary 64-bit integers, strings, or byte streams, exhaustive enumeration is impossible. That is where **property-based testing** takes over.

In Blood, `verify.property(seed: 494, trials: 200) { mut t => ... }` hands your closure a `std.Tape`. Every random value you draw from the tape—via `t.draw<T>()`, `t.pick(n)`, `t.uint_span(lo, hi)`, or `t.vec(max, elem)`—is backed by a flat sequence of choices. Because the entire test input is just a tape, Blood does not need custom per-type shrinker boilerplate: when a property returns `false` or trips an `assert`, the runtime systematically shortens and zeros regions of the tape until it finds the **smallest** failing input, then prints a deterministic `bt1_...` replay token.

Here is a round-trip property for ZigZag integer encoding (mapping signed `i64` values to unsigned `u64` values so small negative numbers encode in few bits):

```blood title="src/zigzag_tests.blood" status="Property example" tone="ok"
namespace zigzag

@overflow(wrap)
priv fn zigzag_encode(bits: u64) -> u64 {
    let v = bits.to_i64()
    ((v << 1) ^ (v >> 63)).to_u64()
}

@overflow(wrap)
priv fn zigzag_decode(encoded: u64) -> u64 {
    (encoded >> 1) ^ (0u64 - (encoded & 1))
}

test "zigzag" {
    verify.property(seed: 494, trials: 200) { mut t =>
        let bits = t.draw<u64>()
        zigzag_decode(zigzag_encode(bits)) == bits
    }
}
```

You can also write taped tests directly at the test root using `(seed: u64, mut t: std.Tape)`—Blood runs seeds `0..8` by default in `blood test`, shrinks any failing `assert`, and prints a replay token that works straight from the command line.

### Fuzzing, Replaying, and Tracing from the CLI {#fuzz-replay-trace}

Blood's test runner supports two execution engines: `--engine native` (compiled LLVM machine code for maximum throughput) and `--engine vm` (Blood's deterministic bytecode VM). Features that inspect or record execution—`--fuzz`, taped `--replay`, and `--trace`—run on the VM so every counterexample is 100% reproducible across machines.

```terminal title="terminal" status="VM Fuzz, Replay & Trace" tone="info"
$ blood test --fuzz 10s -k zigzag
fail zigzag.round_trip (shrunk in 14 probes)
  replay: blood test --replay bt1_494_0201ff

$ blood test --replay bt1_494_0201ff
fail zigzag.round_trip (exact taped counterexample reproduced)

$ blood test --trace bt1_494_0201ff
verdict: assertion_failed | frames: 3 | last 256 VM events printed
```

Keep `--replay` tokens in your commit messages or pass them to `verify.property(..., replay: "bt1_...")` / `regress:` so a bug found by a 10-second fuzz run becomes a permanent, millisecond regression test.

## Metaprogramming with `@derive` {#derives-ecosystem}

In many systems languages, boilerplate creeps in around every data type: equality, hashing, JSON serialization, and CLI flag parsing. Blood eliminates that boilerplate with compile-time `@derive(...)` attributes that are built directly into the compiler and standard packages—with no opaque macro token streams to debug.

| `@derive` Target | What It Generates | Key Field Attributes |
|---|---|---|
| `Copy` | Implicit bitwise copy semantics (only valid when every field is `Copy`) | None |
| `Eq`, `Ord`, `Hash` | Structural equality, total ordering, and hashing (required for `Map`, `Set`, and `verify.Model`) | None |
| `std.Json` | Zero-reflection `std.json.encode` and `std.json.decode` codecs | `@std.Json(omit_empty)` |
| `cli.Command` | Flag parser, default handling, and formatted `--help` / usage errors | `@cli.Command(short: "n")` |

### Zero-Boilerplate CLIs with `cli.Command` {#derive-cli}

Annotate a struct with `@derive(Copy, cli.Command)` and give fields default values. Blood synthesizes a strongly typed parser (`cli.parse<Orbit>` for tests and `cli.try_parse_env_as<Orbit>` for real binaries) along with automatic short flags, long flags, and structured `cli.Usage` errors.

```blood title="src/orbit.blood"
namespace orbit

@derive(Copy, cli.Command)
pub struct Orbit {
    @cli.Command(short: "n")
    pub moons: u64 = 1,
    @cli.Command(short: "r")
    pub rings: bool = false,
}

priv fn describe(o: Orbit) -> str {
    let noun = if o.moons == 1 { "moon" } else { "moons" }
    let state = if o.rings { "on" } else { "off" }
    "${o.moons} $noun, rings $state"
}

priv fn run() needs { std.sys.Stdio, std.sys.Env } fails { std.sys.IoError, cli.Usage } {
    let o = cli.try_parse_env_as<Orbit>("orbit", "0.1.0")?
    std.sys.Stdio.write_out("${describe(o)}\n")?
}

pub fn main() -> u8 {
    provide { std.sys.SystemStdio, std.sys.SystemEnv } {
        try {
            run()?
            0
        } catch {
            std.sys.IoError { .. } => 1,
            usage => cli.report(usage),
        }
    }
}

test "one moon by default" {
    assert describe(cli.parse<Orbit>([])?) == "1 moon, rings off"
}

test "moons and rings" {
    assert describe(cli.parse<Orbit>(["-n", "3", "--rings"])?) == "3 moons, rings on"
}
```

### Structured JSON with `std.Json` {#derive-json}

Deriving `std.Json` generates direct encoding and decoding without runtime reflection. Mark optional or empty fields with `@std.Json(omit_empty)` to keep wire payloads compact, and handle malformed input through Blood's typed failure channel `fails { std.json.Bad }`.

```blood title="src/telemetry.blood"
namespace telemetry

@derive(Eq, std.Json)
pub struct Reading {
    pub sensor: str,
    pub celsius: i64,
    @std.Json(omit_empty)
    pub note: str = "",
}

test "json round-trip omits empty note" {
    let r = Reading { sensor: "bay-1", celsius: 21 }
    let raw = std.json.encode(r)
    assert !raw.contains("note")
    assert std.json.decode<Reading>(raw)? == r
}
```

### Common Mistake: Deriving `Copy` on Owned Buffers {#derive-copy-trap}

Because `@derive(Copy)` authorizes silent bitwise copies, the compiler strictly checks every field. If you attach `Copy` to a struct that owns a heap-backed buffer like `str` or `Vec<T>`, Blood refuses it immediately with `invalid_copy`—otherwise two copies would own the same heap pointer and double-free on exit.

```widget:code
{
  "type": "code",
  "filename": "src/profile.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace profile\n\n@derive(Copy, std.Json)\npub struct Profile {\n    pub id: u64,\n    pub handle: str,\n}",
  "diagnostic": {
    "afterLine": 6,
    "code": "invalid_copy",
    "title": "`@derive(Copy)` type declares a field that can never copy",
    "lines": [
      "field `handle: str` owns a buffer and is not `std.Copy`",
      "hint: drop `Copy` from `@derive(...)` and call `.clone()` when you need an explicit copy"
    ]
  }
}
```

Also note a frequent habit from Rust: do **not** write `@derive(Clone)`. Blood refuses `Clone` in `@derive` with `derive_attr` because `.clone()` is derived automatically for any struct or enum whose fields are cloneable.

### Inspecting Generated Code {#inspect-expanded}

Derived code should never be a mystery. Whenever you want to see the exact parser, codec, or trait implementation Blood synthesized for a type, run `blood show --expanded SYM`:

```terminal title="terminal" status="Inspect Expanded Derives" tone="info"
$ blood show --expanded orbit.Orbit
// Generated by @derive(Copy, cli.Command) for orbit.Orbit:
impl std.Copy for orbit.Orbit {}
impl cli.Command for orbit.Orbit {
    fn spec() -> cli.Spec { ... }
    fn parse_args(args: [str]) -> orbit.Orbit fails { cli.Usage } { ... }
}
```

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Verification & Derives: Blood vs. Other Ecosystems",
  "tabs": [
    {
      "id": "model",
      "label": "Model Checking",
      "summary": "Blood runs state-space model checking directly inside `blood test` using the same language as your production code—no separate specification syntax.",
      "otherLangLabel": "TLA+ (Separate Spec Language)",
      "otherCode": "---- MODULE Airlock ----\nVARIABLES inner, outer\nTypeOK == /\\ inner \\in {\"Shut\", \"Cleared\", \"Open\"}\n          /\\ outer \\in {\"Shut\", \"Cleared\", \"Open\"}\nSafety == ~(inner = \"Open\" /\\ outer = \"Open\")\n====",
      "bloodCode": "impl verify.Model<State, Action> for Airlock {\n    fn init(_m: Self, mut out: Vec<State>) {\n        out.push(State { inner: .Shut, outer: .Shut })\n    }\n    fn check(_m: Self, s: State, mut broken: Vec<verify.FailureId>) {\n        if s.inner == Door.Open && s.outer == Door.Open {\n            broken.push(verify.FailureId.invariant(\"airlock\", verify.FailureKind.Custom(\"both open\")))\n        }\n    }\n}"
    },
    {
      "id": "shrink",
      "label": "Property Shrinking",
      "summary": "Blood shrinks the underlying `std.Tape` automatically and emits a CLI `--replay bt1_...` token without hand-writing shrink strategies.",
      "otherLangLabel": "Rust (proptest crate)",
      "otherCode": "proptest! {\n    #[test]\n    fn zigzag_roundtrip(bits in any::<u64>()) {\n        let v = bits as i64;\n        prop_assert_eq!(zigzag_decode(zigzag_encode(v)), v);\n    }\n}",
      "bloodCode": "test \"zigzag\" {\n    verify.property(seed: 494, trials: 200) { mut t =>\n        let bits = t.draw<u64>()\n        zigzag_decode(zigzag_encode(bits)) == bits\n    }\n}"
    },
    {
      "id": "cli",
      "label": "CLI & JSON Derives",
      "summary": "Blood unifies `cli.Command` and `std.Json` under first-class `@derive` attributes that you can inspect anytime with `blood show --expanded`.",
      "otherLangLabel": "Rust (clap + serde)",
      "otherCode": "#[derive(Copy, Clone, Parser)]\nstruct Orbit {\n    #[arg(short = 'n', default_value_t = 1)]\n    moons: u64,\n    #[arg(short = 'r', default_value_t = false)]\n    rings: bool,\n}",
      "bloodCode": "@derive(Copy, cli.Command)\npub struct Orbit {\n    @cli.Command(short: \"n\")\n    pub moons: u64 = 1,\n    @cli.Command(short: \"r\")\n    pub rings: bool = false,\n}"
    }
  ]
}
```

## Check Your Understanding {#checkpoint-5-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Verification & Derives Checkpoint",
  "subtitle": "Test your mental model of proof verdicts, derive legality, and CLI parsing.",
  "questions": [
    {
      "id": "q5-2-1",
      "kind": "concept",
      "prompt": "What does `report.verdict is verify.Proof.Proved { .. }` guarantee after `model.try_explore(...)`?",
      "options": [
        { "id": "a", "label": "200 random action sequences passed without triggering an assertion." },
        { "id": "b", "label": "Every reachable state from `init` was explored and `check` reported zero broken invariants." },
        { "id": "c", "label": "Exploration hit the state budget cleanly without finding a bug." }
      ],
      "correctId": "b",
      "explanation": "`.Proved` guarantees exhaustive state-space exploration completed with zero violations. Random sampling yields `.Sampled`, and hitting a depth or state limit yields `.Bounded`."
    },
    {
      "id": "q5-2-2",
      "kind": "compile",
      "prompt": "Will this struct definition pass `blood check`?",
      "code": "@derive(Copy, std.Json)\npub struct Profile {\n    pub id: u64,\n    pub handle: str,\n}",
      "options": [
        { "id": "a", "label": "Yes — `str` is copied inline when it is short." },
        { "id": "b", "label": "No — fails with `invalid_copy` because `str` is not `std.Copy`." },
        { "id": "c", "label": "No — `std.Json` cannot be combined with `Copy`." }
      ],
      "correctId": "b",
      "explanation": "Even though `str` uses a 23-byte inline optimization for small strings, it owns a heap buffer for longer strings and is never `std.Copy`. Drop `Copy` from `@derive(...)` and use `.clone()` when an explicit copy is needed."
    },
    {
      "id": "q5-2-3",
      "kind": "trace",
      "prompt": "Using the `Orbit` struct (`moons: u64 = 1`, `rings: bool = false`) and `describe(o)`, what does `describe(cli.parse<Orbit>([\"-r\"])?)` return?",
      "options": [
        { "id": "a", "label": "\"1 moon, rings on\"" },
        { "id": "b", "label": "\"0 moons, rings on\"" },
        { "id": "c", "label": "It fails with `cli.Usage` because `-n` was omitted." }
      ],
      "correctId": "a",
      "explanation": "Fields with default initializers (`moons: u64 = 1`) are optional on the command line. Passing `-r` sets `rings` to `true` while `moons` keeps its default of `1`."
    }
  ]
}
```

```challenge
{
  "id": "ch-5-2",
  "filename": "src/airlock_test.blood",
  "prompt": "Enable the safety interlock (`interlock: true`) and assert that `report.verdict` is `verify.Proof.Proved { .. }`.",
  "starterCode": "let lock = Airlock { interlock: false }\nlet model = verify.spec<Airlock, State, Action>(lock)\nlet report = model.try_explore(.{ name: \"airlock\" })\nassert report.verdict is verify.Proof.Violated { .. }",
  "solutionCode": "let lock = Airlock { interlock: true }\nlet model = verify.spec<Airlock, State, Action>(lock)\nlet report = model.try_explore(.{ name: \"airlock\" })\nassert report.verdict is verify.Proof.Proved { .. }",
  "note": "Model checking formally verifies that *every* reachable interleaving of Inner and Outer actions satisfies the safety invariant.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "interlock\\s*:\\s*true",
      "message": "Set `interlock: true` so the airlock blocks opening both doors."
    },
    {
      "kind": "must_match",
      "pattern": "Proof\\.Proved",
      "message": "Assert `report.verdict is verify.Proof.Proved { .. }`."
    }
  ]
}
```
