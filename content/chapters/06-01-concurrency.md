---
title: Structured Concurrency & Deterministic Fibers
subtitle: Scoped `fork`, `all`/`race`, linear `Task` & `Channel`, `par_map`, and time-travel deterministic testing with `SimClock`.
readTime: 16 MIN READ
---

## Concurrency as a Capability {#concurrency-capability}

In Go, JavaScript, or Python, spawning concurrent work is an ambient global operation. Any library function can call `go worker()` or `tokio::spawn(...)` behind your back, leaving detached background tasks that outlive their caller, silently swallow errors, and turn unit tests into flaky wall-clock races.

Blood treats concurrency the same way it treats filesystem or network I/O: as an explicit effect capability. A function that spawns tasks must declare `needs { std.tasks.Tasks }` in its signature (always after the return type `-> U`). Pure functions cannot fork work, and callers always see concurrency in the type signature.

At the root of your program or test, you choose how `Tasks` is implemented via `provide`. In production (`main` or native integration tests), wire `provide { std.tasks.PoolTasks } { ... }`, which runs tasks on an OS thread pool (`main` omits `Tasks` from its own `needs` list; on `wasm32`, `PoolTasks` runs inline with `std.tasks.Tasks.width() == 1`).

In deterministic unit tests, wire `provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } { ... }` and execute with `blood test --engine vm`. Instead of OS threads and real wall-clock timers, Blood runs your forks on deterministic cooperative fibers where virtual time jumps instantly to the next wakeup.

```deep-dive label="CONCEPT DEEP DIVE" title="VM Fibers vs Native Execution for Deterministic Tasks"
Running `blood test --engine vm` executes `std.tasks.Tasks.Deterministic` on cooperative fibers: `std.tasks.sleep` suspends the fiber in virtual time, and `std.tasks.SimClock` advances `std.sys.Clock` in lockstep with those sleeps.

Under the native engine, deterministic forks run inline rather than on preemptive fibers: the first arm of a `race` can finish before a shorter sleep in a later arm, and `SimClock` stays at zero while skipping sleeps. Conversely, tests that wire real OS services or `PoolTasks` forks require native execution—running them with `--engine vm` is refused with `test_engine_unavailable`. On WebAssembly, tasks run one after another, so a `Channel.recv` waiting on a later task will never return (even inside `with_timeout`), whereas `recv_timeout` returns `Timeout` immediately.
```

## Structured `scope` & `fork` {#scoped-tasks}

Every concurrent task in Blood lives inside a lexical `scope { ... }` block. A scope establishes a hard lifetime boundary: exiting a `scope` always joins every child task spawned inside it. Orphan background tasks are structurally impossible, and because children cannot outlive the scope, forked tasks can safely borrow stack-allocated `Shareable` state like `Atomic<T>` or `Mutex<T>` from the enclosing frame.

When fanning out over many items, use `scope(max_concurrency = N)` with an integer literal `N` to cap how many forks execute simultaneously; waiting forks can pick up queued work so the pool never deadlocks. If the concurrency limit is only known at runtime, reach for `std.tasks.for_n_bounded`.

Inside a scope, `fork { expr }` starts a child task and returns a **linear `Task<T, E>`**. Because `Task` is `linear`, the compiler forbids ignoring or dropping a task handle. Every handle must be consumed exactly once by one of three operations:

| Operation | Signature / Behavior |
|---|---|
| `std.tasks.Task.join(move t)` | Waits for `t` and returns `Result<T, E>`, consuming the linear handle. |
| `std.tasks.Task.join_ok(move t)` | Waits for an infallible task and returns `T` directly, consuming `t`. |
| `std.tasks.Task.cancel(move t)` | Requests cooperative cancellation and consumes `t`; the enclosing `scope` still joins it before exiting. |
| `Task.is_finished(t)` | Non-blocking poll returning `bool` without consuming `t` (`false` if trapped—never busy-spin on it). |

