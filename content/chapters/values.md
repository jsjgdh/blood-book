---
title: Values and arithmetic
subtitle: Use whole numbers, text and truth values to plan a hiking group’s lunch.
readTime: 10 MIN READ
---

## Share seventeen rolls {#share-rolls}

Five hikers sit down at a picnic table with seventeen bread rolls. They want to split the supply equally and see how many rolls are left in the basket. Give everyone three, and two remain.

Notice that the answer is **two** numbers because we asked two separate questions: *how many whole rolls does each hiker get?* and *how many rolls are left over?* In Blood, whole-number division `/` answers the first question, and the remainder operator `%` answers the second.

```blood snippet="values.blood"
```

Read the test from top to bottom. Every `let` line introduces a local name and binds it to a value:

- `rolls` holds `17` and `people` holds `5`, both annotated as `u64`.
- `each` is computed from `rolls / people`. Because both operands are `u64`, Blood infers that `each` is also `u64`.
- `left` is computed from `rolls % people`, also `u64`.
- `exact` compares `left` against `0` with `==`, producing a `bool` (`false`).
- The four `assert` lines verify each result and check that multiplying `each * people` and adding `left` reconstructs the original `17` rolls.

## Follow the types {#follow-types}

Every value in Blood has a static **type**—a contract checked before the program ever runs that tells the compiler which operations are valid and how many bytes the value occupies.

### Literals and type inference {#literals-inference}

A **literal** is a value written directly in source code: `17` is a number, `"17"` is text, and `true` is a Boolean. Although `17` and `"17"` look almost identical to human eyes, they have completely different types and capabilities. You can divide `17` by `5`, but you cannot divide `"17"` by `5`.

When you bind a numeric literal, Blood needs enough context to know which numeric type you want. You can provide that context with a type annotation (`let rolls: u64 = 17`), a type suffix (`17u64`), or by using the value where a specific type is already expected (such as passing it to a function parameter). If a literal has no type context at all, Blood refuses to guess:

```blood title="untyped_literal.blood" status="compile-error"
namespace bad_literal

test "missing type on literal" {
    let rolls = 17
    assert rolls == 17
}
```

Blood rejects this with `untyped_literal` because `17` could fit in `u8`, `u16`, `u32`, `u64`, `i8`, `i16`, `i32`, or `i64`. Fix it by annotating the binding (`let rolls: u64 = 17`) or suffixing the literal (`let rolls = 17u64`). Once `rolls` has a concrete type, expressions built from it—like `let each = rolls / people`—infer their types automatically.

### Scalar types at a glance {#scalar-types}

A **Boolean** has just two possible values, `true` and `false`. Try reading `rolls % people == 0` aloud as “is there nothing left over?”

| Expression | Value | Type | Meaning |
| --- | --- | --- | --- |
| `17 / 5` (on `u64`) | `3` | `u64` | Whole-number quotient |
| `17 % 5` (on `u64`) | `2` | `u64` | Remainder after whole division |
| `17 > 5` | `true` | `bool` | Comparison result |
| `"17"` | the characters `1` and `7` | `str` | UTF-8 text |
| `3.5` (with `f64`) | `3.5` | `f64` | 64-bit floating-point number |

In `u64`, the `u` stands for **unsigned**, meaning the number cannot go below zero. The `64` tells you how many binary digits (bits) it uses. Blood provides four unsigned widths (`u8`, `u16`, `u32`, `u64`) and four signed widths (`i8`, `i16`, `i32`, `i64`). Use a signed type such as `i64` for values that can be negative, like elevation changes or below-zero temperatures.

For decimal measurements such as distances or sensor readings, Blood provides `f32` and `f64`. Floating-point multiplication and addition are never silently fused—`a * b + c` always rounds twice for predictable cross-platform results (use `std.f64.fma(a, b, c)` when you specifically want a single fused multiply-add). For money, avoid floating-point altogether and store whole cents in an integer so rounding errors never creep into balances.

## Choose the order {#choose-order}

Multiplication (`*`), division (`/`), and remainder (`%`) bind more tightly than addition (`+`) and subtraction (`-`). That means `2 + 3 * 4` evaluates the multiplication first (`3 * 4 = 12`) and then adds `2`, giving `14`. If you want addition first, group it with parentheses: `(2 + 3) * 4` gives `20`.

