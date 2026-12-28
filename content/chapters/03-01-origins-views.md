---
title: Origins, Views & Permissions
subtitle: How Blood guarantees memory safety with zero garbage collection and zero `'a` lifetime annotations.
readTime: 16 MIN READ
---

## Why Ownership Exists {#why-ownership}

Every systems language has to answer two hard questions about heap memory: **when is a buffer freed**, and **who is allowed to resize or overwrite it while someone else is reading it**? Get the first wrong and you get use-after-free or memory leaks. Get the second wrong and growing a `Vec` reallocates its backing array while a pointer into the old array is still live.

Garbage-collected languages (Python, JavaScript, Go) solve both problems at runtime by keeping every referenced object alive until a collector sweeps it. Rust solves both at compile time with borrow checking, eliminating GC pauses, but asks you to thread explicit `'a` lifetime parameters through function signatures and structs whenever borrows cross boundaries.

Blood takes a third path: **compile-time permissions plus inferred origins**. Every local variable and field path is a **place** that carries three permissions—**Read (`R`)**, **Write (`W`)**, and **Own (`O`)**—and every borrowed **view** carries a compiler-inferred **origin set** naming the exact places it could point into. You get zero-GC memory safety, zero hidden reference counting, and zero `'a` syntax.

## The Four Words: Owner, View, Holder, Origin {#four-words}

Blood's entire memory model rests on four precise terms. Once you can point at any expression and name which of these four roles it plays, every ownership diagnostic becomes predictable.

| Term | Role in Memory | Everyday Blood Examples |
|---|---|---|
| **Owner** | Controls the storage and frees it when dropped. Duplicated explicitly with `.clone()`. | `let names: Vec<str> = ["ada"]`, plain `str`, `Box<T>`, `.to_owned()`, `.to_vec()` |
| **View** | A read-only borrow into an owner's storage. Never frees, never keeps a buffer alive. | `names[0]`, `s[0..4]`, `view str`, `[T]`, `Map.get_view(k)` |
| **Holder** | Anything that stores a view. Its loan stays active until the holder's **last use**. | A local `let first = names[0]`, a `view T` struct field, `Vec<view str>`, a `-> view T` return |
| **Origin** | The set of places a view may point into, inferred by the checker from the body. | `first` has origin `{ names }`; `longer(x, y)` has origin `{ x, y }` |

At the heart of these four concepts sits a single invariant: **at any moment, a place in memory may have either one exclusive writer OR any number of read-only views—never both**.