```blood title="src/tasks.blood"
pub fn fetch_both() -> (u64, u64) needs { std.tasks.Tasks } {
    scope {
        let a = fork { compute_left() }
        let b = fork { compute_right() }
        (std.tasks.Task.join_ok(move a), std.tasks.Task.join_ok(move b))
    }
}

pub fn bounded_batch(ids: [u64]) -> Vec<u64> needs { std.tasks.Tasks } {
    scope(max_concurrency = 4) {
        let handles = Vec.new_linear<Task<u64, Never>>()
        for id in ids {
            handles.push_linear(fork { score_item(id) })
        }
        let out = Vec.with_capacity<u64>(ids.len())
        handles.drain_with { move t =>
            out.push(std.tasks.Task.join_ok(move t))
        }
        out
    }
}
```

### Compiler Refusal: Dropping a Linear `Task` {#dropping-linear-task}

If you fork a task and forget to join or cancel it—even on an early return path—the compiler refuses the program with `linear_not_consumed`. You cannot accidentally fire-and-forget work and wonder later why an error vanished or a scope hung.

```widget:code
{
  "type": "code",
  "filename": "src/orphan_refusal.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "pub fn run_audit(payload: [u8]) -> u64 needs { std.tasks.Tasks } {\n    scope {\n        let t = fork { compute_digest(payload) }\n        if payload.len() == 0 {\n            return 0\n        }\n        std.tasks.Task.join_ok(move t)\n    }\n}",
  "diagnostic": {
    "afterLine": 5,
    "code": "linear_not_consumed",
    "title": "linear value `t` of type `Task<u64, Never>` is not consumed on this exit path",
    "lines": [
      "note: `fork { ... }` returns a linear `Task<T, E>` that must be explicitly joined or cancelled",
      "help: call `std.tasks.Task.cancel(move t)` before returning early, or check `payload.len() == 0` before `fork`"
    ],
    "severity": "error"
  },
  "timelineTitle": "Structured Scope Teardown Lifecycle",
  "timeline": [
    {
      "label": "Enter `scope { ... }`",
      "edge": "open boundary",
      "status": "ok",
      "caption": "Establishes the lexical cancellation token and join barrier."
    },
    {
      "label": "`let t = fork { ... }`",
      "edge": "spawn child",
      "status": "active",
      "caption": "Produces a linear `Task<T, E>` handle tracked along every control-flow path."
    },
    {
      "label": "Consume `t`",
      "edge": "join / cancel",
      "status": "ok",
      "altBranch": {
        "edge": "early return without consuming `t`",
        "label": "Compile Error: `linear_not_consumed`"
      },
      "caption": "Pass `move t` to `std.tasks.Task.join`, `std.tasks.Task.join_ok`, or `std.tasks.Task.cancel`."
    },
    {
      "label": "Scope Exit Barrier",
      "edge": "join all children",
      "status": "ok",
      "caption": "Even cancelled tasks finish unwinding before control leaves `scope`."
    }
  ]
}
```

## Combinators & Cooperative Cancellation {#combinators-cancellation}

For common concurrency shapes, you do not need to manage `Task` handles manually. Blood provides structured combinators that handle cancellation and sibling teardown automatically:

| Combinator | Semantics |
|---|---|
| `all { a(), b() }` | Runs all arms concurrently and returns their tuple of results. If any arm fails, siblings are cancelled and joined before the error propagates. |
| `race { a(), b() }` | Returns the first arm to finish (success or failure), cancels every losing sibling, and joins all of them before returning. |
| `race_ok { a(), b() }` | Waits for the first arm that succeeds and cancels the rest; only if every arm fails does it propagate the first error. |
| `with_timeout(d) { ... }` | Runs the body with a deadline `d`. If time expires (or `d <= 0` immediately), cancels and joins the body, then fails with `std.tasks.Timeout`. |

Cancellation in Blood is **cooperative**: requesting cancellation signals tasks rather than killing threads mid-invariant. Inside any scoped task, `scope_token()` returns the current `CancelToken` (with `.is_cancelled()`, `.cancel()`, and `.wait()`). For cross-scope cancellation signals, create a `CancelSource` (`CancelSource.new()`, `.token()`, `.share()`, `.cancel()`, `.close()`).

