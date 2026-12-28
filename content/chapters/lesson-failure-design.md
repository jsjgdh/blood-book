---
title: Model predictable failure
subtitle: A program can receive invalid input even when it is correctly written.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

A correctly written program still encounters bad input, missing files, full disks, and broken network connections. Blood draws a sharp line between two fundamentally different kinds of failure so your code never confuses a user's mistake with a programmer's bug:

- **Recoverable failures** are expected conditions a caller can inspect and respond to—like a zero quantity, a malformed number, or a missing config file. You model these with a `fails { ... }` clause on the function signature.
- **Unrecoverable traps** are broken invariants and bugs—like dividing by zero (`division_by_zero`), indexing out of bounds (`bounds_check`), overflowing checked arithmetic (`integer_overflow`), or failing a `requires` contract (`requires_violation`).

| Dimension | Recoverable failure (`fails { E }`) | Unrecoverable trap (`blood trap: ...`) |
|---|---|---|
| Cause | Invalid external input, I/O error, domain rule violation | Programmer bug or violated invariant |
| Visible in signature? | Yes, statically tracked in `fails { ... }` | No |
| Caller can catch it? | Yes, with `?`, `??`, `try`, or `catch` | No—immediately aborts the process |
| `defer` / `errdefer` run? | Yes, in reverse (LIFO) order during unwinding | No—traps skip all deferred actions |
| Built binary exit code | `1` (if uncaught at `main`) | `101` (in `blood test`, prints `blood trap: <code>` and exits `1`) |

Before typed failures exist in a codebase, programmers often fall back on **sentinel values**: returning `0`, `-1`, or `""` to mean "something went wrong." That shortcut is dangerous because the type system cannot tell a real `0` apart from a failed calculation. A caller who forgets to check the sentinel silently feeds a bogus `0` into division, billing, or inventory counts.

A typed failure eliminates that ambiguity. The happy return type stays clean (`-> u64`), while the failure path is explicitly declared in `fails { BadQty }` so the compiler forces every caller to decide what to do.

## Designing error types around caller decisions {#designing-errors}

Good error types are shaped by the **decisions a caller can actually make**, not by internal implementation details.

- Use an **`enum`** when a caller needs to branch on distinct causes. Each variant can carry just the data needed to recover or report the problem.
- Use a **`struct`** when there is a single failure condition that carries structured context (such as the offending value and the limit it exceeded).

```blood title="src/error_shapes.blood"
// Enum: callers can branch on *why* the quantity was rejected.
@derive(Copy, std.Show)
pub enum BadQty {
    Zero
    ExceedsMax(u64)
}

// Struct: one failure kind with diagnostic fields.
@derive(Copy, std.Show)
pub struct OutOfRange {
    pub value: u64
    pub limit: u64
}
```

Blood enforces one structural rule on every type listed inside `fails { ... }`: **it must be a `struct` or `enum` that satisfies `Discard`**. Raw strings (`str`) and `linear` resource handles are rejected at compile time with `invalid_error_type`. That rule ensures errors can always be matched by structure and cleanly dropped if a caller recovers from them.

This code does not compile!

```blood title="bad.blood" status="compile-error"
fn positive(n: u64) -> u64 fails { str } {
    if n == 0 {
        fail "quantity must be positive"
    }
    n
}
```

The compiler refuses `fails { str }` with `invalid_error_type`: a raw string gives callers nothing reliable to match against. Define a small `enum` or `struct` instead, and derive `std.Show` when you want to format it in diagnostics.

```deep-dive label="DESIGN RULE" title="Option<T> vs fails { E } vs traps"
When designing a function signature, ask three questions in order:
1. **Is this a programmer bug or broken internal invariant?** Let it trap (or guard it with a `requires` contract) rather than forcing every caller to handle an impossible error.
2. **Is there only one obvious way the value can be absent?** Return `Option<T>` (`.Some(v)` or `.None`)—for example, looking up a key in a map or finding the first matching item in a list.
3. **Does the caller need to know *why* it failed, or could multiple distinct errors occur?** Declare `fails { E }` with a dedicated `enum` or `struct`.
```

## Work through the example {#worked-example}

A quantity must be positive. Reject zero as a typed failure; a successful calculation returns the quantity. A caller can choose a fallback explicitly.

```blood snippet="lesson_failure_design.blood"
```

Look closely at each piece of this small program:

1. `enum BadQty { Zero }` defines a dedicated error type with one variant. Because it is a plain enum with no linear fields, it automatically satisfies `Discard`.
2. `fn positive(n: u64) -> u64 fails { BadQty }` keeps the return type as `u64` and declares the failure row after the return type.
3. `if n == 0 { fail .Zero }` raises the failure. Blood's **dot-shorthand** (`.Zero`) infers `BadQty.Zero` because `BadQty` is the only error type in `fails { BadQty }` with a `Zero` variant.
4. `positive(0) ?? 1` calls `positive(0)` and supplies `1` as an explicit fallback when the call fails.