Creating a view temporarily strips `W` and `O` from every place in its origin set while keeping `R` intact. The moment the holder reaches its **last use**, the loan ends automatically and the lender regains `W` and `O`. Moving a non-`Copy` owner strips all three permissions (`R`, `W`, `O`) until the place is reassigned.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Mental Model Shift: How Blood Compares",
  "tabs": [
    {
      "id": "rust",
      "label": "Coming from Rust",
      "summary": "Blood enforces the same aliasing-XOR-mutability invariant as Rust, but infers view origins from function bodies instead of requiring `'a` lifetime parameters.",
      "otherLangLabel": "Rust (explicit 'a lifetimes)",
      "otherCode": "fn longer<'a>(x: &'a str, y: &'a str) -> &'a str {\n    if x.len() >= y.len() { x } else { y }\n}\n\nlet mut names = vec![\"ada\", \"grace\"];\nlet first = &names[0];\nassert_eq!(*first, \"ada\");\nnames.push(\"linus\");",
      "bloodCode": "pub fn longer(x: str, y: str) -> view str {\n    if x.len() >= y.len() { x } else { y }\n}\n\nlet names: Vec<str> = [\"ada\", \"grace\"]\nlet first = names[0]\nassert first == \"ada\"\nnames.push(\"linus\")"
    },
    {
      "id": "gc",
      "label": "Coming from Go / Python / JS",
      "summary": "No tracing GC pauses and no hidden shared references: mutating a slice or vector while a view into it is still live is caught at compile time instead of corrupting state.",
      "otherLangLabel": "Go (GC + shared backing array)",
      "otherCode": "names := []string{\"ada\", \"grace\"}\nhead := names[:1]\nnames = append(names, \"linus\") // may reallocate\n// head may now point at an older array\n_ = head",
      "bloodCode": "let names: Vec<str> = [\"ada\", \"grace\"]\nlet first = names[0]\n// names.push(\"linus\") here is refused [live_view]\nassert first == \"ada\"  // last use of `first`\nnames.push(\"linus\")    // W permission restored"
    }
  ]
}
```

## Visualizing Stack & Heap: Moves vs. Views {#stack-heap-visual}

Before we inspect permissions line by line, look at what actually happens on the **Stack** and **Heap** when you `move` a heap-backed `Vec<str>` into another function versus borrowing it as a read-only parameter. Click `L1`, `L2`, and `L3` below to step through memory state at each line.

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Stack & Heap: Why `move` Invalidates the Caller's Slot",
  "subtitle": "Compare L1, L2, and L3 side-by-side to see how `greet(move m1, move m2)` transfers ownership and frees heap buffers on return.",
  "compileError": true,
  "code": "fn greet(move g1: Vec<u8>, move g2: Vec<u8>) {\n    assert g1.len() + g2.len() > 0\n}\n\npub fn main() {\n    let m1: Vec<u8> = b\"Hello\".to_vec()\n    let m2: Vec<u8> = b\"world\".to_vec()\n    greet(move m1, move m2)\n    let total = m1.len() + m2.len()  // ERROR [use_after_move]\n}",
  "snapshots": [
    {
      "badge": "L1",
      "line": 2,
      "tone": "normal",
      "caption": "Inside `greet`, ownership moved from `main`'s `m1` and `m2` (faded arrows) into `g1` and `g2` (solid arrows owning the heap buffers).",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "m1", "state": "moved", "pointsTo": "buf#1", "faded": true },
            { "name": "m2", "state": "moved", "pointsTo": "buf#2", "faded": true }
          ]
        },
        {
          "name": "greet",
          "vars": [
            { "name": "g1", "state": "owned", "pointsTo": "buf#1" },
            { "name": "g2", "state": "owned", "pointsTo": "buf#2" }
          ]
        }
      ],
      "heap": [
        { "id": "buf#1", "label": "len=5, cap=5", "cells": ["H", "e", "l", "l", "o"], "state": "live" },
        { "id": "buf#2", "label": "len=5, cap=5", "cells": ["w", "o", "r", "l", "d"], "state": "live" }
      ]
    },
    {
      "badge": "L2",
      "line": 8,
      "tone": "normal",
      "caption": "`greet` returns and drops `g1` and `g2`, immediately freeing both heap buffers with zero GC pause. Back in `main`, `m1` and `m2` remain invalidated (`⊗`).",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "m1", "state": "moved" },
            { "name": "m2", "state": "moved" }
          ]
        }
      ],
      "heap": []
    },
    {
      "badge": "L3",
      "line": 9,
      "tone": "error",
      "caption": "Reading `m1.len()` after moving `m1` would touch freed memory! Blood rejects line 9 at compile time—borrow (`fn greet(g1: [u8], g2: [u8])`) instead of `move`.",
      "errorBanner": "ERROR [use_after_move]: `m1` was moved on line 8 (`greet(move m1, move m2)`). Pass a read borrow (`g1: [u8]`) if `main` still needs `m1` afterward.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "m1", "state": "error" },
            { "name": "m2", "state": "error" }
          ]
        }
      ],
      "heap": []
    }
  ]
}
```

## Interactive BloodScope: Step Through Permissions {#bloodscope-stepper}

Click any line below (or use Next / Previous) to watch how Blood's origin checker tracks `R`, `W`, and `O` permissions on `names` and `first`—and exactly why mutating a `Vec` while a view into it is still live triggers `live_view`.