When a scope or token is cancelled, Blood automatically wakes blocking operations on `std.tasks.sleep`, `CancelToken.wait`, `WaitFlag.wait_cancel`, `Channel.recv` / `Channel.send` (which immediately report closed instead of blocking), and—outside VM fibers—`wait_any`. Pending waits on `std.sys.Net` or `std.sys.Unix` sockets also abort and fail with a `std.sys.IoError` whose `kind` is `.Other { code: std.os.ECANCELED }` (except inside a `defer` or `errdefer` cleanup block). Note that cancellation does not wake `Semaphore.acquire` or `Latch.wait` (use their `_timeout` variants) or `Barrier.wait` (which has no timeout).

```blood title="src/hedged_fetch.blood"
pub fn hedged_read(primary: str, mirror: str) -> str
    needs { std.tasks.Tasks, std.sys.Net }
    fails { std.sys.IoError, std.tasks.Timeout }
{
    with_timeout(std.time.millis(250)) {
        race_ok {
            fetch_from(primary),
            fetch_from(mirror),
        }
    }
}

pub fn scan_until_cancelled(items: [u64]) -> u64 needs { std.tasks.Tasks } {
    let tok = scope_token()
    let total: u64 = 0
    for item in items {
        if tok.is_cancelled() {
            break
        }
        total += item
    }
    total
}
```

## Synchronization, Channels & Data Parallelism {#sync-primitives}

Blood's everyday buffers (`Vec<T>`, `str`, `buf<T>`) have zero hidden reference counts. That keeps single-threaded code fast and predictable, and it means cross-task sharing is always explicit and opt-in. Values sent across tasks must satisfy `std.Portable`, and shared state or services accessed by workers must be `Shareable`—violating either rule triggers `worker_violation` at compile time.

| Primitive | Representation & Ownership | Core API & Rules |
|---|---|---|
| `std.sync.Atomic<T>` | Inline `Portable + Shareable` int/bool (zero heap) | `Atomic.new(move v)`, `.load(o)`, `.store(v, o)`, `.fetch_add(v, o)`, `.compare_exchange(exp, des, ok, fail)` with `std.sync.Ordering.{Relaxed,Acquire,Release,AcqRel,SeqCst}`. Borrow across scoped `fork`s, or wrap in `Shared.new_atomic<u64>(0)` to escape. |
| `std.sync.Mutex<T>` | Inline linear zero-heap lock | `Mutex.new(move v)`, `m.with { mut v => ... }` (read-borrows if `mut` is omitted), `Mutex.into_inner(move m)`. Failure inside `with` unlocks automatically; re-entry or poison traps. |
| `std.sync.Shared<T>` | Linear atomic-RC handle | `Shared.new(move v)`, call `x.share()` inside `fork { ... }`, `x.with { v => ... }`; also `Shared.new_mutex(v)` + `Shared.with_mutex(s, f)` (forwards `fails`). Must consume via `Shared.release` / `release_mutex` / `release_atomic`. |
| `std.sync.Channel<T>` & `Sink<T>` | Linear MPMC FIFO (`T: ?Discard + std.Portable`) | `Channel.new(cap)` (`0` = unbounded). `send`/`recv` block (`recv` fails `ChannelClosed`); `try_send`/`try_recv` return `.Ok` or `.Err(.Full/.Empty/.Closed)`. Multi-producer via `ch.sink()` + `Sink.share(s)` + `Sink.release(move s)`. Close inputs before joining; consume with `Channel.release(move ch)` or `close_drain`/`into_vec`. |
| `par_map` / `par_map_dynamic` | CPU data-parallel transform -> `Vec<U>` | `par_map(items, f)` preserves input order across `Tasks.width()` workers. `par_map_dynamic(items, chunk_len, f)` work-steals uneven workloads. |
| `par_for` / `par_for_chunks_mut` | CPU data-parallel iteration / in-place mutation | `par_for(items, f)` visits all items even if cancelled. `par_for_chunks_mut(items, chunk_len, f)` passes `(chunk_index, disjoint mut slice)`; `chunk_len == 0` traps and cancelling skips no chunk. |

When using bounded channels, close input channels before joining consumers, and close bounded output channels before joining producers that might be blocked on `send`. If you only need a lightweight cross-task signal without a file descriptor, `std.sync.WaitFlag` provides `new()`, `notify_all()`, `wait_timeout(timeout_ns) -> bool`, and `WaitFlag.close(move f)`.

