---
title: Profiling and benchmarks
subtitle: Measure one change, eliminate hidden allocations, enforce `@budget` guards, and tune SIMD, parallelism, and OS I/O.
readTime: 14 MIN READ
---

## Choose a question you can answer {#perf-choose-question}

A log viewer needs the first line that mentions a trail. One version splits the entire file into lines. Another scans a prefix of the file before doing more work. Which is faster depends on where the match occurs. Before writing a single optimization, decide whether you care about **first-hit latency**, **total throughput**, or **peak memory**.

Start with a much smaller experiment to learn the measurement loop. Save this example in your practice library. It counts the odd values below a small limit.

```blood snippet="performance.blood"
```

## Protect the experiment {#perf-protect-experiment}

The test fixes two boundary answers (`odd_count(3) == 1` and `odd_count(4) == 2`). The public benchmark receives a mutable `std.perf.Bencher` driver and repeats the operation while `b.step()` returns `true`. Returning `total` gives the optimizer an observable side effect, `.black_box()` prevents LLVM from folding `1000` into a compile-time constant, and `wrapping_add` is deliberate for the benchmark accumulator only.

```terminal title="Record a local baseline"
$ blood test -k "odd counts"
$ blood bench -k odd --samples 10 --save before
```

Replace the counting loop with `limit / 2`. Verify by hand for `0`, `1`, `2`, `3`, and `4`. Then rerun the tests and compare against your saved tag:

```terminal title="Verify and compare against baseline"
$ blood test -k "odd counts"
$ blood bench -k odd --samples 10 --compare before
```

Keep compiler options, hardware, and inputs fixed. Repeat both versions—or pass `--hw` for hardware performance counters—if the difference is close to the spread between samples.

## Profile a real program {#perf-profile-real}

A microbenchmark isolates one operation, but it cannot tell you whether that operation matters to the whole application. For a built project, substitute its qualified entry function in these commands and feed it the exact same input every run:

| Question | Command | What to look for |
| --- | --- | --- |
| Where does the program spend time? | `blood profile ENTRY --lines` | Top line-level hotspots; add `--callers SUBSTR` to trace call chains |
| Which paths allocate? | `blood profile ENTRY --alloc` | Unexpected heap churn inside inner loops |
| What remains live at exit? | `blood profile ENTRY --heap-live` | Retained caches or unbounded collections |
| Which traps and spills remain? | `blood profile ENTRY --static` | Remaining bounds/overflow checks (`--prove` counts before LLVM) |
| Did instructions or allocations regress? | `blood profile ENTRY --save v1` then `--compare v1` | Exits `2` if instructions, allocations, or buffer copies increase |
| Is build A faster than build B? | `blood profile ENTRY --against CMD --runs 8` | Interleaved pairs (`--runs` even, 6 or more) with stdout checksum verification |

### Enforcing hard limits with `@budget` and `@overflow(wrap)` {#perf-budgets-overflow}

Once you have tuned a hot path to zero allocations, protect it from future regressions with `@budget`. A `@budget` annotation accepts `max_steps`, `max_heap_allocs`, and `max_buffer_copies`:

- In a `const` context, exceeding the budget is a **compile-time error**.
- In a `fn`, exceeding the budget triggers a **runtime trap** (`step_budget_exceeded`, `heap_budget_exceeded`, or `buffer_copy_budget_exceeded`) directly on the allocation or copy that broke the limit.

```blood title="budget_guard.blood"
namespace budget_guard

@overflow(wrap)
priv fn mix_hash(mut h: u64, byte: u8) -> u64 {
    h = h ^ byte.to_u64()
    h * 0x100000001B3u64
}

@budget(max_heap_allocs: 0, max_buffer_copies: 0)
priv fn hash_slice_guarded(data: [u8]) -> u64 {
    let h: u64 = 0xCBF29CE484222325u64
    for i in 0..data.len() {
        h = mix_hash(h, data[i])
    }
    h
}
```

```deep-dive label="INLINING CAVEAT" title="Always put `@budget` on a private test wrapper"
`@budget` stops the compiler from inlining the annotated function so it can accurately enforce and attribute traps. Never leave `@budget` directly on a tiny production hot-path helper; instead, call the production helper from a private test wrapper annotated with `@budget(max_heap_allocs: 0)` so your test suite catches regressions without hurting production codegen.
```

## Eliminating hidden clones, copies, and branch stalls {#perf-hidden-clones}

Most real-world Blood performance wins come from removing accidental heap allocations and byte copies rather than micro-tuning arithmetic. Audit hot loops against this checklist:

| Pattern to avoid | Faster Blood idiom | Why it matters |
| --- | --- | --- |
| `v.get(i)` or `json_val.get(k)` in a loop | `v[i]`, `v.get_view(i)`, or `std.buf.get` | `std.Vec.get` and `std.json.Value.get` clone on a hit; indexing and views borrow |
| Allocating a `Vec<u8>` key just to look up a slice | `Map<Vec<u8>, V>` + `m.index_of_slice(data[a..b])?` | Zero-allocation lookup by byte slice (use `std.SecureMap` for untrusted keys) |
| Reallocating scratch vectors every iteration | `v.clear()` / `v.truncate(0)`, `Vec.with_capacity<T>(n)`, `v.reserve(spare)` | Preserves existing heap capacity across iterations |
| Building output byte-by-byte or via repeated concatenation | `std.bytes.Bytes` (`push_bytes(d[a..b])`, `push_str`, `push_u64`, `push_hex`, `write_spare`) | Copies contiguous ranges in bulk; `write_spare` skips zero-filling first |
| Calling `s.byte(i)` repeatedly on an owned `str` | Bind `let b: [u8] = s` once before the loop | `s.byte(i)` checks text storage representation on every call |
| `v.remove(0)` inside a loop | `std.VecDeque.pop_front`, an index cursor, or `for x in move v` | `remove(0)` shifts every remaining element ($O(n^2)$ total) |
| Linear scans inside nested loops | Build a `Map`/`Set`, or sort once at the end | Turns quadratic scans into $O(n)$ or $O(n \log n)$ |

