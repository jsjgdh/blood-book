---
title: Propagating typed failures
subtitle: A function can hand a recoverable failure back to its caller using `?`.
readTime: 13 MIN READ
---

## The mental model {#mental-model}

Low-level helpers rarely have enough context to decide how to recover from a failure. A function that parses a number from text does not know whether that number is a harmless page size (safe to default) or a port binding in a production server (must fail startup with a clear error message).

Instead of guessing a fallback locally, a function can hand the failure back to its caller using **`?`**. When `expr?` succeeds, it evaluates to the unwrapped value and execution continues normally. When `expr?` fails, it **exits the current function immediately**, unwinding any registered `defer` and `errdefer` actions and delivering the failure to the caller's `fails` row.

Because Blood tracks failures as a **set of types** (`fails { E1, E2 }`), propagating errors from multiple helpers requires zero boilerplate wrapper enums. If one call fails with `std.sys.IoError` and the next fails with `std.Malformed` and `std.Overflow`, your function simply lists the union:

```blood title="src/union_propagation.blood"
pub fn load_limit(path: str) -> u64
    needs { std.sys.Fs }
    fails { std.sys.IoError, std.Malformed, std.Overflow }
{
    let text = std.sys.Fs.read_text(path)?
    std.num.parse_u64(text.trim())?
}
```

## Try the example {#worked-example}

The parser converts text to a number and propagates its failures upward with `?`. The outer helper sits at the policy boundary and chooses a fallback with `??`.

```blood snippet="lesson_failure_propagation.blood"
```

Notice the division of responsibility between the two functions:

- `read_limit` declares `fails { std.Malformed, std.Overflow }` and propagates `std.num.parse_u64(raw)?` without deciding any policy. Any caller that wants strict validation can call `read_limit` directly.
- `limit` absorbs both failures with `read_limit(raw) ?? 10`, so `limit` returns a plain `u64` with no `fails` clause.

Trace how control flows through both functions for three different inputs:

| Input `raw` | `std.num.parse_u64(raw)` | `read_limit(raw)` (`?`) | `limit(raw)` (`?? 10`) | Final result |
|---|---|---|---|---|
| `"42"` | Succeeds with `42` | Returns `42` | Keeps `42` | `42` |
| `"abc"` | Fails `std.Malformed` | Early-exits with `std.Malformed` | Catches failure -> `10` | `10` |
| `"99999999999999999999999999"` | Fails `std.Overflow` | Early-exits with `std.Overflow` | Catches failure -> `10` | `10` |

## When `?` refuses to compile {#propagation-errors}

Every `?` expression is checked statically against its enclosing function, `try` block, or `test` (tests infer `fails` automatically). If a propagated failure type is missing from the enclosing `fails` row, Blood refuses to compile with `unhandled_failure`.

This code does not compile!

```blood title="bad_missing_overflow.blood" status="compile-error"
priv fn read_limit(raw: str) -> u64 fails { std.Malformed } {
    std.num.parse_u64(raw)?
}
```

`std.num.parse_u64` can fail with **both** `std.Malformed` and `std.Overflow`. Declaring only `fails { std.Malformed }` leaves `std.Overflow` unaccounted for, so the compiler reports `unhandled_failure` for `std.Overflow`. Either add `std.Overflow` to the `fails` clause or catch it locally inside a `try { ... } catch { ... }` block.

The `?` operator works on three kinds of expressions, each with a strict rule:

| Expression type | Valid enclosing context | On failure / absence |
|---|---|---|
| Call to a `fails { E1, ... }` fn | Enclosing fn with compatible `fails`, `try` block, or `test` | Propagates `E1, ...` upward |
| `Result<T, E>` value | Fn returning `Result<U, E>` (same `E`), **or** fn with `fails { E }` / `try` / `test` (where `E` is a valid error type, not `str`) | Returns `.Err(e)` in a `Result` fn, or raises `e` into `fails { E }` |
| `Option<T>` value | **Only** inside a function returning `Option<U>` | Returns `.None` immediately |

Mixing `Option<T>` with `fails` is a common mistake. This code does not compile!

```blood title="bad_option_q.blood" status="compile-error"
fn first_or_fail(xs: Vec<u64>) -> u64 fails { std.Malformed } {
    // `?` on Option<u64> is only allowed in a function returning Option<U>
    xs.get(0)?
}
```

Because `first_or_fail` returns `u64` (not `Option<u64>`), you cannot use `?` directly on an `Option`. Either return `Option<u64>`, supply a fallback with `??`, or match `.Some(v)` / `.None` and raise your own typed failure.

## Early exits and resource cleanup (`defer` and `errdefer`) {#early-exits-cleanup}

Propagating errors with `?` means a function can exit from *any* line containing `?`. If you open a file or acquire a resource and write the cleanup at the bottom of the function, an early `?` skips the cleanup completely.

Blood solves this with two lexical cleanup forms:

- **`defer action`** runs in reverse (LIFO) order on **every** exit from the scope—normal fallthrough, `return`, `?`, `fail`, `break`, and `continue`.
- **`errdefer action`** (or `errdefer { ... }`) runs in reverse order **only when the scope exits via a failure** (`?` or `fail`), and an `errdefer` action cannot itself fail.

