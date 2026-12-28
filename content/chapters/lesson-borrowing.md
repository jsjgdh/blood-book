---
title: Read and write access
subtitle: A read borrow lets a function inspect a value while a mutable borrow grants exclusive in-place write access.
readTime: 11 MIN READ
---

## The mental model {#borrowing-mental-model}

Moving ownership into a helper function and returning it back just to read or increment a value would be tedious. Instead, Blood lets you **borrow** a place temporarily while the caller keeps ownership:

- A **read borrow** (`x: T`) grants **Read (`R`)** permission. Any number of readers can inspect the same place simultaneously.
- A **mutable borrow** (`mut x: T`) grants **exclusive Read + Write (`R + W`)** permission. While the mutable borrow is active, no other reader or writer may touch that place.

This is the **Aliasing XOR Mutability** law: at any instant, a place in memory can have *many readers* **or** *one exclusive writer*—never both. Without this rule, one part of your program could hold a view into a `Vec` while another part calls `.push(...)` and reallocates the backing array out from under it.

Notice also how Blood handles local variables versus parameters: ordinary local bindings (`let n: u64 = 2`) are already writable by their owner without extra syntax, while **borrowing a place mutably across a function boundary** requires `mut` in both the parameter list (`fn bump(mut n: u64)`) and the call site (`bump(mut n)`).

## Work through the example {#borrowing-example}

Here, the caller owns the counter `n`. The helper `bump` takes a mutable parameter and increments it in place. Writing `bump(mut n)` at the call site makes the in-place mutation immediately visible to anyone reading the test.

```blood snippet="lesson_borrowing.blood"
```

Trace the permissions on `n` across a read borrow and a mutable borrow:

| Step | Expression | `n` in caller | Callee access | Result |
| --- | --- | --- | --- | --- |
| 1 | `let n: u64 = 2` | `R`, `W`, `O` | — | Caller owns `n = 2` |
| 2 | `bump(mut n)` (during call) | Temporarily locked | Exclusive `R + W` via `mut n` | `n` updated from `2` to `3` in place |
| 3 | `bump(mut n)` (after return) | `R`, `W`, `O` restored | Frame popped | Caller still owns `n`, now `3` |
| 4 | `assert n == 3` | `R`, `W`, `O` | — | Reads updated value |

Step through the interactive diagram below (`L1` → `L2` → `L3`) to see how an exclusive mutable borrow works on a heap-backed `Vec<u8>`: `append_bang(mut buf)` temporarily locks `main`'s `buf` while mutating the heap buffer in place, then hands full ownership back to `main` with zero copies.

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Exclusive Mutable Borrow in Memory",
  "subtitle": "Watch how `append_bang(mut buf)` borrows `buf` exclusively to mutate the heap buffer in place, then returns control to `main`.",
  "code": "fn append_bang(mut v: Vec<u8>) {\n    v.push(33u8)  // '!'\n}\n\npub fn main() {\n    let buf: Vec<u8> = b\"HI\".to_vec()\n    append_bang(mut buf)\n    assert buf.len() == 3\n}",
  "snapshots": [
    {
      "badge": "L1",
      "line": 6,
      "tone": "normal",
      "caption": "`main` owns `buf` with full `R + W + O` permissions pointing to `[\"H\", \"I\"]` on the heap.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "buf", "state": "owned", "pointsTo": "heap_buf" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_buf", "label": "Vec<u8> len=2", "cells": ["H", "I"], "state": "live" }
      ]
    },
    {
      "badge": "L2",
      "line": 2,
      "tone": "normal",
      "caption": "Inside `append_bang(mut buf)`, `v` holds the sole mutable borrow to `heap_buf` and appends `'!'` directly in place.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "buf", "state": "borrowed", "pointsTo": "heap_buf", "faded": true }
          ]
        },
        {
          "name": "append_bang",
          "vars": [
            { "name": "v", "state": "owned", "pointsTo": "heap_buf" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_buf", "label": "Vec<u8> len=3 (mutated)", "cells": ["H", "I", "!"], "state": "live" }
      ]
    },
    {
      "badge": "L3",
      "line": 8,
      "tone": "ok",
      "caption": "`append_bang` returns and releases its exclusive borrow. `main` still owns `buf`, now observing length `3`.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "buf", "state": "owned", "pointsTo": "heap_buf" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_buf", "label": "Vec<u8> len=3", "cells": ["H", "I", "!"], "state": "live" }
      ]
    }
  ]
}
```

## When the borrow checker says no {#borrowing-refusals}

Three compile-time errors guard the boundary between read and write access. Seeing them up front makes every diagnostic effortless to fix.

### This code does not compile: mutating a read borrow {#borrowing-bad-mutate-read}

If a function omits `mut` on its parameter, Blood enforces read-only access and rejects any write with `cannot_mutate_immutable_borrow`:

```blood title="bad_mutate_read.blood" status="compile-error"
namespace lesson_borrowing

fn broken_bump(n: u64) {
    n = n + 1               // ERROR [cannot_mutate_immutable_borrow]: `n` is a read borrow
}
```

### This code does not compile: aliasing a mutable argument {#borrowing-bad-aliasing}

Passing the same variable twice to a call where either parameter is `mut` violates exclusivity and is rejected with `call_aliases` / `aliased_call_arguments`:

```blood title="bad_aliasing_mut.blood" status="compile-error"
namespace lesson_borrowing