| Expression | Grouping | Result |
| --- | --- | --- |
| `2 + 3 * 4` | `2 + (3 * 4)` | `14` |
| `(2 + 3) * 4` | `(2 + 3) * 4` | `20` |
| `17 / 5 * 5 + 17 % 5` | `((17 / 5) * 5) + (17 % 5)` | `17` |
| `3 / 5 * 5 + 3 % 5` | `((3 / 5) * 5) + (3 % 5)` | `3` |

In the final assertion of `values.blood`, `each * people + left == rolls` multiplies first and adds the remainder second. Change `17` to `3` in your head: `3 / 5` is `0`, `3 % 5` is `3`, and `0 * 5 + 3` still equals `3`. Everyone gets zero whole rolls, three remain in the basket, and the conservation law still holds.

```deep-dive label="SAFETY BY DEFAULT" title="Checked arithmetic traps on overflow"
In Blood, `+`, `-`, `*`, and unary `-` are **checked at runtime** in every build. If an addition or subtraction would exceed the type's range—such as subtracting `1` from `0u64` or adding `1` to `255u8`—the program immediately stops with `blood trap: integer_overflow` instead of silently wrapping around to a bogus number. When you deliberately want modular wrap-around arithmetic (for example, in a hash function or ring buffer), opt in explicitly with `@overflow(wrap)`.
```

## Find the forbidden input {#forbidden-input}

What happens if five hikers cancel and `people` is `0`? Zero is a perfectly valid `u64`, so the type checker cannot reject `let people: u64 = 0`. Yet dividing by zero has no mathematical answer:

```blood title="zero_hikers.blood"
namespace picnic_zero

test "dividing by zero traps at runtime" {
    let rolls: u64 = 17
    let people: u64 = 0
    // Running this line stops with: blood trap: division_by_zero
    let each = rolls / people
    assert each == 0
}
```

When Blood executes `rolls / people` with `people == 0`, it halts cleanly with `blood trap: division_by_zero` (exiting with status `101` in a built program, or failing the test in `blood test`). Even when a value fits its type, an operation can have a narrower set of valid inputs. Document that precondition now—in [Making decisions](#ch/decisions) you will check `people == 0` before dividing.

## Checkpoint {#values-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "values-0",
      "kind": "concept",
      "prompt": "What is `20 % 5`?",
      "options": [
        {
          "id": "a",
          "label": "0"
        },
        {
          "id": "b",
          "label": "4"
        },
        {
          "id": "c",
          "label": "5"
        }
      ],
      "correctId": "a",
      "explanation": "Four complete groups of 5 use all 20 items, leaving a remainder of 0."
    },
    {
      "id": "values-1",
      "kind": "concept",
      "prompt": "Which type could represent a temperature below zero?",
      "options": [
        {
          "id": "a",
          "label": "A `u64`"
        },
        {
          "id": "b",
          "label": "An `i64`"
        },
        {
          "id": "c",
          "label": "A `bool`"
        }
      ],
      "correctId": "b",
      "explanation": "Signed integers (`i8` through `i64`) store negative and positive whole numbers; unsigned integers start at 0."
    },
    {
      "id": "values-q3",
      "kind": "concept",
      "prompt": "Why does Blood reject `let n = 10` when `n` is never used with a typed operation?",
      "options": [
        {
          "id": "a",
          "label": "Local variables cannot hold numbers."
        },
        {
          "id": "b",
          "label": "The compiler refuses to guess an integer width (`untyped_literal`) without an annotation or suffix."
        },
        {
          "id": "c",
          "label": "The literal `10` overflows `u8`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood requires a concrete numeric type via annotation (`let n: u64 = 10`), suffix (`10u64`), or surrounding type context."
    }
  ]
}
```

```challenge
{
  "id": "edit-values",
  "filename": "values.blood",
  "prompt": "Calculate the leftovers using the two existing names.",
  "starterCode": "let left = rolls / people",
  "solutionCode": "let left = rolls % people",
  "note": "Use the remainder operator between rolls and people.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use the remainder operator between rolls and people."
    }
  ]
}
```
