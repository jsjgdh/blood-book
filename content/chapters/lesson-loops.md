---
title: Repeating work with for
subtitle: Walk integer ranges and collections with `for`, trace accumulators step by step, and avoid off-by-one traps.
readTime: 9 MIN READ
---

## The mental model

A `for` loop executes a block once for each item in a sequence. The simplest sequence is an integer **range**:

- `0..n` starts at `0` and stops **before** `n` (exclusive upper bound). It produces exactly `n` values: `0, 1, ..., n - 1`.
- `0..=n` starts at `0` and **includes** `n` (inclusive upper bound). It produces `n + 1` values: `0, 1, ..., n`.

To combine values across iterations, you declare an **accumulator** before the loop and update it inside the body. Because the accumulator lives outside the loop's braces, its final value survives when the loop finishes.

## Work through the example

Our goal is to sum all non-negative integers strictly below `n`. For `n = 4`, those integers are `0`, `1`, `2`, and `3`, and their sum is `6`.

```blood snippet="lesson_loops.blood"
```

Let's trace `sum_below(4)` iteration by iteration:

| Iteration | `i` | `total` on entry | `total = total + i` | `total` on exit |
| --- | --- | --- | --- | --- |
| 1 | 0 | 0 | `0 + 0` | 0 |
| 2 | 1 | 0 | `0 + 1` | 1 |
| 3 | 2 | 1 | `1 + 2` | 3 |
| 4 | 3 | 3 | `3 + 3` | 6 |

After `i = 3`, the range `0..4` is exhausted. The loop exits and `sum_below` returns `6`.

### Comparing `0..n` and `0..=n`

Notice how easy it is to slip an `=` into the range operator and change the meaning of the function. Compare what happens on the exact same inputs:

| Input `n` | `0..n` values | `sum_below(n)` with `0..n` | `0..=n` values | Result with `0..=n` |
| --- | --- | --- | --- | --- |
| `0` | *(none)* | `0` (0 additions) | `0` | `0` (1 addition) |
| `1` | `0` | `0` (1 addition) | `0, 1` | `1` (2 additions) |
| `4` | `0, 1, 2, 3` | `6` (4 additions) | `0, 1, 2, 3, 4` | `10` (5 additions) |

Look closely at row `n = 0`: both ranges return `0`, so a test that only checks `sum_below(0) == 0` would **not** catch an accidental `0..=n`. Testing `sum_below(4) == 6` (or even `sum_below(1) == 0`) immediately exposes the extra iteration.

### A number is not a sequence

`for` walks a sequence. A bare number is not one. Write `for i in 4` and the compiler refuses the file:

```blood title="bad.blood" status="compile-error"
namespace lesson_loops

fn bad_sum() -> u64 {
    let total: u64 = 0
    for i in 4 {
        total = total + i
    }
    total
}
```

Blood reports `untyped_literal` on `4`: the literal has no type from its slot, because the right-hand side of `in` must be a range or a collection. Write `0..4` or `0..=4`.

```deep-dive label="TYING THE LITERAL" title="Why `0..4` is accepted"
A bare `4` stands alone, so nothing fixes its width. Inside `0..4` the range gives the literal a slot, and Blood accepts it. In `0..n`, the parameter `n: u64` also fixes the type of `i`. Keep the annotation on the accumulator (`let total: u64 = 0`) anyway: it tells the reader the exact width at the line where the value first exists.
```

## Walking collections with `for`

Ranges are not the only thing `for` can walk. Blood's `for` loop works directly on arrays, slices, and `Vec<T>` values with three explicit ownership modes—no `.iter()` calls needed:

| Syntax | Mode | What happens to the collection |
| --- | --- | --- |
| `for x in xs { ... }` | Read borrow | Reads each element without copying or consuming `xs` |
| `for x in mut xs { ... }` | Mutable borrow | Edits elements of `xs` in place |
| `for x in move xs { ... }` | Move (consume) | Takes ownership of each element; drains `xs` |

```blood title="src/walk_vec.blood"
namespace lesson_loops

fn double_all(mut xs: Vec<u64>) {
    for x in mut xs {
        x = x * 2
    }
}

fn sum_all(xs: Vec<u64>) -> u64 {
    let total: u64 = 0
    for x in xs {
        total += x
    }
    total
}

test "borrow and mutate a Vec in for loops" {
    let nums: Vec<u64> = [1, 2, 3]
    double_all(mut nums)
    assert sum_all(nums) == 12
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Why Blood has no .iter() boilerplate"
In Blood, `for` directly walks ranges, arrays, slices, `Vec`s, and `std.Iter` values, and its ownership mode (`in xs`, `in mut xs`, `in move xs`) is written right in the header. For specialized views—such as characters of a string (`text.chars()`) or keys of a map (`map.keys_view()`)—you call the explicit view method so any allocation or cloning stays visible.
```

## Practice independently

Try bounds `0`, `1`, and `5` with `sum_below`. For each input, write down both the **number of additions** and the **final sum**:

- `sum_below(0)`: 0 additions, sum `0`
- `sum_below(1)`: 1 addition (`0 + 0`), sum `0`
- `sum_below(5)`: 5 additions (`0 + 1 + 2 + 3 + 4`), sum `10`

Notice that `sum_below(0)` and `sum_below(1)` produce the same final sum (`0`), even though their iteration counts differ. Now write a variant `sum_through(n: u64) -> u64` that uses `0..=n` and add tests comparing `sum_below(4)` and `sum_through(4)`.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "loops-concept",
      "kind": "concept",
      "prompt": "In `sum_below(n)` with `for i in 0..n`, how many iterations occur when `n` is `0`?",
      "options": [
        {
          "id": "a",
          "label": "None."
        },
        {
          "id": "b",
          "label": "One."
        },
        {
          "id": "c",
          "label": "It traps at runtime."
        }
      ],
      "correctId": "a",
      "explanation": "None. `0..0` has an excluded upper bound equal to its start, so the range is empty and the loop body executes zero times."
    },
    {
      "id": "loops-q2",
      "kind": "trace",
      "prompt": "What does `sum_below(5)` return with `for i in 0..n`?",
      "options": [
        {
          "id": "a",
          "label": "15"
        },
        {
          "id": "b",
          "label": "10"
        },
        {
          "id": "c",
          "label": "6"
        }
      ],
      "correctId": "b",
      "explanation": "`0..5` visits `0, 1, 2, 3, 4`. Their sum is `0 + 1 + 2 + 3 + 4 = 10` (`5` is excluded)."
    },
    {
      "id": "loops-q3",
      "kind": "concept",
      "prompt": "How do you modify each element of a `Vec<u64>` named `scores` in place inside a `for` loop?",
      "options": [
        {
          "id": "a",
          "label": "`for x in scores.iter() { x += 1 }`"
        },
        {
          "id": "b",
          "label": "`for x in mut scores { x += 1 }`"
        },
        {
          "id": "c",
          "label": "`for x in move scores { x += 1 }`"
        }
      ],
      "correctId": "b",
      "explanation": "`for x in mut scores` borrows each element mutably in place. `move` consumes the vector instead, and Blood does not use `.iter()`."
    }
  ]
}
```

```challenge
{
  "id": "loops-edit",
  "filename": "lesson_loops.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_loops\n\nfn sum_below(n: u64) -> u64 {\n    let total: u64 = 0\n    for i in 0..=n { total = total + i }\n    total\n}\n\ntest \"sum\" { assert sum_below(4) == 6 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Sum the integers below 4. The iteration values are 0, 1, 2 and 3; the running totals are 0, 1, 3 and 6.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_loops.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_loops.blood"
}
```
