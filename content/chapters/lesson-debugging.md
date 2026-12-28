---
title: Tracing and diagnosing bugs
subtitle: Reproduce a failure with a small, informative input, spot why weak tests hide mistakes, and change one thing at a time.
readTime: 8 MIN READ
---

## The mental model

A **bug** is any gap between what a function is *supposed* to compute and what it *actually* computes. Guessing wildly and editing three lines at once makes bugs harder to understand. Instead, follow a four-step loop:

1. **Reproduce**: write a minimal `test` that fails reliably.
2. **Trace**: walk the values line by line (or wrap a sub-expression in `dbg(...)`) to find the *first* point where the actual value diverges from the expected one.
3. **Fix one thing**: make the smallest edit that closes that divergence.
4. **Keep the test**: leave the failing case in your test suite as a permanent regression guard.

## Work through the example

A rectangle of width `4` and height `3` has area `4 * 3 = 12`.

```blood snippet="lesson_debugging.blood"
```

### Why test choice matters

Suppose someone accidentally wrote `w + h` (addition instead of multiplication), or `w * w` (ignoring `h`). Look at how different test inputs perform at catching those two bugs:

| Test input `(w, h)` | True `w * h` | Bug 1: `w + h` | Bug 2: `w * w` | Verdict |
| --- | --- | --- | --- | --- |
| `(2, 2)` | `4` | `4` *(passes!)* | `4` *(passes!)* | **Weakest test** — hides both bugs |
| `(4, 4)` | `16` | `8` (caught) | `16` *(passes!)* | **Weak** — hides `w * w` |
| `(4, 3)` | `12` | `7` (caught) | `16` (caught) | **Strong** — catches both bugs |
| `(2, 5)` | `10` | `7` (caught) | `4` (caught) | **Strong** — catches both bugs |

A `2 x 2` square is a classic trap in test writing because `2 + 2 == 2 * 2 == 4`. Choosing two distinct numbers greater than `2`—like `(4, 3)` or `(2, 5)`—distinguishes addition, squaring, and multiplication in a single assertion.

### Inspecting an expression with `dbg`

If a helper is longer than one line and you are not sure which intermediate number went wrong, wrap the suspect expression in `dbg(...)` and run `blood test --show-output`:

```blood title="src/trace_probe.blood"
namespace lesson_debugging

fn padded_area(w: u64, h: u64, margin: u64) -> u64 {
    let inner_w = dbg(w + margin * 2)
    let inner_h = dbg(h + margin * 2)
    inner_w * inner_h
}
```

Because `dbg(expr)` returns `expr`, you can add and remove probes without changing the return type of any expression.

### This code does not compile!

Remember to separate compiler diagnostics from logic bugs. If you pass the wrong number of arguments to `area`, `blood check` stops before any test executes:

```blood title="bad.blood" status="compile-error"
namespace lesson_debugging

fn area(w: u64, h: u64) -> u64 { w * h }

test "missing height" {
    assert area(4) == 12
}
```

The compiler reports an argument-count mismatch against `area(w: u64, h: u64)`. Fixing compile-time errors first always gives you a clean baseline for testing logic.

```deep-dive label="CONCEPT DEEP DIVE" title="One change at a time"
When a test fails, resist the urge to refactor nearby code at the same time as fixing the bug. Change one thing, re-run `blood test`, and confirm the test flips from failing to passing for the exact reason you predicted. Once the suite is green, refactor safely with the test watching your back.
```

## Practice independently

Sketch a `2 x 5` rectangle on paper (2 columns, 5 rows = 10 unit squares). Predict what `w + h` returns (`7`) and what `w * w` returns (`4`). Add `assert area(2, 5) == 10` and `assert area(0, 5) == 0` to `lesson_debugging.blood` and verify with `blood test`.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "debugging-concept",
      "kind": "concept",
      "prompt": "Why is a `2`-by-`2` rectangle a weak test for catching `w + h` instead of `w * h`?",
      "options": [
        {
          "id": "a",
          "label": "Because addition and multiplication always produce the same number."
        },
        {
          "id": "b",
          "label": "Because for `(2, 2)`, both `2 + 2` and `2 * 2` evaluate to `4`."
        },
        {
          "id": "c",
          "label": "Because `u64` cannot multiply `2` by `2`."
        }
      ],
      "correctId": "b",
      "explanation": "On `(2, 2)`, `w + h` and `w * h` coincide at `4`, so the test passes even when the wrong operator is used."
    },
    {
      "id": "debugging-q2",
      "kind": "concept",
      "prompt": "Which test input catches *both* `w + h` and `w * w`?",
      "options": [
        {
          "id": "a",
          "label": "`area(4, 4) == 16`"
        },
        {
          "id": "b",
          "label": "`area(0, 0) == 0`"
        },
        {
          "id": "c",
          "label": "`area(4, 3) == 12`"
        }
      ],
      "correctId": "c",
      "explanation": "For `(4, 3)`, `w * h == 12`, while `w + h == 7` and `w * w == 16`, so both bugs fail the assertion immediately."
    },
    {
      "id": "debugging-q3",
      "kind": "concept",
      "prompt": "Why should you keep a test that reproduced a bug even after you fix the bug?",
      "options": [
        {
          "id": "a",
          "label": "As a regression test to ensure a future edit never reintroduces the same mistake."
        },
        {
          "id": "b",
          "label": "Because Blood requires at least two tests per function to compile."
        },
        {
          "id": "c",
          "label": "To make `dbg(...)` print in release builds."
        }
      ],
      "correctId": "a",
      "explanation": "Keeping the minimal failing input as a permanent regression test protects the fix across future refactors."
    }
  ]
}
```

```challenge
{
  "id": "debugging-edit",
  "filename": "lesson_debugging.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_debugging\n\nfn area(w: u64, h: u64) -> u64 { w + h }\n\ntest \"rectangle\" { assert area(4, 3) == 12 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A rectangle has width 4 and height 3. Area multiplies them. A test that happens to use 2 and 2 cannot distinguish addition from multiplication, so choose a more informative input.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_debugging.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_debugging.blood"
}
```