fn add_into(mut dst: Vec<u64>, src: Vec<u64>) {
    for x in src { dst.push(x) }
}

test "cannot alias mut and read argument" {
    let nums: Vec<u64> = [1, 2]
    add_into(mut nums, nums) // ERROR [call_aliases]: `nums` borrowed both mutably and read-only
}
```

If `add_into` were allowed to read `src` while pushing into `dst` (the exact same `Vec`), pushing could reallocate the buffer mid-loop and invalidate the loop's view! To duplicate elements into the same vector, clone `nums` first or record `let len = nums.len()` and push by index.

### This code does not compile: mutating under a live view {#borrowing-bad-live-view}

Holding a read view into a collection removes `W` from the collection until the view's **last use**. Trying to mutate before that last use triggers `live_view`:

```blood title="bad_live_view_mut.blood" status="compile-error"
namespace lesson_borrowing

test "cannot push while view is live" {
    let items: Vec<str> = ["alpha", "beta"]
    let first = items[0]
    items.push("gamma")     // ERROR [live_view]: `first` is still used on the next line
    assert first == "alpha"
}
```

## Non-lexical loan endings and disjoint fields {#borrowing-nll-fields}

Blood's borrow checker is precise in two ways that eliminate false positives:

1. **Loans end at the holder's last use, not the closing brace.** In the `live_view` example above, simply moving `assert first == "alpha"` one line *above* `items.push("gamma")` makes the code compile—the moment `first` is no longer used, `items` regains `W` immediately.
2. **Sibling struct fields borrow independently.** Viewing `stats.label` locks `stats.label` against writes, but leaves `stats.count` completely writable:

```blood title="disjoint_fields.blood"
namespace lesson_borrowing

struct Stats {
    label: str,
    count: u64,
}

fn bump(mut n: u64) { n = n + 1 }

test "sibling field stays writable" {
    let stats = Stats { label: "hits".clone(), count: 2 }
    let name = stats.label  // views `stats.label` only
    bump(mut stats.count)   // OK: `stats.count` is a disjoint field
    assert name == "hits"   // last use of `name`
    assert stats.count == 3
}
```

One more rule to remember inside `mut` functions: you may temporarily move out of a `mut` place between statements, as long as you **refill it before the function exits**. Leaving a `mut` parameter empty on any return path is rejected with `mut_place_empty`.

```deep-dive label="CONCEPT DEEP DIVE" title="Why `v.push(v.len())` compiles in Blood"
At first glance, `v.push(v.len())` looks like an aliasing conflict: `push` mutates `v` while `v.len()` reads `v`. Blood handles direct argument-0 `mut` receivers specially: it evaluates the arguments (`v.len()`, producing a `u64`) **first**, finishes that read borrow, and only then activates the exclusive mutable borrow on `v` to run `push`. That way everyday idioms like `v.push(v.len())` work naturally without weakening aliasing safety.
```

## Practice independently {#borrowing-practice}

Call `bump(mut n)` twice in a row and check `n` after each call. Next, write a second helper `fn is_even(n: u64) -> bool { n % 2 == 0 }` that only reads `n`. Call it without `mut` (`assert !is_even(n)`), and explain why `is_even` takes an ordinary read parameter instead of `mut n: u64`.

## Check your understanding {#borrowing-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "borrowing-concept",
      "kind": "concept",
      "prompt": "Who owns `n` after `bump(mut n)` returns?",
      "options": [
        {
          "id": "a",
          "label": "The caller."
        },
        {
          "id": "b",
          "label": "The function permanently takes ownership."
        }
      ],
      "correctId": "a",
      "explanation": "A mutable borrow (`mut n`) gives `bump` temporary exclusive write access. When `bump` returns, the caller still owns `n` with its updated value."
    },
    {
      "id": "borrowing-aliasing",
      "kind": "compile",
      "prompt": "Why does Blood reject `add_into(mut nums, nums)`?",
      "options": [
        {
          "id": "a",
          "label": "Because `Vec<u64>` cannot be passed to functions."
        },
        {
          "id": "b",
          "label": "Because it violates Aliasing XOR Mutability (`call_aliases`): `nums` cannot be borrowed mutably and read-only in the same call."
        },
        {
          "id": "c",
          "label": "Because `nums` is a `Copy` type."
        }
      ],
      "correctId": "b",
      "explanation": "Exclusive mutable access forbids any simultaneous reader or second writer on the same place, preventing iterator invalidation and dangling views during reallocation."
    },
    {
      "id": "borrowing-last-use",
      "kind": "trace",
      "prompt": "When does a read borrow created by `let first = items[0]` end?",
      "options": [
        {
          "id": "a",
          "label": "Only at the closing `}` of the enclosing function."
        },
        {
          "id": "b",
          "label": "Immediately after the last use of `first`, restoring Write (`W`) permission on `items`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood ends loans at the holder's last use rather than waiting for the end of the lexical block, so you can mutate `items` as soon as `first` is no longer read."
    }
  ]
}
```

```challenge
{
  "id": "borrowing-edit",
  "filename": "lesson_borrowing.blood",
  "prompt": "Repair line 7 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_borrowing\n\nfn bump(mut n: u64) { n = n + 1 }\n\ntest \"increment\" {\n    let n: u64 = 2\n    bump(n)\n    assert n == 3\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The caller owns the counter. The helper takes a mutable parameter and changes it in place. The call includes `mut` to make the effect visible.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_borrowing.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 7 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_borrowing.blood"
}
```
