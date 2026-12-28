---
title: Services, Layers & `provide`
subtitle: How typed `needs` clauses and swappable `provide` layers enforce capability security, eliminate mocking frameworks, and enable deterministic fault injection.
readTime: 16 MIN READ
---

## The "Aha!" Moment: Explicit Capabilities & Static Purity {#services-mental-model}

In most mainstream languages, every function has **ambient authority**. A harmless-looking helper like `format_invoice(id: u64) -> str` might quietly read an environment variable, query the system clock, open a file on disk, or open a network socket. Nothing in its signature stops it—and nothing warns you until a unit test flakes in CI because midnight rolled over or a temp file was left behind.

Blood flips this default on its head. Whenever a function touches the outside world—reading a file, checking the clock, inspecting environment variables, or printing to standard output—it must declare those capabilities in a `needs { ... }` clause after its return type. A function without `needs` is **statically pure**: the compiler guarantees it cannot touch the filesystem, the clock, environment variables, or the network.

This is **explicit capability security** built straight into the type system. A third-party JSON parser with no `needs` clause cannot exfiltrate your SSH keys, because the compiler refuses to let it call `std.sys.Fs` or any network service. And if a function *does* declare `needs { std.sys.Fs, std.sys.Clock }`, it is asking for an abstract capability, not a hardcoded operating system call. At the edge of your program (`main` or a `test`), you satisfy those `needs` with a `provide { ... } { ... }` block.

```deep-dive label="CONCEPT DEEP DIVE" title="Capabilities Without Mocking Frameworks"
Traditional testing fights ambient authority with workarounds: monkey-patching globals in Python or JavaScript, or threading interface/trait-object parameters through every call stack in Go or Rust. Blood's `needs` + `provide` mechanism gives you the safety of explicit dependency injection without polluting function parameter lists—and because services are resolved statically by the compiler, you get zero reflection overhead and compile-time proof that every required capability is wired.
```

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Swapping Side Effects in Tests",
  "tabs": [
    {
      "id": "py-js",
      "label": "vs Python / JS",
      "summary": "Dynamic languages rely on monkey-patching modules or global clocks, which breaks when internals refactor and never proves purity at compile time.",
      "otherLangLabel": "Python (monkey-patching)",
      "otherCode": "def save_note(path, body):\n    ts = time.time()\n    atomic_write(path, body)\n    return ts\n\ndef test_save_note(monkeypatch, tmp_path):\n    monkeypatch.setattr(time, \"time\", lambda: 0)\n    assert save_note(tmp_path / \"a.txt\", b\"hi\") == 0",
      "bloodCode": "fn save_note(path: str, body: [u8]) -> u64\n    needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError } {\n    let ts = std.sys.Clock.now()\n    std.sys.Fs.write_atomic(path, body)?\n    ts\n}\n\ntest \"save a note\" {\n    provide { std.sys.MemFs, std.sys.Clock.Fixed } {\n        assert save_note(\"/a.txt\", b\"hi\")? == 0\n    }\n}"
    },
    {
      "id": "go-rust",
      "label": "vs Go / Rust",
      "summary": "Go and Rust avoid globals by passing interfaces or generic trait bounds down every function in the call chain, adding boilerplate to every intermediate signature.",
      "otherLangLabel": "Rust (manual trait plumbing)",
      "otherCode": "fn save_note<F: Fs, C: Clock>(\n    fs: &mut F,\n    clock: &C,\n    path: &str,\n    body: &[u8],\n) -> Result<u64, IoError> {\n    let ts = clock.now();\n    fs.write_atomic(path, body)?;\n    Ok(ts)\n}",
      "bloodCode": "fn save_note(path: str, body: [u8]) -> u64\n    needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError } {\n    let ts = std.sys.Clock.now()\n    std.sys.Fs.write_atomic(path, body)?\n    ts\n}"
    }
  ]
}
```

## Interactive Effect Stack: Same Function, Three Worlds {#interactive-provide}

Consider this five-line production function. It records the current timestamp, writes the note atomically to disk, and returns the timestamp. Notice that `save_note` never mentions `Host`, `MemFs`, or `SimDisk`—it only asks for the `std.sys.Fs` and `std.sys.Clock` services.

```blood title="src/notes.blood"
namespace notes

