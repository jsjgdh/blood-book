---
title: Measuring performance
subtitle: Establish a reproducible baseline, verify outputs before timing, and choose the right Blood profiling tool.
readTime: 9 MIN READ
---

## The mental model {#profiling-mental-model}

Systems performance work follows one iron rule: **measure first—same machine, one change at a time, old and new runs interleaved**. Intuition about which loop is slow or which allocation hurts throughput is wrong more often than it is right, especially after LLVM optimizes your code.

Just as importantly, **verify correctness before you time anything**. A broken optimization that skips half the input, truncates an integer, or returns early will always beat a correct implementation on the stopwatch. That is why `blood profile` automatically checksums `stdout` across runs, rivals, and saved baselines (pass `--no-checksum` only when output legitimately varies, such as timestamps).

### Choosing the right measurement tool {#profiling-tool-matrix}

Blood ships profiling and benchmarking directly inside the `blood` CLI so you do not have to wire external harnesses for everyday diagnostics:

| Question you are asking | Command |
| --- | --- |
| Which compiler stage is slow or memory-heavy? | Add `--self-profile` (or `--self-profile-json`, `--self-profile-trace FILE`) |
| Where does my program spend wall-clock time? | `blood profile ENTRY --lines`; add `--callers SUBSTR` to see who calls a hot function |
| What machine code did a function compile to? | `blood profile ENTRY --fn SUBSTR --asm` |
| Which paths allocate, and what is still live at exit? | `blood profile ENTRY --alloc` and `--heap-live` |
| Which runtime traps and register spills remain? | `blood profile ENTRY --static` (and `--prove` to count checks before LLVM) |
| What executes most in a PGO profile? | `blood profile --profdata PATH` (execution counts, not wall time) |
| Did my change introduce a regression? | `--save TAG`, then `--compare TAG` (exits `2` if instructions, allocations, or copies rise) |
| Which of two executables is faster? | `--against CMD` runs both in interleaved pairs (`--runs` even, 6 or more) |

## Work through the example {#profiling-example}

Before benchmarking or optimizing even a trivial calculation, lock down its expected behavior with a test:

```blood snippet="lesson_profiling.blood"
```

A single three-number addition executes in a fraction of a nanosecond—far below timer resolution. To measure real work inside Blood code, use `std.perf.now_ns()` alongside Blood's per-thread counters (`std.perf.heap_allocs()`, `std.perf.heap_bytes()`, and `std.perf.buffer_copies()`), and wrap inputs with `.black_box()` so the optimizer cannot constant-fold the entire loop away:

```blood title="measure_loop.blood"
namespace measure_loop

fn sum_three(a: u64, b: u64, c: u64) -> u64 {
    a + b + c
}

pub fn bench_sum_three(mut b: std.perf.Bencher) -> u64 {
    let acc: u64 = 0u64
    let a: u64 = 2u64
    let b_val: u64 = 3u64
    let c: u64 = 4u64
    while b.step() {
        let s = sum_three(a.black_box(), b_val.black_box(), c.black_box())
        acc = acc.wrapping_add(s)
    }
    acc
}
```

When checking hot-path allocations manually, always run a short warmup first so one-time initialization does not pollute your numbers, then assert that `heap_allocs()` and `buffer_copies()` stay flat across the hot loop (remembering that counters are per-worker in parallel code).

### Release builds, overflow checks, and CPU targeting {#profiling-build-flags}

Three build details commonly skew cross-language or cross-machine benchmarks if you overlook them:

1. **Overflow checks stay on in release builds.** By default, Blood uses `@overflow(trap)` even in optimized builds. If you compare Blood against Rust or C++, make it a fair comparison—enable overflow checks on the rival (`rustc -O -C overflow-checks=yes`) or explicitly mark the specific wrapping arithmetic function with `@overflow(wrap)` (note that `MIN / -1` and `MIN % -1` still trap even under `@overflow(wrap)`).
2. **CPU target defaults.** When building for your own machine, `BLOOD_CPU` selects the target ISA: `native` for the host CPU, `generic` for maximum portability, or a Clang CPU name like `apple-m4`. Blood defaults to `x86-64-v3` (requires AVX2) on x86-64 and `apple-m1` on Apple Silicon Macs.
3. **Link-time and profile-guided optimization.** Once algorithmic bottlenecks are gone, measure whether `--lto thin` (requires `ld.lld` on Linux), `--opt 3`, or profile-guided optimization (`--pgo generate` followed by `--pgo use=merged.profdata`) improves your real workload. Always re-profile after changing flags.

