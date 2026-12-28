---
title: Growable vectors
subtitle: A vector is an owned growable sequence.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

An array's length is frozen at compile time, which makes it unsuitable whenever the number of items depends on runtime input—lines in a file, active network connections, or user-submitted items. A `Vec<T>` is Blood's owned, heap-backed, growable sequence.

On 64-bit targets, a `Vec<T>` is a 24-byte stack header containing three words:

- `ptr`: address of a contiguous heap buffer holding the elements
- `len`: how many initialized elements are currently stored
- `cap`: how many elements fit in the current buffer before it must grow

When you push into a full vector (`len == cap`), Blood allocates a larger heap buffer, moves the existing elements into it, frees the old buffer, and updates `ptr` and `cap`. Because growth can relocate the backing buffer, **no live view into a vector may stay active while the vector is mutated**.

## Creating and growing a vector {#creating-growing}

`Vec<T>` lives in `@prelude`, so you can construct one with a literal or a constructor:

- `let xs: Vec<u64> = []` or `Vec.new<u64>()` starts empty (`len == 0`, `cap == 0`, zero heap allocation until the first `push`).
- `let xs: Vec<u64> = [10, 20, 30]` initializes a vector with three elements.
- `let xs = Vec.with_capacity<u64>(64)` pre-allocates room for 64 elements so a hot loop can push without repeated reallocations.

Dot calls pass the receiver as `mut` automatically, so `xs.push(...)`, `xs.pop()`, `xs.truncate(n)`, and `xs.clear()` work directly on any local `let` binding. Note that `.push(move item)` takes ownership of `item`: for `Copy` scalars like `u64`, `xs.push(7)` copies the number in, while for a non-`Copy` local variable (such as an owned `str` or struct), you write `names.push(move label)`.

## Work through the example {#work-through}

Construct an empty vector, append two items, and verify its length and second element.

```blood snippet="lesson_vectors.blood"
```

Trace the vector's state after every statement:

| Statement | `len` | Elements | Notes |
| --- | --- | --- | --- |
| `let xs: Vec<u64> = []` | `0` | `[]` | Type annotation tells Blood the element type `u64` |
| `xs.push(2)` | `1` | `[2]` | Allocates initial heap buffer |
| `xs.push(7)` | `2` | `[2, 7]` | Appends at index `1` |
| `assert xs.len() == 2` | `2` | `[2, 7]` | Confirms two elements are present |
| `assert xs[1] == 7` | `2` | `[2, 7]` | Safe to index: `1 < xs.len()` |

When removing from the back, `xs.pop()` returns `Option<T>`—`.Some(last)` when non-empty and `.None` when empty—so popping an empty vector never traps.

## Reading elements: borrow vs. clone vs. fail {#reading-elements}

Blood gives you four ways to read index `i: u64` from a `Vec<T>`. Picking the right one avoids both unexpected runtime traps and unnecessary heap clones:

| Expression | Return type | Out-of-bounds behavior | Clones `T`? | When to reach for it |
| --- | --- | --- | --- | --- |
| `xs[i]` | Borrowed `T` (`view`) | Traps (`bounds_check`) | No | Index is guaranteed in bounds (`0..xs.len()`) |
| `xs.get_view(i)` | `Option<view T>` | `.None` | No | Absence is normal and you only need to inspect `T` |
| `xs.get_cloned(i)` | `Option<T>` | `.None` | Yes | Absence is normal and you want an owned `T` (pairs with `??`) |
| `xs.get(i)` | `T fails { NotFound }` | Fails with `NotFound` | Yes | Propagating absence with `?` in a `fails { NotFound }` function |

```blood title="src/vec_reads.blood"
namespace vec_reads

pub fn second_or_default(xs: Vec<u64>) -> u64 {
    xs.get_cloned(1) ?? 0
}

pub fn second_len(words: Vec<str>) -> u64 {
    if words.get_view(1) is .Some(w) {
        w.len()
    } else {
        0
    }
}

test "safe reads never trap on short vectors" {
    let empty: Vec<u64> = []
    assert second_or_default(empty) == 0
    assert second_or_default([10, 42]) == 42
    assert second_len(["pine"]) == 0
    assert second_len(["pine", "cedar"]) == 5
}
```

Notice why `second_len` uses `get_view(1)` instead of `get_cloned(1)`: it only inspects `w.len()`, so cloning the string would be wasted work.

## Why views cannot survive reallocation {#aliasing-and-views}

Suppose you are looping over `xs` with `for x in xs`. During the loop, `x` borrows directly from `xs`'s heap buffer. If the loop body called `xs.push(...)`, `xs` could reallocate and free the buffer that the loop is currently walking—turning `x` into a dangling pointer.

### This code does not compile {#compile-error-aliasing}

```blood title="bad.blood" status="compile-error"
namespace bad_vec

pub fn duplicate_in_place(mut xs: Vec<u64>) {
    for x in xs {
        // Error[aliased_loop_source]: cannot mutate `xs` while iterating over it
        xs.push(x)
    }
}
```