pub fn save_note(path: str, body: [u8]) -> u64
    needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError } {
    let ts = std.sys.Clock.now()
    std.sys.Fs.write_atomic(path, body)?
    ts
}
```

Now switch between the three modes below. The exact same `save_note` function runs against the real operating system in `main`, an in-memory filesystem in a microsecond unit test, and a fault-injecting simulated disk in a crash-recovery test—with **zero code changes** to `save_note`.

```widget:effect-stack
{
  "type": "effect-stack",
  "title": "Effect Layer Switcher · `save_note`",
  "subtitle": "Toggle how `provide` wires `std.sys.Fs` and `std.sys.Clock` without changing a single line of `save_note`.",
  "fnSignature": "fn save_note(path: str, body: [u8]) -> u64 needs { std.sys.Fs, std.sys.Clock } fails { std.sys.IoError }",
  "modes": [
    {
      "id": "prod",
      "label": "Production (Host)",
      "provideCode": "pub fn main() fails { std.sys.IoError } {\n    provide { std.sys.Host } {\n        let _ = save_note(\"a.txt\", b\"hi\")?\n    }\n}",
      "layers": [
        { "service": "std.sys.Fs", "provider": "Host (OS Filesystem)", "behavior": "Atomic temp-file + rename on real disk", "tone": "live" },
        { "service": "std.sys.Clock", "provider": "Host (System Clock)", "behavior": "Returns live OS wall-clock timestamp", "tone": "live" }
      ],
      "outcome": "Writes `a.txt` atomically on your real machine and returns the current Unix timestamp."
    },
    {
      "id": "memfs",
      "label": "Fast Unit Test (MemFs)",
      "provideCode": "test \"save a note\" {\n    provide { std.sys.MemFs, std.sys.Clock.Fixed } {\n        assert save_note(\"/a.txt\", b\"hi\")? == 0\n    }\n}",
      "layers": [
        { "service": "std.sys.Fs", "provider": "std.sys.MemFs", "behavior": "Pure in-memory filesystem, zero disk I/O", "tone": "test" },
        { "service": "std.sys.Clock", "provider": "std.sys.Clock.Fixed", "behavior": "Deterministic timestamp: always returns 0", "tone": "test" }
      ],
      "outcome": "Uses in-memory storage and a fixed clock."
    },
    {
      "id": "simdisk",
      "label": "Crash Test (SimDisk)",
      "provideCode": "test \"failed save keeps original\" {\n    provide { std.sim.SimDisk, std.sys.SimFs, std.sys.Clock.Fixed } {\n        std.sys.Fs.write(\"/note\", b\"first\")?\n        std.sim.Disk.faults(.{ eio_at: 2, space: 0 })\n        let saved = try save_note(\"/note\", b\"second\")\n        assert saved is .Err\n        assert std.sys.Fs.read_text(\"/note\")? == \"first\"\n    }\n}",
      "layers": [
        { "service": "std.sys.Fs", "provider": "std.sys.SimFs -> SimDisk", "behavior": "Injects EIO fault on the 2nd disk write", "tone": "fault" },
        { "service": "std.sys.Clock", "provider": "std.sys.Clock.Fixed", "behavior": "Deterministic timestamp: 0", "tone": "test" }
      ],
      "outcome": "Proves crash-safety: even when the disk fails mid-write, `/note` still holds `\"first\"` intact."
    }
  ]
}
```

## How `provide` Wires, Stacks, and Tears Down Layers {#layer-wiring}

A `service` in Blood is an open interface—usable for pure domain abstractions as well as OS capabilities. A library asks for a service with `needs { S }`, and any package can implement a `layer` for `S`. When you write a `provide { ... } { ... }` block, the compiler handles four wiring rules automatically.

### Dependency Sorting & LIFO Teardown {#dependency-sorting}

One `provide` block automatically topologically sorts its layer dependencies. In the crash test above, `std.sys.SimFs` depends on `std.sim.SimDisk`. Whether you write `provide { std.sim.SimDisk, std.sys.SimFs }` or `provide { std.sys.SimFs, std.sim.SimDisk }`, Blood initializes `SimDisk` first and wires `SimFs` on top of it.

When the `provide` block exits—whether by normal fallthrough, `return`, or `?` failure—stateful layers are dropped in **LIFO (last-in, first-out)** order. Layers may bind local `let` setup steps, declare `fails`, and register `defer` or `errdefer` cleanup calls. Layers capture state only by `view` or `move`; capturing a `mut` borrow is rejected with `layer_captures_borrow`.

### Stacking Wrapping Layers Left-to-Right {#wrapping-layers}

Sometimes you want middleware: a layer that implements service `S` while also delegating to an underlying `S` (declared as `layer S.Wrap: S needs { S }`). Inside a `provide` block, wrapping layers stack **left-to-right above the base layer**, regardless of where the base layer appears in the list.

In `provide { Store.Live, Store.Auth, Store.Log }`, `Store.Live` is the base, `Store.Auth` wraps `Store.Live`, and `Store.Log` wraps `Store.Auth`—putting `Store.Log` closest to the body. Every call from the body enters `Store.Log` first, passes through `Store.Auth`, and finally reaches `Store.Live`.

```widget:code
{
  "type": "code",
  "filename": "src/middleware.blood",
  "statusLabel": "Wrapping Layer Order",
  "statusTone": "info",
  "code": "pub fn run_request() needs { Store.LiveDeps } fails { StoreError } {\n    // Base is Store.Live; wrapping layers stack left-to-right above it\n    provide { Store.Live, Store.Auth, Store.Log } {\n        let _ = Store.get(\"session:42\")?\n    }\n}",
  "timelineTitle": "CALL DISPATCH THROUGH WRAPPING LAYERS",
  "timeline": [
    {
      "label": "Body calls Store.get(\"session:42\")",
      "edge": "enter",
      "status": "active",
      "caption": "Closest layer intercepts first"
    },
    {
      "label": "Store.Log (outermost wrapper)",
      "edge": "delegates",
      "status": "ok",
      "caption": "Logs request, forwards to next Store"
    },
    {
      "label": "Store.Auth (middle wrapper)",
      "edge": "delegates",
      "status": "ok",
      "caption": "Checks token, forwards to base"
    },
    {
      "label": "Store.Live (base layer)",
      "edge": "returns",
      "status": "ok",
      "caption": "Executes real read; unwinds LIFO on exit"
    }
  ]
}
```

### Bundles, Disambiguation, and Roots-Only `Host` {#bundles-and-host}

When several functions share the same set of capabilities, group them with a **bundle**: `bundle AppCaps = { std.sys.Fs, std.sys.Clock }`. Functions can then declare `needs { AppCaps }` instead of repeating every service. Note that `needs { ... }` only accepts services or bundles—naming a layer, value, or plain function raises `effect_kind_mismatch`.

Single-service layers are written bare inside `provide { L }`. If a layer could satisfy more than one service, write `S = L` to disambiguate. Finally, `provide { std.sys.Host }` is a lazy bundle of OS capabilities (`Fs`, `Clock`, `Env`, `Stdio`, `Process`, and friends) that is strictly **roots-only**: only `main` and `test` blocks may provide `std.sys.Host`, and `main` leaves any services it provides itself out of its own `needs` signature.

## Reading Wiring Diagnostics: `service_wiring` & `missing_provider` {#wiring-diagnostics}

Because capability wiring is checked statically, the compiler catches privilege escalation and incomplete test setups before a single line of code runs. Recognizing the two most common wiring diagnostics lets you fix them in seconds.

### Forging Host Authority (`service_wiring`) {#diag-service-wiring}

Suppose a library helper tries to hide its filesystem dependency by calling `provide { std.sys.Host }` internally instead of declaring `needs { std.sys.Fs }`. Blood refuses to compile it with `service_wiring`:

```widget:code
{
  "type": "code",
  "filename": "src/config.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "pub fn load_theme() -> str fails { std.sys.IoError, std.Malformed } {\n    // Trying to smuggle Host authority inside a helper function\n    provide { std.sys.Host } {\n        std.sys.Fs.read_text(\"theme.toml\")?\n    }\n}",
  "diagnostic": {
    "afterLine": 3,
    "code": "service_wiring",
    "title": "cannot provide `std.sys.Host` outside a program root",
    "lines": [
      "error[service_wiring]: `provide { std.sys.Host }` is only allowed in `main` or `test` roots",
      "  --> src/config.blood:3:15",
      "  help: declare `needs { std.sys.Fs }` on `load_theme` and let the caller provide a layer"
    ]
  }
}
```

The fix is one clause: remove `provide { std.sys.Host }` and add `needs { std.sys.Fs }` to `load_theme`. Now every caller knows `load_theme` reads files, and tests can run it against `std.sys.MemFs` without touching disk.

### Forgetting a Layer Dependency (`missing_provider`) {#diag-missing-provider}

When you wire a layer that itself has `needs { ... }`, every dependency must be satisfied either in the same `provide` block or by an enclosing `needs` / `provide`. If you wire `std.sys.SimFs` without `std.sim.SimDisk`, the compiler emits `missing_provider`:

```widget:code
{
  "type": "code",
  "filename": "src/notes_tests.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "test \"crash safety\" {\n    // SimFs needs std.sim.Disk, which nothing in scope provides\n    provide { std.sys.SimFs, std.sys.Clock.Fixed } {\n        let _ = save_note(\"/note\", b\"v2\")?\n    }\n}",
  "diagnostic": {
    "afterLine": 3,
    "code": "missing_provider",
    "title": "layer `std.sys.SimFs` needs `std.sim.Disk`, which has no provider",
    "lines": [
      "error[missing_provider]: `std.sys.SimFs` requires service `std.sim.Disk`",
      "  --> src/notes_tests.blood:3:15",
      "  help: add `std.sim.SimDisk` to this `provide { ... }` block, or declare it in `needs` one level up"
    ]
  }
}
```

Adding `std.sim.SimDisk` to the same `provide { std.sim.SimDisk, std.sys.SimFs, std.sys.Clock.Fixed }` resolves the error immediately—and `provide` automatically orders `SimDisk` before `SimFs`.

## Built-In Test Layers & Fault Injection {#builtin-test-layers}

Blood's standard library ships with purpose-built test layers so you rarely need to write your own fakes. They fall into three families: **stateless** layers (constant behavior), **fresh-state-per-`provide`** layers (isolated mutable state steered through a companion `*Control` service), and **simulated fault-injection** layers.

| Layer | Satisfies | State Model | When to Use |
|---|---|---|---|
| `std.sys.MemFs` | `std.sys.Fs` | Fresh in-memory tree per `provide` | Fast, isolated unit tests with zero temp directories or OS disk I/O |
| `std.sys.Clock.Fixed` | `std.sys.Clock` | Stateless (always returns `0`) | Deterministic timestamps when time does not need to advance |
| `std.sys.Clock.Test` | `std.sys.Clock` | Fresh state steered via `Clock.TestControl` | Testing timeouts, expirations, and advancing wall-clock time |
| `std.sys.Env.Test` | `std.sys.Env` | Fresh state steered via `Env.TestControl` | Testing CLI flags and environment variables without mutating process env |
| `std.sys.Stdio.Capture` | `std.sys.Stdio` | Fresh buffer steered via `Stdio.CaptureControl` | Asserting exact stdout/stderr output or feeding scripted stdin bytes |
| `std.sim.SimDisk` + `std.sys.SimFs` | `std.sim.Disk`, `std.sys.Fs` | Simulated block device with fault hooks | Crash-recovery and `EIO` / out-of-space fault injection (`std.sim.Disk.faults(...)`) |
| `std.sys.Stdio.Null` / `Fs.Empty` | `std.sys.Stdio`, `std.sys.Fs` | Stateless no-op / empty | Silencing output or verifying behavior on an empty read-only filesystem |

Testing an `EIO` disk failure mid-write with `SimDisk` and `SimFs` takes seven lines of standard Blood: write an initial file, arm `std.sim.Disk.faults(.{ eio_at: 2, space: 0 })`, assert that `try save_note(...)` returns `.Err`, and verify the original file is untouched. No mocks, no FUSE drivers, and no flaky integration VMs.

## Check Your Understanding {#checkpoint-4-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Services & Provide Checkpoint",
  "subtitle": "Verify capability boundaries, wrapping-layer order, and wiring diagnostics.",
  "questions": [
    {
      "id": "q4-2-1",
      "kind": "concept",
      "prompt": "Can a helper function in a library call `provide { std.sys.Host } { ... }` to read files without declaring `needs { std.sys.Fs }`?",
      "options": [
        { "id": "a", "label": "Yes — any function can provide `std.sys.Host`." },
        { "id": "b", "label": "No — `std.sys.Host` is roots-only (`main` and `test`); helpers get `service_wiring`." },
        { "id": "c", "label": "Yes, as long as the function also declares `fails { std.sys.IoError }`." }
      ],
      "correctId": "b",
      "explanation": "Capability security is enforced statically: `provide { std.sys.Host }` is allowed only at program roots (`main` and `test`). Library helpers must declare `needs { std.sys.Fs }` so callers stay in control."
    },
    {
      "id": "q4-2-2",
      "kind": "trace",
      "prompt": "Both `Store.Auth` and `Store.Log` are wrapping layers (`layer ...: Store needs { Store }`). In what order do layers intercept `Store.get(\"k\")` inside this block?",
      "code": "provide { Store.Live, Store.Auth, Store.Log } {\n    let _ = Store.get(\"k\")?\n}",
      "options": [
        { "id": "a", "label": "`Store.Live` -> `Store.Auth` -> `Store.Log`" },
        { "id": "b", "label": "`Store.Auth` -> `Store.Log` -> `Store.Live`" },
        { "id": "c", "label": "`Store.Log` -> `Store.Auth` -> `Store.Live`" }
      ],
      "correctId": "c",
      "explanation": "Wrapping layers stack left-to-right above the base layer, putting the rightmost wrapper (`Store.Log`) closest to the body. Calls therefore enter `Store.Log`, delegate to `Store.Auth`, and finish at `Store.Live`."
    },
    {
      "id": "q4-2-3",
      "kind": "compile",
      "prompt": "What happens when you compile this test block?",
      "code": "test \"sim write\" {\n    provide { std.sys.SimFs, std.sys.Clock.Fixed } {\n        let _ = save_note(\"/a.txt\", b\"hi\")?\n    }\n}",
      "options": [
        { "id": "a", "label": "It compiles and automatically attaches a default in-memory `SimDisk`." },
        { "id": "b", "label": "It fails to compile with `missing_provider` because `SimFs` needs `std.sim.Disk`." },
        { "id": "c", "label": "It compiles, but traps at runtime when `save_note` writes to disk." }
      ],
      "correctId": "b",
      "explanation": "`SimFs` requires `std.sim.Disk`. Because nothing in scope provides it, the compiler rejects the block with `missing_provider`. Adding `std.sim.SimDisk` to the same `provide { ... }` block fixes it."
    }
  ]
}
```

```challenge
{
  "id": "ch-4-2",
  "filename": "src/notes_tests.blood",
  "prompt": "Wrap the test assertion in `provide { std.sys.MemFs, std.sys.Clock.Fixed } { ... }` so `save_note` runs purely in memory.",
  "starterCode": "test \"save a note\" {\n    assert save_note(\"/a.txt\", b\"hi\")? == 0\n}",
  "solutionCode": "test \"save a note\" {\n    provide { std.sys.MemFs, std.sys.Clock.Fixed } {\n        assert save_note(\"/a.txt\", b\"hi\")? == 0\n    }\n}",
  "note": "Providing `MemFs` and `Clock.Fixed` satisfies both `std.sys.Fs` and `std.sys.Clock` with zero real OS I/O.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "provide\\s*\\{[^}]*(MemFs[^}]*Clock\\.Fixed|Clock\\.Fixed[^}]*MemFs)[^}]*\\}",
      "message": "Wrap the assert in `provide { std.sys.MemFs, std.sys.Clock.Fixed } { ... }`."
    }
  ]
}
```
