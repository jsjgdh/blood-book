---
title: Cloning and allocation
subtitle: Cloning duplicates an owned buffer into independent storage—powerful when needed, costly when accidental.
readTime: 10 MIN READ
---

## The mental model {#clone-cost-mental-model}

Because Blood has **no hidden reference counting** and **no copy-on-write**, calling `.clone()` on a heap-owning value does real, visible work:

- On a `Vec<T>`, `.clone()` allocates a brand-new heap buffer and copies every element (`O(n)` time, `O(n)` memory).
- On a `str` longer than 23 UTF-8 bytes, `.clone()` allocates a fresh heap buffer and copies all bytes. (For short strings `<= 23` bytes, `str` stores bytes inline on the stack, so cloning copies 24 stack bytes with zero heap allocation.)
- On a recursive enum or nested struct, `.clone()` deep-copies the entire tree.

That honesty is a feature: every time you see `.clone()`, you know an independent owner is being created, and every time you **don't** see `.clone()`, you know zero hidden deep copies occurred.

Compare the three ways to pass or duplicate a `Vec<u64>`:

| Operation | Time & memory cost | Original binding afterward | New binding can mutate? |
| --- | --- | --- | --- |
| Read view (`let v = a` / `f(a)`) | `O(1)`, zero allocations | Valid (`R` while view live) | No (read-only view) |
| Ownership transfer (`move a`) | `O(1)`, zero allocations | Invalid (`⊗` — moved) | Yes (sole owner) |
| Deep copy (`a.clone()`) | `O(n)`, new heap allocation | Valid (independent owner) | Yes (independent owner) |

## Work through the example {#clone-cost-example}

In this test, we want `b` to grow to length `3` while `a` stays untouched at length `2`. Because two independent buffers must diverge, `.clone()` is the exact right tool.

```blood snippet="lesson_clone_cost.blood"
```

Trace the two independent buffers step by step:

| Step | Statement | `a` (stack → heap) | `b` (stack → heap) |
| --- | --- | --- | --- |
| 1 | `let a: Vec<u64> = [1, 2]` | `{ ptr#1, len: 2 }` → `[1, 2]` | — |
| 2 | `let b = a.clone()` | `{ ptr#1, len: 2 }` → `[1, 2]` | `{ ptr#2, len: 2 }` → `[1, 2]` |
| 3 | `b.push(3)` | `{ ptr#1, len: 2 }` → `[1, 2]` | `{ ptr#2, len: 3 }` → `[1, 2, 3]` |
| 4 | End of test | `ptr#1` freed | `ptr#2` freed |

### This code does not compile: trying to mutate without cloning {#clone-cost-bad-alias}

What if you left out `.clone()` and wrote `let b = a`? Because `Vec<u64>` is not `Copy`, `let b = a` creates a **read-only view** of `a`, not an independent copy. Calling `b.push(3)` is rejected because `b` has no Write (`W`) permission:

```blood title="bad_alias_push.blood" status="compile-error"
namespace lesson_clone_cost

test "cannot mutate a view" {
    let a: Vec<u64> = [1, 2]
    let b = a               // `b` is a read-only view of `a`
    b.push(3)               // ERROR [cannot_mutate_immutable_borrow]: `b` cannot mutate
    assert a.len() == 2
}
```

And if you wrote `let b = move a` instead, `b.push(3)` would compile, but `assert a.len() == 2` would fail with `use_after_move` because `a` gave away its buffer! When two bindings genuinely need independent, diverging storage, `.clone()` is the honest choice.

## The Clone Ladder: reach for the cheapest rung {#clone-cost-ladder}

When you need to read, pass, or store data, climb the **Clone Ladder** from the bottom up—only pay for a higher rung when the lower rungs cannot express your program's ownership:

| Rung | Goal | Idiomatic Blood tools | Heap cost |
| --- | --- | --- | --- |
| **1. Borrow** | Inspect data without keeping it past the lender | `x: T`, `view str`, `v[i]`, `v.get_view(i)`, `Map.get_view(k)`, `view_of`, `for x in v` | Zero |
| **2. Move** | Hand data to a sink after its last use | `move x`, `Vec.push(move x)`, `Vec.append_move(mut v, move more)`, `for x in move v` | Zero |
| **3. Own / Clone** | Materialize an independent owner that outlives or diverges from the lender | `.to_owned()` (from `view str`), `.to_vec()` (from `[T]`), `.clone()` (from an owner) | Allocates & copies |

Standard library method prefixes tell you which rung a method sits on: `as_*` borrows, `into_*` consumes by `move`, `to_*` copies or converts into a fresh owner, and `from_*` constructs a new owner.

## Silent clone traps in the standard library {#clone-cost-traps}