### Inlining hints, SIMD, and parallel chunks {#perf-simd-parallel}

When allocations are already zero and profiles point at pure CPU compute, Blood exposes three low-level levers:

- **Inlining and cold paths:** `@inline` is a hint, `@inline(always)` forces inlining, and `@inline(never)` keeps a hot helper out of line to preserve instruction-cache footprint. Split a tiny `@inline` fast path from a `@cold` slow path (such as error formatting or buffer growth)—and never place both `@inline` and `@cold` on the same function.
- **SIMD:** Use `std.simd.*.load_slice` and `store_slice` for explicit vector lanes. On `x86-64-v3`, prefer two `u8x32` vectors combined with `boolx32.bitmask()` over a single `u8x64`, and avoid `pdep`/`pext` without checking hardware support (they are slow on AMD Zen 1 and Zen 2).
- **Parallelism:** Partition mutable slices with `std.tasks.par_for_chunks_mut` or dynamic work with `par_map_dynamic`. Control worker pool width via `BLOOD_THREADS` (`1..=4096`; `0`, invalid, or `>4096` falls back to CPU count, capped by `Tasks.carrier_limit()`), and `BLOOD_JOBS` for compiler workers. Pad cross-thread atomics with `@align(128)` or `std.sync.CachePadded<T>`.

```blood title="bad_inline_cold.blood" status="compile-error"
namespace bad_inline_cold

// Contradictory hints: a function cannot be both a hot inline path and a cold slow path.
@inline
@cold
priv fn grow_and_format(n: u64) -> u64 {
    n + 1u64
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="conflicting_inline_and_cold"
Never put `@inline` and `@cold` on the same function. Keep the fast check in a tiny `@inline` wrapper and factor the rare fallback into a separate `@cold` helper so the fast path stays compact in the CPU instruction cache.
```

### Files, sockets, and OS capabilities {#perf-io-sockets}

High-throughput I/O depends on choosing the right OS primitive rather than guessing from kernel version numbers:

- **Multiplexing:** `std.sys.Poll` wraps `epoll` on Linux, `kqueue` on macOS, and `WSAPoll` on Windows. On Linux, `std.sys.Uring.open` returns `.None` when `io_uring` is disabled by container or seccomp policy—always fall back cleanly to `Poll`. Use `std.sys.Net.connect_start` for non-blocking connects.
- **Durability vs speed:** `std.os.SyncMode.Stable` requests the strongest flush the OS provides. `std.os.SyncMode.Ordered` is faster on macOS and Linux, though on macOS it guarantees write ordering rather than full barrier durability.
- **Memory mapping:** Use `std.sys.Fs.mmap_ro_os` / `mmap_ro_fd` only for immutable files nobody else writes. For shared memory another process can mutate concurrently, use `mmap_shm_ro_fd`.
- **Feature probing:** Call `std.sys.caps_snapshot()` (requires `std.sys.Caps`, which is intentionally excluded from `Host`) to inspect which optional kernel features actually work at runtime.

## Report a result honestly {#perf-report-honestly}

For a search tool, build equal-size files with an **early hit**, a **late hit**, and **no hit**. Record the exact output, elapsed time, and allocation counts per case. An optimization that short-circuits on the first hit will look dramatic on the early-hit file, neutral on the no-hit file, and completely wrong for a command required to print every match.

## Checkpoint {#perf-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "performance-0",
      "kind": "concept",
      "prompt": "What is below 5 and odd?",
      "options": [
        {
          "id": "a",
          "label": "1, 3 and 5"
        },
        {
          "id": "b",
          "label": "Only 3"
        },
        {
          "id": "c",
          "label": "1 and 3"
        }
      ],
      "correctId": "c",
      "explanation": "The range excludes the upper bound."
    },
    {
      "id": "performance-1",
      "kind": "concept",
      "prompt": "What must stay fixed when comparing implementations?",
      "options": [
        {
          "id": "a",
          "label": "The input and required result."
        },
        {
          "id": "b",
          "label": "The implementation."
        },
        {
          "id": "c",
          "label": "The measured time."
        }
      ],
      "correctId": "a",
      "explanation": "Changing the workload makes a before-and-after comparison ambiguous."
    },
    {
      "id": "performance-2",
      "kind": "concept",
      "prompt": "Why should you put `@budget(max_heap_allocs: 0)` on a private test wrapper instead of a tiny hot-path helper?",
      "options": [
        {
          "id": "a",
          "label": "Because `@budget` disables inlining on the annotated function."
        },
        {
          "id": "b",
          "label": "Because `@budget` only compiles inside `test` blocks."
        },
        {
          "id": "c",
          "label": "Because `@budget` automatically switches the function to `@overflow(wrap)`."
        }
      ],
      "correctId": "a",
      "explanation": "`@budget` prevents inlining so traps land accurately on the offending allocation or copy. Putting it on a private test wrapper guards regressions without preventing inlining in production."
    }
  ]
}
```

```challenge
{
  "id": "edit-performance",
  "filename": "performance.blood",
  "prompt": "Restore the exclusive upper bound.",
  "starterCode": "for i in 0..=limit {",
  "solutionCode": "for i in 0..limit {",
  "note": "Use .. without an equals sign.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use .. without an equals sign."
    }
  ]
}
```
