---
title: Can your test catch a bug?
subtitle: Compare versions of a fee calculation, test them against deliberate faults, and find the smallest boundary input that exposes a mistake.
readTime: 9 MIN READ
---

## Write the rule in plain words

At the mountain hut, an empty meal order is free. Every order with a positive amount costs a flat fee of two coins—whether you buy one meal or ten. Before reading any code, fill in the expected fee in your head:

| Order size (`amount`) | Expected fee | Why |
| --- | --- | --- |
| `0` | `0` | Empty order is free. |
| `1` | `2` | Smallest positive order; flat fee applies. |
| `10` | `2` | Larger positive order; flat fee still applies. |

Now read the Blood implementation and its test:

```blood snippet="lesson_first_test.blood"
```

### Reading an `if`/`else` expression

Look closely at line 3:

`fn fee(amount: u64) -> u64 { if amount == 0 { 0 } else { 2 } }`

In Blood, `if`/`else` is an **expression** that evaluates to a value:

- If `amount == 0` is `true`, the expression evaluates to `0`.
- Otherwise (`else`), it evaluates to `2`.
- Because `if ... else ...` is the final expression in `fee`'s body, its value is returned directly as a `u64`.

Notice too that `test "fees"` contains two `assert` lines inside one test block. Blood runs them from top to bottom and stops at the first assertion that fails.

## An incomplete `if`: a compile error

What happens if you try to omit the `else` branch from `fee`?

```blood title="bad_fee.blood" status="compile-error"
namespace bad_lesson_first_test

fn fee(amount: u64) -> u64 {
    if amount == 0 { 0 }
}
```

This code does not compile! Because `fee` promises `-> u64`, every possible path through the function must produce a `u64`. An `if` without an `else` produces `()` (the empty unit value) when the condition is false, which does not match `u64`. Always provide an `else` branch returning the same type when using `if` to compute a value.

## Try to fool the test

Suppose someone accidentally breaks `fee` in one of two ways—either always charging `2`, or always charging `0`. Trace both broken versions against the two assertions in `lesson_first_test.blood`:

| Version of `fee` | `fee(0)` | `fee(10)` | Which assertion catches it? |
| --- | --- | --- | --- |
| The stated rule (`if amount == 0 { 0 } else { 2 }`) | `0` | `2` | Neither (both pass) |
| Mutant A: always charge `2` (`{ 2 }`) | `2` | `2` | First (`assert fee(0) == 0` fails) |
| Mutant B: always charge `0` (`{ 0 }`) | `0` | `0` | Second (`assert fee(10) == 2` fails) |

Try this in your `practice` library. Save the snippet as `lesson_first_test.blood`, run the test, then temporarily replace the body of `fee` with `{ 2 }` and run it again:

```terminal title="Run the fee test before and after breaking it"
blood test -k fees
```

When `fee` always returns `2`, `assert fee(0) == 0` fails immediately and confirms the first assertion is pulling its weight. Restore the original `if amount == 0 { 0 } else { 2 }` body before continuing.

## Find a bug that slips through

### Boundary values and mutation testing

Now imagine a subtler bug: someone writes `if amount < 2 { 0 } else { 2 }`, making both `0` and `1` free. Trace what happens on every input:

| Input (`amount`) | Correct rule | Buggy rule (`amount < 2`) | Existing test checks this? |
| --- | --- | --- | --- |
| `0` | `0` | `0` | Yes — passes! |
| `1` | `2` | `0` | **No — bug slips through!** |
| `2` | `2` | `2` | No |
| `10` | `2` | `2` | Yes — passes! |

Both existing assertions (`fee(0) == 0` and `fee(10) == 2`) still pass, even though the function is wrong! The smallest order that exposes this mistake is `amount = 1`—right on the **boundary** where the rule switches from free to paid. Adding `assert fee(1) == 2` closes that gap immediately.

```deep-dive label="MUTATION TESTING" title="Breaking your own code on purpose"
Introducing a small, realistic fault (a **mutant**) to see whether your tests catch it is called **mutation testing**. If a mutant survives every assertion, your suite has a blind spot—usually at a boundary like `0`, `1`, or the exact threshold of an `if` condition. You can practice mutation testing on paper right now, and later in the book you will meet Blood's `verify` package (`verify.breaks`), which automates this exact idea.
```

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "first-test-concept",
      "kind": "concept",
      "prompt": "What should you do first when an assertion fails?",
      "options": [
        {
          "id": "a",
          "label": "Investigate both the stated requirement and the implementation before editing the assertion."
        },
        {
          "id": "b",
          "label": "Always change the assertion to match whatever the function returned."
        },
        {
          "id": "c",
          "label": "Delete the failing assertion so the suite turns green."
        }
      ],
      "correctId": "a",
      "explanation": "An empty order must cost `0` under the stated rule. Changing the assertion to accept `2` would silence the test and ship the bug."
    },
    {
      "id": "first-test-practice-q2",
      "kind": "concept",
      "prompt": "Which single assertion catches the mutant `if amount < 2 { 0 } else { 2 }`?",
      "options": [
        {
          "id": "a",
          "label": "`assert fee(0) == 0`"
        },
        {
          "id": "b",
          "label": "`assert fee(1) == 2`"
        },
        {
          "id": "c",
          "label": "`assert fee(100) == 2`"
        }
      ],
      "correctId": "b",
      "explanation": "For `amount = 1`, the mutant returns `0` instead of `2`. Both `0` and `100` return the same result under the mutant and the real rule."
    },
    {
      "id": "first-test-practice-q3",
      "kind": "concept",
      "prompt": "Why does `fn fee(amount: u64) -> u64 { if amount == 0 { 0 } }` fail to compile?",
      "options": [
        {
          "id": "a",
          "label": "Because `if` cannot compare `u64` values."
        },
        {
          "id": "b",
          "label": "Because without an `else` branch, the false path does not return a `u64`."
        },
        {
          "id": "c",
          "label": "Because `fee` is missing `pub`."
        }
      ],
      "correctId": "b",
      "explanation": "Every path through a function returning `u64` must produce a `u64`. An `if` used as a value needs a matching `else` branch."
    }
  ]
}
```

```challenge
{
  "id": "first-test-edit",
  "filename": "lesson_first_test.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_first_test\n\nfn fee(amount: u64) -> u64 { if amount == 1 { 0 } else { 2 } }\n\ntest \"fees\" {\n    assert fee(0) == 0\n    assert fee(10) == 2\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Check the minimum and normal cases for a fee calculation. A change that breaks either requirement should fail the matching assertion.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test -k fees",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_first_test.blood"
}
```