```terminal title="Interleaved benchmark and PGO build loop"
$ blood test lesson_profiling.blood
$ blood bench -k sum_three --samples 10 --save baseline
$ blood build app.main --opt 3 --lto thin -o app_lto
$ blood profile app.main --against ./app_lto --runs 8
```

## What does not compile (or fails `blood bench`) {#profiling-compile-errors}

Every public `bench_*` function discovered by `blood bench` must have the exact signature `(mut b: std.perf.Bencher) -> u64`, with **no** `needs`, `fails`, `requires`, or type parameters. The compiler accepts the file below; the harness is the part that refuses it. `blood bench` prints `excluded 1 benchmark that declares needs:`, names the function and the service, and keeps running the other benchmarks. It never wires a clock or a file system into a timing loop:

```blood title="bad_bench.blood"
namespace bad_bench

// Invalid benchmark: bench_* functions cannot declare `needs`, `fails`, or generics.
pub fn bench_with_clock(mut b: std.perf.Bencher) -> u64 needs { std.sys.Clock } {
    let acc: u64 = 0u64
    while b.step() {
        acc = acc.wrapping_add(1u64)
    }
    acc
}
```

```deep-dive label="BENCHMARK HARNESS RULE" title="Why `bench_*` forbids `needs` and `fails`"
Microbenchmarks run thousands of iterations inside a tight timing harness. Ambient I/O, clocks, or fallible service calls inside the benchmark signature would measure OS jitter rather than CPU work and break deterministic harness execution. Prepare any fixture data before `while b.step()` and keep the timed kernel pure.
```

## Practice independently {#profiling-practice}

Before changing `sum_three` or replacing a loop with a closed-form formula, record four things in your notes: the exact input size, the build flags (`--opt`, `--lto`, `BLOOD_CPU`), the verified output value, and the saved baseline tag (`--save before`). A single three-number addition is too short to draw a timing conclusion, so always drive it through `blood bench` or a realistic dataset with `blood profile`.

## Check your understanding {#profiling-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "profiling-concept",
      "kind": "concept",
      "prompt": "Why test outputs before benchmarking?",
      "options": [
        {
          "id": "a",
          "label": "A program doing less work due to a bug can appear faster."
        },
        {
          "id": "b",
          "label": "Timing automatically proves correctness."
        }
      ],
      "correctId": "a",
      "explanation": "A program doing less work due to a bug can appear faster. Performance work begins with a reproducible workload and a measurement. Compare outcomes as well as time so an incorrect faster implementation cannot win. Use `blood profile` or `blood bench` on the selected release."
    },
    {
      "id": "profiling-blackbox",
      "kind": "concept",
      "prompt": "Why do benchmarks pass inputs through `.black_box()` and return the accumulated `u64`?",
      "options": [
        {
          "id": "a",
          "label": "To force heap allocation on every iteration."
        },
        {
          "id": "b",
          "label": "To prevent the optimizer from constant-folding the input or deleting the loop as dead code."
        },
        {
          "id": "c",
          "label": "To disable overflow checks inside the loop."
        }
      ],
      "correctId": "b",
      "explanation": "Without `.black_box()` and an observable return value, LLVM can compute a pure loop at compile time or drop unused results completely."
    },
    {
      "id": "profiling-overflow",
      "kind": "concept",
      "prompt": "In a Blood release build, what happens on signed integer overflow unless `@overflow(wrap)` is set?",
      "options": [
        {
          "id": "a",
          "label": "It silently wraps around like C unsigned arithmetic."
        },
        {
          "id": "b",
          "label": "It traps, because release builds keep overflow checks enabled by default."
        },
        {
          "id": "c",
          "label": "It saturates at `MAX`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood keeps `@overflow(trap)` active in release builds. Use `@overflow(wrap)` on specific hot functions where wrapping arithmetic is intentional (and note `MIN / -1` and `MIN % -1` still trap)."
    }
  ]
}
```

```challenge
{
  "id": "profiling-edit",
  "filename": "lesson_profiling.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_profiling\n\nfn sum_three(a: u64, b: u64, c: u64) -> u64 { a + b }\n\ntest \"baseline\" { assert sum_three(2, 3, 4) == 9 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A sum function can be tested before optimizing it. Compare different algorithms using the same bounded inputs. A closed-form implementation must retain correctness and consider overflow.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_profiling.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_profiling.blood"
}
```
