---
title: Linear Types, Arenas & `defer`
subtitle: Resources that cannot be silently dropped, scoped bump arenas, and reverse-order cleanup with `defer` and `errdefer`.
readTime: 14 MIN READ
---

## Affine vs. Linear Types {#linear-types}

Most owned values in Blood—such as `str`, `Vec<T>`, `Map<K, V>`, and ordinary structs—are **affine**. An affine value can be used **at most once**: you may move it into another function, or you may simply let it fall out of scope at the end of a block, and Blood frees its memory automatically. For plain heap buffers, automatic cleanup is ideal because freeing memory cannot fail and requires no external service.

Operating-system and concurrency resources are different. Closing a file descriptor, releasing a database handle, or awaiting a spawned task is not just freeing RAM—it is a real protocol step that may flush buffers, require a service capability like `needs { std.sys.Fs }`, or report an I/O error. If a language silently drops those resources in hidden destructors, errors get swallowed, panics abort during unwinding, or handles leak when a programmer forgets to handle an early exit.

Blood solves this with **linear types** (`linear struct`). A linear value must be used **exactly once**:

| Ownership Kind | Example Types | Copyable? | Auto-dropped at Scope Exit? | Compiler Refusal |
|---|---|---|---|---|
| **Copy** (`@derive(Copy)`) | `u64`, `bool`, `Point` | Yes (bitwise copy) | Yes (trivial) | `invalid_copy` if a field cannot copy |
| **Affine** (default `struct`) | `str`, `Vec<T>`, `Bytes`, `Box<T>` | No (`.clone()` duplicates) | Yes (memory freed automatically) | `use_after_move` if used twice |
| **Linear** (`linear struct`) | `std.os.Fd`, `DirFd`, `Task<T, E>`, `Shared<T>`, `kv.KvDb` | No (`linear_copy`) | **No** — must be moved into a sink | `linear_not_consumed` if any exit skips it |

Because a `linear struct` cannot be implicitly dropped or copied, every control-flow path through a function—normal fallthrough, early `return`, `break`, `continue`, and every `?` failure exit—must explicitly transfer ownership with `move` to a consuming function. Forgetting to close a file descriptor is a **compile-time error**, never a production leak.

### Why Early `?` Breaks Naive Cleanup {#early-exit-trap}

A common mistake when first working with linear values is placing the closing call on the last line of the function. That works only if nothing above it can exit early. The moment a fallible call uses `?`, a second exit path opens—and on that path, the linear value is left unconsumed.

```widget:code
{
  "type": "code",
  "filename": "src/writer_bug.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "pub fn write_line(path: str, line: str) -> ()\n    needs { std.sys.Fs } fails { std.sys.IoError } {\n    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\n    std.sys.Fs.write_all(fd, line)?\n    std.sys.Fs.close(move fd)?\n}",
  "diagnostic": {
    "afterLine": 4,
    "code": "linear_not_consumed",
    "title": "linear value `fd` is not consumed on the `?` error exit",
    "lines": [
      "If `write_all(fd, line)?` fails, control leaves `write_line` before line 5 runs.",
      "Because `std.os.Fd` is a `linear struct`, Blood refuses to silently drop it.",
      "Fix: register `defer std.sys.Fs.close_quiet(move fd)` right after `open(...)`."
    ]
  }
}
```

## `defer` & `errdefer` {#defer-errdefer}

Rather than duplicating cleanup calls in every error branch, Blood provides two structured scope-exit statements: `defer` and `errdefer`. Both execute in **reverse (LIFO) order**—the last resource acquired is the first one released—just like unwinding a stack of nested blocks.