```blood title="src/pipeline.blood"
pub fn sum_pipeline(inputs: [u64]) -> u64
    needs { std.tasks.Tasks }
    fails { std.sync.ChannelClosed }
{
    let ch = std.sync.Channel.new<u64>(16)
    let sink = ch.sink()
    let total = scope {
        let producer = fork {
            let s = std.sync.Sink.share(sink)
            for x in inputs {
                s.send(x * 2)?
            }
            std.sync.Sink.release(move s)
        }
        std.sync.Sink.release(move sink)

        let acc: u64 = 0
        loop {
            match ch.try_recv() {
                .Ok(v) => {
                    acc += v
                    continue
                }
                .Err(.Empty) => {
                    match try ch.recv() {
                        .Ok(v) => {
                            acc += v
                            continue
                        }
                        .Err(_) => break acc,
                    }
                }
                .Err(.Closed) => break acc,
            }
        }
        std.tasks.Task.join(move producer)?
        acc
    }
    std.sync.Channel.release(move ch)
    total
}

pub fn scale_in_place(mut data: [u64], factor: u64) needs { std.tasks.Tasks } {
    std.tasks.par_for_chunks_mut(mut data, 64) { _idx, mut chunk =>
        for i in 0..chunk.len() {
            chunk[i] = chunk[i] * factor
        }
    }
}
```

## Deterministic Virtual-Time Testing {#deterministic-vm}

Testing concurrent code in most languages forces an ugly trade-off. Either you sleep for real wall-clock seconds—making your test suite painfully slow—or you shrink timeouts to 20 milliseconds and watch CI flake whenever a runner pauses for GC or CPU contention.

Because Blood separates `std.tasks.Tasks` and `std.sys.Clock` from their concrete implementations, you test the exact production function under `provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock }`. When you run `blood test --engine vm`, the VM schedules fibers deterministically and advances virtual time directly to the next timer event. A simulated minute can pass without waiting a real minute. This tests one schedule at a time.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Wall-Clock Async Tests vs Deterministic Virtual-Time Fibers",
  "tabs": [
    {
      "id": "timeout-backoff",
      "label": "Timeout & Retry Backoff",
      "summary": "Wall-clock tests either stall CI for real seconds or use fragile millisecond margins. Blood advances `SimClock` instantly in virtual time.",
      "otherLangLabel": "Flaky Wall-Clock Async Test (JS / Rust / Go)",
      "otherCode": "// Shrinks production 60s timeout to 50ms just for tests\ntest(\"timeout fires\", async () => {\n  const t0 = Date.now();\n  await expect(withTimeout(50, () => sleep(120))).rejects.toThrow();\n  // Flakes on slow CI runners if GC pauses > 70ms\n  expect(Date.now() - t0).toBeLessThan(100);\n});",
      "bloodCode": "test \"60s sleep finishes instantly in virtual time\" {\n    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {\n        std.tasks.sleep(std.time.seconds(60))\n        assert std.sys.Clock.now() >= 60_000_000_000\n    }\n}"
    },
    {
      "id": "race-ordering",
      "label": "Deterministic Race Verification",
      "summary": "OS thread schedulers make timing races non-reproducible. VM fibers resolve timer races strictly by virtual timestamp.",
      "otherLangLabel": "OS-Scheduled Race Test",
      "otherCode": "// Outcome depends on OS thread wakeup jitter\nconst winner = await Promise.race([\n  sleep(15).then(() => \"slow\"),\n  sleep(10).then(() => \"fast\"),\n]);\n// Under heavy CPU load, \"slow\" can still win!\nassert.equal(winner, \"fast\");",
      "bloodCode": "test \"shorter virtual sleep always wins race\" {\n    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {\n        let winner = race {\n            {\n                std.tasks.sleep(std.time.seconds(30))\n                \"slow\"\n            },\n            {\n                std.tasks.sleep(std.time.seconds(5))\n                \"fast\"\n            },\n        }\n        assert winner == \"fast\"\n        assert std.sys.Clock.now() == 5_000_000_000\n    }\n}"
    }
  ]
}
```

```terminal title="terminal" status="VM example" tone="info"
$ blood test --engine vm -k "virtual"
PASS  60s sleep finishes instantly in virtual time (0.2ms)
PASS  shorter virtual sleep always wins race (0.2ms)

