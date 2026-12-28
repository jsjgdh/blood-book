---
title: Failure inside a scope
subtitle: When one arm of `all` fails, the other arms are cancelled and joined, and the failure reaches the caller once.
readTime: 12 MIN READ
---

## One failure, one report

A scope runs tasks together. If one of them fails, the scope must answer two questions before it returns:

1. What happens to the other tasks?
2. Which failure does the caller see?

Blood answers both with one rule: the first failure cancels the other arms, the scope joins every arm, and the caller receives that failure once. No arm is left running, and no second failure replaces the first.

## Try the example

```blood snippet="lesson_scope_failures.blood"
```

### A small failing helper

```blood title="src/lesson_scope_failures.blood"
enum JobError { Bad }

fn double(n: u64) -> u64 fails { JobError } {
    if n == 0 { fail .Bad }
    n * 2
}
```

`double` fails on zero. That is enough to make one arm fail while the other succeeds.

### `all` runs the arms together

```blood title="src/lesson_scope_failures.blood"
let got = try {
    all {
        double(1)?,
        double(0)?,
    }
} catch {
    JobError.Bad { .. } => (0u64, 0u64)
}
```

`all` returns a tuple of the arm values. The `?` inside each arm sends that arm's failure to the `try` block. When `double(0)` fails, `double(1)` is cancelled and joined, and the `catch` runs once.

### The catch must produce the tuple

```blood title="src/lesson_scope_failures.blood"
JobError.Bad { .. } => (0u64, 0u64)
```

The `try` expression has the type of the `all` block, which is `(u64, u64)`. Every catch arm must produce that same type. Returning a single `0u64` is refused with `type_mismatch`, because the two paths would disagree about the result type.

### When every arm succeeds

```blood title="src/lesson_scope_failures.blood"
let pair = try {
    all {
        double(2)?,
        double(3)?,
    }
} catch {
    JobError.Bad { .. } => (0u64, 0u64)
}
```

The second test checks `pair.0 == 4` and `pair.1 == 6`. The order of the tuple follows the order of the arms, not the order in which they finished. That is what makes the result predictable under any scheduler.

## When the catch returns the wrong type

```blood title="bad_catch_type.blood" status="compile-error"
namespace lesson_scope_failures

enum JobError { Bad }

fn double(n: u64) -> u64 fails { JobError } {
    if n == 0 { fail .Bad }
    n * 2
}

test "wrong catch type" {
    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
        let got = try {
            all {
                double(1)?,
                double(0)?,
            }
        } catch {
            JobError.Bad { .. } => 0u64
        }
        assert got.0 == 0
    }
}
```

Blood reports `type_mismatch`: expected `(u64, u64)`, found `u64`. The fix is to return a tuple from the catch arm, so both paths of the `try` have one type.

```deep-dive label="CONCEPT DEEP DIVE" title="Why the first failure wins"
If two arms fail, the scope still delivers one failure, not two. A second failure would hide the cause the caller needs. If you must collect every failure, do not use `all`: give each arm a `Result` value and return a `Vec` of them, so no arm fails at all.
```

## Practice independently

1. Add a third arm `double(4)?` to the failing test. Which failure does the catch receive?
2. Change `double` so it fails on `n > 3` instead of `n == 0`. Predict which test fails.
3. Replace `all` with two `fork` calls and two `Task.join` calls. Compare how much code you need to cancel the other task on failure.
4. Explain in one sentence why the tuple order does not depend on which arm finished first.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "scope-failures-cancel",
      "kind": "concept",
      "prompt": "One arm of `all` fails. What happens to the other arms?",
      "options": [
        {
          "id": "a",
          "label": "They are cancelled and joined before the failure reaches the caller."
        },
        {
          "id": "b",
          "label": "They keep running after the scope returns."
        },
        {
          "id": "c",
          "label": "They are restarted from the beginning."
        }
      ],
      "correctId": "a",
      "explanation": "A scope owns its tasks. It cannot return while an arm is still running."
    },
    {
      "id": "scope-failures-type",
      "kind": "compile",
      "prompt": "`all { double(1)?, double(0)? }` is inside a `try`. The catch arm returns `0u64`. What does Blood report?",
      "options": [
        {
          "id": "a",
          "label": "`type_mismatch`: the `try` expression has type `(u64, u64)`, but the arm gives `u64`."
        },
        {
          "id": "b",
          "label": "Nothing; the catch arm may have any type."
        },
        {
          "id": "c",
          "label": "`unhandled_failure`, because the arm does not return a failure."
        }
      ],
      "correctId": "a",
      "explanation": "Both paths of a `try` expression must produce the same type."
    },
    {
      "id": "scope-failures-order",
      "kind": "trace",
      "prompt": "Both arms of `all { double(2)?, double(3)? }` succeed. What is `pair.0`?",
      "options": [
        {
          "id": "a",
          "label": "`4`, because the tuple follows the order of the arms."
        },
        {
          "id": "b",
          "label": "Whichever arm finished first."
        },
        {
          "id": "c",
          "label": "`6`, because the last arm is placed first."
        }
      ],
      "correctId": "a",
      "explanation": "The result order is fixed by the source, so it does not depend on the scheduler."
    }
  ]
}
```

```challenge
{
  "id": "scope-failures-edit",
  "filename": "lesson_scope_failures.blood",
  "prompt": "The catch arm returns a single number, but the `all` block returns a pair. Make the arm return the right type.",
  "starterCode": "} catch {\n    JobError.Bad { .. } => 0u64\n}",
  "solutionCode": "} catch {\n    JobError.Bad { .. } => (0u64, 0u64)\n}",
  "note": "Two arms produce a tuple of two values.",
  "hints": [
    "Count the arms inside `all`.",
    "Write the fallback as a pair in parentheses."
  ],
  "passMessage": "The catch arm now matches the type of the `all` block. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "JobError\\.Bad\\s*\\{\\s*\\.\\.\\s*\\}\\s*=>\\s*\\(\\s*0u64\\s*,\\s*0u64\\s*\\)",
      "message": "Return `(0u64, 0u64)` from the catch arm."
    }
  ]
}
```
