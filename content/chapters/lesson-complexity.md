---
title: Reasoning about algorithmic cost
subtitle: An algorithm's cost describes how its work grows with input size.
readTime: 11 MIN READ
---

## The mental model {#mental-model}

An algorithm's cost describes how its work—comparisons, memory reads, and heap allocations—grows as input size grows. A small test with 5 elements hides the difference between linear work and quadratic work; a real dataset with 50,000 elements makes that difference the gap between 1 millisecond and 10 seconds.

Big-O notation captures the **growth shape** as `n` gets large, while **budgets and profiling** measure actual machine cost (allocations, copies, and steps).

## Common growth classes in Blood collections {#growth-classes}

Keep this quick reference in mind when choosing data structures in Chapter 5:

| Growth | Typical Blood operation | Behavior when input size doubles (`2x`) |
| --- | --- | --- |
| `O(1)` | `xs[i]`, `xs.len()`, `xs.pop()`, `xs.push(x)` (amortized), `Map.get_view(k)` (average) | Same work |
| `O(log n)` | Binary search on a sorted `[T]` | +1 step |
| `O(n)` | Linear scan (`contains`), `Vec.retain`, `std.bytes.validate_utf8`, `s.chars()` | ~2x work |
| `O(n log n)` | `Vec.sort()` | Slightly more than 2x work |
| `O(n * m)` / `O(n^2)` | Nested loops over two slices, or unseeded `Map` under HashDoS | ~4x work when both dimensions double |

## Try the example {#try-the-example}

The helper below counts every pair visited by a nested loop over `0..n` and `0..m`. With `3` items on the left and `2` on the right, the inner body executes `3 * 2 = 6` times.

```blood snippet="lesson_complexity.blood"
```

Watch how quickly `comparisons(n, m)` grows as both sides scale up:

| `n` | `m` | `comparisons(n, m)` | Scale factor vs `(3, 2)` |
| --- | --- | --- | --- |
| `3` | `2` | `6` | `1x` |
| `6` | `4` | `24` | `4x` (both doubled) |
| `30` | `20` | `600` | `100x` (`10x` each) |
| `300` | `200` | `60,000` | `10,000x` (`100x` each) |

## Turning `O(n * m)` into `O(n + m)` with a `Set` {#nested-to-set}

Suppose you want to count how many IDs in `incoming: [u64]` also appear in `allowed: [u64]`. A nested loop checks every `(x, y)` pair—`O(n * m)` time. Loading `allowed` into a `Set<u64>` first takes `O(m)` time and `O(m)` memory, and then scanning `incoming` with `seen.contains(x)` takes `O(n)` time: total `O(n + m)`.

```blood title="src/overlap_count.blood"
namespace overlap_count

pub fn count_allowed(incoming: [u64], allowed: [u64]) -> u64 {
    let index: Set<u64> = Set.new()
    for id in allowed {
        let _ = index.insert(id)
    }

    let hits: u64 = 0
    for id in incoming {
        if index.contains(id) { hits = hits + 1 }
    }
    hits
}

test "Set turns quadratic overlap check into linear work" {
    assert count_allowed([10, 20, 30, 40], [20, 40, 60]) == 2
    assert count_allowed([1, 2, 3], []) == 0
}
```

## Hidden quadratic traps in real code {#hidden-quadratic}

Not every `O(n^2)` bug looks like two explicit `for` loops. Watch for three common disguises:

1. **Cloning inside a loop**: calling `v.get(i)` or `m.lookup(k)` on a large `Vec` or long `str` inside a loop copies `O(k)` bytes on every iteration. Switch to `v.get_view(i)` and `m.get_view(k)`.
2. **Repeated string or vector reallocation**: rebuilding a new `str` via interpolation on every loop iteration copies all previous text each time. Accumulate in `std.bytes.Bytes.with_capacity(n)` and convert once with `std.bytes.Bytes.into_str(move buf)?`.
3. **Adversarial hash collisions**: inserting `n` attacker-crafted keys into an unseeded `Map` degrades each insert from `O(1)` to `O(n)`, turning an `O(n)` loop into `O(n^2)`. Use `std.SecureMap` for untrusted keys.

### This code does not compile {#compile-error-complexity}