Registering `defer` immediately after acquiring a linear handle guarantees that the handle is consumed on every structured exit: fallthrough, `return`, `?`, `fail`, `break`, and `continue`.

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Linear `Fd` Lifecycle with `defer`",
  "subtitle": "See how `fd` is borrowed during `write_all` and guaranteed to be consumed (`⊗`) by `defer` even if `write_all` fails via `?`.",
  "code": "let fd: std.os.Fd = std.sys.Fs.open(path, .Truncate)?\ndefer std.sys.Fs.close_quiet(move fd)\nstd.sys.Fs.write_all(fd, line)?",
  "snapshots": [
    {
      "badge": "L1",
      "line": 1,
      "tone": "normal",
      "caption": "`open` returns a linear `std.os.Fd` owning OS descriptor `#7`. Blood requires every exit path to consume it.",
      "stack": [
        {
          "name": "write_line",
          "vars": [
            { "name": "fd", "state": "owned", "pointsTo": "os_fd" }
          ]
        }
      ],
      "heap": [
        { "id": "os_fd", "label": "OS handle", "cells": ["F", "D", "#", "7"], "state": "live" }
      ]
    },
    {
      "badge": "L2",
      "line": 3,
      "tone": "normal",
      "caption": "`write_all(fd, line)?` borrows `fd` without consuming it. If it returns an `IoError`, unwinding jumps straight to `defer`.",
      "stack": [
        {
          "name": "write_line",
          "vars": [
            { "name": "fd", "state": "owned", "pointsTo": "os_fd" }
          ]
        },
        {
          "name": "write_all",
          "vars": [
            { "name": "h", "state": "borrowed", "pointsTo": "os_fd" }
          ]
        }
      ],
      "heap": [
        { "id": "os_fd", "label": "OS handle", "cells": ["F", "D", "#", "7"], "state": "live" }
      ]
    },
    {
      "badge": "L3",
      "line": 2,
      "tone": "ok",
      "caption": "On scope exit (normal return or `?` error), `defer` runs `close_quiet(move fd)`, closing handle `#7` and consuming `fd` (`⊗`).",
      "stack": [
        {
          "name": "write_line",
          "vars": [
            { "name": "fd", "state": "moved" }
          ]
        }
      ],
      "heap": [
        { "id": "os_fd", "label": "closed by defer", "cells": ["F", "D", "#", "7"], "state": "freed" }
      ]
    }
  ]
}
```

```widget:code
{
  "type": "code",
  "filename": "src/writer.blood",
  "statusLabel": "Example",
  "statusTone": "ok",
  "code": "pub fn write_line(path: str, line: str) -> ()\n    needs { std.sys.Fs } fails { std.sys.IoError } {\n    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\n    defer std.sys.Fs.close_quiet(move fd)\n    std.sys.Fs.write_all(fd, line)?\n}",
  "timelineTitle": "LINEAR RESOURCE LIFECYCLE",
  "timeline": [
    { "label": "open() -> fd", "edge": "linear acquired", "status": "active" },
    { "label": "write_all(fd, line)?", "edge": "ok or fail", "status": "muted", "altBranch": { "edge": "IoError via ?", "label": "unwind to defer" } },
    { "label": "defer close_quiet(move fd)", "edge": "always consumed", "status": "ok", "caption": "Even if `write_all` fails via `?`, `defer` runs in reverse order and consumes `fd`." }
  ]
}
```

### Conditional Rollback with `errdefer` {#errdefer-rollback}

Sometimes a function acquires a linear resource, initializes it, and wants to **return** that resource to the caller if everything succeeds—closing it *only* if an intermediate step fails. A regular `defer` would close the handle even on the happy path. That is what `errdefer` is for.

```blood title="src/init_file.blood"
pub fn create_with_header(path: str, header: str) -> std.os.Fd
    needs { std.sys.Fs } fails { std.sys.IoError } {
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?
    errdefer std.sys.Fs.close_quiet(move fd)
    std.sys.Fs.write_all(fd, header)?
    move fd
}
```

Trace both exits of `create_with_header`. If `write_all` fails via `?`, `errdefer` fires and consumes `fd` with `close_quiet(move fd)`. If `write_all` succeeds, `errdefer` is skipped and the final expression `move fd` transfers ownership to the caller. On every path, `fd` is consumed exactly once.

| Statement | Runs on Normal Exit? | Runs on `?` / `fail`? | Runs on Runtime Trap? | May Fail (`?`)? |
|---|---|---|---|---|
| `defer action` | Yes (LIFO) | Yes (LIFO) | **No** (traps abort) | Yes (`defer close(move fd)?`); existing failure wins on unwind |
| `errdefer action` / `errdefer { ... }` | **No** | Yes (LIFO) | **No** (traps abort) | **No** (`errdefer` must be infallible) |

```deep-dive label="CONCEPT DEEP DIVE" title="Fallible `defer`, Unwinding & `jump_out_of_defer`"
A `defer` action can propagate a failure on normal exit—for example `defer std.sys.Fs.close(move fd)?`. If the body already exited with a failure, the original failure wins during unwinding so a secondary close error never masks the root cause. Two rules keep unwinding predictable: first, you cannot jump out of a `defer` body with `return`, `break`, `continue`, or an `Option`/`Result` early-return `?` (`jump_out_of_defer`); second, runtime traps (such as `bounds_check` or `integer_overflow`) terminate immediately and skip defers. Also, if a function returns a linear value, handle any fallible cleanup locally before returning—if a trailing fallible `defer` fails, the return transfer is cancelled and the compiler reports `linear_not_consumed`.
```

### Containers & Swaps for Linear Values {#linear-containers}

Because linear values cannot be silently discarded, ordinary collection operations that might drop an element on overwrite or cleanup require `Discard`. Blood gives you explicit tools for holding and moving linear values without violating the exactly-once law.

When a linear value lives inside an `Option<linear T>`, `if x is .Some(v)` borrows a local binding rather than moving it out; use `let .Some(v) = x else { return }` on a fresh linear value, or `match move x` when consuming a local `Option`. To store linear values in a growable list, use the `?Discard` linear `Vec` API: `Vec.new_linear<T>()`, `v.push_linear(move x)`, `v.pop_linear()`, and `Vec.drain_with(move v) { move x => ... }` to consume every remaining element before the vector dies.

When you need to move a value out of a `mut` field or slot, remember that Blood forbids leaving a `mut` place empty at scope exit (`mut_place_empty`) and forbids moving directly out of an index (`move_from_index`). Instead, swap a replacement in atomically with `std.mem.take(mut x)` (for types with a default), `std.mem.replace(mut x, move v)`, or `Vec.take(mut v, i)` / `Vec.replace(mut v, i, move x)` (and `std.mem.replace(mut v[i], move x)` for infallible in-bounds `?Discard` slots).

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Resource Cleanup: RAII Destructors vs. Linear Types + `defer`",
  "tabs": [
    {
      "id": "rust",
      "label": "Rust (`Drop`)",
      "summary": "Rust runs `Drop::drop(&mut self)` invisibly at every scope exit. Because `drop` returns `()`, I/O errors during `close` are silently ignored unless the caller remembers to call an explicit `sync_all()` or `close()` method first—and forgetting is not a compile error.",
      "otherLangLabel": "Rust (Implicit Drop)",
      "otherCode": "fn write_line(path: &str, line: &str) -> io::Result<()> {\n    let mut file = File::create(path)?;\n    file.write_all(line.as_bytes())?;\n    // `file` drops invisibly here; close() errors are ignored.\n    Ok(())\n}",
      "bloodCode": "pub fn write_line(path: str, line: str) -> ()\n    needs { std.sys.Fs } fails { std.sys.IoError } {\n    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\n    defer std.sys.Fs.close(move fd)?\n    std.sys.Fs.write_all(fd, line)?\n}"
    },
    {
      "id": "cpp",
      "label": "C++ (RAII)",
      "summary": "C++ RAII ties resource release to stack object destructors. Throwing from a destructor during stack unwinding calls `std::terminate`, and a moved-from object still sits in scope in a hollow 'valid but unspecified' state whose destructor still runs.",
      "otherLangLabel": "C++ (RAII Destructor)",
      "otherCode": "void write_line(const char* path, std::string_view line) {\n    FileGuard file(path); // destructor cannot safely throw\n    file.write_all(line);\n    // ~FileGuard() runs silently at scope exit\n}",
      "bloodCode": "pub fn create_with_header(path: str, header: str) -> std.os.Fd\n    needs { std.sys.Fs } fails { std.sys.IoError } {\n    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\n    errdefer std.sys.Fs.close_quiet(move fd)\n    std.sys.Fs.write_all(fd, header)?\n    move fd\n}"
    }
  ]
}
```

