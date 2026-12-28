---
title: Reading compiler diagnostics
subtitle: A diagnostic reports a location, a category and a description of an issue.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

A compiler diagnostic is not a wall of noise to skim past—it is a structured report of a contract mismatch between two parts of your program. Every Blood refusal gives you three concrete pieces of evidence:

1. **Location**: the file, line, and column where the compiler detected the mismatch.
2. **Category code**: a stable machine-readable identifier such as `unhandled_failure`, `untyped_literal`, or `moved_read_param`.
3. **Description**: what the compiler expected versus what your code supplied.

When `blood check` prints multiple diagnostics at once, follow one rule: **start with the earliest relevant error, fix it, and re-run `blood check`**. A single mistake near the top of a function—such as a missing `fails` clause, an omitted `mut` marker, or a syntax error—frequently causes several downstream lines to fail type-checking as a cascade.

For editors, scripts, and CI pipelines, `blood --json check` emits `{ ok, diagnostics }` with the exact same structured codes and source spans.

## Anatomy of a Blood diagnostic {#diagnostic-anatomy}

Knowing the most common Blood diagnostic codes turns debugging from guesswork into a direct lookup:

| Diagnostic code | What it means | Where to look and how to fix |
|---|---|---|
| `unhandled_failure` | A `?` or `fail` raises an error type not declared in the enclosing `fails { ... }` row | Add the missing type to `fails { ... }` after `-> T`, or handle it with `??` / `try ... catch` |
| `unreachable_catch_arm` | A `catch` arm matches an error type the `try` body can never raise | Remove the dead arm or verify the error type name |
| `invalid_error_type` | `fails { ... }` lists a type that is not a `Discard` `struct` or `enum` (e.g., `str`) | Define a `struct` or `enum` error type instead |
| `invalid_pattern_guard` | A `catch` or `match` guard mutates state, moves a value, calls a `needs` service, or fails | Keep the `if` guard pure and read-only; move side effects into the arm body |
| `untyped_literal` | A numeric literal has no inferable integer or float type | Add a type annotation or suffix (`let x: u64 = 5` or `5u64`) |
| `unbound_name` / `dot_call` | An identifier or variant path is misspelled or missing its leading dot | Check spelling; write `.Some(x)` / `.None` / `.Ok(v)` / `.Err(e)` with a leading dot |
| `moved_read_param` | A read-only parameter was moved out of its binding | Change the parameter mode to `move` or copy/clone intentionally |
| `service_wiring` / `missing_provider` | A function uses a service without declaring `needs`, or a `provide` block is missing a dependency | Add `needs { S }` to the helper or add the layer to `provide { ... }` at the root |

## Try the example {#worked-example}

The example below contains a mutable parameter (`mut n: u64`). In Blood, mutation must be visible at **both** the parameter declaration and the call site (`bump(mut n)`).

```blood snippet="lesson_error_messages.blood"
```

Now look at what happens when the call-site `mut` marker is removed. This code does not compile!

```blood title="bad_call_site.blood" status="compile-error"
namespace lesson_error_messages

fn bump(mut n: u64) { n = n + 1 }

test "call site" {
    let n: u64 = 0
    bump(n)
    assert n == 1
}
```

Running `blood check` points straight at the mismatch between the call site and the parameter declaration:

```terminal title="blood check"
$ blood check
error: parameter `n` of `bump` requires `mut` at the call site
 --> lesson_error_messages.blood:7:10
  |
3 | fn bump(mut n: u64) { n = n + 1 }
  |         --- parameter declared `mut` here
...
7 |     bump(n)
  |          ^ pass `mut n` to make mutation explicit at the call site
```

Walk through the diagnosis systematically:

| Step | Question to ask | Answer in this example |
|---|---|---|
| 1. Read the span | Which line failed? | Line 7: `bump(n)` |
| 2. Inspect the callee | What access mode does `bump`'s signature require? | Line 3: `mut n: u64` (mutable access) |
| 3. Compare with call site | What did line 7 pass? | Plain `n` (read-only borrow) instead of `mut n` |
| 4. Apply minimal fix | What restores the contract? | Change `bump(n)` to `bump(mut n)` and re-run `blood test` |

