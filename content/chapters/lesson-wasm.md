---
title: WebAssembly as a target
subtitle: Compile pure Blood logic to compact `wasm32-wasip1` and browser `cdylib` modules with explicit host memory and imports.
readTime: 10 MIN READ
---

## The mental model {#wasm-mental-model}

WebAssembly (`wasm32`) is a portable binary instruction format that runs inside a sandboxed host (a browser JavaScript engine, a WASI runtime, or an embedded edge worker). Unlike native targets, a Wasm module has **no ambient OS**: every byte of memory lives in a growable linear memory buffer, and every external capability—printing, clocks, network calls, or DOM access—must be explicitly supplied by the host as imports.

Keep one distinction clear from the start: **compiling your Blood application to Wasm** is completely separate from running the Blood compiler itself in a browser. Your compiled `.wasm` binary contains only your program and Blood's tiny Wasm support glue.

### Two WebAssembly targets: WASI vs browser `cdylib` {#wasm-targets-table}

Blood supports two primary WebAssembly targets, each tailored to a distinct host model:

| Target & command | Runtime environment | Exports & OS surface |
| --- | --- | --- |
| `wasm32-wasip1` | Standalone WASI runtimes (`wasmtime`, `wasmer`, edge workers) | Entry point `main`; WASI surface currently provides `std.sys.Stdio` only |
| `wasm32-unknown-unknown --emit cdylib` | Browser JS hosts, Node.js, or custom embedders | Auto-passes `--export-memory` to `wasm-ld`; exposes `@export` functions plus `blood_alloc` / `blood_free` |

Both targets share the same concurrency model: **`wasm32` is single-threaded** (`Tasks.width() == 1`), so `PoolTasks` executes work inline without spawning OS threads.

## Work through the example {#wasm-example}

A pure function that maps numbers to numbers is naturally portable across native CPUs, WASI, and browsers because it requires zero host imports:

```blood snippet="lesson_wasm.blood"
```

To call `double` from a JavaScript host, add `@export("double")` on the function (with `ffi: Ffi { symbols: [...] }` in `package.blood`) and compile with `blood build`:

```terminal title="Compile for WASI and browser cdylib"
$ blood test lesson_wasm.blood
$ blood build app.main --target wasm32-wasip1 -o app.wasm
$ blood build app.main --target wasm32-unknown-unknown --emit cdylib -o app_lib.wasm
```

### Linear memory, scratch buffers, and JavaScript host rules {#wasm-host-interop}

Passing integers across the Wasm boundary is direct, but passing strings, slices, or structs requires sharing bytes through the module's linear memory:

