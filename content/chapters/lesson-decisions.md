---
title: Choosing with if
subtitle: An if expression evaluates a condition, selects one branch and produces the branch value.
readTime: 8 MIN READ
---

## The mental model {#choosing-if-mental-model}

An `if` expression evaluates a `bool` condition, executes **only** the selected branch, and produces that branch's final value.

### Expressions vs. statements {#expr-vs-stmt}

In older statement-oriented languages, you often have to declare a placeholder variable before an `if` and overwrite it inside each branch:

- Declare `fee = 0` (a dummy placeholder).
- If `total >= 100`, set `fee = 0`.
- Else set `fee = 5`.

In Blood, `if` produces a value directly. You can return an `if` expression straight from a function or bind it straight to a `let` variable. Because there is no dummy placeholder, you can never accidentally forget to assign a branch.

### Both branches must agree on a type {#branch-type-agreement}

Whenever an `if` expression yields a value, every branch must produce the same type, and an `else` branch must be present. If the branches disagree, Blood stops at compile time with `type_mismatch`:

```blood title="branch_type_mismatch.blood" status="compile-error"
namespace bad_shipping

fn shipping(total: u64) -> u64 {
    if total >= 100 { "free" } else { 5 }
}
```

Omitting `else` when a `u64` is expected also fails with `type_mismatch`, because an `if` without an `else` evaluates to `()` (the unit type) when the condition is `false`:

```blood title="missing_else.blood" status="compile-error"
namespace missing_else

fn shipping(total: u64) -> u64 {
    if total >= 100 { 0 }
}
```

## Work through the example {#choosing-if-example}

A store offers free shipping (`0`) on orders of `100` or more, and charges a flat fee of `5` on smaller orders. Work out the expected fee for `99` and `100` before reading the assertions.

```blood snippet="lesson_decisions.blood"
```

Trace `shipping(total)` across the boundary:

| `total` | `total >= 100` | Branch executed | Returned fee |
| --- | --- | --- | --- |
| `0` | `false` | `else` (`5`) | `5` |
| `99` | `false` | `else` (`5`) | `5` |
| `100` | `true` | `if` (`0`) | `0` |
| `101` | `true` | `if` (`0`) | `0` |

Notice how `shipping(100)` executes only `{ 0 }`—the `else` branch `{ 5 }` is skipped completely.

## Using `if` inside `let` bindings {#if-in-let}

Because `if` is an expression, you can bind its result directly to a local name and use it in a larger calculation, including multi-tier rules with `else if`:

```blood title="tiered_shipping.blood"
namespace tiered_shipping

fn order_total(subtotal: u64) -> u64 {
    let fee: u64 = if subtotal >= 100 {
        0
    } else if subtotal >= 50 {
        3
    } else {
        5
    }
    subtotal + fee
}

test "tiered shipping totals" {
    assert order_total(40) == 45
    assert order_total(50) == 53
    assert order_total(100) == 100
}
```

```deep-dive label="SYNTAX NOTE" title="Parenthesizing brace expressions in if headers"
Because `{` starts the body of an `if` branch, Blood requires parentheses around any brace-delimited expression (such as a struct literal) that appears directly inside an `if` condition—for example `if (Point { x: 0, y: 0 }) == origin { ... }`. Plain comparisons like `if total >= 100 { ... }` do not need parentheses around the condition.
```

## Practice independently {#choosing-if-practice}

Add test cases just below (`99`), exactly at (`100`), and just above (`101`) the free-shipping threshold.

Now run a quick thought experiment: suppose you lowered the free-shipping threshold from `100` to `0` (`if total >= 0 { 0 } else { 5 }`). Since `total` has type `u64`, how many unsigned values still pay a fee? **Zero**—every `u64` is greater than or equal to `0`, so the `else` branch can never be reached!

## Check your understanding {#choosing-if-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "decisions-concept",
      "kind": "concept",
      "prompt": "In `shipping(100)`, which branch executes?",
      "options": [
        {
          "id": "a",
          "label": "Only the first (`if`) branch."
        },
        {
          "id": "b",
          "label": "Both branches, and the first result is kept."
        },
        {
          "id": "c",
          "label": "Only the `else` branch."
        }
      ],
      "correctId": "a",
      "explanation": "Because `100 >= 100` is `true`, Blood evaluates only the `if` branch (`0`) and never executes the `else` branch."
    },
    {
      "id": "decisions-practice-q2",
      "kind": "concept",
      "prompt": "Why does `let fee: u64 = if total >= 100 { 0 }` fail to compile?",
      "options": [
        {
          "id": "a",
          "label": "An `if` expression cannot appear on the right side of `let`."
        },
        {
          "id": "b",
          "label": "Without an `else` branch, the false path has no `u64` value (`type_mismatch`)."
        },
        {
          "id": "c",
          "label": "`0` must be written as `0i64`."
        }
      ],
      "correctId": "b",
      "explanation": "Every path of a value-producing `if` expression must supply the expected type. Add `else { 5 }` so both paths yield a `u64`."
    },
    {
      "id": "decisions-practice-q3",
      "kind": "concept",
      "prompt": "In `order_total(50)` with the tiered rule (`>= 100` -> `0`, `>= 50` -> `3`, else `5`), what does `order_total(50)` return?",
      "options": [
        {
          "id": "a",
          "label": "`50`"
        },
        {
          "id": "b",
          "label": "`53`"
        },
        {
          "id": "c",
          "label": "`55`"
        }
      ],
      "correctId": "b",
      "explanation": "`50 >= 100` is false, `50 >= 50` is true so `fee` is `3`, and `50 + 3` returns `53`."
    }
  ]
}
```

```challenge
{
  "id": "decisions-edit",
  "filename": "lesson_decisions.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_decisions\n\nfn shipping(total: u64) -> u64 {\n    if total > 100 { 0 } else { 5 }\n}\n\ntest \"shipping\" {\n    assert shipping(99) == 5\n    assert shipping(100) == 0\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A shipping rule charges nothing for purchases of 100 or more. Work out the fee for 99 before looking at the test.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_decisions.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_decisions.blood"
}
```
