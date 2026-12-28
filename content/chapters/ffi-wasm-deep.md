---
title: FFI, C ABI & WebAssembly
subtitle: Interop cleanly with C libraries via `extern service`, export `@repr(C)` symbols, ship multi-target `cdylib`/`staticlib` artifacts, and compile compact `wasm32` modules.
readTime: 16 MIN READ
---

## Capability-Gated Foreign Functions {#ffi-capabilities}

Unlike languages where any transitive dependency can silently dereference raw pointers or invoke arbitrary C symbols, Blood requires explicit manifest permission for FFI. Every package that declares `extern service`, `@export`, `@c_fn`, or uses `std.os.Libc` must list its symbols in `package.blood` under `ffi: Ffi { symbols: [...] }` (exact names or trailing `*`; `Libc` alone uses `Ffi {}`). External dependencies—even transitive ones—require explicit opt-in via `Dep { allow_ffi: true }` or a root `Grant { via, allow_ffi: true }`, with foreign callbacks separately approved via `allow_callbacks`.

| Mechanism | Purpose | Safety Boundary |
| --- | --- | --- |
| `extern service S` | Import C functions with Blood types (`[T]`, `@repr(C)`, `CStr`, `mut` scalar out-params) | Requires `ffi.symbols` in `package.blood`; `"@indirect"` must be listed explicitly |
| `@export("name")` / `@c_fn` | Export a non-generic, non-failing Blood function with C ABI (or `signal_safe: true` handler) | Traps return `0` in `cdylib`/`staticlib`; inspect `blood_last_trap_code()` on the same thread |
| `@repr(C)` + `@derive(abi.C)` | Guarantee C struct/union/enum layout and emit C11 headers (`--emit-header`) | Checked at compile time; zero manual header drift |
| `@derive(bind.Pack)` | Deterministic binary packing/unpacking (`pack`, `bind.reader`, `unpack`, `bind.finished`) | Portable wire/buffer framing across C and Wasm without pointer aliasing |
| `std.Unsafe` | Raw pointer arithmetic (`Ptr`/`MutPtr`), union writes with `priv` fields, and `@indirect` calls | Isolated to nested `provide { std.Unsafe } { provide { S } { ... } }` scopes in local `ffi` packages |

## Exporting C-Compatible Types and Functions {#ffi-export-example}

Mark structs and unions that cross the C or WebAssembly boundary with `@repr(C)` (and payload enums with `@repr(C, uN)` or `@repr(C, iN)`). Adding `@derive(abi.C)` lets Blood emit a matching C11 header automatically with `blood build --emit cdylib --emit-header out.h`, or programmatically via `abi.C.c_decl(Option<ColorQuad>.None)` and `abi.c_header("TYPES_H", [d1, d2])`. You can also place `@derive(abi.C)` on a non-generic `fn` or `extern service` to generate `C_for_<name>() -> str`.

```blood snippet="ffi_abi.blood"
```

Notice that `pack_rgba` uses `.to_u32()` instead of `as u32`—Blood never permits silent `as` casts, even in low-level bit-packing code.

### Production Builds: `cdylib`, `staticlib`, Apple Slices, and Hot Reload {#ffi-production-builds}

Blood builds native libraries directly for desktop, server, and mobile targets—including C11 header emission and symbol prefixing so two Blood static libraries can be linked into the same C/Swift/Objective-C application without runtime collisions:

```terminal title="Emit shared, static, mobile, and hot-reload libraries"
$ blood build my_pkg --emit cdylib --emit-header out.h -o libfoo.so
$ blood build my_pkg --emit staticlib --target ios-arm64 --rt-prefix my_pkg_rt --emit-header out.h -o libfoo.a
$ blood build app.tick --dev --emit dylib --state-type app.State -o tick.dylib
```

