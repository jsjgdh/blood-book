---
title: Copying and moving
subtitle: Small copyable values duplicate trivially on the stack; heap-owning values transfer ownership by move.
readTime: 10 MIN READ
---

## The mental model {#copy-move-mental-model}

Imagine copying a plain integer versus copying a `Vec<u64>`:

- For `let a: u64 = 5`, the entire value is 8 bytes sitting right on the stack. Writing `let b = a` copies those 8 bytes into `b`. Now `a` and `b` are completely independent numbers; changing `b` cannot affect `a`, and freeing neither requires calling the heap allocator.
- For `let xs: Vec<u64> = [1, 2, 3]`, the stack holds a 24-byte `{ ptr, len, cap }` header pointing to a heap buffer. If moving `xs` into another owner left **both** bindings owning the same heap pointer, then when the block ended both owners would try to free the exact same address—a catastrophic **double-free** bug.

Blood eliminates double-free at compile time by dividing types into two everyday categories:

- **Copy types** (`u64`, `i64`, `f64`, `bool`, and small `@derive(Copy)` structs): plain bits with no heap ownership. Reading or passing them duplicates their bits, and the original binding stays valid.
- **Affine (move) types** (`Vec<T>`, `str`, `Bytes`, `Map<K, V>`, `Box<T>`, and ordinary `struct`s): single-owner values. Passing them with `move` transfers ownership to the new owner and invalidates the old binding (`⊗`). If you want two independent heap owners, you ask for `.clone()` explicitly.

## Work through the example {#copy-move-example}

Start with a `Copy` scalar (`u64`). Because `u64` is copyable, `a` remains completely usable after `let b = a`:

```blood snippet="lesson_copy_move.blood"
```

Compare what happens step by step for a `Copy` value (`u64`) versus a moved heap value (`Vec<u64>`):

| Operation | Type kind | `a` / `xs` after line | `b` / `ys` after line | Heap work |
| --- | --- | --- | --- | --- |
| `let b = a` (`u64`) | `Copy` | Valid (`R`, `W`, `O`), value `5` | Valid (`R`, `W`, `O`), value `5` | None (8B stack copy) |
| `let ys = move xs` (`Vec<u64>`) | Affine | Invalid (`⊗` — moved) | Valid (`R`, `W`, `O`), owns buffer | None (24B header move) |
| `let ys = xs.clone()` (`Vec<u64>`) | Affine | Valid (`R`, `W`, `O`), owns buffer #1 | Valid (`R`, `W`, `O`), owns buffer #2 | Allocates & copies `n` elements |

## What happens when you move a heap value {#copy-move-heap}

When you pass a heap-owning `Vec<u64>` to a function that takes `move`, ownership leaves the caller's binding immediately.

### This code does not compile: using a moved vector {#copy-move-bad-vec}

```blood title="bad_move_vec.blood" status="compile-error"
namespace lesson_copy_move

fn consume(move nums: Vec<u64>) -> u64 {
    nums.len()
}

test "cannot read after move" {
    let xs: Vec<u64> = [1, 2, 3]
    let n = consume(move xs)
    assert n == 3
    assert xs.len() == 3    // ERROR [use_after_move]: `xs` was moved on line 9
}
```

Once `xs` is moved into `consume`, `consume` owns the heap buffer and frees it before returning. Reading `xs.len()` on the next line would touch freed memory, so Blood refuses to compile it.

### Reassignment, partial moves, and indexing {#copy-move-nuances}

Three practical rules come up constantly once you start moving values:

1. **Reassignment restores a moved binding.** A moved local is simply empty (`⊗`), not permanently banned. Assigning a fresh value (`xs = [10, 20]`) makes `xs` valid again with full `R`, `W`, and `O` permissions.
2. **Structs allow partial moves.** If `cfg` has two fields `host: str` and `port: u64`, you can move `cfg.host` out alone (`let old = move cfg.host`) while continuing to read `cfg.port`. Just refill `cfg.host` before using `cfg` as a whole struct again.
3. **You cannot move out of a runtime index (`move_from_index`).** Writing `let first = move names[0]` on a `Vec<str>` is refused because the compiler cannot track an empty hole at a runtime index `i`. For `Copy` elements (`Vec<u64>`), `let n = nums[0]` copies the bits out cleanly; for non-`Copy` elements (`Vec<str>`), view (`names[0]`), duplicate (`names[0].clone()`), or swap out with `std.Vec.take(mut names, 0)` or `std.mem.take(mut names[0])`.

