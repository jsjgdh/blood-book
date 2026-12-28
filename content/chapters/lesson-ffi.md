---
title: Foreign Function Interfaces & C ABI
subtitle: Cross the native C boundary safely with `extern service`, `@repr(C)`, `@export`, `abi.C`, `std.Unsafe`, and explicit manifest permissions.
readTime: 13 MIN READ
---

## Capability-gated FFI {#ffi-capability-gated}

In Blood, calling C code is never ambient or invisible. Any package that declares an `extern service`, `@export`, `@c_fn`, or uses `std.os.Libc` must declare the exact allowed symbols in its `package.blood` manifest under `ffi: Ffi { symbols: [...] }` (exact symbol names or trailing `*` wildcards; using `std.os.Libc` alone uses `Ffi {}`).

Special native features must also be explicitly listed in `symbols`:
- Objective-C selectors and classes, plus `"_Block_copy"` when creating `@objc_block` closures.
- `"@indirect"` for calling C function pointers via `@indirect` (deliberately **not** matched by `*` wildcards).

External dependencies that use FFI—even indirectly—require explicit opt-in via `Dep { allow_ffi: true }` or a root `Grant { via, allow_ffi: true }` (with C callbacks separately gated by `allow_callbacks`). Once a direct dependency has `allow_ffi: true`, `main` and tests can `provide` that dependency's `extern service` without declaring `ffi` themselves. That single rule makes auditing native attack surface straightforward: every C symbol a dependency can touch is visible in `package.blood`.

### Native C builds and linker flags {#ffi-c-build}

When a package compiles C glue alongside Blood code, `Ffi.{common, macos, linux, windows}` accepts `Link` settings: `c_sources`, `include_dirs`, `c_flags`, `libs`, `lib_dirs`, `frameworks`, and `ld_flags`. Native `ld_flags` allow `-pthread`, `-Wl,-rpath,<dir>`, and `-L<dir>` (no space; in-package paths like `vendor/lib`, or system paths under `/usr/lib`, `/usr/local/lib`, or `/opt/homebrew/lib`). On macOS, `-Wl,-rpath,@loader_path/lib` resolves a shared library in `lib/` beside the executable (Linux `$ORIGIN` is refused). On Windows, `-Wl,/SUBSYSTEM:WINDOWS` and `-Wl,/DELAYLOAD:<name>.dll` (bare ASCII basename, at most 64 bytes; auto-links `delayimp`) are supported.

## Importing C functions with `extern service` {#ffi-extern-service}

Foreign functions are modeled as services so they integrate naturally with Blood's `needs` and `provide` system and can be mocked or substituted cleanly in tests:

```blood title="native_math.blood"
namespace native_math

extern service NativeMath {
    fn abs_i32(x: i32) -> i32 = "abs"
    fn fill_count(mut out_len: u32) -> i32 = "c_fill_count"
}

pub fn safe_abs(x: i32) -> i32 needs { NativeMath } {
    NativeMath.abs_i32(x)
}
```

Blood maps native types across the C ABI using strict, predictable rules:

| Blood parameter / return type | C ABI representation | Safety & lifetime rules |
| --- | --- | --- |
| `x: [T]` / `mut x: [T]` | `(const T *ptr, size_t len)` / `(T *ptr, size_t len)` | Prefix with `@ptr` (or `@ptr x: Option<[T]>`) for a flat `T *` (`.None` = `NULL`) |
| Flat `@repr(C)` struct or tagged enum | `s: S` -> `const S *`, `mut s: S` -> `S *`, `move s: S` -> by value | Returns by value (`@export` too); `@repr(transparent)` passes by value unless `mut` |
| Scalar / fieldless-enum out-param (`mut x: T`) | Non-null `T *` (no `std.Unsafe` required) | Imports lend a stack copy written back on success; `@export` checks `NULL`, disjointness, and enum tags on entry |
| `std.ffi.CStr` | NUL-terminated `const char *` | `c"..."` for static strings; `from_str`/`from_bytes` need `std.mem.Arena` and fail `std.Malformed` on interior NUL |
| `fails { std.os.Errno }` | Negative return -> `Errno` | Converts `< 0` C returns into typed Blood failures |
| `std.ffi.Ptr<T>` / `std.ffi.MutPtr<T>` | Non-null `const T *` / `T *` | `from_raw`/`read`/`write`/arithmetic require `std.Unsafe`; `raw`/`null`/`is_null` do not |

