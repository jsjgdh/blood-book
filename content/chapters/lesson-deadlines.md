---
title: Deadlines and the first result
subtitle: Give a task a deadline with `with_timeout`, take the first answer with `race`, and catch every failure the block can raise.
readTime: 13 MIN READ
---

## Two shapes for time

A search tool meets two time problems. A single step may hang, so it needs a **deadline**. Two mirrors may answer the same question, and the first answer is good enough, so it needs a **race**.

Blood writes both as blocks that own their tasks:

- `with_timeout(d) { ... }` runs the body with a deadline `d`. When the deadline passes, Blood cancels and joins the body, then fails with `std.tasks.Timeout`.
- `race { a, b }` runs the arms at once, returns the first result, and cancels the others.

Both blocks join every task they start. Nothing is left running when the block ends.

## Try the example

```blood snippet="lesson_deadlines.blood"
```

### A deadline turns into a failure

```blood title="src/lesson_deadlines.blood"
let outcome = try {
    with_timeout(std.time.seconds(5)) {
        std.tasks.sleep(std.time.seconds(60))?
    }
    "finished"
} catch {
    std.tasks.Timeout { .. } => "timed out"
    std.tasks.Cancelled { .. } => "cancelled"
}
```

Read the three layers:

| Layer | What it does |
| --- | --- |
| `with_timeout(std.time.seconds(5))` | Sets the deadline from the clock |
| `sleep(...)?` | Lets the sleep fail into the `try` block |
| `try { } catch { }` | Turns the failure into a value |

The `?` is what routes the sleep failure into the `try`. Without it, Blood reports `unhandled_failure`.

### `sleep` fails, so it needs handling

A sleeping task can also be cancelled by its scope. That is why `std.tasks.sleep` declares `fails { std.tasks.Cancelled }`. The catch block must name **every** failure the body can raise. Handling only `Timeout` is refused, as the next section shows.

### The race returns the first result

```blood title="src/lesson_deadlines.blood"
let winner = try {
    race {
        {
            std.tasks.sleep(std.time.seconds(30))?
            "slow"
        },
        {
            std.tasks.sleep(std.time.seconds(5))?
            "fast"
        },
    }
} catch {
    std.tasks.Cancelled { .. } => "cancelled"
}
```

Under `Tasks.Deterministic` and `SimClock`, virtual time jumps to the next wakeup, so the 5-second arm finishes first and the test asserts `Clock.now() == 5_000_000_000` without waiting five real seconds. The losing arm is cancelled and joined before `race` returns.

## When the catch misses a case

Delete the `Cancelled` arm:

```blood title="bad_catch.blood" status="compile-error"
namespace lesson_deadlines

test "catches only the timeout" {
    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
        let outcome = try {
            with_timeout(std.time.seconds(5)) {
                std.tasks.sleep(std.time.seconds(60))?
            }
            "finished"
        } catch {
            std.tasks.Timeout { .. } => "timed out"
        }
        assert outcome == "timed out"
    }
}
```

Blood reports `non_exhaustive_match`: this `catch` does not cover every case of `std.tasks.Cancelled`. Add the arm, or end the catch with `_ => ?` to pass the remaining failures upward.

```deep-dive label="CONCEPT DEEP DIVE" title="Deadlines are cooperative"
When a deadline passes, Blood signals the body and waits for it to stop. A task that never calls a cancellable operation, such as a tight loop over a large file, keeps running until it reaches one. If the loop matters, check `scope_token().is_cancelled()` between chunks and leave early.
```

## Practice independently

1. Change the deadline to 90 seconds. Predict both assertions before you run the test.
2. Add a third arm to the race that sleeps for one second. Which arm wins?
3. Remove the `?` after the sleep inside `with_timeout`. Read the error and explain what the `?` was doing.
4. Write a sentence that explains why the losing arm is still joined before `race` returns.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "deadlines-timeout",
      "kind": "concept",
      "prompt": "What does `with_timeout(d) { ... }` do when the deadline passes?",
      "options": [
        {
          "id": "a",
          "label": "It cancels and joins the body, then fails with `std.tasks.Timeout`."
        },
        {
          "id": "b",
          "label": "It returns the partial result of the body."
        },
        {
          "id": "c",
          "label": "It leaves the body running and returns at once."
        }
      ],
      "correctId": "a",
      "explanation": "The block owns its tasks, so it must join them. The deadline becomes a typed failure."
    },
    {
      "id": "deadlines-catch",
      "kind": "compile",
      "prompt": "A `try` block runs `std.tasks.sleep(...)?` and the `catch` handles only `std.tasks.Timeout`. What does Blood report?",
      "options": [
        {
          "id": "a",
          "label": "`non_exhaustive_match`, because the sleep can also fail with `std.tasks.Cancelled`."
        },
        {
          "id": "b",
          "label": "Nothing; unhandled cases are ignored."
        },
        {
          "id": "c",
          "label": "`unhandled_failure` on the `with_timeout` call only."
        }
      ],
      "correctId": "a",
      "explanation": "A catch block must name every case of the failure types it handles, or finish with `_ => ?`."
    },
    {
      "id": "deadlines-race",
      "kind": "trace",
      "prompt": "Under `Tasks.Deterministic` and `SimClock`, two arms sleep for 30 and 5 seconds. What does `Clock.now()` hold after the race?",
      "options": [
        {
          "id": "a",
          "label": "`5_000_000_000` nanoseconds, because virtual time jumps to the first wakeup."
        },
        {
          "id": "b",
          "label": "`30_000_000_000` nanoseconds, because the slow arm still finishes."
        },
        {
          "id": "c",
          "label": "Zero, because `SimClock` never advances."
        }
      ],
      "correctId": "a",
      "explanation": "The slower arm is cancelled, so virtual time stops at the moment the winner finished."
    }
  ]
}
```

```challenge
{
  "id": "deadlines-edit",
  "filename": "lesson_deadlines.blood",
  "prompt": "The catch block handles `Timeout` but not every failure. Add the missing `Cancelled` arm.",
  "starterCode": "} catch {\n    std.tasks.Timeout { .. } => \"timed out\"\n}",
  "solutionCode": "} catch {\n    std.tasks.Timeout { .. } => \"timed out\"\n    std.tasks.Cancelled { .. } => \"cancelled\"\n}",
  "note": "`sleep` can be cancelled, so the catch needs that case too.",
  "hints": [
    "The arm starts with `std.tasks.Cancelled`.",
    "Use `{ .. }` to match the case without naming its fields."
  ],
  "passMessage": "The catch now covers both failures. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "std\\.tasks\\.Cancelled\\s*\\{\\s*\\.\\.\\s*\\}\\s*=>",
      "message": "Add an arm `std.tasks.Cancelled { .. } => ...`."
    }
  ]
}
```