Some collection helpers return an owned copy by design so they can be used even after the collection is mutated. Calling them inside a tight loop when you only wanted to read an element is a classic performance trap. Reach for the borrowing counterpart whenever you only need to inspect the value:

| Clones or allocates | Prefer when only reading / draining | Why it is faster |
| --- | --- | --- |
| `v.get(i)` | `v.get_view(i)` or `v[i]` | Returns a view instead of cloning element `i` |
| `Map.get(k)` / `Map.get_str(k)` | `Map.get_view(k)` / `Map.get_view_str(k)` | Borrows the stored value in place |
| `Vec.append_cloned(mut v, more)` | `Vec.append_move(mut v, move more)` | Moves elements out of `more` with zero element clones |
| `Vec.slice(v, a, b)` | `v.view_of()[a..b]` or `v.slice_mut(a, b)` | Slices in place without allocating a new `Vec` |
| `Map.keys()` / `Map.values()` | `keys_view()`, `values_view()`, `for_each` | Avoids allocating a fresh `Vec` of cloned keys or values |
| `let tail: str = s[a..b].clone()` | `let tail: view str = s[a..b]` | Zero-copy slice when `tail` does not outlive `s` |

```deep-dive label="PERFORMANCE TIP" title="Enforcing zero allocations with `@budget` and `.clear()`"
In hot loops, you rarely need to allocate a fresh `Vec` or `std.bytes.Bytes` on every iteration. Allocate one buffer before the loop, process borrowed views from it, and call `.clear()` at the top of each iteration to reuse its heap capacity with zero extra allocations. You can even guard performance-critical code in tests with `@budget(max_heap_allocs: 0)` or `@budget(max_buffer_copies: 0)` on a test wrapper—if a future edit sneaks in an accidental `.clone()`, the test traps immediately with `heap_budget_exceeded` or `buffer_copy_budget_exceeded`.
```

## Practice independently {#clone-cost-practice}

Push `99` into `a` *after* cloning `b` (`a.push(99)`) and assert that `a` ends with `[1, 2, 99]` while `b` ends with `[1, 2, 3]`. Then write a helper `fn total_len(xs: Vec<u64>) -> u64` that takes `xs` by read borrow (no `.clone()`, no `move`) and prove you can call `total_len(a)` and still inspect `a` afterward.

## Check your understanding {#clone-cost-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "clone-cost-concept",
      "kind": "concept",
      "prompt": "What makes `.clone()` different from `move`?",
      "options": [
        {
          "id": "a",
          "label": "Both original and cloned owners remain independently usable with separate storage."
        },
        {
          "id": "b",
          "label": "`.clone()` always returns a read-only view."
        }
      ],
      "correctId": "a",
      "explanation": "`.clone()` creates a brand-new independent owner so both bindings remain valid and can be mutated separately, whereas `move` transfers the existing buffer and invalidates the old binding."
    },
    {
      "id": "clone-cost-trap",
      "kind": "concept",
      "prompt": "You want to inspect an entry in a `Map<str, Vec<u64>>` inside a hot loop without cloning the vector. Which method should you call?",
      "options": [
        {
          "id": "a",
          "label": "`Map.get(k)`"
        },
        {
          "id": "b",
          "label": "`Map.get_view(k)`"
        },
        {
          "id": "c",
          "label": "`Map.values()`"
        }
      ],
      "correctId": "b",
      "explanation": "`Map.get(k)` clones the value out of the map; `Map.get_view(k)` returns a zero-copy borrowed view directly into the map's storage."
    },
    {
      "id": "clone-cost-ladder",
      "kind": "concept",
      "prompt": "You have a local `more: Vec<str>` that you will never use again and want to append its elements onto `all: Vec<str>`. Which rung of the Clone Ladder fits best?",
      "options": [
        {
          "id": "a",
          "label": "Rung 3: `Vec.append_cloned(mut all, more)`"
        },
        {
          "id": "b",
          "label": "Rung 2: `Vec.append_move(mut all, move more)`"
        },
        {
          "id": "c",
          "label": "Clone every element in a loop and push it."
        }
      ],
      "correctId": "b",
      "explanation": "Because `more` is past its last use, moving its elements into `all` via `Vec.append_move(mut all, move more)` transfers ownership with zero string clones."
    }
  ]
}
```

```challenge
{
  "id": "clone-cost-edit",
  "filename": "lesson_clone_cost.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_clone_cost\n\ntest \"independent buffers\" {\n    let a: Vec<u64> = [1, 2]\n    let b = a\n    b.push(3)\n    assert a.len() == 2\n    assert b.len() == 3\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Clone a vector before adding an item. The original remains unchanged. Think about whether you actually need both copies when designing a function.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_clone_cost.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_clone_cost.blood"
}
```