Blood rejects this at compile time with `aliased_loop_source`. Depending on what you actually want, choose one of three safe patterns:

1. **Modify existing elements without changing length**: use `for x in mut xs { x = x * 2 }`.
2. **Consume the vector and drain elements in order**: use `for x in move xs { ... }`.
3. **Append into a separate destination or snapshot the original length**:

```blood title="src/vec_safe_grow.blood"
namespace vec_safe_grow

pub fn duplicate_all(mut xs: Vec<u64>) {
    let original_len = xs.len()
    for i in 0..original_len {
        let item = xs[i]
        xs.push(item)
    }
}

test "index loop safely appends to the same Vec" {
    let nums: Vec<u64> = [2, 7]
    duplicate_all(mut nums)
    assert nums.len() == 4
    assert nums[2] == 2 && nums[3] == 7
}
```

Because `for i in 0..original_len` iterates over integers rather than borrowing `xs`'s buffer, each `xs[i]` borrow ends before `xs.push(item)` runs.

```deep-dive label="PERFORMANCE TIP" title="Avoid accidental clones on Vec"
Several convenience methods on `Vec` clone elements because they leave the source untouched. In hot paths or with non-`Copy` elements like large structs or long strings, prefer the zero-clone counterpart:

- Prefer `Vec.append_move(mut dst, move src)` over `Vec.append_cloned(mut dst, src)`.
- Prefer `v.view_of()[a..b]` or `v.slice_mut(a, b)` over `Vec.slice(v, a, b)`.
- Prefer `v.get_view(i)` over `v.get_cloned(i)` or `v.get(i)` when only reading.
- Prefer `v.retain { x => ... }` over `v.filter { x => ... }` when you can filter in place.
- To move one element out of a vector (Blood forbids `move v[i]`), use `std.Vec.replace(mut v, i, move replacement)` or `std.Vec.take(mut v, i)`.
```

## Practice independently {#practice}

1. Draw the vector's `len` and contents after each `push` in the example. Append a third item (`11`) and confirm index `1` still holds `7`.
2. Use `xs.get_cloned(xs.len())` to check the first position beyond the end without trapping, and assert that it equals `.None`.
3. Write a function `fn drop_evens(mut xs: Vec<u64>)` using `xs.retain { x => x % 2 == 1 }` and verify it on `[1, 2, 3, 4, 5]`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "vectors-concept",
      "kind": "concept",
      "prompt": "Why might pushing invalidate a view?",
      "options": [
        {
          "id": "a",
          "label": "The vector may allocate a different buffer."
        },
        {
          "id": "b",
          "label": "Pushing always changes the type of the vector."
        }
      ],
      "correctId": "a",
      "explanation": "The vector may allocate a different buffer. A vector is an owned growable sequence. Unlike an array it can change length. Growth may move underlying storage, so any live view into the vector matters when you mutate it."
    },
    {
      "id": "vectors-access-mode",
      "kind": "concept",
      "prompt": "You want to read the length of `names[0]` inside a `Vec<str>` without trapping if `names` is empty and without cloning the string. Which call fits best?",
      "options": [
        {
          "id": "a",
          "label": "`names.get(0)`"
        },
        {
          "id": "b",
          "label": "`names.get_view(0)`"
        },
        {
          "id": "c",
          "label": "`names[0]`"
        }
      ],
      "correctId": "b",
      "explanation": "`names.get_view(0)` returns `Option<view str>` with zero cloning and no trap on an empty vector. `names[0]` traps with `bounds_check` when empty, and `names.get(0)` clones the string and returns `str fails { NotFound }`."
    },
    {
      "id": "vectors-loop-mutation",
      "kind": "compile",
      "prompt": "Which loop safely doubles every element of `xs: Vec<u64>` in place?",
      "options": [
        {
          "id": "a",
          "label": "`for x in xs { x = x * 2 }`"
        },
        {
          "id": "b",
          "label": "`for x in mut xs { x = x * 2 }`"
        },
        {
          "id": "c",
          "label": "`for x in xs { xs.push(x * 2) }`"
        }
      ],
      "correctId": "b",
      "explanation": "`for x in mut xs` yields mutable element references in place without resizing the buffer. Plain `for x in xs` is read-only, and pushing inside `for x in xs` is rejected with `aliased_loop_source`."
    }
  ]
}
```

```challenge
{
  "id": "vectors-edit",
  "filename": "lesson_vectors.blood",
  "prompt": "Repair line 6 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_vectors\n\ntest \"grow list\" {\n    let xs: Vec<u64> = []\n    xs.push(2)\n    xs.push(8)\n    assert xs.len() == 2\n    assert xs[1] == 7\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Construct an empty vector, append two items and observe its length. Read items only after any mutation that could invalidate a view.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_vectors.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 6 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_vectors.blood"
}
```
