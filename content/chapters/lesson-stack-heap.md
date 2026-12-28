---
title: Stack, heap and storage
subtitle: A call frame holds a function's local execution state while owned collections manage dynamic heap storage.
readTime: 10 MIN READ
---

## The mental model {#stack-heap-mental-model}

Every time your program calls a function, the runtime pushes a **call frame** onto the **stack** to hold that function's local variables. When the function returns, its entire frame pops off the stack in a single instruction. The stack is fast because every slot in a frame has a fixed size known at compile time and lives in strict Last-In, First-Out (LIFO) order.

Dynamically sized or growable data—like a `Vec<u64>` whose length changes at runtime, or a long `str` read from a file—cannot fit directly inside a fixed-size stack frame. Instead, Blood splits such values into two parts:

- A **small fixed-size header** on the stack (in the function's call frame).
- A **backing buffer** on the **heap**, requested from the allocator and owned exclusively by that header.

On 64-bit targets, Blood's core storage types have lean, predictable layouts with **zero hidden reference counts**:

| Type | Stack size | Heap allocation? | Cleanup rule |
| --- | --- | --- | --- |
| `u64`, `bool`, `@derive(Copy)` struct | Exact field size (e.g. `8B`) | Never | Popped with the stack frame |
| `Box<T>` | `8B` (`ptr`) | Always (1 unique `T`) | Freed when the owning `Box` drops |
| `Vec<T>` | `24B` (`ptr`, `len`, `cap`) | When `cap > 0` | Backing array freed when the owning `Vec` drops |
| `str` (`<= 23` UTF-8 bytes) | `24B` (23 inline bytes + 1 tag byte) | **Never** (inline SSO) | Popped with the stack frame |
| `str` (`> 23` UTF-8 bytes) | `24B` (`ptr`, `len`, `cap`) | Yes (unless static literal `cap == 0`) | Freed when the owning `str` drops (`cap > 0`) |

Treat memory diagrams as a **semantic model** rather than a promise about hardware registers: the optimizer is free to keep a `u64` in a CPU register or inline a small function, as long as the ownership and lifetime guarantees remain identical.

## Work through the example {#stack-heap-example}

In this example, `count()` creates a local `Vec<u64>`, reads its length, and returns that `u64` to the caller.

```blood snippet="lesson_stack_heap.blood"
```

Trace what lives in memory at each point during `count()`:

| Step | Active frames | `xs` on stack | Heap buffer | Returned value |
| --- | --- | --- | --- | --- |
| Enter `count()` | `test`, `count` | Uninitialized | None | — |
| `let xs: Vec<u64> = [1, 2, 3]` | `test`, `count` | `{ ptr, len: 3, cap: 3 }` | `[1, 2, 3]` (live) | — |
| `xs.len()` | `test`, `count` | `{ ptr, len: 3, cap: 3 }` | `[1, 2, 3]` (live) | `3u64` computed |
| Return from `count()` | `test` | Frame popped; `xs` dropped | `[1, 2, 3]` **freed** | `3u64` returned to `test` |

Step through the interactive diagram below (`L1` → `L2` → `L3`) to watch `xs`'s heap buffer get allocated inside `count` and deterministically freed the instant `count` returns:

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Stack Frame & Heap Lifecycle in `count()`",
  "subtitle": "Step through L1, L2, and L3 to see how `xs` owns its heap buffer and frees it automatically when `count` returns `3`.",
  "code": "fn count() -> u64 {\n    let xs: Vec<u64> = [1, 2, 3]\n    let n = xs.len()\n    n\n}\n\npub fn main() {\n    let total = count()\n}",
  "snapshots": [
    {
      "badge": "L1",
      "line": 2,
      "tone": "normal",
      "caption": "`count`'s stack frame holds `xs` (a 24-byte `{ ptr, len, cap }` header) pointing to `[1, 2, 3]` on the heap.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "total", "state": "uninit" }
          ]
        },
        {
          "name": "count",
          "vars": [
            { "name": "xs", "state": "owned", "pointsTo": "heap_xs" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_xs", "label": "Vec<u64> len=3, cap=3", "cells": ["1", "2", "3"], "state": "live" }
      ]
    },
    {
      "badge": "L2",
      "line": 3,
      "tone": "normal",
      "caption": "`xs.len()` reads the `len` field (`3`) into a plain `u64` local `n` on the stack. `n` has no pointer into the heap buffer.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "total", "state": "uninit" }
          ]
        },
        {
          "name": "count",
          "vars": [
            { "name": "xs", "state": "owned", "pointsTo": "heap_xs" },
            { "name": "n", "state": "owned", "value": "3" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_xs", "label": "Vec<u64> len=3, cap=3", "cells": ["1", "2", "3"], "state": "live" }
      ]
    },
    {
      "badge": "L3",
      "line": 8,
      "tone": "ok",
      "caption": "`count` returns `3` into `total`, pops its stack frame, and frees `heap_xs` immediately—no garbage collector needed.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "total", "state": "owned", "value": "3" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_xs", "label": "freed on scope exit", "cells": ["1", "2", "3"], "state": "freed" }
      ]
    }
  ]
}
```

## Returning owned values vs. dangling views {#stack-heap-returning}

Because `xs` is freed when `count()` returns, what happens if you actually want the caller to receive the elements of `xs`?

You have two options—and only one of them is sound:

1. **Return ownership (`-> Vec<u64>`).** Returning `xs` moves the 24-byte `{ ptr, len, cap }` header into the caller's stack frame. Because ownership transferred out, `count` does **not** free the heap buffer; the caller now owns it and will free it when the caller's binding drops. Zero elements are copied!
2. **Return a view (`-> [u64]`).** A slice `[u64]` does *not* own its storage—it only borrows `xs`. When `count` returns, `xs` is freed, leaving the slice dangling. Blood catches this at compile time with `view_escapes`.

### This code does not compile: returning a view of a local `Vec` {#stack-heap-bad-return}

```blood title="bad_dangling_slice.blood" status="compile-error"
namespace lesson_stack_heap