## Three layers of feedback: refusals, lints, and runtime exits {#three-diagnostic-layers}

Not every message from Blood means the same thing. Knowing which layer produced a message tells you immediately whether you are looking at a type error, a code-quality warning, a recoverable failure, or a runtime bug:

| Layer | Command / trigger | Example output | Exit status | Meaning |
|---|---|---|---|---|
| Compile-time refusal | `blood check` / `blood build` | `unhandled_failure`, `untyped_literal` | Non-zero | Program violates a static rule; no binary is produced |
| Lint warning | `blood lint` | `SilentCatch`, `EmptyCatchSwallow` | Warning | Program compiles, but hides failures or has a likely bug |
| Uncaught typed failure | Running binary or `blood test` | `blood failure: TooBig` | `1` | A `fails { E }` error escaped `main()` or a `test` |
| Runtime trap | Running binary or `blood test` | `blood trap: division_by_zero` | `101` (binary) / `1` (`blood test`) | Broken invariant or bug; defers were skipped |

```deep-dive label="DEBUGGING HABIT" title="Why fixing the first error clears cascades"
Consider a function that forgets both a type annotation and a `fails` clause:

- Line 2: `let limit = 10` (`untyped_literal` — the compiler cannot infer `limit`'s integer type).
- Line 3: `if n > limit { fail .TooBig }` (cascades into a type mismatch on `>` because `limit` has an unknown type, *plus* `unhandled_failure` if `fails` is missing).

Fixing line 2 first (`let limit: u64 = 10`) immediately eliminates the comparison error on line 3 so you only have to address the real remaining contract error. Always read diagnostics top-to-bottom and re-run `blood check` after fixing the root cause.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "error-messages-concept",
      "kind": "concept",
      "prompt": "Where should you look to understand the required call-site mode?",
      "options": [
        {
          "id": "a",
          "label": "Only at the final assertion."
        },
        {
          "id": "b",
          "label": "The parameter declaration of the called function."
        }
      ],
      "correctId": "b",
      "explanation": "The parameter declaration of the called function specifies whether the argument is borrowed (read-only), mutated (`mut`), or moved (`move`), and the call site must match."
    },
    {
      "id": "error-messages-cascade",
      "kind": "concept",
      "prompt": "`blood check` reports four errors in the same function. What is the best first step?",
      "options": [
        {
          "id": "a",
          "label": "Start with the last error because it is closest to the return statement."
        },
        {
          "id": "b",
          "label": "Fix the earliest relevant error first and re-run `blood check`, because later errors are often cascades."
        },
        {
          "id": "c",
          "label": "Wrap the function body in `try { ... } catch { _ => () }` until the errors disappear."
        }
      ],
      "correctId": "b",
      "explanation": "A single early error (like an untyped literal or missing `fails` clause) often triggers follow-on errors on later lines. Fixing the earliest root error first clears cascades cleanly."
    },
    {
      "id": "error-messages-exit-codes",
      "kind": "trace",
      "prompt": "A compiled Blood binary exits with status `101` and prints `blood trap: bounds_check`. What happened?",
      "options": [
        {
          "id": "a",
          "label": "An uncaught typed failure from `fails { ... }` reached `main()`."
        },
        {
          "id": "b",
          "label": "A `blood lint` warning aborted the program."
        },
        {
          "id": "c",
          "label": "An unrecoverable runtime trap occurred (out-of-bounds index), skipping `defer`/`errdefer`."
        }
      ],
      "correctId": "c",
      "explanation": "Built Blood binaries exit `1` on uncaught typed failures (`blood failure: ...`) and `101` on runtime traps (`blood trap: ...`), which immediately abort and skip deferred actions."
    }
  ]
}
```

```challenge
{
  "id": "error-messages-edit",
  "filename": "lesson_error_messages.blood",
  "prompt": "Repair line 7 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_error_messages\n\nfn bump(mut n: u64) { n = n + 1 }\n\ntest \"call site\" {\n    let n: u64 = 0\n    bump(n)\n    assert n == 1\n}\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "The example contains a mutable parameter. Removing the call-site marker creates an intended diagnostic exercise. Read the helper signature, identify the access it requests, then restore the marker and run the real compiler."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 7 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_error_messages.blood"
}
```
