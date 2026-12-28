---
title: Testing deadlines
subtitle: Trace two tasks on a virtual clock, then choose a cancellation policy for a slow or failing operation.
readTime: 12 MIN READ
---

## Which response counts? {#which-response-counts}

Two trail weather stations can supply the same reading. North responds after 40 milliseconds; South responds after 10. You want the first completed response so slow network weather on one ridge does not stall your caller.

If you tested this with real OS threads and real wall-clock timers, a busy CI machine could easily pause South for 35 milliseconds and let North win—turning a deterministic specification into a flaky test. Instead, start with `provide { std.tasks.Tasks.Deterministic }` so simulated delays run on a virtual clock where no laptop load can change the schedule.

```blood snippet="race.blood"
```

Run the test with the VM engine so Blood executes the deterministic provider on cooperative virtual-time fibers:

```terminal title="terminal" status="VM execution" tone="info"
$ blood test --engine vm -k "first station"
PASS  first station (0.2ms)

1 passed, 0 failed (engine: vm)
```

## Draw the schedule {#draw-the-schedule}

With `std.tasks.Tasks.Deterministic` under `--engine vm`, virtual time does not tick in real milliseconds—it jumps straight to the earliest pending wakeup. If you also provide `std.tasks.SimClock`, `std.sys.Clock.now()` advances in lockstep with those jumps so you can assert the exact virtual timestamp when the race settled.

| Virtual time | North (`40 ms`) | South (`10 ms`) | Race coordinator |
| --- | --- | --- | --- |
| 0 ms | sleeps for 40 ms | sleeps for 10 ms | both arms active |
| 10 ms | still sleeping (30 ms left) | wakes and returns `"south"` | winner recorded; cancels North |
| 10 ms (teardown) | `sleep` wakes on cancel, exits cleanly | already finished | joins North before returning |
| 10 ms (resume) | joined | joined | returns `"south"` to caller |

Notice the teardown row: a `race` **always joins every losing branch before returning**. Because cancellation is cooperative, a losing branch that blocks on `std.tasks.sleep`, `Channel.recv`, or a `Net` socket wakes and unwinds immediately. By contrast, a losing branch stuck in a tight CPU loop that never checks `scope_token().is_cancelled()` will delay the caller even after the winner is already known.

```deep-dive label="CONCEPT DEEP DIVE" title="Why --engine vm Matters for Deterministic Races"
Running `blood test --engine vm` executes `std.tasks.Tasks.Deterministic` on cooperative fibers: `std.tasks.sleep` suspends the fiber in virtual time, and `std.tasks.SimClock` moves `std.sys.Clock` forward with each wakeup.

Under the native engine, deterministic forks run inline rather than on preemptive fibers: the first arm of a `race` can finish before a shorter sleep in a later arm, and `SimClock` stays at zero while skipping sleeps. Keep `--engine vm` explicit for virtual-time schedule tests, and remember that tests wiring real OS services or `PoolTasks` forks require native execution (`--engine vm` refuses them).
```

## Decide what failure means {#decide-failure-policy}

Winning a race is easy when both branches succeed. Real distributed systems fail—and the three structured combinators differ sharply in how they react to a fast error:

| Combinator | When it returns | On first error | Sibling teardown | Best fit |
| --- | --- | --- | --- | --- |
| `race { a(), b() }` | First arm to finish (success **or** error) | Cancels siblings and propagates that error | Cancels & joins all losers | Competing tasks where any early failure should abort the whole operation |
| `race_ok { a(), b() }` | First arm to **succeed** | Keeps remaining arms running; returns first error only if **all** fail | Cancels & joins remaining arms once one succeeds | Hedged reads from redundant mirrors or weather stations |
| `all { a(), b() }` | Only after **every** arm succeeds | Cancels remaining siblings, joins them, and propagates the error | Joins all arms | Fan-out queries where every piece of data is required |

For two interchangeable weather stations, a fast connection refusal from North at 5 ms should leave South's valid reading at 20 ms eligible. That calls for `race_ok`:

```blood title="src/stations_hedged.blood"
namespace stations_hedged

pub enum StationError { Offline }

fn read_north() -> str needs { std.tasks.Tasks } fails { StationError } {
    std.tasks.sleep(std.time.millis(5))
    fail StationError.Offline
}

fn read_south() -> str needs { std.tasks.Tasks } fails { StationError } {
    std.tasks.sleep(std.time.millis(20))
    "south: 14C"
}

pub fn best_reading() -> str needs { std.tasks.Tasks } fails { StationError } {
    race_ok {
        read_north(),
        read_south(),
    }
}
```

Compare how `race` and `race_ok` trace on the exact same inputs (`North` fails at 5 ms, `South` succeeds at 20 ms):

| Virtual time | Under `race` | Under `race_ok` |
| --- | --- | --- |
| 0 ms | North and South both start | North and South both start |
| 5 ms | North fails -> cancels South, joins South, returns `.Err(StationError.Offline)` | North fails -> error recorded, South keeps running |
| 20 ms | *(already returned error at 5 ms)* | South succeeds -> returns `"south: 14C"` |