Because `positive(0)` fails and falls back to `1`, notice a subtle consequence when you trace different inputs:

| Call expression | `positive(n)` path | Result before `?? 1` | Observed value after `?? 1` |
|---|---|---|---|
| `positive(0) ?? 1` | Takes `if n == 0` -> `fail .Zero` | Failure `BadQty.Zero` | `1` (from fallback) |
| `positive(1) ?? 1` | Skips `if` -> returns `1` | Success `1` | `1` (from input) |
| `positive(5) ?? 1` | Skips `if` -> returns `5` | Success `5` | `5` (from input) |

Both `positive(0) ?? 1` and `positive(1) ?? 1` evaluate to `1`, even though `0` took the failure path and `1` succeeded! When you need to tell those two cases apart—for example, to warn the user or count rejected inputs—use `try { ... } catch { ... }` instead of `??`:

```blood title="src/distinguish.blood"
fn describe_qty(n: u64) -> str {
    try {
        let q = positive(n)?
        "accepted: $q"
    } catch {
        .Zero => "rejected: quantity cannot be zero"
    }
}
```

What happens if a caller forgets to account for `BadQty` at all? This code does not compile!

```blood title="bad_caller.blood" status="compile-error"
fn double_qty(n: u64) -> u64 {
    let q = positive(n)?
    q * 2
}
```

The compiler rejects `double_qty` with `unhandled_failure`: `positive(n)?` propagates `BadQty`, but `double_qty` does not declare `fails { BadQty }`. You must either add `fails { BadQty }` after `-> u64` or handle the failure locally with `??` or `try { ... } catch { ... }`.

## Practice independently {#practice}

Try zero and one with the fallback set to `1`. Both give the same observed value. Capture the failing result with `try` and check that only zero takes the failure path.

As a second step, extend `BadQty` locally with a second variant `ExceedsMax(u64)` and reject quantities above `100`. Notice how adding a variant forces every `catch` block that matches `BadQty` to decide how to handle `.ExceedsMax(n)`—the compiler guarantees no caller silently ignores the new failure mode.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "failure-design-concept",
      "kind": "concept",
      "prompt": "Why distinguish failure from zero?",
      "options": [
        {
          "id": "a",
          "label": "The compiler silently converts every failure to zero."
        },
        {
          "id": "b",
          "label": "The caller can handle the invalid input without confusing it with a successful value."
        }
      ],
      "correctId": "b",
      "explanation": "The caller can handle the invalid input without confusing it with a successful value. A typed failure makes a recoverable problem visible in a signature so callers cannot accidentally treat a sentinel zero as valid data."
    },
    {
      "id": "failure-design-trap-vs-fail",
      "kind": "concept",
      "prompt": "How does a typed failure (`fail .Zero`) differ from a runtime trap (such as `division_by_zero`)?",
      "options": [
        {
          "id": "a",
          "label": "A typed failure is tracked in `fails { ... }`, can be caught by callers, and runs `defer`/`errdefer`; a trap aborts immediately and skips defers."
        },
        {
          "id": "b",
          "label": "Both can be caught with `try { ... } catch { ... }` as long as you add a `_ => ...` arm."
        },
        {
          "id": "c",
          "label": "A typed failure exits with code 101, while a trap exits with code 1."
        }
      ],
      "correctId": "a",
      "explanation": "Typed failures are recoverable control flow: the compiler tracks them in `fails { ... }`, callers can handle them, and `defer`/`errdefer` run during unwinding. Traps represent bugs, skip defers, and exit with status 101 in built binaries."
    },
    {
      "id": "failure-design-invalid-error",
      "kind": "compile",
      "prompt": "Which failure clause is rejected by the Blood compiler with `invalid_error_type`?",
      "options": [
        {
          "id": "a",
          "label": "`fn check(n: u64) -> u64 fails { BadQty }`"
        },
        {
          "id": "b",
          "label": "`fn check(n: u64) -> u64 fails { OutOfRange }`"
        },
        {
          "id": "c",
          "label": "`fn check(n: u64) -> u64 fails { str }`"
        }
      ],
      "correctId": "c",
      "explanation": "Every type in `fails { ... }` must be a `struct` or `enum` that satisfies `Discard`. Raw `str` (and `linear` types) are rejected with `invalid_error_type`."
    }
  ]
}
```

```challenge
{
  "id": "failure-design-edit",
  "filename": "lesson_failure_design.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_failure_design\n\nenum BadQty { Zero }\nfn positive(n: u64) -> u64 fails { BadQty } {\n    if n == 1 { fail .Zero }\n    n\n}\n\ntest \"quantity\" { assert (positive(0) ?? 1) == 1 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A quantity must be positive. Reject zero as a typed failure; a successful calculation returns the quantity. A caller can choose a fallback explicitly.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_failure_design.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_failure_design.blood"
}
```
