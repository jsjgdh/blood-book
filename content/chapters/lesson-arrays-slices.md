---
title: Arrays and borrowed slices
subtitle: An array stores a fixed number of elements of one type.
readTime: 11 MIN READ
---

## The mental model {#mental-model}

An array `[T; N]` stores a fixed number of elements of one type `T`, laid out back-to-back in memory with its length `N` baked into the type itself. Because `N` is known at compile time, an array lives right where you declare it—on the stack or inline inside a struct—with zero heap allocation.

A slice `[T]` is different: it is a **borrowed view** into any contiguous sequence of `T` values, regardless of how many elements there are or who owns the backing storage. A function that accepts `xs: [u64]` can read a 3-element array, a 100-element array, a growable `Vec<u64>`, or a sub-range in the middle of either one, all without copying a single element or taking ownership from the caller.

## Fixed-size arrays vs. borrowed slices {#arrays-vs-slices}

You write an array literal with square brackets, and its length becomes part of its type:

```blood title="src/array_basics.blood"
namespace array_basics

test "fixed arrays carry their length in the type" {
    let primes: [u64; 4] = [2, 3, 5, 7]
    let pair: [u64; 2] = [10, 20]
    let tag: [u8; 4] = b"BLOD"

    assert primes.len() == 4
    assert pair[0] + pair[1] == 30
    assert tag[0] == 66
}
```

Arrays shine when the count is genuinely fixed by the domain: a 3D coordinate `[f64; 3]`, a 4-byte file magic header `[u8; 4]`, or a 12-month table `[u64; 12]`.

The trouble starts when you write a general-purpose helper that hard-codes the array length in its parameter type. If `sum_three` takes `[u64; 3]`, it refuses a 2-element array, a 4-element array, and any `Vec<u64>`.

### This code does not compile {#compile-error-length}

```blood title="bad.blood" status="compile-error"
namespace bad_arrays

fn sum_three(xs: [u64; 3]) -> u64 {
    xs[0] + xs[1] + xs[2]
}

test "mismatched array length" {
    // Error: expected `[u64; 3]`, found `[u64; 4]`
    let s = sum_three([2, 3, 4, 5])
    assert s == 14
}
```

Because `[u64; 3]` and `[u64; 4]` are distinct types, the compiler rejects the call before the program ever runs. Changing the parameter to a borrowed slice `xs: [u64]` removes the length restriction completely. Even better, Blood **auto-borrows** arrays and `Vec<T>` values to `[T]` parameters at the call site, so callers can pass `[2, 3, 4]` or a `Vec<u64>` directly without calling `.view_of()`.

## Work through the example {#work-through}

Write a `total` function that accepts any borrowed slice of `u64` values. Test a short array, and trace what happens when the slice is empty.

```blood snippet="lesson_arrays_slices.blood"
```

Walk through `total([2, 3, 4])` step by step:

| Step | Element `x` | `acc` before | `acc` after (`acc + x`) |
| --- | --- | --- | --- |
| Init | — | — | `0` |
| Iteration 1 | `2` | `0` | `2` |
| Iteration 2 | `3` | `2` | `5` |
| Iteration 3 | `4` | `5` | `9` |
| Return | — | `9` | `9` |

When `xs` is empty (`[]`), the `for x in xs` loop executes zero times and `total` immediately returns `0`. Starting `acc` at `0` (the additive identity) makes the empty case naturally well-defined without needing a special `if xs.len() == 0` branch.

Notice also how `let acc: u64 = 0` needs no extra mutability keyword: in Blood, `let` bindings are mutable by default, while function parameters like `xs: [u64]` are read-only borrows unless marked `mut`.

## Sub-slicing with ranges {#subslicing}

Because a slice is just a borrowed window over contiguous elements, you can narrow that window in O(1) using half-open range syntax `[start..end]`:

- `xs[1..3]` borrows elements at indices `1` and `2` (`start` is inclusive, `end` is exclusive).
- `xs[..2]` is shorthand for `xs[0..2]` (the first two elements).
- `xs[1..]` is shorthand for `xs[1..xs.len()]` (everything from index 1 to the end).

```blood title="src/sub_slices.blood"
namespace sub_slices

fn total(xs: [u64]) -> u64 {
    let acc: u64 = 0
    for x in xs { acc = acc + x }
    acc
}

test "sub-slices borrow without copying" {
    let readings: [u64; 5] = [10, 20, 30, 40, 50]
    assert total(readings[..2]) == 30
    assert total(readings[1..4]) == 90
    assert total(readings[3..]) == 90
    assert total(readings[2..2]) == 0
}
```

Sub-slicing never copies data, and the resulting slice cannot outlive the array or vector it borrows from. If `start > end` or `end > xs.len()`, Blood traps immediately with `bounds_check` rather than reading past the end of the buffer.