fn bad_view() -> [u64] {
    let xs: Vec<u64> = [1, 2, 3]
    xs.view_of()            // ERROR [view_escapes]: `xs` is freed when `bad_view` returns
}
```

To hand the data to the caller, return the owned `Vec<u64>` directly:

```blood title="good_owned_return.blood"
namespace lesson_stack_heap

fn make_numbers() -> Vec<u64> {
    let xs: Vec<u64> = [1, 2, 3]
    xs                      // OK: moves ownership of the 24B header to the caller
}

test "caller owns returned vector" {
    let nums = make_numbers()
    assert nums.len() == 3
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Deterministic cleanup and short-lived arenas"
In a garbage-collected language, dropping `xs` at the end of `count()` leaves its heap buffer sitting around until a collector cycle scans memory and reclaims it. In Blood, `xs` has a single owner, so the compiler inserts the exact `free` call at the closing `}` of `count()`—predictable latency, zero GC pauses, and zero hidden reference-count increments. If you later have a hot loop allocating dozens of temporary buffers that all die together, Blood also provides scoped bump arenas (`provide { std.mem.Arena } { ... }`), which you will explore in *Linear Types, Arenas & `defer`*.
```

## Practice independently {#stack-heap-practice}

Write down which names still exist after `count()` returns. Then modify `count()` locally to return the vector itself (`-> Vec<u64>`) and assert `nums[2] == 3` in the test. Finally, explain in one sentence why returning an owned `Vec<u64>` compiles while returning a `view` (`[u64]`) into a local `Vec<u64>` is rejected with `view_escapes`.

## Check your understanding {#stack-heap-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "stack-heap-concept",
      "kind": "concept",
      "prompt": "Does returning the length require returning the vector?",
      "options": [
        {
          "id": "a",
          "label": "Yes, every result borrows the entire frame."
        },
        {
          "id": "b",
          "label": "No, the `u64` length is an independent value copied out while `xs` is freed."
        }
      ],
      "correctId": "b",
      "explanation": "The `u64` returned by `xs.len()` is a plain 8-byte integer with no pointer into `xs`'s heap buffer. Blood returns the integer and frees `xs` at the end of `count()`."
    },
    {
      "id": "stack-heap-sso",
      "kind": "concept",
      "prompt": "On a 64-bit target, how many heap allocations does `let tag = \"blood\"` perform?",
      "options": [
        {
          "id": "a",
          "label": "Zero — strings up to 23 UTF-8 bytes fit inline inside `str`'s 24-byte stack value (and static literals have `cap == 0`)."
        },
        {
          "id": "b",
          "label": "One — every `str` always allocates a heap buffer and a reference count."
        }
      ],
      "correctId": "a",
      "explanation": "Blood's `str` is a 24-byte zero-RC value that stores up to 23 UTF-8 bytes inline, and static string literals (`cap == 0`) point directly to read-only binary data without allocating or freeing."
    },
    {
      "id": "stack-heap-return-vec",
      "kind": "compile",
      "prompt": "What happens when a function builds `let xs: Vec<u64> = [1, 2, 3]` and returns `xs` with return type `-> Vec<u64>`?",
      "options": [
        {
          "id": "a",
          "label": "Compile error `view_escapes` because `xs` is a local variable."
        },
        {
          "id": "b",
          "label": "It compiles and moves the 24-byte header to the caller with zero element copies."
        },
        {
          "id": "c",
          "label": "It compiles by deep-cloning the heap buffer on return."
        }
      ],
      "correctId": "b",
      "explanation": "Returning an owned `Vec<u64>` transfers ownership of its 24-byte `{ ptr, len, cap }` header to the caller. The heap buffer stays in place with zero copies and is freed when the caller's binding drops."
    }
  ]
}
```

```challenge
{
  "id": "stack-heap-edit",
  "filename": "lesson_stack_heap.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_stack_heap\n\nfn count() -> u64 {\n    let xs: Vec<u64> = [1, 2]\n    xs.len()\n}\n\ntest \"length\" { assert count() == 3 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A vector represents a growable collection and owns its backing storage. When a function has finished using a local vector, Blood can release its owned resources.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_stack_heap.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_stack_heap.blood"
}
```