## Scoped Arenas (`std.mem.Arena`) {#scoped-arenas}

Many systems workloads—parsing a network packet, formatting a frame, or building temporary scratch arrays—allocate dozens of short-lived buffers that all die at the exact same moment. Freeing them one by one wastes CPU cycles and fragments the allocator.

In Blood, you open a scoped bump arena with `provide { std.mem.Arena } { ... }`. Allocations made inside the block (such as `std.slice.new<u64>(n, 2)`) bump a pointer inside the arena's backing region. When control leaves the block, the entire arena resets in O(1) time—no per-slice destructor loop, no reference counting, and no garbage collector pause.

```blood title="src/arena.blood"
pub fn slice_sum(n: u64) -> u64 {
    provide { std.mem.Arena } {
        let xs = std.slice.new<u64>(n, 2)
        let total: u64 = 0
        for x in xs { total += x }
        total
    }
}
```

### Why Arena Slices Cannot Escape {#arena-escape}

The speed of an arena comes from a strict invariant: nothing may point into the arena after its `provide` block closes. Blood enforces this statically with zero runtime overhead. Every slice allocated from `std.mem.Arena` is tagged with the arena's lexical region. Attempting to return that slice triggers `region_escape_return`; assigning it to a variable declared outside the block triggers `region_escape_assign`; carrying it out of a loop via `break` or `continue` triggers `region_escape_loop_control`.

