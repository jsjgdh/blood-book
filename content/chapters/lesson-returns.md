---
title: Return values and expressions
subtitle: Return values from expression blocks, compose small helpers cleanly, and trace integer division at boundaries.
readTime: 9 MIN READ
---

## The mental model

In Blood, **blocks are expressions**. The final expression inside `{ ... }` automatically becomes the value of the block—and therefore the return value of the function—without needing a `return` keyword or a trailing semicolon.

Returning a value instead of printing it directly to the screen is what lets functions **compose**. When `discount(n)` returns a `u64`, any other function can feed that number straight into subtraction, formatting, logging, or an `assert` in a test.

## Work through the example

Here we split a price calculation into two tiny functions: `discount` computes 10% off using integer division, and `final_price` subtracts that discount from the original price.

```blood snippet="lesson_returns.blood"
```

Trace `final_price(100)` step by step:

1. The test calls `final_price(100)`.
2. Inside `final_price`, `n` is `100`. To evaluate `n - discount(n)`, Blood first evaluates `discount(100)`.
3. Inside `discount`, `100 / 10` evaluates to `10` and returns `10` to `final_price`.
4. Back in `final_price`, `100 - 10` evaluates to `90`, which is the final expression of the block and therefore the return value.
5. `assert final_price(100) == 90` passes.

Notice that `final_price` does not know *how* `discount` calculates its result—only that it takes a `u64` and returns a `u64`. If the store changes its discount from 10% to 15% later, you edit `discount` in one place and every caller picks up the new rule.

### Tracing integer division at boundaries

Because `u64` holds whole numbers, `n / 10` truncates any fractional remainder toward zero. Look at what happens around `10`:

| Input `n` | `discount(n)` (`n / 10`) | `final_price(n)` (`n - discount(n)`) | Note |
| --- | --- | --- | --- |
| `9` | `0` | `9` | Remainder 9 is discarded |
| `10` | `1` | `9` | Discount jumps from 0 to 1 |
| `11` | `1` | `10` | Same discount as 10 |
| `19` | `1` | `18` | Still 1 |
| `20` | `2` | `18` | Jumps again; `19` and `20` both yield `18` |
| `100` | `10` | `90` | Exact multiple of 10 |

Two different inputs—`9` and `10`—produce the exact same final price (`9`) because the discount jumps in steps of 1 at every multiple of 10. Checking boundary inputs like `9`, `10`, and `11` before shipping reveals this behavior immediately.

## Early `return` and unit `()` functions

Use the final expression for the normal exit path, and reserve the `return` keyword for **early exits** (such as guard clauses at the top of a function):

```blood title="src/early_return.blood"
namespace lesson_returns

fn capped_discount(n: u64) -> u64 {
    if n < 10 { return 0 }
    let d = n / 10
    if d > 50 { 50 } else { d }
}

test "guard clause and expression return" {
    assert capped_discount(5) == 0
    assert capped_discount(100) == 10
    assert capped_discount(900) == 50
}
```

When a function performs an action and returns nothing meaningful—the unit type `()`—omit `-> ()` from the signature, and use a bare `return` if you need to exit early.

### This code does not compile!

If a function's signature promises `-> u64`, every exit path must evaluate to a `u64`. Returning a mismatched type—or forgetting to declare `-> u64` when returning a number—triggers a compile-time `type_mismatch`:

```blood title="bad.blood" status="compile-error"
namespace lesson_returns

fn discount(n: u64) {
    n / 10
}

test "missing return type" {
    assert discount(100) == 10
}
```

Because `discount` omitted `-> u64`, Blood treats its return type as `()` (unit). The body evaluates to `u64`, so the compiler immediately flags the mismatch between the declared signature and the returned expression.

```deep-dive label="CONCEPT DEEP DIVE" title="Why pure return values beat print-and-forget helpers"
Beginners often write functions that compute a number and immediately print it with `Stdio.write_out`. Once you print a value, you cannot easily add tax to it, compare it in an `assert`, or reuse it in a web handler. Keeping calculations pure (`fn f(x: u64) -> u64`) and letting `main` handle printing separates *what to compute* from *where to display it*.
```

## Practice independently

1. Add tests to `lesson_returns.blood` for `final_price(9)`, `final_price(10)`, and `final_price(11)`.
2. Write a third helper `taxed_price(n: u64) -> u64` that takes `final_price(n)` and adds 5% tax (`price + price / 20`). Trace `taxed_price(100)` on paper before running `blood test`.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "returns-concept",
      "kind": "concept",
      "prompt": "Does `final_price` need to know *how* `discount` calculates its result?",
      "options": [
        {
          "id": "a",
          "label": "Only its contract (input/output types) and documented behaviour."
        },
        {
          "id": "b",
          "label": "It must duplicate the `discount` function body."
        },
        {
          "id": "c",
          "label": "It must share a global variable with `discount`."
        }
      ],
      "correctId": "a",
      "explanation": "Callers depend only on a helper's signature and behaviour, which lets you change the implementation in one place without rewriting callers."
    },
    {
      "id": "returns-q2",
      "kind": "trace",
      "prompt": "What are `final_price(9)` and `final_price(10)`?",
      "options": [
        {
          "id": "a",
          "label": "`8` and `9`"
        },
        {
          "id": "b",
          "label": "`9` and `9`"
        },
        {
          "id": "c",
          "label": "`9` and `10`"
        }
      ],
      "correctId": "b",
      "explanation": "Integer division truncates: `9 / 10 == 0` so `9 - 0 == 9`, while `10 / 10 == 1` so `10 - 1 == 9`."
    },
    {
      "id": "returns-q3",
      "kind": "compile",
      "prompt": "What happens if you write `fn double(n: u64) { n * 2 }` without `-> u64`?",
      "options": [
        {
          "id": "a",
          "label": "Blood infers `-> u64` automatically."
        },
        {
          "id": "b",
          "label": "It fails to compile because omitting `-> T` means the function returns `()`, not `u64`."
        },
        {
          "id": "c",
          "label": "It compiles and returns `0`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood requires explicit return types for non-unit functions so every function's contract is readable from its signature alone."
    }
  ]
}
```

```challenge
{
  "id": "returns-edit",
  "filename": "lesson_returns.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_returns\n\nfn discount(n: u64) -> u64 { n / 10 }\nfn final_price(n: u64) -> u64 { discount(n) }\n\ntest \"discount\" { assert final_price(100) == 90 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "First calculate a discount amount. Use that returned value to compute a final price in another function. The small example assumes exact integer amounts.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_returns.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_returns.blood"
}
```