1. **Initialize once:** If the module exports `__wasm_call_ctors()`, the host must call it once right after instantiation before invoking any other export.
2. **Allocate host scratch buffers:** Call `exports.blood_alloc(n, 16) >>> 0` to reserve an `n`-byte 16-byte-aligned buffer in linear memory (a return value of `0` means allocation failed). Write your bytes into `new Uint8Array(memory.buffer, ptr, n)`, invoke your `@export` function with `(ptr, n)` (matching Blood's `[T]` / `mut [T]` or `Option<Ptr<T>>` + `CSize`), and release the buffer with `exports.blood_free(ptr, n)`.
3. **Refresh typed-array views after `memory.grow`:** Any call into Wasm can grow linear memory, which detaches existing JavaScript `ArrayBuffer` views. Always recreate `Uint8Array` / `DataView` from `exports.memory.buffer` after a Wasm call returns.
4. **JavaScript scalar conversions:** JavaScript treats Wasm `i32` values as signed, so coerce `u32` pointers and counts with `x >>> 0`. Wasm `i64` / `u64` parameters and returns map to JavaScript `BigInt`. For `bool`, pass `0` or `1` (`@export` and `@c_fn` inspect bit 0; imports, callbacks, and `mut` out-params treat any non-zero low byte as `true`), and narrow integers or enum tags are masked to their declared bit width.
5. **Null pointer traps:** Passing `0` (`NULL`) for `CStr`, `Ptr`, `MutPtr`, or a `@repr(C)` struct traps immediately on `wasm32`, just like on native targets. Use `Option<Ptr<T>>` or `Option<MutPtr<T>>` when `0` is valid.

### SIMD128 and Wasm linker flags {#wasm-simd-ld}

WebAssembly SIMD128 is enabled by default on `wasm32` targets. If you need compatibility with older runtimes that lack SIMD128, disable it with `BLOOD_CPU=-mno-simd128`.

For host-provided imports, declare an `extern service` in your package, list its symbols in `ffi.symbols`, and add `common: Link { ld_flags: ["--allow-undefined"] }` (in your own package). Allowed Wasm `ld_flags` are `--allow-undefined`, `--export-memory`, and `-L<dir>` (native-only flags like `-pthread` and `-Wl,-rpath,<dir>` are rejected on `wasm32`; override the linker binary via `BLOOD_WASM_LD` if needed).

## What does not compile (or traps) on `wasm32` {#wasm-compile-error}

`@export` functions cannot return a Blood slice `[T]` directly across the C/Wasm ABI because slices are fat pointers whose ownership cannot be transferred to a foreign caller:

```blood title="bad_wasm_export.blood" status="compile-error"
namespace bad_wasm_export

// Rejected: @export functions cannot return slices directly.
@export("greet")
pub fn greet(buf: [u8]) -> [u8] {
    buf
}
```

```deep-dive label="ABI BOUNDARY RULE" title="Returning buffers and indirect calls on `wasm32`"
Instead of returning `[u8]`, write into a caller-supplied `mut out: [u8]` slice and return the written length, return `Ptr<u8>` alongside a `mut len: u32` out-param, or pack a `(ptr, len)` pair into a single `u64`. Also note that `@indirect` function-pointer calls on `wasm32` trap both when `fp == 0` and when `fp > std.u32.MAX`.
```

## Practice independently {#wasm-practice}

Draw a clean boundary around `double`. Notice that it takes a `u64` and returns a `u64`, with zero `needs` clauses. What extra host operation would be required if you wanted `double` to print its answer? Under `wasm32-wasip1`, printing requires `std.sys.Stdio`; under `wasm32-unknown-unknown`, you must import a host logging function via `extern service`. Always test edge inputs like `0` and `1` under `blood test` before comparing native and Wasm builds.

## Check your understanding {#wasm-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "wasm-concept",
      "kind": "concept",
      "prompt": "Does a Wasm target guarantee that the full compiler can run in a browser?",
      "options": [
        {
          "id": "a",
          "label": "No, the compiler and its dependencies need separate porting and verification."
        },
        {
          "id": "b",
          "label": "Yes, every program automatically runs in every browser."
        }
      ],
      "correctId": "a",
      "explanation": "No, the compiler and its dependencies need separate porting and verification. WebAssembly is a portable binary instruction format with an explicitly supplied host environment. A compiled module may need imports for I/O and memory. Compiling a Blood application to Wasm is distinct from running the Blood compiler itself in the browser."
    },
    {
      "id": "wasm-memory",
      "kind": "concept",
      "prompt": "Why must a JavaScript host recreate its `Uint8Array` view of `memory.buffer` after calling a Blood Wasm export?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood encrypts linear memory after every call."
        },
        {
          "id": "b",
          "label": "Because `memory.grow` inside Wasm detaches the previous JavaScript `ArrayBuffer`."
        },
        {
          "id": "c",
          "label": "Because `wasm-ld` does not export memory for `cdylib` builds."
        }
      ],
      "correctId": "b",
      "explanation": "Whenever Wasm allocates and grows linear memory, existing JS typed-array views become detached. Always construct a fresh view from `exports.memory.buffer` after a Wasm call."
    },
    {
      "id": "wasm-threads",
      "kind": "concept",
      "prompt": "How does `PoolTasks` behave when compiled for `wasm32-wasip1` or `wasm32-unknown-unknown`?",
      "options": [
        {
          "id": "a",
          "label": "It spawns Web Workers automatically."
        },
        {
          "id": "b",
          "label": "It fails to compile unless `BLOOD_THREADS=1` is set."
        },
        {
          "id": "c",
          "label": "It runs single-threaded (`Tasks.width() == 1`) and executes `PoolTasks` work inline."
        }
      ],
      "correctId": "c",
      "explanation": "Blood's `wasm32` targets run single-threaded with `Tasks.width() == 1`, executing `PoolTasks` inline without needing OS threads."
    }
  ]
}
```

```challenge
{
  "id": "wasm-edit",
  "filename": "lesson_wasm.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_wasm\n\npub fn double(n: u64) -> u64 { n + 2 }\n\ntest \"portable computation\" { assert double(12) == 24 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A pure function is naturally portable because it takes data and returns data. Keep the calculation separate from the host integration; choose the supported target using the pinned `blood guide ffi` and targets documentation.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_wasm.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_wasm.blood"
}
```