### Enforcing a budget with `with_timeout` {#deadlines-with-timeout}

A **deadline** is an independent policy: even if both stations are slow, the caller refuses to wait longer than its budget. Wrap the race in `with_timeout(d) { ... }` and handle `std.tasks.Timeout`:

```blood title="src/stations_deadline.blood"
namespace stations_deadline

pub fn bounded_reading(primary: str, mirror: str) -> str
    needs { std.tasks.Tasks, std.sys.Net }
    fails { std.sys.IoError, std.tasks.Timeout }
{
    with_timeout(std.time.millis(25)) {
        race_ok {
            fetch_station(primary),
            fetch_station(mirror),
        }
    }
}
```

Three rules govern `with_timeout(d) { ... }`:

1. **Zero or negative budget**: if `d <= 0`, `with_timeout` fails immediately with `std.tasks.Timeout` without waiting.
2. **Cooperative teardown**: when the deadline expires, `with_timeout` cancels the body and **joins** it before propagating `Timeout`. Arbitrary uncooperative blocking work cannot be forcibly terminated at exactly 25 ms.
3. **Concurrency required for blocked work**: cancelling blocked work requires concurrent `Tasks`. On WebAssembly, where tasks run in turn, a `Channel.recv` waiting on a later task never returns even inside `with_timeout` (use `recv_timeout` instead, which returns `Timeout` at once).

### What the compiler refuses: ignoring `Timeout` {#compiler-refusals}

Because `with_timeout` declares `fails { std.tasks.Timeout }`, you cannot forget to handle a missed deadline. Omitting `std.tasks.Timeout` from your function's `fails` clause (without catching it locally) is a compile-time error:

```blood title="bad_unhandled_timeout.blood" status="compile-error"
namespace bad_unhandled_timeout

// This code does not compile!
// Error: unhandled failure `std.tasks.Timeout` from `with_timeout`.
pub fn wait_briefly() -> str needs { std.tasks.Tasks } {
    with_timeout(std.time.millis(25)) {
        std.tasks.sleep(std.time.millis(40))
        "north"
    }
}
```

To fix it, either propagate the failure by adding `fails { std.tasks.Timeout }` to the signature, or convert the timeout into a fallback value locally with `catch { std.tasks.Timeout => "cached" }`.

## Design a schedule test {#design-schedule-test}

Work through these variations on `race.blood` in your own project:

1. **Reverse the sleeps**: give North 10 ms and South 40 ms, then update the assertion.
2. **Make them equal**: set both to 15 ms. Unless your application specifies a deterministic tie-breaker, assert `source == "north" || source == "south"` rather than hard-coding one winner.
3. **Add a deadline**: wrap the race in `with_timeout(budget)` and write tests for all three budget placements:

| Budget placement | Example budget (North 40 ms, South 10 ms) | Expected outcome | Branch state at return |
| --- | --- | --- | --- |
| Before both | `5 ms` | Fails with `std.tasks.Timeout` | Both North and South cancelled and joined |
| Between them | `25 ms` | Returns `"south"` at 10 ms | North cancelled and joined; timer cleared |
| After both | `100 ms` | Returns `"south"` at 10 ms | North cancelled and joined; timer cleared |

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "race-0",
      "kind": "concept",
      "prompt": "A fast failure should leave a slower success eligible. Which operator fits?",
      "options": [
        {
          "id": "a",
          "label": "race"
        },
        {
          "id": "b",
          "label": "race_ok"
        },
        {
          "id": "c",
          "label": "all"
        }
      ],
      "correctId": "b",
      "explanation": "race_ok accepts the first success."
    },
    {
      "id": "race-1",
      "kind": "concept",
      "prompt": "When can the caller resume?",
      "options": [
        {
          "id": "a",
          "label": "Immediately, leaving the losing task detached."
        },
        {
          "id": "b",
          "label": "Only after 40 real milliseconds."
        },
        {
          "id": "c",
          "label": "After the other branch has been joined."
        }
      ],
      "correctId": "c",
      "explanation": "The lifetime of the losing task stays inside the race."
    },
    {
      "id": "race-2",
      "kind": "trace",
      "prompt": "You wrap a 40 ms sleep inside `with_timeout(std.time.millis(0)) { ... }`. What happens?",
      "options": [
        {
          "id": "a",
          "label": "It waits 40 ms because 0 means unlimited."
        },
        {
          "id": "b",
          "label": "It fails immediately with `std.tasks.Timeout`."
        },
        {
          "id": "c",
          "label": "It traps at runtime with a division-by-zero error."
        }
      ],
      "correctId": "b",
      "explanation": "In Blood, `with_timeout(d)` with `d <= 0` fails immediately with `std.tasks.Timeout`."
    }
  ]
}
```

```challenge
{
  "id": "edit-race",
  "filename": "race.blood",
  "prompt": "North now takes 5 ms. Update the expected source.",
  "starterCode": "assert source == \"south\"",
  "solutionCode": "assert source == \"north\"",
  "note": "North now wakes first.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "North now wakes first."
    }
  ]
}
```