### Managing lifetimes, opaque handles, and `std.Unsafe` {#ffi-lifetimes-unsafe}

Three patterns prevent the most common C interop bugs:

1. **Opaque handles:** Wrap raw C pointers in `@repr(transparent) struct Handle { priv raw: u64 }` (`priv` is required). Returning `NULL` from C into `Handle` traps `assertion_failed`; use `Option<Handle>` whenever C can return `NULL`.
2. **Keeping buffers alive:** Blood frees owned values right after their last Blood use—not at the end of the lexical block.
3. **Scoping `std.Unsafe`:** Raw pointer dereferences and `@indirect` function-pointer calls require `std.Unsafe`. You must nest `provide { std.Unsafe } { provide { S } { ... } }` rather than combining them in one `provide` block, and `std.Unsafe` can only be provided in the local `ffi`-enabled package's `main` (matching manifest `entry` when set), a `test`, or a needs-free non-`signal_safe` `@export`.

```deep-dive label="LIFETIME TRAP AT THE C BOUNDARY" title="Keeping buffers alive with `defer keep(v)`"
Blood frees an owned value right after its last Blood use—not at the end of the enclosing block. If you hand a buffer's raw pointer to a C function and never touch the Blood variable again, the buffer can be freed early while C still reads it. Anchor its lifetime to the end of the block with `defer keep(v)` (using a helper `priv fn keep<T>(_v: T) {}`).
```

## Exporting Blood to C and generating headers {#ffi-exports}

Mark C-callable Blood functions with `@export("symbol_name")` (or `@c_fn` with `signal_safe: true` for OS signal handlers). Exports must be non-generic, cannot declare a `fails` clause, and may only list non-`@indirect` `extern service`s in `needs`.

- **Null checks and traps:** Passing `NULL` for `CStr`, `Ptr`, `MutPtr`, or a `@repr(C)` struct parameter traps on entry. For slices, `(NULL, 0)` is an empty slice while `(NULL, n > 0)` traps, and `mut` slices must be disjoint. In native `staticlib` and `cdylib` builds (except `signal_safe` handlers), a trap returns `0`—callers must inspect `blood_last_trap_code()` immediately on the same thread (`0` means no trap).
- **No mutable globals:** Hold state across FFI calls by taking a caller-owned `mut s: S` (flat `@repr(C)`) or `mut [u8]`, or by storing owned `std.Storable` state in `std.hot` behind an opaque `u64` handle (`try_box_new` / `try_box_new_shared`, `try_with_box_mut`, `try_box_drop`) without needing `std.Unsafe`.
- **Automatic C11 headers:** Annotate exported `@repr(C)` structs with `@derive(abi.C, Copy)` and emit both the shared library and its matching C11 header in one command:

```terminal title="Build a C-callable shared library with header"
$ blood build my_pkg --emit cdylib --emit-header out.h -o libmy_pkg.so
```

## What does not compile across the FFI boundary {#ffi-bad-examples}

### Nullable scalar out-parameters with `Option<T>`

Blood has one clear way to write a scalar out-parameter: `mut x: i32` becomes a non-null `int32_t *`. For a pointer that C may set to `NULL`, write `Option<std.ffi.MutPtr<i32>>`. `Option<i32>` is not a C pointer, so an exported function cannot declare it:

```blood title="bad_out_param.blood" status="compile-error"
namespace bad_out_param

@export("get_status")
pub fn get_status(out_code: Option<i32>) -> i32 {
    0
}
```

Blood refuses the file with `extern_signature`: parameter 1 does not cross to C. The message lists what a C parameter may be: a scalar, a slice of flat elements, a handle, a flat `@repr(C)` record, or an `Option` of a handle or a record.