| Build flag / target | Behavior & requirements |
| --- | --- |
| `--emit cdylib` | Shared library with a hidden internal runtime |
| `--emit staticlib` | Static archive for Apple `arm64` slices and Linux `x86-64`/`arm64` (`glibc`/`musl`; not Android) |
| `--emit-header out.h` | Roots `@export`s and declares `blood_thread_enter`/`leave`, `blood_last_trap_code`/`msg`, and `blood_cdylib_last_trap` |
| `--rt-prefix NAME` | Renames runtime helpers; any non-`blood` prefix hides `staticlib` internals (required when linking 2+ Blood staticlibs) |
| Apple targets | `ios`, `tvos`, `visionos`, `watchos` + `-arm64` or `-sim-arm64`, plus `maccatalyst-arm64` (`BLOOD_IOS_SDK`, `BLOOD_XROS_SIMULATOR_SDK`, etc.) |
| `--dev --emit dylib --state-type T` | Hot-reloadable dynamic module for an `--export-rt` host |

### Holding Stateful Handles Across FFI Without Mutable Globals {#ffi-stateful-handles}

Blood has no mutable globals. When a C or Swift caller needs a stateful Blood object that survives across multiple `@export` calls, you have two idiomatic options:

1. **Caller-owned buffers:** Accept a flat `@repr(C)` `mut s: S` or `mut buf: [u8]` allocated by the caller.
2. **Opaque `std.hot` handles (zero `std.Unsafe`):** Store any owned `std.Storable` value inside `std.hot` and hand C an opaque `u64` handle:
   - `std.hot.try_box_new(val)` creates a thread-pinned handle (`Result<u64, T>`).
   - `std.hot.try_box_new_shared(val)` creates a cross-thread exclusive handle for `std.Portable` values.
   - Borrow the stored value with `try_with_box` / `try_with_box_mut`, or temporarily extract it when calling services with `try_box_take` / `try_box_put` (`try_box_claim` distinguishes `Busy` from `Invalid`).
   - Free the handle with `try_box_drop` (or `try_box_into_inner` for `linear` types).

```deep-dive label="FOREIGN THREADS & TRAP DIAGNOSTICS" title="Calling Blood from C-spawned threads"
When an external C, Swift, or Go thread enters a Blood `cdylib` or `staticlib`, pair its lifecycle with the header-declared `blood_thread_enter()` and `blood_thread_leave()` helpers. After any non-`signal_safe` `@export` call that may trap, check `blood_last_trap_code()` immediately on the same thread (`0` = ok; non-zero = trapped, with details from `blood_last_trap_msg()`).
```

## Targeting WebAssembly (`wasm32`) {#wasm-target}

Blood compiles directly to compact WebAssembly binaries—often 25% smaller than equivalent Rust Wasm builds after gzip—because there is no hidden runtime bloat.

```terminal title="Build WASI and browser Wasm modules"
$ blood build app.main --target wasm32-wasip1 -o app.wasm
$ blood build app.main --target wasm32-unknown-unknown --emit cdylib -o app.wasm
```

Key deployment rules to remember on `wasm32`:
- **Single-threaded execution:** `Tasks.width() == 1`; `PoolTasks` executes inline. WASI (`wasm32-wasip1`) currently exposes `std.sys.Stdio` only.
- **Memory & scratch allocator:** `cdylib` builds automatically pass `--export-memory` to `wasm-ld` and export `blood_alloc(n, 16) >>> 0` (returns `0` on failure) and `blood_free(p, n)`. Call `__wasm_call_ctors()` once if exported, and refresh JS `Uint8Array` views after any call that may trigger `memory.grow`.
- **Host scalar types:** In JavaScript hosts, coerce `u32` pointers and lengths with `x >>> 0`, pass `u64` as `BigInt`, and pass `bool` as `0` or `1`.
- **Host imports & SIMD128:** Declare imports with `extern service` + `ffi.symbols` and `common: Link { ld_flags: ["--allow-undefined"] }` in your own package. SIMD128 is enabled by default (`BLOOD_CPU=-mno-simd128` disables it).

## What Does Not Compile {#ffi-compile-error}

### Forbidden `as` casts in bit-packing code

Using Rust-style `as` casts inside bit-packing or FFI code is rejected immediately:

```blood title="bad_cast.blood" status="compile-error"
namespace bad_cast

pub fn widen(b: u8) -> u32 {
    b as u32
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="forbidden_as_cast"
Blood has no `as` cast operator. Use explicit conversion methods like `b.to_u32()` or `std.num.clamp(x, 0, 255).to_u8()`.
```

### Returning a slice directly from `@export`

Slices carry a borrowed pointer and length; returning one across C or Wasm would leave ownership ambiguous:

```blood title="bad_export_slice.blood" status="compile-error"
namespace bad_export_slice

@export("copy_header")
pub fn copy_header(src: [u8]) -> [u8] {
    src
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="invalid_export_return_slice"
`@export` functions cannot return slices. Write into a caller-provided `mut out: [u8]` buffer and return the byte count, return `Ptr<u8>` plus a `mut out_len: u32` out-param, or pack `(ptr, len)` into a `u64`.
```

## Checkpoint {#ffi-wasm-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Verify Blood's FFI, C ABI, and WebAssembly rules.",
  "questions": [
    {
      "id": "ffi-wasm-0",
      "kind": "concept",
      "prompt": "What two attributes guarantee C struct layout and enable automatic C11 header generation?",
      "options": [
        { "id": "a", "label": "`@repr(C)` and `@derive(abi.C)`" },
        { "id": "b", "label": "`@derive(std.Json)` and `@export`" },
        { "id": "c", "label": "`@overflow(wrap)` and `@derive(Copy)`" }
      ],
      "correctId": "a",
      "explanation": "`@repr(C)` fixes field layout to the C ABI, and `@derive(abi.C)` lets Blood emit accurate C11 declarations."
    },
    {
      "id": "ffi-wasm-1",
      "kind": "concept",
      "prompt": "How does Blood prevent transitive dependencies from silently invoking arbitrary C symbols?",
      "options": [
        { "id": "a", "label": "FFI is disabled in all packages." },
        { "id": "b", "label": "Packages must declare `ffi.symbols` and dependents must opt in with `allow_ffi: true`." },
        { "id": "c", "label": "FFI is only allowed inside `test` blocks." }
      ],
      "correctId": "b",
      "explanation": "Blood treats FFI as an explicit capability in `package.blood`, making native boundaries auditable."
    },
    {
      "id": "ffi-wasm-2",
      "kind": "concept",
      "prompt": "What flag must you pass when linking two separate Blood `staticlib` archives into the same native app?",
      "options": [
        { "id": "a", "label": "`--rt-prefix NAME` with a unique non-`blood` prefix per staticlib so internal runtime symbols stay hidden and do not collide." },
        { "id": "b", "label": "`--allow-undefined` so the linker ignores duplicate symbols." },
        { "id": "c", "label": "`--no-checksum` to skip ABI validation." }
      ],
      "correctId": "a",
      "explanation": "`--rt-prefix NAME` renames the exported runtime helpers (`blood_thread_enter`, `blood_last_trap_code`, etc.) and hides `staticlib` internals when set to a non-`blood` prefix."
    }
  ]
}
```

```challenge
{
  "id": "edit-ffi-abi",
  "filename": "ffi_abi.blood",
  "prompt": "Replace the forbidden `as u32` cast with Blood's explicit `.to_u32()` conversion method.",
  "starterCode": "pub fn widen(b: u8) -> u32 {\n    b as u32\n}",
  "solutionCode": "pub fn widen(b: u8) -> u32 {\n    b.to_u32()\n}",
  "note": "Blood refuses `as` casts. Call `.to_u32()` on `b`.",
  "passMessage": "Explicit conversion accepted! Your code passes Blood's cast and ABI checks.",
  "rules": [
    { "kind": "must_not_match", "pattern": "\\bas\\s+u32\\b", "message": "Remove the `as u32` cast." },
    { "kind": "must_contain", "pattern": "b.to_u32()", "message": "Use `b.to_u32()` to widen `u8` to `u32`." }
  ]
}
```