```widget:bloodscope
{
  "type": "bloodscope",
  "title": "BloodScope · Live View & Origin Tracker",
  "subtitle": "Inspired by Brown University's Aquascope — inspect Read (R), Write (W), and Own (O) permissions line by line.",
  "steps": [
    {
      "line": 1,
      "code": "let names: Vec<str> = [\"ada\", \"grace\"]",
      "explanation": "`names` owns its 24-byte stack header and heap backing array. As an unborrowed owner, it holds full Read (`R`), Write (`W`), and Own (`O`) permissions.",
      "places": [
        { "name": "names", "r": "yes", "w": "yes", "o": "yes", "note": "Owner of heap buffer" }
      ]
    },
    {
      "line": 2,
      "code": "let first = names[0]",
      "explanation": "Indexing `names[0]` creates a read-only `view` holder whose origin is `{ names }`. While `first` is live, `names` temporarily loses `W` and `O` so the buffer cannot reallocate or drop under `first`.",
      "places": [
        { "name": "names", "r": "yes", "w": "lost", "o": "lost", "note": "Lent to `first` (still readable)" },
        { "name": "first", "r": "yes", "w": "no", "o": "no", "note": "Holder: view str (origin: { names })" }
      ]
    },
    {
      "line": 3,
      "code": "names.push(\"linus\")   // ERROR [live_view]",
      "explanation": "`names.push(...)` requires `W` permission on `names` because appending can reallocate the backing buffer and leave `first` dangling. Because `first` is still read on line 4, the checker rejects line 3.",
      "places": [
        { "name": "names", "r": "yes", "w": "lost", "o": "lost", "note": "Needs W, but origin locked by `first`" },
        { "name": "first", "r": "yes", "w": "no", "o": "no", "note": "Still live until line 4" }
      ],
      "error": "ERROR [live_view]: cannot mutate `names` while view `first` is still live (last used on line 4)."
    },
    {
      "line": 4,
      "code": "assert first == \"ada\"",
      "explanation": "This is the **last use** of `first`. Immediately after line 4, the loan ends automatically—no closing brace needed—and `names` regains `W` and `O`.",
      "places": [
        { "name": "names", "r": "yes", "w": "yes", "o": "yes", "note": "Loan ended — W & O restored" },
        { "name": "first", "r": "no", "w": "no", "o": "no", "note": "Loan ended after last use" }
      ]
    },
    {
      "line": 5,
      "code": "names.push(\"linus\")   // OK",
      "explanation": "With `first` gone, `names` has `W` permission again. Appending `\"linus\"` mutates in place with zero clones and zero lifetime annotations.",
      "places": [
        { "name": "names", "r": "yes", "w": "yes", "o": "yes", "note": "Mutated safely in place" }
      ]
    }
  ]
}
```

## Returning Views & Origin Ceilings {#returning-views}

When a function returns a `view`, Blood inspects the body to compute its **origin set**—the union of input parameters the returned view might borrow from. In `longer`, the return expression can yield either `x` or `y`, so the checker infers origin `{ x, y }` automatically. You simply write `-> view str`.

```blood title="src/longer.blood" snippet="longer.blood"
```

Because `longer` has inferred origin `{ x, y }`, any caller holding the result temporarily removes `W` and `O` from both arguments passed into `x` and `y` until the returned view's last use.

What if you want to pin an explicit upper bound on a function's public contract—for example, guaranteeing that a returned view only ever borrows from `a` and `b`, never from a third parameter `fallback`? Blood lets you declare an **origin ceiling** with `from { a, b }` on the return type. The checker then verifies that the body never returns a view outside `{ a, b }`, keeping API boundaries stable even when the implementation changes.

### Common Refusal: Returning a View of a Local (`view_escapes`) {#view-escapes}

A view can only return data whose origin belongs to the **caller**. If you create an owned value inside a function—even a slice `s[0..5]` of a local `str`—its storage is freed when the function returns. Returning a view into it would leave the caller holding a dangling pointer, so the checker stops you with `view_escapes`.

```widget:code
{
  "type": "code",
  "filename": "src/escape.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace demo\n\npub fn greeting_prefix() -> view str {\n    let s = \"hello, blood\".clone()\n    s[0..5]\n}",
  "diagnostic": {
    "afterLine": 5,
    "code": "view_escapes",
    "title": "returned view outlives its lender `s`",
    "lines": [
      "s is a local owner freed when `greeting_prefix` returns.",
      "help: return an owned `str` (`s[0..5].clone()`), or borrow from a parameter (`fn greeting_prefix(s: str) -> view str`)."
    ]
  }
}
```

Remember that a slice `s[a..b]` is always a **view**, even when `s` is a `str`. To fix `view_escapes`, choose one of two honest designs: either transfer ownership out by returning `str` (`s[0..5].clone()`), or accept `s: str` as a parameter so the caller owns the backing storage.

```blood title="src/escape_fixed.blood"
namespace demo

