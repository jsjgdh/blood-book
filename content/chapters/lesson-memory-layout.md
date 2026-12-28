---
title: Representation and layout
subtitle: Understand how Blood maps structs, enums, alignment, and Structure-of-Arrays layouts to physical bytes in memory.
readTime: 10 MIN READ
---

## The mental model {#layout-mental-model}

Every value in a Blood program has two identities: its **logical model** (fields, variants, and invariants enforced by the type checker) and its **physical representation** (exact byte offsets, alignment boundaries, padding bytes, and tag encodings in memory).

By default, Blood reserves the right to optimize the physical representation of structs and enums for the target CPU. The compiler can reorder struct fields to eliminate wasted padding, pack enum discriminants into unused bit patterns, and choose register-friendly layouts. That freedom is a major performance advantage for pure Blood code—but it also means you should never assume a default struct's byte layout matches the order you wrote its fields in source.

When bytes must cross an external boundary—a C library, a memory-mapped file, a GPU uniform buffer, or a hardware register—you opt into an explicit representation contract with `@repr(...)` and measure the result on the target compiler.

### Alignment, padding, and struct size {#layout-alignment-padding}

Modern CPUs read memory in aligned words (2, 4, 8, or 16 bytes). A `u64` normally sits at an address divisible by 8; a `u32` at an address divisible by 4; a `u8` at any byte address. When a struct places a `u8` immediately before a `u64` under C layout rules (`@repr(C)`), the compiler inserts 7 invisible **padding bytes** so the `u64` lands on an 8-byte boundary, and rounds the total struct size up to a multiple of the struct's largest field alignment (its **stride**).

Compare two `@repr(C)` structs holding the exact same three fields in different orders:

| Layout | Field order | Offsets (bytes) | Padding bytes | Total size |
| --- | --- | --- | --- | --- |
| Poorly ordered (`@repr(C)`) | `a: u8`, `b: u64`, `c: u8` | `0`, `8`, `16` | 7 internal + 7 tail = 14 B | **24 bytes** |
| Tightly ordered (`@repr(C)`) | `b: u64`, `a: u8`, `c: u8` | `0`, `8`, `9` | 6 tail = 6 B | **16 bytes** |

Over an array of one million records, that single field-order difference wastes **8 megabytes** of RAM and reduces how many records fit in every L1/L2 cache line by a third.

### Representation attributes in Blood {#layout-repr-attributes}

Blood gives you a small, orthogonal set of attributes to control physical memory layout when the default representation is not enough:

| Attribute / Type | Memory guarantee | Primary use case |
| --- | --- | --- |
| Default (no `@repr`) | Compiler-chosen field order and tag packing | Everyday Blood structs and enums |
| `@repr(C)` | Fields laid out strictly in declaration order using C ABI alignment | C FFI structs, unions, binary buffers |
| `@repr(C, uN)` / `@repr(C, iN)` | Fixed integer tag width (`u8`, `i32`, etc.) with C-compatible payload layout | Tagged enums crossing C or Wasm boundaries |
| `@repr(transparent)` | Identical ABI and size to its single non-zero-sized field | Zero-cost opaque handles (`struct Handle { priv raw: u64 }`) |
| `@align(128)` / `std.sync.CachePadded<T>` | Pads value to separate cache lines | Atomic counters written concurrently by different threads |
| `@derive(std.SoA)` | Stores each field in its own contiguous `Vec` instead of interleaving structs | Hot loops, columnar scans, and SIMD vectorization |

```deep-dive label="CACHE LINES & FALSE SHARING" title="Why `@align(128)` beats 64-byte alignment on modern CPUs"
On x86-64, a single L1 cache line is 64 bytes, while Apple Silicon uses 128-byte cache lines—and x86 hardware prefetchers often fetch adjacent 64-byte pairs together. If two threads atomically increment counters stored next to each other in memory, both cores bounce the same cache line back and forth (**false sharing**), destroying parallel throughput. Wrapping each thread's atomic in `std.sync.CachePadded<T>` or annotating the struct with `@align(128)` keeps independent counters on separate cache lines across both x86-64 and Apple Silicon.
```

## Work through the example {#layout-example}

Start with the logical model. A numeric value is logically independent from any surrounding struct, and functions that operate on fields do not depend on whether `x` is at byte offset `0` or byte offset `8`.

```blood snippet="lesson_memory_layout.blood"
```

When you graduate from a logical `Point` to a hot data structure or an FFI boundary, you add the exact representation attribute required by the workload:

```blood title="layout_patterns.blood"
namespace layout_patterns

// Fixed C ABI layout for an external renderer or FFI call.
@repr(C)
@derive(abi.C, Copy)
pub struct Vertex {
    pub x: f32
    pub y: f32
    pub z: f32
    pub color: u32
}

// Columnar storage: each field lives in its own contiguous Vec.
// Iterating over `xs` touches zero `color` bytes.
@derive(std.SoA)
pub struct Particle {
    pub x: f32
    pub y: f32
    pub vx: f32
    pub vy: f32
}

// Zero-cost opaque handle: identical ABI to `u64`, cannot be confused with raw integers.
@repr(transparent)
pub struct FileHandle {
    priv raw: u64
}
```

