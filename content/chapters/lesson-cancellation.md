---
title: Cancellation and resource cleanup
subtitle: Cancellation requests that a task stop cooperatively, run its cleanup blocks, and join before its scope exits.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

**Cancellation** in Blood is a polite, structured request for a task to stop—never a forced thread kill. Forcibly destroying a running thread is catastrophic: it can abandon a `Mutex` mid-update, leave a file half-written, or leak linear handles that own OS descriptors.

Instead, Blood pairs **cooperative cancellation** with **structured scopes** and **`defer` / `errdefer` unwinding**:

1. **Request**: A parent calls `Task.cancel(move t)`, a sibling finishes in `race`, a sibling fails in `all`, a deadline expires in `with_timeout`, or a controller triggers a `CancelSource`.
2. **Observe**: The task notices the signal—either by polling `scope_token().is_cancelled()` between units of work, or by waking immediately from a cancellable wait such as `std.tasks.sleep`, `Channel.recv`, or a `Net` socket read.
3. **Clean up & join**: The task exits its loop, runs every `defer` (and `errdefer`, if exiting with an error) in reverse order to release resources, and returns. Only after the task finishes unwinding does the enclosing `scope` exit.

| Step | Parent scope | Worker task | Resource / cleanup state |
| --- | --- | --- | --- |
| T0 | Enters `scope`, forks `worker` | Opens resource, registers `defer` cleanup | Resource held |
| T1 | Runs other work | Starts Batch 1 | Resource held |
| T2 | Calls `Task.cancel(move worker)` | Still finishing Batch 1 | Cancel flag flipped to `true` |
| T3 | Reaches end of `scope` (waits at join barrier) | Finishes Batch 1, checks `tok.is_cancelled()` -> `true` | Breaks before Batch 2 |
| T4 | Waiting at join barrier | Runs `defer` block in reverse order | Resource cleanly released |
| T5 | `scope` exits safely | Joined and gone | Zero leaks, zero orphans |

Because the parent waits at the `scope` boundary until Step T4 completes, callers never observe a half-cleaned resource after a cancelled operation returns.

## Work through the example {#work-through-example}

At its core, cooperative cancellation is a simple gate before each unit of work: *should I start the next step, or stop now?* Testing that decision as a pure boolean function isolates the control-flow logic before wiring in a real scheduler.

```blood snippet="lesson_cancellation.blood"
```

### From a boolean flag to `scope_token()` and `defer` {#scope-token-and-defer}

In a live concurrent task, you do not pass a static `bool`—you read the live cancellation token for your current scope with `scope_token()`. Calling `tok.is_cancelled()` is cheap and lock-free, making it ideal to check at the top of each batch or loop iteration.

Pair that check with `defer` so any resource acquired before the loop is guaranteed to be released whether the task finishes all batches, stops early on cancellation, or fails with `?`:

```blood title="src/batch_worker.blood"
namespace batch_worker

pub fn process_batches(batches: [u64]) -> u64 needs { std.tasks.Tasks } {
    let tok = scope_token()
    let completed: u64 = 0
    let ch = std.sync.Channel.new<u64>(8)
    defer {
        // Always runs on normal exit, early break, or cancellation.
        std.sync.Channel.release(move ch)
    }

    for batch in batches {
        if tok.is_cancelled() {
            break
        }
        // Perform one bounded unit of work, then yield to the next check.
        completed += batch
    }
    completed
}
```

When you need to signal cancellation *across* separate scopes—for example, a graceful shutdown handler stopping several worker pools—create a `std.tasks.CancelSource`:

- `CancelSource.new()` creates the controller.
- `src.token()` produces a `CancelToken` you can pass to workers (or share across forks with `src.share()`).
- `src.cancel()` flips the token for every listener and wakes cancellable waits.
- `CancelSource.close(move src)` consumes the source when shutdown is complete.

### What wakes on cancellation—and what does not {#what-wakes}

Checking `tok.is_cancelled()` handles CPU loops, but what if a task is asleep or waiting on I/O when cancellation arrives? Blood automatically wakes most blocking standard-library calls so tasks do not stall until a long timer or remote peer responds:

| Operation | Behavior when scope/token is cancelled |
| --- | --- |
| `std.tasks.sleep` | Wakes immediately instead of sleeping the full duration. |
| `CancelToken.wait` / `WaitFlag.wait_cancel` | Wakes immediately. |
| `Channel.recv` / `Channel.send` | Immediately answers closed instead of blocking. |
| `wait_any` | Wakes immediately (except on VM fibers). |
| `std.sys.Net` / `std.sys.Unix` socket waits | Aborts and fails with `std.sys.IoError` whose `kind` is `.Other { code: std.os.ECANCELED }` (unless inside `defer` or `errdefer`). |
| `Semaphore.acquire` / `Latch.wait` | **Does not wake** on cancel—use their `_timeout` variants. |
| `Barrier.wait` | **Does not wake** on cancel (and has no timeout). |
| `par_for` / `par_for_chunks_mut` | **Does not skip** remaining items or chunks on cancel. |