```blood title="src/cleanup_on_propagate.blood"
pub fn write_header_and_body(path: str, header: str, body: str) -> ()
    needs { std.sys.Fs }
    fails { std.sys.IoError }
{
    let fd: std.os.Fd = std.sys.Fs.open(path, std.sys.OpenHow.Truncate)?
    defer std.sys.Fs.close_quiet(move fd)
    errdefer std.sys.Fs.remove_quiet(path)

    std.sys.Fs.write_all(fd, header)?
    std.sys.Fs.write_all(fd, body)?
}
```

Trace how `defer` and `errdefer` behave on both paths:

| Execution step | Happy path (both writes succeed) | Failing path (`write_all(fd, body)?` fails) |
|---|---|---|
| `open(path, ...)?` | Succeeds, binds `fd` | Succeeds, binds `fd` |
| `defer close_quiet(move fd)` | Registered (slot 1) | Registered (slot 1) |
| `errdefer remove_quiet(path)` | Registered (slot 2) | Registered (slot 2) |
| `write_all(fd, header)?` | Succeeds | Succeeds |
| `write_all(fd, body)?` | Succeeds | Fails `std.sys.IoError` -> early exit |
| Scope unwinding (LIFO) | Skips `errdefer`; runs `close_quiet(move fd)` | Runs `remove_quiet(path)` (slot 2), then `close_quiet(move fd)` (slot 1) |
| Result to caller | Returns `()` | Propagates `std.sys.IoError` |

```deep-dive label="CONCEPT DEEP DIVE" title="Defer unwinding rules and jump_out_of_defer"
Two rules keep cleanup predictable when failures unwind:
1. **Original failure wins**: if you write `defer close(move fd)?`, a close error propagates on normal exit; if the function is *already* unwinding from an earlier failure, the earlier failure wins so the root cause is never overwritten by a secondary cleanup error.
2. **No jumping out of `defer`**: a `defer` action cannot transfer control out of the deferred block with `return`, `break`, `continue`, or an early-returning `?` inside a multi-statement defer block—the compiler rejects that with `jump_out_of_defer`.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "failure-propagation-concept",
      "kind": "concept",
      "prompt": "How do `?` and `??` differ?",
      "options": [
        {
          "id": "a",
          "label": "The single question mark propagates failure; the double supplies a fallback."
        },
        {
          "id": "b",
          "label": "Both always panic on failure."
        }
      ],
      "correctId": "a",
      "explanation": "The single question mark propagates failure to the enclosing `fails` row (or `try` block); the double question mark recovers locally by evaluating a fallback expression."
    },
    {
      "id": "failure-propagation-row",
      "kind": "compile",
      "prompt": "Function `a()` has `fails { ErrA }` and `b()` has `fails { ErrB }`. If `both()` calls `a()?` and `b()?`, what signature does `both()` need?",
      "options": [
        {
          "id": "a",
          "label": "`fn both() -> () fails { ErrA, ErrB }` — Blood unions the failure types directly."
        },
        {
          "id": "b",
          "label": "You must define a new `enum BothErr { A(ErrA), B(ErrB) }` before `?` will compile."
        },
        {
          "id": "c",
          "label": "`fn both() -> () fails { ErrB }` — only the last `?` in the body matters."
        }
      ],
      "correctId": "a",
      "explanation": "Blood tracks failures as a typed row (a set of error types). Calling `a()?` and `b()?` simply requires `fails { ErrA, ErrB }`—no wrapper enum needed."
    },
    {
      "id": "failure-propagation-defer",
      "kind": "trace",
      "prompt": "A function registers `defer step_a()`, then `errdefer step_b()`, and then exits early via `?` on a failing call. What runs, and in what order?",
      "options": [
        {
          "id": "a",
          "label": "Only `step_a()` runs; `?` skips `errdefer`."
        },
        {
          "id": "b",
          "label": "`step_b()` runs first, then `step_a()` (LIFO order, and both run on failure)."
        },
        {
          "id": "c",
          "label": "`step_a()` runs first, then `step_b()` (registration order)."
        }
      ],
      "correctId": "b",
      "explanation": "Both `defer` and `errdefer` execute when a scope unwinds via failure (`?` or `fail`), and they always run in reverse (LIFO) order: `step_b()` then `step_a()`."
    }
  ]
}
```

```challenge
{
  "id": "failure-propagation-edit",
  "filename": "lesson_failure_propagation.blood",
  "prompt": "Repair line 7 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_failure_propagation\n\npriv fn read_limit(raw: str) -> u64 fails { std.Malformed, std.Overflow } {\n    std.num.parse_u64(raw)?\n}\n\npriv fn limit(raw: str) -> u64 { read_limit(raw) ?? 0 }\n\ntest \"invalid input\" { assert limit(\"abc\") == 10 }\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "The parser converts text to a number. The outer helper chooses a fallback. Inspect the precise error type in the pinned standard library when designing an API; this example keeps the error type inferred by handling the failure locally."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 7 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_failure_propagation.blood"
}
```
