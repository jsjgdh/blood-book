---
title: Concurrency and parallelism
subtitle: Concurrency means coordinating multiple tasks that can make progress during overlapping periods.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

**Concurrency** means coordinating multiple tasks that can make progress during overlapping periods. **Parallelism** means those tasks actually execute at the exact same instant on different CPU cores. You can have concurrency on a single core—the scheduler switches between tasks while one waits on a timer or socket—and you get parallelism when multiple cores run those tasks simultaneously.

The moment two operations can interleave, ordering assumptions become dangerous. A function that "always finishes before the next line" in sequential code can finish *after* a sibling task under concurrency, whether both tasks share one core or run on eight.

| Time slice | Single core (concurrent, interleaved) | Two cores (parallel) |
| --- | --- | --- |
| T0 | Task A starts `work(2)` | Core 1: Task A `work(2)` \| Core 2: Task B `work(3)` |
| T1 | Task A pauses; Task B runs `work(3)` | Core 1: Task A finishes (`4`) \| Core 2: Task B running |
| T2 | Task B finishes (`9`) before Task A | Core 2: Task B finishes (`9`) |
| T3 | Task A resumes and finishes (`4`) | Both results joined in caller order `[4, 9]` |

Notice row `T2` on a single core: even without multiple CPUs, Task B can complete before Task A. Writing correct concurrent code therefore means designing for *arbitrary interleaving* first, and letting the runtime supply parallelism underneath.

### Why concurrency in Blood is fearless {#fearless-concurrency}

In many languages, concurrency leaks out of abstractions: any helper can spawn a detached background thread, share a mutable pointer across tasks, or rely on wall-clock timing. Blood eliminates those failure modes at compile time through three rules that you will use throughout this chapter:

1. **Concurrency is an explicit capability.** A function that spawns tasks must declare `needs { std.tasks.Tasks }` after its return type. Pure functions cannot secretly fork background work.
2. **Lifetimes are structured.** Every `fork { ... }` lives inside a lexical `scope { ... }` and returns a `linear` `Task<T, E>` handle. You must consume each handle with `Task.join`, `Task.join_ok`, or `Task.cancel`, and the `scope` joins every child before returning.
3. **Sharing is opt-in.** Everyday buffers (`Vec<T>`, `str`) have zero hidden reference counts and cannot be mutated concurrently by two tasks. Data moved across tasks must satisfy `std.Portable`, and shared state must go through explicit primitives like `Atomic<T>`, `Mutex<T>`, `Shared<T>`, or `Channel<T>`.

## Work through the example {#work-through-example}

Before introducing threads, scheduling, or cancellation, separate **calculation** from **coordination**. A pure task function takes plain inputs and returns a plain value. You can verify its logic with an ordinary unit test—no `Tasks` capability, no timers, and no interleaving to debug.

```blood snippet="lesson_concurrency_intro.blood"
```

Once `work(n)` is proven on its own, coordinating multiple calls becomes mechanical. Because `work` has no shared mutable state, you can run three inputs concurrently inside a `scope` and join their handles in input order—or let `std.tasks.par_map` fan them out across `std.tasks.Tasks.width()` workers automatically:

```blood title="src/coordinate_work.blood"
namespace lesson_concurrency_intro

fn work(n: u64) -> u64 { n * n }

pub fn run_three() -> [u64; 3] needs { std.tasks.Tasks } {
    scope {
        let t1 = fork { work(2) }
        let t2 = fork { work(3) }
        let t3 = fork { work(4) }
        // Joining in handle order preserves [work(2), work(3), work(4)]
        // regardless of which task finished first.
        [
            Task.join_ok(move t1),
            Task.join_ok(move t2),
            Task.join_ok(move t3),
        ]
    }
}

pub fn run_batch(inputs: [u64]) -> Vec<u64> needs { std.tasks.Tasks } {
    std.tasks.par_map(inputs) { n => work(n) }
}
```

### Preserving input order when completion order shifts {#preserving-order}

Suppose `work(4)` finishes first, `work(2)` finishes second, and `work(3)` finishes last. Why does `run_three()` still return `[4, 9, 16]` instead of `[16, 4, 9]`?

| Event | Task 1 (`n = 2`) | Task 2 (`n = 3`) | Task 3 (`n = 4`) | Caller state |
| --- | --- | --- | --- | --- |
| Fork | running | running | running | holds linear `t1`, `t2`, `t3` |
| Step 1 | running | running | finished (`16`) | waiting on `Task.join_ok(move t1)` |
| Step 2 | finished (`4`) | running | result buffered (`16`) | receives `4`, now waits on `t2` |
| Step 3 | consumed | finished (`9`) | result buffered (`16`) | receives `9`, then reads `16` immediately |
| Scope exit | joined | joined | joined | returns `[4, 9, 16]` |

Each `Task` handle represents a specific slot in the output. Even when Task 3 completes early, its result stays attached to `t3` until the caller joins `t3`. `std.tasks.par_map` applies the exact same principle across an entire slice, writing each result into its original index.

### What the compiler refuses {#compiler-refusals}

Because `Tasks` is a capability, trying to open a `scope` or call `fork` inside a pure function does not compile:

