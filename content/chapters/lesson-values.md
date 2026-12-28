---
title: Division and remainder
subtitle: Values represent information.
readTime: 8 MIN READ
---

## The mental model {#values-practice-mental-model}

Values represent information, and an expression calculates a new value from existing ones—such as `7 + 2`. The type of an expression tells the compiler which operations are meaningful and what shape the result will take.

### Truncating division and the remainder invariant {#division-invariant}

When you divide two whole numbers in Blood, `/` performs **whole-number division** and discards any fractional part: `17 / 5` is `3`, never `3.4`. The remainder operator `%` recovers what was left behind: `17 % 5` is `2`.

For any unsigned dividend `n` and non-zero divisor `d`, the quotient `q = n / d` and remainder `r = n % d` always satisfy two laws together:

1. **Conservation:** `q * d + r == n` (nothing was created or lost).
2. **Range:** `r < d` (if the remainder were `d` or larger, another full group would have fit into `q`).

### Where quotient and remainder show up in real code {#real-world-mod}

Quotient and remainder are a workhorse pair across systems and application programming:

- **Time formatting:** Given `total_secs: u64 = 135`, `total_secs / 60` is `2` minutes and `total_secs % 60` is `15` seconds.
- **Even / odd checks:** `n % 2 == 0` is `true` for even numbers and `false` for odd numbers.
- **Packing into fixed-size batches:** Putting `29` items into crates of `6` fills `29 / 6 == 4` full crates with `29 % 6 == 5` items left over.
- **Circular wrap-around:** Advancing an index inside a ring of length `len` uses `(idx + 1) % len`.

## Work through the example {#values-practice-example}

Imagine `17` rolls shared equally by `5` people. The quotient is `3` and the remainder is `2`. Recombine the two results to check that nothing disappeared.

```blood snippet="lesson_values.blood"
```

Trace how the pair `(rolls / people, rolls % people)` behaves across several inputs, including edge cases where the rolls are fewer than the people or zero:

| `rolls` | `people` | `each = rolls / people` | `left = rolls % people` | `each * people + left == rolls` | `left < people` |
| --- | --- | --- | --- | --- | --- |
| `17` | `5` | `3` | `2` | `3 * 5 + 2 == 17` | `2 < 5` |
| `29` | `6` | `4` | `5` | `4 * 6 + 5 == 29` | `5 < 6` |
| `5` | `5` | `1` | `0` | `1 * 5 + 0 == 5` | `0 < 5` |
| `3` | `5` | `0` | `3` | `0 * 5 + 3 == 3` | `3 < 5` |
| `0` | `5` | `0` | `0` | `0 * 5 + 0 == 0` | `0 < 5` |

## Common mistakes with division {#division-mistakes}

### Mixing integers and floats {#int-float-mismatch}

If you expect `17 / 5` to produce `3.4`, assigning it to an `f64` will not magically switch to floating-point division—Blood catches the mismatch at compile time:

```blood title="int_div_to_float.blood" status="compile-error"
namespace bad_division

test "integer division does not produce f64" {
    let rolls: u64 = 17
    let each: f64 = rolls / 5
    assert each > 3.0
}
```

Blood reports `type_mismatch`: `rolls / 5` has type `u64`, not `f64`. If you genuinely want fractional division, convert both operands explicitly with `.to_f64()` (or start with `f64` values like `17.0 / 5.0`).

### Dividing by zero traps at runtime {#div-by-zero}

Both `/` and `%` require a non-zero right-hand side. Evaluating `rolls / 0` or `rolls % 0` halts immediately with `blood trap: division_by_zero`. Always ensure the divisor is non-zero before dividing.

```deep-dive label="CONCEPT DEEP DIVE" title="Signed division truncates toward zero"
On signed integers (`i64`), `/` truncates toward zero rather than toward negative infinity: `-7i64 / 2i64` is `-3`, and `-7i64 % 2i64` is `-1`. The identity `q * d + r == n` still holds (`(-3) * 2 + (-1) == -7`), which means a negative dividend produces a negative (or zero) remainder. When you need a non-negative remainder—such as indexing into a ring buffer—use unsigned `u64` or adjust negative remainders explicitly.
```

## Practice independently {#values-practice-exercise}

With `29` rolls and `6` people, compute the quotient (`4`) and remainder (`5`) separately. Check both `each * 6 + left == 29` and `left < 6`.

Why do you need *both* checks? Imagine a buggy calculation that produced `each = 3` and `left = 11`: it still satisfies `3 * 6 + 11 == 29`, so the conservation check alone would pass! The second check, `left < 6`, catches that `11` is large enough to hand out another round of rolls.

## Check your understanding {#values-practice-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "values-concept",
      "kind": "concept",
      "prompt": "What is `18 % 5` on `u64`?",
      "options": [
        {
          "id": "a",
          "label": "3"
        },
        {
          "id": "b",
          "label": "3.6"
        },
        {
          "id": "c",
          "label": "15"
        }
      ],
      "correctId": "a",
      "explanation": "Three groups of 5 use 15, leaving a whole-number remainder of 3."
    },
    {
      "id": "values-practice-q2",
      "kind": "concept",
      "prompt": "For `total_secs: u64 = 135`, what do `total_secs / 60` and `total_secs % 60` produce?",
      "options": [
        {
          "id": "a",
          "label": "`2` and `15`"
        },
        {
          "id": "b",
          "label": "`2.25` and `0`"
        },
        {
          "id": "c",
          "label": "`15` and `2`"
        }
      ],
      "correctId": "a",
      "explanation": "`135 / 60` gives 2 full minutes, and `135 % 60` gives the remaining 15 seconds (`2 * 60 + 15 == 135`)."
    },
    {
      "id": "values-practice-q3",
      "kind": "concept",
      "prompt": "Suppose `each = 3` and `left = 11` for `29` rolls and `6` people. Which invariant fails?",
      "options": [
        {
          "id": "a",
          "label": "`each * 6 + left == 29`"
        },
        {
          "id": "b",
          "label": "`left < 6`"
        },
        {
          "id": "c",
          "label": "Neither—both hold."
        }
      ],
      "correctId": "b",
      "explanation": "`3 * 6 + 11` equals `29`, so conservation holds, but `left < 6` fails because `11` still contains another full round of `6`."
    }
  ]
}
```

```challenge
{
  "id": "values-edit",
  "filename": "lesson_values.blood",
  "prompt": "Repair line 6 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_values\n\ntest \"share rolls\" {\n    let rolls: u64 = 17\n    let each = rolls / 5\n    let left = rolls / 5\n    assert each == 3\n    assert left == 2\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Imagine 17 rolls shared equally by 5 people. The quotient is 3 and the remainder is 2. Recombine the two results to check that nothing disappeared.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_values.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 6 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_values.blood"
}
```