```blood title="bad_move_from_index.blood" status="compile-error"
namespace lesson_copy_move

test "cannot move non-Copy element out of Vec" {
    let names: Vec<str> = ["ada", "grace"]
    let first = move names[0] // ERROR [move_from_index]: leaves a hole in `names`
    assert first == "ada"
}
```

## Opting into Copy with `@derive(Copy)` {#copy-move-derive}

User-defined structs are **affine by default**—even if all their fields are numbers—so that adding a heap-owning field later does not silently break callers that relied on implicit copying. When a small value type truly represents plain data (like a 2D coordinate or an RGB color), opt in explicitly with `@derive(Copy)`:

```blood title="derive_copy_point.blood"
namespace lesson_copy_move

@derive(Copy)
struct Point {
    x: i64,
    y: i64,
}

test "copyable struct" {
    let p1 = Point { x: 3, y: 4 }
    let p2 = p1
    assert p1.x + p2.y == 7
}
```

### This code does not compile: `@derive(Copy)` with a heap field {#copy-move-bad-derive}

A struct can only be `Copy` if **every** field inside it is `Copy`. Adding a `Vec<u64>` or `str` field causes Blood to reject `@derive(Copy)` with `invalid_copy`:

```blood title="bad_derive_copy.blood" status="compile-error"
namespace lesson_copy_move

@derive(Copy)
struct BadRecord {          // ERROR [invalid_copy]: field `tags` is not Copy
    id: u64,
    tags: Vec<str>,
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Copy, Affine, and Linear: Blood's three ownership tiers"
Most types you write are **Affine** (used at most once; freed automatically on scope exit). Small plain-data types opt into **Copy** (`@derive(Copy)`) for trivial bitwise duplication. OS handles and concurrency primitives (`std.os.Fd`, `Shared<T>`, `Task<T, E>`) use **Linear** (`linear struct`), which must be consumed *exactly* once and can never be copied or silently dropped. Notice also that Blood has no `@derive(Clone)` attribute—you duplicate owned values directly with `.clone()` when you need an independent heap copy.
```

## Practice independently {#copy-move-practice}

Assign a new number to `b` after copying `a` (`b = 99`) and verify `a` stayed at `5`. Now compare that with a function taking an owned `str` by `move`: write `fn take_text(move s: str) -> u64 { s.len() }`, call it with `move label`, and check whether you can still read `label` afterward—then reassign `label = "fresh"` and verify it compiles again.

## Check your understanding {#copy-move-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "copy-move-concept",
      "kind": "concept",
      "prompt": "Why does reading `a` after `let b = a` work in `lesson_copy_move.blood`?",
      "options": [
        {
          "id": "a",
          "label": "`u64` is a `Copy` type, so its 8 bytes are duplicated on the stack."
        },
        {
          "id": "b",
          "label": "All user-defined values are always copyable."
        }
      ],
      "correctId": "a",
      "explanation": "`u64` is a `Copy` type with no heap ownership. Duplicating its bits into `b` leaves `a` completely valid and independent."
    },
    {
      "id": "copy-move-double-free",
      "kind": "concept",
      "prompt": "Why does Blood invalidate `xs` after `let ys = move xs` on a `Vec<u64>`?",
      "options": [
        {
          "id": "a",
          "label": "To save 24 bytes of stack space."
        },
        {
          "id": "b",
          "label": "To guarantee a single owner frees the heap buffer, preventing double-free and use-after-free."
        },
        {
          "id": "c",
          "label": "Because `Vec<u64>` is always stored in read-only memory."
        }
      ],
      "correctId": "b",
      "explanation": "If both `xs` and `ys` remained owners of the same heap pointer, both would free it at scope exit (double-free). Invalidating `xs` keeps ownership unique."
    },
    {
      "id": "copy-move-derive-copy",
      "kind": "compile",
      "prompt": "Can you put `@derive(Copy)` on `struct User { id: u64, name: str }`?",
      "options": [
        {
          "id": "a",
          "label": "Yes — `User` only has two fields."
        },
        {
          "id": "b",
          "label": "No — `str` is not `Copy`, so the compiler refuses with `invalid_copy`."
        }
      ],
      "correctId": "b",
      "explanation": "`@derive(Copy)` requires every field to be `Copy`. Because `str` owns heap storage for strings longer than 23 bytes, it is affine rather than `Copy`."
    }
  ]
}
```

```challenge
{
  "id": "copy-move-edit",
  "filename": "lesson_copy_move.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_copy_move\n\ntest \"copy number\" {\n    let a: u64 = 5\n    let b = a + 1\n    assert a + b == 10\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A scalar count can be used in a computation and still be read afterwards. The same intuition is unsafe for a moved vector. Learn to identify the kind of value before tracing its use.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_copy_move.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_copy_move.blood"
}
```
