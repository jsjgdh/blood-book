---
title: Searching a collection
subtitle: A linear search visits items in order until it finds what it needs.
readTime: 11 MIN READ
---

## The mental model {#mental-model}

Searching a collection answers one of two questions:

1. **Membership (`bool`)**: does `target` appear anywhere in the sequence?
2. **Position (`Option<u64>`)**: at what index does `target` first appear, if at all?

When the elements are in arbitrary order, a **linear search** inspects them one by one from index `0` until it finds a match or reaches the end. Its best case is O(1) (the very first item matches), and its worst case is O(n) (the item is at the very end or absent). When the sequence is already **sorted**, **binary search** halves the remaining window on every comparison, finding an item or proving its absence in O(log n) steps.

## Work through the example {#work-through}

The `contains` function below returns `true` on the first match and `false` if the loop finishes without finding `target`. Notice that an empty slice skips the loop entirely and returns `false` in zero comparisons.

```blood snippet="lesson_searching.blood"
```

Compare how many comparisons `contains([2, 7, 9], target)` performs across three cases:

| Call | Step 1 (`x = 2`) | Step 2 (`x = 7`) | Step 3 (`x = 9`) | Result | Comparisons |
| --- | --- | --- | --- | --- | --- |
| `contains([2, 7, 9], 2)` | `2 == 2` -> return `true` | — | — | `true` | `1` (best case) |
| `contains([2, 7, 9], 7)` | `2 == 7` (no) | `7 == 7` -> return `true` | — | `true` | `2` |
| `contains([2, 7, 9], 5)` | `2 == 5` (no) | `7 == 5` (no) | `9 == 5` (no) | `false` | `3` (worst case) |
| `contains([], 5)` | — | — | — | `false` | `0` |

## Returning a position with `Option<u64>` {#returning-position}

Often knowing *whether* an element exists is not enough—you need its index so you can update or slice around it. Rather than inventing a magic sentinel like `-1` or `999999` (which callers inevitably forget to check), return `Option<u64>`: `.Some(i)` when found and `.None` when absent.

```blood title="src/find_index.blood"
namespace find_index

pub fn index_of(xs: [u64], target: u64) -> Option<u64> {
    for i in 0..xs.len() {
        if xs[i] == target { return .Some(i) }
    }
    .None
}

test "index_of reports first match or .None" {
    assert index_of([2, 7, 9, 7], 7) == .Some(1)
    assert index_of([2, 7, 9], 5) == .None
    assert index_of([], 2) == .None
}
```

On a `Vec<T>`, Blood's standard library also provides `v.find_index { x => x == target }` (which returns `Option<u64>` without cloning `T`; prefer it over `v.find`, which clones the matched element). For raw byte slices `[u8]`, `std.bytes.find_byte(d, from, to, b)` and `std.bytes.find(d, from, to, needle)` scan a range `[from, to)` and return the absolute offset or `to` on a miss.

### This code does not compile {#compile-error-search}

Two mistakes trip up readers coming from other languages: writing bare `Some(i)` instead of `.Some(i)` (or `Option.Some(i)`), and treating an `Option<u64>` as if it were already a `u64`:

```blood title="bad.blood" status="compile-error"
namespace bad_search

pub fn next_after(xs: [u64], target: u64) -> u64 {
    for i in 0..xs.len() {
        // Error[unbound_name]: enum variants require a leading dot (`.Some(i)`) or type (`Option.Some(i)`)
        if xs[i] == target { return Some(i) }
    }
    0
}
```

Always qualify enum variants with `.Some(i)` / `.None` (when the expected `Option<T>` type is known) or `Option.Some(i)` / `Option.None`, and unwrap an `Option<u64>` explicitly with `if idx is .Some(i)` or `idx ?? fallback`.

## When the slice is sorted: binary search {#binary-search}

If `xs` is guaranteed to be sorted in nondecreasing order, you do not need to visit every element. Inspect the middle element `xs[mid]`:

- If `xs[mid] == target`, you are done: return `.Some(mid)`.
- If `xs[mid] < target`, everything at or below `mid` is too small, so advance `lo` to `mid + 1`.
- If `xs[mid] > target`, everything at or above `mid` is too large, so shrink `hi` to `mid`.

```blood title="src/binary_search.blood"
namespace binary_search

pub fn search_sorted(xs: [u64], target: u64) -> Option<u64> {
    loop (lo: u64 = 0, hi: u64 = xs.len()) {
        if lo >= hi { break .None }
        let mid = lo + (hi - lo) / 2
        if xs[mid] == target { break .Some(mid) }
        if xs[mid] < target {
            continue(mid + 1, hi)
        } else {
            continue(lo, mid)
        }
    }
}

test "binary search halves the interval" {
    let sorted: [u64; 6] = [2, 7, 9, 14, 21, 30]
    assert search_sorted(sorted, 21) == .Some(4)
    assert search_sorted(sorted, 2) == .Some(0)
    assert search_sorted(sorted, 15) == .None
    assert search_sorted([], 7) == .None
}
```