When writing loop counters or accumulators in Blood, remember that function parameters are read-only borrows unless marked `mut`. Trying to mutate a plain parameter fails at compile time:

```blood title="bad.blood" status="compile-error"
namespace bad_counter

pub fn count_down(n: u64) -> u64 {
    let steps: u64 = 0
    while n > 0 {
        // Error: cannot assign to read-only parameter `n`
        n = n - 1
        steps = steps + 1
    }
    steps
}
```

Instead, copy `n` into a local `let remaining = n` (or use `for _i in 0..n` / `loop (rem: u64 = n, steps: u64 = 0)`), keeping the function signature clean and read-only.

```deep-dive label="DETERMINISTIC CHECKS" title="Enforcing zero allocations with @budget"
Complexity tells you how an algorithm scales; Blood's `@budget` attribute lets you prove in tests that a hot path stays within hard limits for steps (`max_steps`), heap allocations (`max_heap_allocs`), or buffer copies (`max_buffer_copies`).

If a refactor accidentally introduces a hidden `.clone()` or temporary `Vec` allocation inside a zero-copy parser, a test wrapper annotated with `@budget(max_heap_allocs: 0)` fails immediately with `heap_budget_exceeded`. Put `@budget(max_heap_allocs: 0)` on the test wrapper rather than on a hot leaf function so the runtime check doesn't add overhead to every inner call.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "complexity-concept",
      "kind": "concept",
      "prompt": "What happens to the number of pairs when both lengths double?",
      "options": [
        {
          "id": "a",
          "label": "It quadruples."
        },
        {
          "id": "b",
          "label": "It stays the same."
        }
      ],
      "correctId": "a",
      "explanation": "It quadruples. An algorithm's cost describes how its work grows with input size. A linear scan can inspect n elements; a nested scan over two independent lists may perform n times m comparisons. Complexity describes growth, while profiling reveals actual costs."
    },
    {
      "id": "complexity-set-speedup",
      "kind": "concept",
      "prompt": "You need to count how many of `n` incoming IDs appear in a list of `m` allowed IDs (both trusted). How does indexing the allowed IDs in a `Set<u64>` change the time complexity?",
      "options": [
        {
          "id": "a",
          "label": "From `O(n * m)` to `O(n + m)` average time, trading `O(m)` extra memory."
        },
        {
          "id": "b",
          "label": "It stays `O(n * m)` because `Set.contains` scans every element."
        },
        {
          "id": "c",
          "label": "It becomes `O(1)` total time regardless of `n` and `m`."
        }
      ],
      "correctId": "a",
      "explanation": "Building the `Set` takes `O(m)` time and space, and each of the `n` membership checks takes `O(1)` average time, for `O(n + m)` total."
    },
    {
      "id": "complexity-hidden-clones",
      "kind": "concept",
      "prompt": "A loop iterates `n` times and calls `map.lookup(key)` on a `Map<str, Vec<u64>>` only to read `.len()`. Why is this a performance trap?",
      "options": [
        {
          "id": "a",
          "label": "`lookup` clones the entire `Vec<u64>` on every hit; `get_view` avoids the clone."
        },
        {
          "id": "b",
          "label": "`lookup` sorts the map on every call."
        },
        {
          "id": "c",
          "label": "`lookup` fails with `NotFound` and unwinds the stack."
        }
      ],
      "correctId": "a",
      "explanation": "`Map.lookup(k)` returns an owned `Option<V>` by cloning the value. Switching to `map.get_view(key)` borrows `Option<view Vec<u64>>` in `O(1)` with zero heap allocation."
    }
  ]
}
```

```challenge
{
  "id": "complexity-edit",
  "filename": "lesson_complexity.blood",
  "prompt": "Repair line 5 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_complexity\n\nfn comparisons(n: u64, m: u64) -> u64 {\n    let count: u64 = 0\n    for i in 0..n { for j in 0..m { count = count + 2 } }\n    count\n}\n\ntest \"pairs\" { assert comparisons(3, 2) == 6 }\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "Count comparisons explicitly in a small nested-loop model. With three items on one side and two on the other, there are six pairs. Consider what happens as both inputs double."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 5 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_complexity.blood"
}
```