## Reading vs. mutating slices {#mutable-slices}

A plain slice parameter `xs: [u64]` is read-only. If you need to modify elements in place—clamping sensor readings, normalizing scores, or zeroing a buffer—declare the parameter `mut xs: [u64]` and repeat `mut` at the call site. Blood auto-borrows `mut [T; N]` to `mut [T]`.

```blood title="src/mut_slice.blood"
namespace mut_slice

fn clamp_all(mut xs: [u64], cap: u64) {
    for x in mut xs {
        if x > cap { x = cap }
    }
}

test "mutable slice updates caller storage in place" {
    let readings: [u64; 4] = [4, 15, 9, 22]
    clamp_all(mut readings, 10)
    assert readings[0] == 4
    assert readings[1] == 10
    assert readings[3] == 10
}
```

Attempting to write to a read-only slice parameter is rejected at compile time:

```blood title="bad_mut.blood" status="compile-error"
namespace bad_mut

fn zero_first(xs: [u64]) {
    // Error: `xs` is a read-only borrow; declare `mut xs: [u64]` to modify elements
    xs[0] = 0
}
```

```deep-dive label="UNDER THE HOOD" title="What a slice actually stores on the stack"
On 64-bit targets, an array `[u64; 100]` occupies `100 * 8 = 800` contiguous bytes. Passing it as a borrowed slice `[u64]` does not copy those 800 bytes—Blood passes a 16-byte fat view `{ ptr, len }` pointing directly at element 0. Unlike a `Vec<T>` (which is 24 bytes `{ ptr, len, cap }`), a slice has no capacity field because a borrowed view can never grow or reallocate its owner's buffer.
```

## Practice independently {#practice}

1. Call `total` with an empty slice and with two different slices that have the same total (for example `[1, 8]` and `[3, 3, 3]`).
2. Pass `readings[1..3]` from a 5-element array into `total` and verify the result by hand before running `blood test`.
3. Write a helper `fn max_or_zero(xs: [u64]) -> u64` that returns `0` for an empty slice and the largest element otherwise, without mutating `xs`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "arrays-slices-concept",
      "kind": "concept",
      "prompt": "Why use a slice for total?",
      "options": [
        {
          "id": "a",
          "label": "The operation can accept different lengths without taking ownership."
        },
        {
          "id": "b",
          "label": "It requires the array to contain exactly three values."
        }
      ],
      "correctId": "a",
      "explanation": "The operation can accept different lengths without taking ownership. An array stores a fixed number of elements of one type. A slice `[T]` lets a function read a sequence without requiring a particular array length. A slice borrows storage from its caller."
    },
    {
      "id": "arrays-slices-range",
      "kind": "trace",
      "prompt": "Given `let xs: [u64; 5] = [10, 20, 30, 40, 50]`, what is the length and first element of `xs[1..4]`?",
      "options": [
        {
          "id": "a",
          "label": "Length 3, starting at `20` (`[20, 30, 40]`)"
        },
        {
          "id": "b",
          "label": "Length 4, starting at `20` (`[20, 30, 40, 50]`)"
        },
        {
          "id": "c",
          "label": "Length 3, starting at `10` (`[10, 20, 30]`)"
        }
      ],
      "correctId": "a",
      "explanation": "Range slices `xs[a..b]` are half-open `[a, b)`: index `1` (`20`) is included and index `4` (`50`) is excluded, yielding 3 elements (`20, 30, 40`)."
    },
    {
      "id": "arrays-slices-mut",
      "kind": "compile",
      "prompt": "A function has signature `fn scale(mut xs: [u64], k: u64)`. How should a caller pass a local array `let nums: [u64; 3] = [1, 2, 3]`?",
      "options": [
        {
          "id": "a",
          "label": "`scale(nums, 2)` — Blood infers mutability at call sites."
        },
        {
          "id": "b",
          "label": "`scale(mut nums, 2)` — call sites repeat `mut`, and `mut [u64; 3]` auto-borrows to `mut [u64]`."
        },
        {
          "id": "c",
          "label": "It cannot be called with an array; `nums` must be converted to a `Vec<u64>` first."
        }
      ],
      "correctId": "b",
      "explanation": "Blood requires callers to repeat `mut` at the call site so mutation is visible to readers, and automatically borrows `mut [T; N]` as `mut [T]`."
    }
  ]
}
```

```challenge
{
  "id": "arrays-slices-edit",
  "filename": "lesson_arrays_slices.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_arrays_slices\n\nfn total(xs: [u64]) -> u64 {\n    let acc: u64 = 0\n    for x in xs { acc = acc + 1 }\n    acc\n}\n\ntest \"array sum\" { assert total([2, 3, 4]) == 9 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Write a total that accepts any sequence of unsigned numbers. Test a short array and think about what should happen for an empty sequence.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_arrays_slices.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_arrays_slices.blood"
}
```