```deep-dive label="CONCEPT DEEP DIVE" title="Why Socket Waits Stay Alive Inside defer and errdefer"
When a task is cancelled, pending waits on `std.sys.Net` or `std.sys.Unix` sockets normally fail immediately with `std.os.ECANCELED` so the task can exit quickly.

Inside a `defer` or `errdefer` block, Blood intentionally suspends that automatic `ECANCELED` abort. Why? Because cleanup code often needs to send a final protocol close frame, flush a rollback message, or notify a peer before closing the socket. If the already-cancelled token immediately aborted every I/O call inside `defer`, graceful teardown would be impossible.
```

### What the compiler refuses: leaking a linear handle on a cancelled path {#compiler-refusals}

When you add an early exit for cancellation, every linear value still in scope (`Task<T, E>`, `Channel<T>`, `Shared<T>`, `Fd`) must still be consumed along that exit path. Forgetting to consume a handle when `tok.is_cancelled()` triggers `linear_not_consumed` at compile time:

```blood title="bad_cancel_leak.blood" status="compile-error"
namespace bad_cancel_leak

// This code does not compile!
// Error: `linear_not_consumed` — linear `Channel<u64>` `ch` is not consumed
// when returning early on the cancelled branch.
pub fn leaky_worker(items: [u64]) -> u64 needs { std.tasks.Tasks } {
    let tok = scope_token()
    let ch = std.sync.Channel.new<u64>(4)
    let count: u64 = 0
    for item in items {
        if tok.is_cancelled() {
            return count
        }
        count += item
    }
    std.sync.Channel.release(move ch)
    count
}
```

The fix is either to register `defer { std.sync.Channel.release(move ch) }` right after creating `ch`, or to `break` out of the loop instead of `return`ing so control flows through the single `Channel.release(move ch)` call at the end.

## Practice independently {#practice-independently}

Trace both of these scenarios by hand:

1. A worker checks its cancellation flag **before** each of three batches (`Batch 1`, `Batch 2`, `Batch 3`). The parent sets the flag while `Batch 1` is running. How many batches start? Now move the check **after** the batch body instead of before it. What extra work might start if the flag was already set before the worker even began?
2. Suppose a producer is blocked in `ch.send(move item)` on a full bounded `Channel` when its enclosing `scope` is cancelled. Using the table above, trace what `ch.send` returns, how the producer exits, and why you should close bounded output channels before joining producers that might still be blocked.

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "cancellation-concept",
      "kind": "concept",
      "prompt": "Why check cancellation between units of work?",
      "options": [
        {
          "id": "a",
          "label": "It provides defined places to stop and release resources."
        },
        {
          "id": "b",
          "label": "It guarantees instantaneous interruption of any native call."
        }
      ],
      "correctId": "a",
      "explanation": "It provides defined places to stop and release resources. Cancellation requests that a task stop cooperatively. It is distinct from forcibly destroying a thread; cleanup and partial results must be considered. Blood's structured scopes ensure tasks are joined before the scope returns."
    },
    {
      "id": "cancellation-channel",
      "kind": "trace",
      "prompt": "A worker is blocked inside `ch.recv()` when its enclosing `scope` is cancelled. What happens?",
      "options": [
        {
          "id": "a",
          "label": "It stays blocked forever until another task calls `Channel.close(ch)`."
        },
        {
          "id": "b",
          "label": "It wakes immediately and reports `ChannelClosed` instead of waiting."
        },
        {
          "id": "c",
          "label": "The OS kills the worker thread without running `defer` blocks."
        }
      ],
      "correctId": "b",
      "explanation": "In a cancelled scope, both `Channel.recv` and `Channel.send` wake immediately and answer closed rather than blocking indefinitely, letting the worker unwind and run its `defer` cleanup."
    },
    {
      "id": "cancellation-unwakeable",
      "kind": "concept",
      "prompt": "Which synchronization wait is NOT automatically woken by scope cancellation?",
      "options": [
        {
          "id": "a",
          "label": "`std.tasks.sleep`"
        },
        {
          "id": "b",
          "label": "`Channel.recv`"
        },
        {
          "id": "c",
          "label": "`Semaphore.acquire` (without `_timeout`)"
        }
      ],
      "correctId": "c",
      "explanation": "Cancellation wakes `sleep`, `CancelToken.wait`, `WaitFlag.wait_cancel`, `Channel.recv`/`send`, and socket waits, but it does not wake `Semaphore.acquire`, `Latch.wait`, or `Barrier.wait`—use the `_timeout` variants for semaphores and latches."
    }
  ]
}
```

```challenge
{
  "id": "cancellation-edit",
  "filename": "lesson_cancellation.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_cancellation\n\nfn proceed(cancelled: bool) -> bool { cancelled }\n\ntest \"cancelled work\" {\n    assert proceed(false)\n    assert !proceed(true)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Model a decision to start the next unit of work from an explicit cancellation flag. Real tasks should use the scheduler cancellation mechanism described in the concurrency guide.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_cancellation.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_cancellation.blood"
}
```