Notice `let mid = lo + (hi - lo) / 2` instead of `(lo + hi) / 2`. Because Blood checks integer addition for overflow (`integer_overflow`), adding two large `u64` indices could trap, whereas `lo + (hi - lo) / 2` stays strictly within `[lo, hi)` for all valid `lo < hi`.

Trace `search_sorted([2, 7, 9, 14, 21, 30], 21)`:

| Step | `lo` | `hi` | `mid` | `xs[mid]` | Decision |
| --- | --- | --- | --- | --- | --- |
| 1 | `0` | `6` | `3` | `14` | `14 < 21` -> `continue(4, 6)` |
| 2 | `4` | `6` | `5` | `30` | `30 > 21` -> `continue(4, 5)` |
| 3 | `4` | `5` | `4` | `21` | `21 == 21` -> `break .Some(4)` |

On a million sorted items, linear search takes up to 1,000,000 comparisons; binary search takes at most 20.

```deep-dive label="CHOOSING A STRATEGY" title="Linear scan vs. binary search vs. Map"
- **Linear scan (`O(n)`)**: best for small slices (a few dozen elements) or one-off searches on unsorted data. Sequential memory access is very cache-friendly and requires zero preprocessing.
- **Binary search (`O(log n)`)**: best when data is already sorted or sorted once and queried many times, with zero extra memory overhead.
- **`Map` / `Set` (`O(1)` average)**: best when you need repeated membership or key-value lookups while inserting and removing items dynamically. Remember to use `std.SecureMap` if keys come from untrusted input.
```

## Practice independently {#practice}

1. Count comparisons in `contains` when `target` is first, last, or absent in `[2, 7, 9]`. Repeat with a duplicate target `[2, 7, 9, 7]`—does stopping at the first match change the `bool` result, or only the work?
2. Trace `search_sorted([2, 7, 9, 14, 21, 30], 15)` by hand in a table (`lo`, `hi`, `mid`, `xs[mid]`) and confirm it terminates with `.None`.
3. Write `fn last_index_of(xs: [u64], target: u64) -> Option<u64>` that returns the *last* matching index instead of the first.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "searching-concept",
      "kind": "concept",
      "prompt": "What is the worst case?",
      "options": [
        {
          "id": "a",
          "label": "Only the first element is inspected."
        },
        {
          "id": "b",
          "label": "Every element is inspected."
        }
      ],
      "correctId": "b",
      "explanation": "Every element is inspected. A linear search visits items in order until it finds what it needs. Its worst-case work grows proportionally to the number of items. A missing result needs an explicit representation."
    },
    {
      "id": "searching-option-return",
      "kind": "concept",
      "prompt": "Why should `index_of(xs: [u64], target: u64)` return `Option<u64>` instead of returning `0` when `target` is absent?",
      "options": [
        {
          "id": "a",
          "label": "`0` is a valid index for the first element, so callers cannot distinguish a match at index `0` from a miss."
        },
        {
          "id": "b",
          "label": "Blood functions cannot return `u64` from a loop."
        },
        {
          "id": "c",
          "label": "`Option<u64>` makes linear search run in O(log n) time."
        }
      ],
      "correctId": "a",
      "explanation": "Index `0` is a real position in any non-empty slice. Returning `Option<u64>` (`.Some(0)` vs `.None`) makes absence unambiguous and forces callers to handle the miss."
    },
    {
      "id": "searching-midpoint",
      "kind": "concept",
      "prompt": "Why does binary search compute `let mid = lo + (hi - lo) / 2` instead of `(lo + hi) / 2`?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood does not allow adding two `u64` variables."
        },
        {
          "id": "b",
          "label": "To avoid `integer_overflow` traps if `lo + hi` exceeds `u64` maximum."
        },
        {
          "id": "c",
          "label": "Because `(lo + hi) / 2` rounds up instead of down."
        }
      ],
      "correctId": "b",
      "explanation": "Blood checks integer addition for overflow. `lo + (hi - lo) / 2` computes the exact same floor midpoint while guaranteeing the intermediate subtraction and addition never overflow when `lo < hi`."
    }
  ]
}
```

```challenge
{
  "id": "searching-edit",
  "filename": "lesson_searching.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_searching\n\nfn contains(xs: [u64], target: u64) -> bool {\n    for x in xs {\n        if x != target { return true }\n    }\n    false\n}\n\ntest \"search\" {\n    assert contains([2, 7, 9], 7)\n    assert !contains([2, 7, 9], 5)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The predicate below returns true on the first match. A search on an empty sequence immediately returns false. Use absent and present cases as tests.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_searching.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_searching.blood"
}
```