2 passed, 0 failed (engine: vm, deterministic fibers)
```

## Check Your Understanding {#checkpoint-6-1}

```widget:quiz
{
  "type": "quiz",
  "title": "Concurrency Checkpoint",
  "subtitle": "Verify your mental model of linear tasks, structured teardown, and virtual-time fibers.",
  "questions": [
    {
      "id": "q6-1-1",
      "kind": "concept",
      "prompt": "Why is `Task<T, E>` returned by `fork { ... }` a `linear` type?",
      "options": [
        { "id": "a", "label": "So the compiler forces you to explicitly join or cancel it—never silently leaking a handle." },
        { "id": "b", "label": "So it can only run on a single OS thread." },
        { "id": "c", "label": "So it avoids declaring `needs { std.tasks.Tasks }`." }
      ],
      "correctId": "a",
      "explanation": "Making `Task<T, E>` linear guarantees at compile time that every forked task is either joined (`std.tasks.Task.join`/`join_ok`) or explicitly cancelled (`std.tasks.Task.cancel`) on every control-flow path."
    },
    {
      "id": "q6-1-2",
      "kind": "compile",
      "prompt": "What happens when the Blood compiler checks this function?",
      "code": "pub fn fire_and_forget() needs { std.tasks.Tasks } {\n    scope {\n        let t = fork { work() }\n    }\n}",
      "options": [
        { "id": "a", "label": "It compiles; `scope` silently joins `t` and discards its result." },
        { "id": "b", "label": "Compile error `linear_not_consumed`: `t` is linear and must be joined or cancelled." },
        { "id": "c", "label": "Compile error `worker_violation`: `work` cannot run inside `scope`." }
      ],
      "correctId": "b",
      "explanation": "Even though `scope` joins children on exit, `t` itself is a linear `Task<T, E>` handle. Dropping it without calling `std.tasks.Task.join(move t)`, `std.tasks.Task.join_ok(move t)`, or `std.tasks.Task.cancel(move t)` fails with `linear_not_consumed`."
    },
    {
      "id": "q6-1-3",
      "kind": "trace",
      "prompt": "Under `blood test --engine vm`, what happens when this test runs?",
      "code": "test \"deadline\" {\n    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {\n        let res = try {\n            with_timeout(std.time.seconds(5)) {\n                std.tasks.sleep(std.time.seconds(60))?\n            }\n            \"finished\"\n        } catch {\n            std.tasks.Timeout { .. } => \"timed out\"\n            std.tasks.Cancelled { .. } => \"cancelled\"\n        }\n        assert res == \"timed out\"\n        assert std.sys.Clock.now() == 5_000_000_000\n    }\n}",
      "options": [
        { "id": "a", "label": "It blocks for 5 real seconds, then passes." },
        { "id": "b", "label": "Virtual time jumps to 5s, cancels the 60s sleep, and both assertions pass." },
        { "id": "c", "label": "It fails because `SimClock` always stays at 0 under `--engine vm`." }
      ],
      "correctId": "b",
      "explanation": "Under `--engine vm`, `Tasks.Deterministic` + `SimClock` run on virtual-time fibers. Virtual time advances straight to the 5-second deadline, cancels and joins the sleeping fiber, returns `Err(Timeout)`, and sets `Clock.now()` to 5,000,000,000 ns instantly."
    }
  ]
}
```

```challenge
{
  "id": "ch-6-1",
  "filename": "src/tasks.blood",
  "prompt": "Consume the linear task handle `t` with `std.tasks.Task.join_ok(move t)` inside the `scope` block.",
  "starterCode": "scope {\n    let t = fork { 21 * 2 }\n    // Return the joined result of t\n    0\n}",
  "solutionCode": "scope {\n    let t = fork { 21 * 2 }\n    std.tasks.Task.join_ok(move t)\n}",
  "note": "Because `t` is linear, passing `move t` to `std.tasks.Task.join_ok` both extracts the value and satisfies linearity.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "Task\\.join_ok\\s*\\(\\s*move\\s+t\\s*\\)",
      "message": "Call `std.tasks.Task.join_ok(move t)` to join and consume `t`."
    }
  ]
}
```
