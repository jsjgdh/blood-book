---
title: Ordering and sortedness
subtitle: Sorting arranges values according to a comparison.
readTime: 11 MIN READ
---

## The mental model {#mental-model}

Sorting arranges a sequence of values according to a comparison rule. Before calling a sort—or writing one yourself—you need to specify two things precisely:

1. **What does "in order" mean for two values?** Standard ascending sort uses **nondecreasing** order (`a <= b`), which allows duplicate values to sit next to each other. Strict increasing order (`a < b`) forbids duplicates altogether.
2. **What makes a sort output valid?** A sorted output must satisfy **both** properties: every adjacent pair is ordered (`out[i - 1] <= out[i]`), **and** `out` contains the exact same multiset of elements as the input (no dropped, duplicated, or invented values).

## Work through the example {#work-through}

Instead of sorting an entire list at once, start with the smallest building block: a predicate `ordered(a, b)` that checks whether two neighbouring values are already in nondecreasing order.

```blood snippet="lesson_sorting.blood"
```

Notice the three test cases:
- `ordered(2, 7)` is `true` (strictly increasing).
- `ordered(7, 7)` is `true` (ties are allowed in nondecreasing order).
- `ordered(9, 1)` is `false` (an inversion: `9` precedes a smaller value `1`).

## Checking sortedness across a whole slice {#checking-sortedness}

Once you have `ordered(a, b)`, checking whether an entire slice is sorted means verifying `ordered(xs[i - 1], xs[i])` for every adjacent pair. Guard `xs.len() <= 1` first: an empty slice `[]` or a 1-element slice `[42]` has zero adjacent pairs, so it is vacuously sorted.

```blood title="src/is_sorted.blood"
namespace is_sorted_demo

fn ordered(a: u64, b: u64) -> bool { a <= b }

pub fn is_sorted(xs: [u64]) -> bool {
    if xs.len() <= 1 { return true }
    for i in 1..xs.len() {
        if !ordered(xs[i - 1], xs[i]) { return false }
    }
    true
}

test "adjacent pair check handles ties, inversions, and short slices" {
    assert is_sorted([])
    assert is_sorted([42])
    assert is_sorted([1, 2, 2, 5])
    assert !is_sorted([1, 2, 2, 5, 4])
}
```

Trace `is_sorted([1, 2, 2, 5, 4])`:

| `i` | Pair `(xs[i - 1], xs[i])` | `ordered(a, b)` | Action |
| --- | --- | --- | --- |
| `1` | `(1, 2)` | `true` (`1 <= 2`) | continue |
| `2` | `(2, 2)` | `true` (`2 <= 2`, tie allowed) | continue |
| `3` | `(2, 5)` | `true` (`2 <= 5`) | continue |
| `4` | `(5, 4)` | `false` (`5 <= 4` fails) | return `false` immediately |

## Sorting in practice with `Vec.sort` and `std.Ord` {#sorting-in-practice}

For everyday work, `Vec<T>` provides `.sort()` in place whenever `T` implements `std.Ord`. Built-in integers and `str` implement `Ord` automatically. For your own structs, derive `Eq` and `Ord` with `@derive(Eq, Ord)` (fields are compared in declaration order).

```blood title="src/vec_sort.blood"
namespace vec_sort

@derive(Copy, Eq, Ord)
pub struct Score {
    points: u64,
    id: u64,
}

test "in-place sort and derived Ord" {
    let nums: Vec<u64> = [9, 2, 7, 2, 5]
    nums.sort()
    assert nums[0] == 2 && nums[1] == 2 && nums[4] == 9

    let board: Vec<Score> = [
        Score { points: 50, id: 2 },
        Score { points: 20, id: 1 },
        Score { points: 50, id: 1 },
    ]
    board.sort()
    assert board[0].points == 20
    assert board[1].points == 50 && board[1].id == 1
    assert board[2].points == 50 && board[2].id == 2
}
```

Because `nums.sort()` mutates `nums` in place, clone the vector first (`let ranked = nums.clone(); ranked.sort()`) whenever the caller still needs the original order.

### This code does not compile {#compile-error-sort}

Ordering operators (`<`, `<=`, `>`, `>=`) and `Vec.sort()` dispatch through `std.Ord`. If you forget to derive or implement `Ord` on a custom struct, Blood rejects the sort at compile time:

```blood title="bad.blood" status="compile-error"
namespace bad_sort

pub struct Trail {
    name: str,
    miles: u64,
}

test "sorting without Ord fails to compile" {
    let trails: Vec<Trail> = [
        Trail { name: "Oak", miles: 4 },
        Trail { name: "Pine", miles: 2 },
    ]
    // Error: `Trail` does not implement `std.Ord`
    trails.sort()
}
```

Add `@derive(Eq, Ord)` on `Trail` (or sort by a custom key/comparator) to define the ordering explicitly.

```deep-dive label="TESTING DISCIPLINE" title="Why is_sorted alone is never enough to test a sort"
Suppose a buggy sorting function overwrites `[9, 2, 7]` with `[2, 2, 2]`. Calling `is_sorted([2, 2, 2])` returns `true`!

To test a sort thoroughly, check **two** properties together:
1. **Order**: `is_sorted(result)` is `true`.
2. **Preservation**: `result.len() == input.len()`, and every distinct value has the same frequency in `result` as in `input` (for example, by comparing frequency maps).

Only when both properties hold is `result` guaranteed to be a valid sorted permutation of the input.
```

## Practice independently {#practice}

1. Trace `is_sorted` by hand on `[1, 2, 2, 5, 4]`, `[7, 7, 7]`, and `[]`.
2. Write `fn count_inversions_adjacent(xs: [u64]) -> u64` that counts how many adjacent pairs satisfy `xs[i - 1] > xs[i]`. What value does it return on any sorted slice?
3. Define `@derive(Eq, Ord) pub struct Task { priority: u64, title: str }`, put three tasks in a `Vec<Task>`, sort them, and verify that ties in `priority` break alphabetically by `title`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "sorting-concept",
      "kind": "concept",
      "prompt": "Why is equality allowed?",
      "options": [
        {
          "id": "a",
          "label": "Repeated values cannot appear in sorted data."
        },
        {
          "id": "b",
          "label": "Nondecreasing order allows repeated values."
        }
      ],
      "correctId": "b",
      "explanation": "Nondecreasing order allows repeated values. Sorting arranges values according to a comparison. Before implementing a sorting algorithm, specify whether duplicates are allowed and what ordering means. Test a property of the result as well as an example."
    },
    {
      "id": "sorting-empty-slice",
      "kind": "trace",
      "prompt": "What should `is_sorted([])` and `is_sorted([42])` return?",
      "options": [
        {
          "id": "a",
          "label": "`false`, because there are fewer than two elements to compare."
        },
        {
          "id": "b",
          "label": "`true`, because neither slice contains an out-of-order adjacent pair."
        },
        {
          "id": "c",
          "label": "It should trap with `bounds_check`."
        }
      ],
      "correctId": "b",
      "explanation": "Both `[]` and `[42]` have zero adjacent pairs, so no pair violates `xs[i - 1] <= xs[i]`. Both are vacuously sorted."
    },
    {
      "id": "sorting-property-check",
      "kind": "concept",
      "prompt": "A test only asserts `assert is_sorted(output)` after calling a custom sort function. What bug could still slip past that test?",
      "options": [
        {
          "id": "a",
          "label": "The function leaves `[5, 1]` reversed."
        },
        {
          "id": "b",
          "label": "The function replaces `[5, 1, 3]` with `[1, 1, 1]` or returns `[]`."
        },
        {
          "id": "c",
          "label": "The function places `9` before `2`."
        }
      ],
      "correctId": "b",
      "explanation": "`[1, 1, 1]` and `[]` both pass `is_sorted`, even though they lost the original elements. A complete sort check verifies both sortedness and that the output is a permutation of the input."
    }
  ]
}
```

```challenge
{
  "id": "sorting-edit",
  "filename": "lesson_sorting.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_sorting\n\nfn ordered(a: u64, b: u64) -> bool { a < b }\n\ntest \"order\" {\n    assert ordered(2, 7)\n    assert ordered(7, 7)\n    assert !ordered(9, 1)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Instead of sorting here, determine whether a pair is already ordered. This small predicate becomes useful when checking neighbouring elements of a larger result.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_sorting.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_sorting.blood"
}
```