```deep-dive label="COMPILER DIAGNOSTIC" title="extern_signature"
Use `mut out_code: i32` for a non-null `int32_t *` out-parameter, `Option<std.ffi.MutPtr<i32>>` for a nullable `int32_t *`, or `std.ffi.MutPtr<i32>` for an aliased or C-retained non-null pointer. An `extern service` import accepts `Option<i32>` in its declaration, but nothing in C tells the two sides who writes the pointer, so keep the same rule on both sides.
```

### Exporting fallible or generic functions

C has no concept of Blood's typed `fails` clauses or monomorphized generics, so `@export` rejects both:

```blood title="bad_export.blood" status="compile-error"
namespace bad_export

@export("parse_id")
pub fn parse_id(raw: [u8]) -> u64 fails { std.Malformed } {
    0u64
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="invalid_export_signature"
`@export` functions must be non-generic and cannot declare `fails`. Catch failures inside the Blood wrapper and map them to a C status code or `@repr(C)` error struct before returning.
```

## Testing the pure wrapper contract first {#ffi-pure-wrapper}

Before wiring a real `extern service`, isolate input clamping, range checks, and ownership invariants in a pure Blood wrapper that runs under `blood test --engine vm`.

```blood snippet="lesson_ffi.blood"
```

Test boundary values like `254`, `255`, `256`, and `1000` in Blood first, and document which side of the FFI boundary owns and frees every buffer.

## Check your understanding {#ffi-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict how Blood enforces safety at the native boundary.",
  "questions": [
    {
      "id": "ffi-concept",
      "kind": "concept",
      "prompt": "Is foreign native code automatically memory safe because Blood calls it?",
      "options": [
        {
          "id": "a",
          "label": "No, the foreign implementation is a trusted boundary."
        },
        {
          "id": "b",
          "label": "Yes, Blood checks the body of all C libraries."
        }
      ],
      "correctId": "a",
      "explanation": "Foreign native code is outside Blood's ownership checker. Blood gates which symbols can be called via `package.blood` and checks ABI boundaries, but the C implementation itself is trusted."
    },
    {
      "id": "ffi-keep",
      "kind": "concept",
      "prompt": "Why might you need `defer keep(buf)` after passing a raw pointer from `buf` into C?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood frees values after their last Blood use, and C holding a raw pointer is not tracked as a use."
        },
        {
          "id": "b",
          "label": "Because `defer` allocates extra memory on the heap."
        }
      ],
      "correctId": "a",
      "explanation": "Blood uses last-use drop timing. Anchoring `buf` with `defer keep(buf)` ensures the allocation stays alive until the block exits."
    },
    {
      "id": "ffi-out-params",
      "kind": "concept",
      "prompt": "How do you declare a nullable `int32_t *` out-parameter in an `extern service`?",
      "options": [
        {
          "id": "a",
          "label": "Use `Option<i32>`."
        },
        {
          "id": "b",
          "label": "Use `Option<std.ffi.MutPtr<i32>>` (or `mut x: i32` when non-null)."
        },
        {
          "id": "c",
          "label": "Use `mut x: [i32]` without `@ptr`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood refuses `Option<T>` for scalar pointers. Use `mut x: T` for safe non-null scalar out-params (no `std.Unsafe`) and `Option<MutPtr<T>>` when C accepts `NULL`."
    }
  ]
}
```

```challenge
{
  "id": "ffi-edit",
  "filename": "lesson_ffi.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_ffi\n\nfn clamp_small(n: u64) -> u64 { if n > 256 { 255 } else { n } }\n\ntest \"wrapper boundary\" { assert clamp_small(256) == 255 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "256 is already above the 0..=255 `u8` ceiling, so `n > 256` lets 256 slip through unclamped.",
    "Change `n > 256` to `n > 255` so 256 clamps to 255."
  ],
  "tests": "blood test lesson_ffi.blood",
  "passMessage": "The boundary check now clamps 256 cleanly to 255 before crossing FFI.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_ffi.blood"
}
```