Notice how `@derive(std.SoA)` changes the memory access pattern without changing your domain model. In a standard Array of Structures (`Vec<Particle>`), updating every particle's `x` coordinate loads `y`, `vx`, and `vy` into the CPU cache too. With `@derive(std.SoA)`, `x` and `vx` live in tight contiguous arrays that stream directly into SIMD registers (`std.simd`).

## What does not compile {#layout-compile-errors}

Blood rejects layout declarations that cannot satisfy their ABI promises at compile time.

### Transparent wrappers with multiple fields

`@repr(transparent)` guarantees that a struct has the exact same ABI representation as its single wrapped field. Giving it two payload fields breaks that guarantee:

```blood title="bad_transparent.blood" status="compile-error"
namespace bad_transparent

@repr(transparent)
pub struct BadHandle {
    priv raw: u64
    priv flags: u32
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="invalid_repr_transparent"
`@repr(transparent)` requires exactly one non-zero-sized field. If you need to pass multiple fields across C or Wasm, use `@repr(C)` instead—or pack both values into a single `u64` before wrapping it.
```

### Silent `as` casts instead of explicit conversions

Low-level layout code often narrows or widens integers when packing bitfields or reading offsets. Blood forbids C/Rust-style `as` casts so truncation and sign extension can never happen silently:

```blood title="bad_narrow.blood" status="compile-error"
namespace bad_narrow

pub fn low_byte(word: u64) -> u8 {
    word as u8
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="forbidden_as_cast"
Blood has no `as` cast operator. Use explicit conversion methods such as `(word & 0xFFu64).to_u8()` or bounded helpers so every bit-width change is visible in review.
```

## Verifying layout and generated code {#layout-verify}

Never guess whether a layout change eliminated padding, bounds traps, or register spills. Inspect the compiler's static checks and lowered assembly directly:

```terminal title="Inspect lowered checks and assembly"
$ blood profile app.main --static
$ blood profile app.main --fn update_particles --asm
```

`--static` reports which traps and stack spills remain after optimization (add `--prove` to count checks before LLVM). `--fn SUBSTR --asm` prints the exact machine instructions emitted for your function so you can confirm whether fields stay in registers or vectorize cleanly.

## Practice independently {#layout-practice}

In the snippet above, imagine replacing the two `Point` fields (`x` and `y`) with a single field holding their sum `x + y`. The struct shrinks from 16 bytes to 8 bytes, but the original horizontal coordinate `x` is no longer recoverable. Always separate the **information** your program must preserve from the **physical layout** (`@repr(C)`, field ordering, `@derive(std.SoA)`, or `@align(128)`) you choose to store it.

## Check your understanding {#layout-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "memory-layout-concept",
      "kind": "concept",
      "prompt": "Can field ordering alone establish every platform's struct size?",
      "options": [
        {
          "id": "a",
          "label": "No, alignment and ABI rules matter."
        },
        {
          "id": "b",
          "label": "Yes, struct size is always the sum of source field lengths."
        }
      ],
      "correctId": "a",
      "explanation": "No, alignment and ABI rules matter. Representation describes how values occupy bytes in memory. Alignment, padding and enum representation depend on type and target. Source-level logical models should avoid claiming a precise layout without measurement."
    },
    {
      "id": "memory-layout-padding",
      "kind": "concept",
      "prompt": "Why does `@repr(C) struct S { a: u8, b: u64, c: u8 }` occupy 24 bytes instead of 10?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood stores a 14-byte runtime type header inside every struct."
        },
        {
          "id": "b",
          "label": "Because `b: u64` requires 8-byte alignment (7 bytes of internal padding) and total size rounds up to a multiple of 8 (7 bytes of tail padding)."
        },
        {
          "id": "c",
          "label": "Because `u8` fields always occupy 8 bytes in `@repr(C)`."
        }
      ],
      "correctId": "b",
      "explanation": "Under `@repr(C)`, fields stay in declaration order. Aligning `b: u64` inserts 7 bytes after `a`, and rounding the total stride to 8 bytes appends 7 tail bytes after `c`."
    },
    {
      "id": "memory-layout-soa",
      "kind": "concept",
      "prompt": "When should you reach for `@derive(std.SoA)` or `@align(128)`?",
      "options": [
        {
          "id": "a",
          "label": "Use `@derive(std.SoA)` to store each field in its own `Vec` for cache/SIMD scans, and `@align(128)` (or `std.sync.CachePadded<T>`) to stop false sharing between thread-owned atomics."
        },
        {
          "id": "b",
          "label": "Use `@align(128)` on every struct so the compiler skips bounds checks."
        },
        {
          "id": "c",
          "label": "Use `@derive(std.SoA)` whenever a struct must be passed to a C function."
        }
      ],
      "correctId": "a",
      "explanation": "`@derive(std.SoA)` improves spatial locality when hot loops touch a subset of fields, while `@align(128)` / `CachePadded<T>` isolates concurrent atomic writes onto distinct cache lines."
    }
  ]
}
```

```challenge
{
  "id": "memory-layout-edit",
  "filename": "lesson_memory_layout.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_memory_layout\n\nstruct Point { x: u64, y: u64 }\nfn horizontal(p: Point) -> u64 { p.y }\n\ntest \"point\" { assert horizontal(Point { x: 4, y: 9 }) == 4 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A numeric value is logically independent from any surrounding struct. Measure actual type sizes using the pinned compiler's facilities when building a binary format. This example exercises the logical representation only.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_memory_layout.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_memory_layout.blood"
}
```