// Fix 1: Return an owned `str` when the function creates the data
pub fn owned_prefix() -> str {
    let s = "hello, blood".clone()
    s[0..5].clone()
}

// Fix 2: Return a `view str` when borrowing from a caller's parameter
pub fn borrowed_prefix(s: str) -> view str {
    s[0..5]
}
```

## Field-Path Granularity: Siblings vs. Indices {#field-granularity}

Blood does not lock an entire struct when you only borrow one of its fields. Permissions are tracked per **place path** (`profile.name` and `profile.visits` are distinct places). Borrowing `profile.name` strips `W` and `O` from `profile.name` and from whole-struct overwrites of `profile`, while leaving the sibling field `profile.visits` completely writable.

The same rule governs partial moves. Moving a single non-`Copy` field (`let old = move profile.name`) strips `R`, `W`, and `O` from `profile.name`—reading `profile.name` afterward triggers `use_after_move`—while `profile.visits` stays readable and writable. Just refill `profile.name` before using `profile` as a whole struct again.

```blood title="src/places.blood"
namespace demo

pub struct Profile {
    pub name: str,
    pub visits: u64,
}

test "sibling fields stay writable under a live view" {
    let p = Profile { name: "ada".clone(), visits: 1 }
    let label = p.name       // views p.name only
    p.visits += 1            // OK: sibling field p.visits still has W
    assert label == "ada"    // last use of `label`
    p.name.push(" lovelace") // OK: p.name regained W
    assert p.visits == 2
}
```

Indexed elements behave differently. In `names[i]`, the index `i` is a runtime value, so the compiler cannot statically track which single slot in a `Vec` is empty. That is why `let x = move names[0]` on a `Vec<str>` is refused with `move_from_index`: moving out of an index would leave a hole in the vector.

| Operation on `names: Vec<str>` | Checker Verdict | Why |
|---|---|---|
| `let x = names[0]` | Compiles (view) | Borrows element `0`; `names` loses `W`/`O` until `x`'s last use |
| `names[0].push("!")` | Compiles (in-place write) | Mutates element `0` directly without leaving a hole |
| `let x = names[0].clone()` | Compiles (owned copy) | Duplicates the element; `names[0]` stays valid |
| `let x = move names[0]` | Refused (`move_from_index`) | Cannot leave a runtime-indexed slot uninitialized; use `std.mem.take` or `Vec.take` |

Plain `Copy` bits (like `u64` or `@derive(Copy)` structs) copy out of an index automatically because copying them never leaves the slot invalid. For non-`Copy` elements, either view them, `.clone()` them, or swap them out with `std.mem.take(mut names[0])` or `Vec.replace`.

## Zero-RC Buffer Layout {#zero-rc-layout}

Because ownership is proven statically at compile time, Blood needs **no hidden reference counts** and **no copy-on-write magic**. On 64-bit targets, `Box<T>` is a single 8-byte unique pointer, `Vec<T>` is a 24-byte `{ ptr, len, cap }` triple, and `str` is a 24-byte value that stores strings up to **23 UTF-8 bytes completely inline** with zero heap allocations.

```widget:memory-layout
{
  "type": "memory-layout",
  "title": "64-Bit Stack Layout (Zero Hidden Refcounts)",
  "subtitle": "Every byte is accounted for. Short strings (<= 23 bytes) never touch the heap.",
  "items": [
    {
      "typeName": "Box<T>",
      "sizeBytes": 8,
      "maxBytes": 24,
      "note": "Single unique heap pointer",
      "segments": [{ "label": "ptr (8B)", "bytes": 8, "tone": "accent" }]
    },
    {
      "typeName": "Vec<T>",
      "sizeBytes": 24,
      "maxBytes": 24,
      "note": "Zero-RC buf<T> triple",
      "segments": [
        { "label": "ptr (8B)", "bytes": 8, "tone": "accent" },
        { "label": "len (8B)", "bytes": 8, "tone": "solid" },
        { "label": "cap (8B)", "bytes": 8, "tone": "muted" }
      ]
    },
    {
      "typeName": "str (<= 23B inline)",
      "sizeBytes": 24,
      "maxBytes": 24,
      "note": "Inline SSO — 0 heap allocations",
      "segments": [
        { "label": "inline UTF-8 bytes (23B)", "bytes": 23, "tone": "niche" },
        { "label": "tag", "bytes": 1, "tone": "accent" }
      ]
    }
  ]
}
```

Static string literals (`cap == 0`) and borrowed text are never freed in place. Recursive enum cells are headerless, uniquely owned, and deep-copied on `.clone()`. When you genuinely want shared ownership across threads or tasks, you opt in explicitly with `Shared<T>`, `Channel<T>`, or `Sink<T>`, which use atomic reference counts—never silently behind your back.

## The Clone Ladder & Naming Conventions {#clone-ladder}

When you pull data from a collection or pass it to another function, reach for the cheapest step on the **Clone Ladder** that satisfies the checker. Only climb to the next rung when the data genuinely needs a new owner.

| Rung | Strategy | Cost | Idiomatic Blood Forms |
|---|---|---|---|
| **1. Borrow** | View existing storage without allocating | Zero allocations | `view`, `v[i]`, `for x in v`, `Vec.get_view`, `Map.get_view`, `view_of`, `view_of_mut` |
| **2. Move** | Transfer ownership into a single-caller sink | Zero allocations | `move x`, `Vec.push(move x)`, `Map.insert(move k, move v)`, `std.mem.take(mut x)` |
| **3. Own / Copy** | Materialize an independent owner when data must outlive the lender | Allocates if > 23B (`str`) or heap-backed | `.to_owned()` (from `view str` / `view T`), `.to_vec()` (from `[T]`), `.clone()` (from an owner) |

Blood's standard library reinforces this ladder with four consistent method prefixes. Reading a method's prefix tells you immediately whether it borrows, allocates, or consumes its receiver:

| Prefix | Ownership Behavior | Examples |
|---|---|---|
| `as_*` | Borrows without allocating (returns a view) | `as_bytes`, `as_str` |
| `to_*` | Copies or converts into a fresh owned value | `.to_owned()`, `.to_vec()`, `.to_str()`, `.to_u64()` |
| `into_*` | Consumes the receiver by `move` (zero-copy conversion) | `Bytes.into_vec(move b)` |
| `from_*` | Constructs a new owned value from inputs | `std.text.from_utf8(bytes)`, `OsPath.from_str(s)` |

```deep-dive label="CONCEPT DEEP DIVE" title="Views Never Keep Buffers Alive — Reuse with .clear()"
Because a `view` carries no reference count, it never extends the lifetime of a `Vec` or `Bytes` buffer. Inside hot loops, avoid allocating a fresh `Vec` or `Bytes` on every iteration: allocate one buffer outside the loop, process borrowed views from it, and call `.clear()` at the top of each iteration to reuse its heap capacity with zero extra allocations.
```

## Check Your Understanding {#checkpoint-3-1}

```widget:quiz
{
  "type": "quiz",
  "title": "Ownership & Origins Checkpoint",
  "subtitle": "Predict the compiler verdict and trace permissions before moving on.",
  "questions": [
    {
      "id": "q3-1-1",
      "kind": "compile",
      "prompt": "Does this function compile? Look closely at the origin of the returned slice.",
      "code": "pub fn dangling() -> view str {\n    let s = \"hello\".clone()\n    s[0..2]\n}",
      "options": [
        { "id": "a", "label": "Yes — Blood extends `s` automatically like a garbage collector." },
        { "id": "b", "label": "No — `view_escapes`, because a view of a local variable cannot outlive its function." },
        { "id": "c", "label": "Yes — because `\"hello\"` fits in 23 inline bytes." }
      ],
      "correctId": "b",
      "explanation": "Even though `\"hello\"` is stored inline on the stack, `s` is a local owner whose stack frame ends when `dangling` returns. Returning `s[0..2]` triggers `view_escapes`; return an owned `str` (`s[0..2].clone()`) instead."
    },
    {
      "id": "q3-1-2",
      "kind": "trace",
      "prompt": "Trace the field-path permissions below. Does this test compile?",
      "code": "let p = Profile { name: \"ada\".clone(), visits: 1 }\nlet label = p.name\np.visits += 1\nassert label == \"ada\"",
      "options": [
        { "id": "a", "label": "No — `live_view`, because `label` locks the entire struct `p`." },
        { "id": "b", "label": "Yes — `label` only locks `p.name`, leaving sibling field `p.visits` with Write (`W`) permission." },
        { "id": "c", "label": "No — `use_after_move`, because `let label = p.name` moves `p.name`." }
      ],
      "correctId": "b",
      "explanation": "Blood tracks permissions per field path. `let label = p.name` creates a read-only view of `p.name`, removing `W` and `O` from `p.name` only. Sibling field `p.visits` retains `W` and mutates cleanly."
    },
    {
      "id": "q3-1-3",
      "kind": "concept",
      "prompt": "Why does Blood refuse `let item = move names[0]` on a `Vec<str>` with `move_from_index`?",
      "options": [
        { "id": "a", "label": "Because `Vec` elements are always immutable in Blood." },
        { "id": "b", "label": "Because `str` is a linear type that can never be moved." },
        { "id": "c", "label": "Because the compiler cannot statically track an uninitialized hole at a runtime index; you must view, `.clone()`, or swap/remove it." }
      ],
      "correctId": "c",
      "explanation": "Moving out of a runtime index would leave an uninitialized slot that later reads or drops could touch. View it (`names[0]`), duplicate it (`names[0].clone()`), or swap it out (`std.mem.take(mut names[0])`)."
    }
  ]
}
```

```challenge
{
  "id": "ch-3-1",
  "filename": "src/names.blood",
  "prompt": "Reorder lines 3 and 4 so `first` reaches its last use before `names.push(\"linus\")` mutates `names`.",
  "starterCode": "let names: Vec<str> = [\"ada\", \"grace\"]\nlet first = names[0]\nnames.push(\"linus\")\nassert first == \"ada\"",
  "solutionCode": "let names: Vec<str> = [\"ada\", \"grace\"]\nlet first = names[0]\nassert first == \"ada\"\nnames.push(\"linus\")",
  "note": "Because Blood ends loans at a view's last use, simply finishing with `first` before mutating `names` eliminates `live_view` with zero cloning.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "order_before",
      "first": "assert first",
      "second": "names.push",
      "message": "ERROR [live_view]: `first` is still live when `names.push` runs. Move `assert first` above `names.push`."
    }
  ]
}
```