```blood title="bad_missing_capability.blood" status="compile-error"
namespace bad_missing_capability

fn work(n: u64) -> u64 { n * n }

// This code does not compile!
// Error: missing capability `std.tasks.Tasks` required by `scope` / `fork`.
pub fn hidden_spawn(n: u64) -> u64 {
    scope {
        let t = fork { work(n) }
        Task.join_ok(move t)
    }
}
```

To fix `hidden_spawn`, add `needs { std.tasks.Tasks }` after `-> u64`. Every caller now knows at a glance that the function performs concurrent work and must be supplied a task runtime via `provide`.

Blood also refuses unsynchronized shared mutation across forks. If two sibling tasks try to push into the same plain `Vec<u64>`, the compiler rejects it as a `worker_violation` rather than letting a data race corrupt memory at runtime:

```blood title="bad_shared_vec.blood" status="compile-error"
namespace bad_shared_vec

fn work(n: u64) -> u64 { n * n }

// This code does not compile!
// Error: `worker_violation` — plain `Vec<u64>` is not `Shareable` for concurrent mutation.
pub fn racy_collect() -> Vec<u64> needs { std.tasks.Tasks } {
    let results = Vec.new<u64>()
    scope {
        let a = fork { results.push(work(2)) }
        let b = fork { results.push(work(3)) }
        Task.join_ok(move a)
        Task.join_ok(move b)
    }
    results
}
```

Instead of sharing a mutable `Vec`, return each task's value through `Task.join_ok`, use `par_map`, or coordinate through a `std.sync.Mutex<Vec<u64>>` or `std.sync.Channel<u64>`.

```deep-dive label="CONCEPT DEEP DIVE" title="One Function, Two Runtimes: PoolTasks vs. Tasks.Deterministic"
Because `run_three` and `run_batch` depend only on the abstract `std.tasks.Tasks` capability, the caller decides how tasks actually execute:

- **Production (`provide { std.tasks.PoolTasks }`)**: runs forks across an OS thread pool (`main` omits `Tasks` from its own `needs` list). On `wasm32`, `PoolTasks` runs inline with `std.tasks.Tasks.width() == 1`.
- **Deterministic tests (`provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock }`)**: when run with `blood test --engine vm`, forks run on cooperative fibers with a virtual clock so timing tests never flake.

Keeping calculation pure and coordination behind `needs { std.tasks.Tasks }` lets you test the exact production code without mocks or wall-clock sleeps.
```

## Practice independently {#practice-independently}

Calculate `work` for `2`, `3`, and `4` separately:

1. Which results depend on earlier ones? (If none depend on each other, the workload is *embarrassingly parallel*.)
2. Sketch how you would preserve input order if the third task finished before the first: compare storing `(index, value)` pairs sent over a `Channel` against joining `Task` handles in creation order or calling `par_map`.
3. What changes if `work(3)` must receive the result of `work(2)` as its input? Draw the dependency edge and identify which tasks can still overlap.

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "concurrency-intro-concept",
      "kind": "concept",
      "prompt": "Can concurrent tasks run on one CPU core?",
      "options": [
        {
          "id": "a",
          "label": "Yes, their execution may interleave."
        },
        {
          "id": "b",
          "label": "No, concurrency always requires multiple cores."
        }
      ],
      "correctId": "a",
      "explanation": "Yes, their execution may interleave. Concurrency means coordinating multiple tasks that can make progress during overlapping periods. Parallelism means work actually executes at the same moment. Ordering assumptions become dangerous when independent operations interleave."
    },
    {
      "id": "concurrency-intro-capability",
      "kind": "compile",
      "prompt": "What does the Blood compiler require on a function that uses `scope` and `fork`?",
      "options": [
        {
          "id": "a",
          "label": "Nothing extra; any function can spawn tasks globally."
        },
        {
          "id": "b",
          "label": "An explicit `needs { std.tasks.Tasks }` clause after its return type."
        },
        {
          "id": "c",
          "label": "An explicit `provide { std.tasks.PoolTasks }` inside every helper function."
        }
      ],
      "correctId": "b",
      "explanation": "Concurrency is an explicit effect capability in Blood. Functions that spawn tasks declare `needs { std.tasks.Tasks }`, while the program entry point or test supplies the concrete provider (`PoolTasks` or `Tasks.Deterministic`)."
    },
    {
      "id": "concurrency-intro-order",
      "kind": "trace",
      "prompt": "You run `std.tasks.par_map([2, 3, 4]) { n => n * n }`. Suppose the worker handling `4` finishes first and `2` finishes last. What does `par_map` return?",
      "options": [
        {
          "id": "a",
          "label": "`[16, 9, 4]` (completion order)"
        },
        {
          "id": "b",
          "label": "`[4, 9, 16]` (input order)"
        },
        {
          "id": "c",
          "label": "Unpredictable order depending on thread scheduling"
        }
      ],
      "correctId": "b",
      "explanation": "`par_map` always preserves input order regardless of which worker finishes first, returning `[4, 9, 16]`."
    }
  ]
}
```

```challenge
{
  "id": "concurrency-intro-edit",
  "filename": "lesson_concurrency_intro.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_concurrency_intro\n\nfn work(n: u64) -> u64 { n + n }\n\ntest \"task independently\" { assert work(4) == 16 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Separate calculation from coordination. A pure task function can be tested on its own before introducing threads, scheduling or cancellation.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_concurrency_intro.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_concurrency_intro.blood"
}
```