```widget:code
{
  "type": "code",
  "filename": "src/arena_escape.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "pub fn bad_scratch(n: u64) -> [u64] {\n    provide { std.mem.Arena } {\n        let xs = std.slice.new<u64>(n, 2)\n        xs\n    }\n}",
  "diagnostic": {
    "afterLine": 4,
    "code": "region_escape_return",
    "title": "arena slice `xs` escapes its `provide { std.mem.Arena }` block",
    "lines": [
      "The arena backing `xs` is reclaimed at the closing `}` on line 5.",
      "Returning `[u64]` would hand the caller a dangling slice.",
      "Fix: finish the scan inside the block, or copy to an owned `Vec<u64>` with `xs.to_vec()`."
    ]
  }
}
```

To carry results out of an arena, return either a plain value computed from the scratch data (like `total: u64` above) or promote only the surviving output to an owned heap value with `.to_vec()` or `.to_owned()`. Keep the throwaway intermediate work inside the arena and pay heap allocation costs only for what actually survives.

## Check Your Understanding {#checkpoint-3-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Linear Types, Defer & Arenas Checkpoint",
  "subtitle": "Test your mental model of linear consumption, unwinding order, and arena confinement.",
  "questions": [
    {
      "id": "q3-2-1",
      "kind": "compile",
      "prompt": "You open a linear `fd: std.os.Fd`, call `write_all(fd, line)?`, and call `close(move fd)` on the last line *without* `defer`. What happens?",
      "options": [
        { "id": "a", "label": "It compiles; Blood closes `fd` automatically if `write_all` fails." },
        { "id": "b", "label": "Compile error `linear_not_consumed`: on the `?` failure path, `fd` is never consumed." },
        { "id": "c", "label": "Runtime panic only when `write_all` fails." }
      ],
      "correctId": "b",
      "explanation": "Linear values must be consumed on *every* control-flow exit. Because `write_all(...)?` can exit early without reaching the last line, Blood rejects the function with `linear_not_consumed`. Registering `defer std.sys.Fs.close_quiet(move fd)` right after `open(...)` covers both normal and error exits."
    },
    {
      "id": "q3-2-2",
      "kind": "trace",
      "prompt": "In what order do the cleanups run if `step()` fails via `?`?",
      "code": "defer log_a()\nerrdefer log_b()\ndefer log_c()\nstep()?",
      "options": [
        { "id": "a", "label": "`log_a`, then `log_b`, then `log_c`" },
        { "id": "b", "label": "`log_c`, then `log_b`, then `log_a`" },
        { "id": "c", "label": "`log_c`, then `log_a` (`errdefer` is skipped on `?`)" }
      ],
      "correctId": "b",
      "explanation": "`defer` and `errdefer` both unwind in strict reverse (LIFO) registration order. Because `step()?` exited with a failure, `errdefer log_b()` executes right between `log_c()` and `log_a()`."
    },
    {
      "id": "q3-2-3",
      "kind": "concept",
      "prompt": "You allocate a scratch slice `xs = std.slice.new<u64>(n, 0)` inside `provide { std.mem.Arena } { ... }` and need to return its elements to the caller. Which approach compiles?",
      "options": [
        { "id": "a", "label": "Return `xs` directly as `[u64]`; the arena stays alive until the caller finishes." },
        { "id": "b", "label": "Assign `xs` to a `let out` declared before the `provide` block and return `out`." },
        { "id": "c", "label": "Return `xs.to_vec()` as an owned `Vec<u64>`, or reduce `xs` to a scalar inside the block." }
      ],
      "correctId": "c",
      "explanation": "Arena memory is reclaimed deterministically at the closing `}` of `provide { std.mem.Arena }`. Returning `xs` triggers `region_escape_return`, and assigning it outside triggers `region_escape_assign`. Returning an owned `Vec<u64>` via `xs.to_vec()` or a computed scalar keeps the arena safely confined."
    }
  ]
}
```

```challenge
{
  "id": "ch-3-2",
  "filename": "src/writer.blood",
  "prompt": "Add a `defer` line right after `open(...)` so the linear `fd` is always closed even if `write_all` fails.",
  "starterCode": "let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\nstd.sys.Fs.write_all(fd, line)?",
  "solutionCode": "let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?\ndefer std.sys.Fs.close_quiet(move fd)\nstd.sys.Fs.write_all(fd, line)?",
  "note": "Place `defer` before `write_all` and pass `move fd` to the closing function so ownership of the linear descriptor is transferred on every exit path.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "defer\\s+.*close.*\\bmove\\s+fd\\b",
      "message": "Add `defer std.sys.Fs.close_quiet(move fd)` so `fd` is moved into a closing function."
    },
    {
      "kind": "order_before",
      "first": "defer",
      "second": "write_all",
      "message": "Register `defer` before `write_all` so an early `?` failure still closes `fd`."
    }
  ]
}
```
