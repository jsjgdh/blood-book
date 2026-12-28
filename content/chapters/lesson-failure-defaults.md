---
title: Recovery and defaults
subtitle: Recovering from a failure means deciding what to do next.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

Recovering from a failure means making a deliberate domain decision about what the program should do next. Blood's `??` operator makes supplying a default a one-line expression—which is a strength when the default is genuinely safe, and a trap when a silent fallback masks a broken input.

Before writing `expr ?? default_value`, ask whether the default preserves the meaning of the program:

- **Safe defaults** belong to non-critical preferences and soft configuration: a page size of `25`, a display timeout of `30` seconds, or a fallback port of `8080` in a local dev server.
- **Dangerous defaults** belong to consequential state: a payment amount, an authorization level, a tax rate, or a destination path. Defaulting a malformed invoice amount `"$12.50"` to `0` does not recover from the failure—it quietly undercharges the customer.

When every failure should collapse to the same fallback value, `??` is the right tool. When different failure modes require different actions—for example, clamping an overflow while rejecting malformed text—use `try { ... } catch { ... }` instead.

## Work through the example {#worked-example}

Parse a whole number from text. If the input is invalid, the exercise uses `25` as an explicitly documented default. In a payment workflow a default like this might be unacceptable.

```blood snippet="lesson_failure_defaults.blood"
```

Under the hood, `std.num.parse_u64(s)` has the failure row `fails { std.Malformed, std.Overflow }`. Writing `std.num.parse_u64(s) ?? 25` absorbs **both** failure types, so `parse_size` itself needs no `fails` clause at all—its signature is simply `fn parse_size(s: str) -> u64`.

Trace what `parse_size` does across a range of edge-case inputs:

| Input `s` | `std.num.parse_u64(s)` outcome | `parse_size(s)` result | Parsed or defaulted? |
|---|---|---|---|
| `"7"` | Succeeds with `7` | `7` | Parsed |
| `"0"` | Succeeds with `0` | `0` | Parsed |
| `"25"` | Succeeds with `25` | `25` | Parsed |
| `""` | Fails `std.Malformed` | `25` | Defaulted |
| `"oops"` | Fails `std.Malformed` | `25` | Defaulted |
| `"99999999999999999999999999"` | Fails `std.Overflow` | `25` | Defaulted |

Look at rows 3, 4, and 6: `"25"`, `""`, and an overflowing 26-digit string all return `25`. The caller of `parse_size` cannot tell whether the user explicitly asked for `25` or typed garbage. For a pagination limit that is often fine; for a financial or security setting, collapsing those three cases into one number is a bug.

## Selective recovery vs blanket defaults {#selective-recovery}

### Chaining lazy fallbacks with `??` {#chaining-fallbacks}

The `??` operator is **right-associative** and **short-circuiting**: `a ?? b ?? c` parses as `a ?? (b ?? c)`. If `a` succeeds, `b` and `c` are never evaluated. That makes `??` ideal for ordered preference chains:

```blood title="src/fallback_chain.blood"
fn resolve_page_size(primary: str, secondary: str) -> u64 {
    // Try primary first; only parse secondary if primary fails; else 25.
    std.num.parse_u64(primary) ?? std.num.parse_u64(secondary) ?? 25
}
```

### Handling one failure and forwarding the rest {#selective-catch}

Sometimes you want to recover from *one* error type while letting another propagate to the caller. For example, suppose a page-size parser should clamp an overflowing number to a maximum of `100`, but still reject non-numeric garbage as `std.Malformed`:

```blood title="src/selective_recovery.blood"
fn parse_capped_size(s: str) -> u64 fails { std.Malformed } {
    try {
        let n = std.num.parse_u64(s)?
        if n > 100 { 100 } else { n }
    } catch {
        std.Overflow { .. } => 100
        _ => ?
    }
}
```

Notice how the compiler subtracts `std.Overflow` from `{ std.Malformed, std.Overflow }`, leaving only `std.Malformed` for `_ => ?` to forward into `parse_capped_size`'s signature.

Blood also checks that every `catch` arm is **reachable** and that every `catch` guard is **pure and read-only**.

This code does not compile!

```blood title="bad_unreachable.blood" status="compile-error"
enum EmptyInput { Blank }

fn parse_size_bad(s: str) -> u64 {
    try {
        std.num.parse_u64(s)?
    } catch {
        std.Malformed { .. } | std.Overflow { .. } => 25
        EmptyInput.Blank => 10
    }
}
```

The compiler rejects `EmptyInput.Blank => 10` with `unreachable_catch_arm` because nothing inside the `try` block can raise `EmptyInput`. Dead catch arms cannot silently rot after a refactor.

Similarly, a `catch` guard (`if ...`) cannot mutate state, move values, call `needs` services, or `fail`. This code does not compile!

```blood title="bad_guard.blood" status="compile-error"
@derive(Copy, std.Show)
struct BadLimit { pub n: u64 }

fn check_limit(n: u64) -> u64 fails { BadLimit } {
    if n > 100 { fail BadLimit { n } } else { n }
}

fn recover_bad_guard(n: u64) -> u64 {
    let retries: u64 = 0
    try {
        check_limit(n)?
    } catch {
        BadLimit { n } if { retries = retries + 1; n < 200 } => 100
        BadLimit { .. } => 25
    }
}
```

The compiler rejects the mutation inside the guard with `invalid_pattern_guard`. Keep guards strictly read-only (`BadLimit { n } if n < 200 => 100`) and perform any state update inside the arm's body.

```deep-dive label="LINT WARNING" title="SilentCatch and EmptyCatchSwallow"
Even when a `catch` block type-checks, `blood lint` watches for patterns that quietly erase failures:
- **`SilentCatch`**: a catch-all arm like `_ => ()` that drops the error without logging, recording, or re-raising it.
- **`EmptyCatchSwallow`**: an arm returning an empty placeholder such as `""` or `()` just to satisfy the return type.

If a fallback is an intentional domain choice (like `25` for a page size), match the specific error type or use `?? 25` so readers can see the policy clearly. If you cannot handle an error meaningfully, propagate it with `?` or `_ => ?` instead of swallowing it.
```

## Practice independently {#practice}

Try `"0"`, `"25"`, a blank string `""`, and a value too large for `u64` (such as `"99999999999999999999999999"`). Mark each result as parsed or defaulted. Notice which two different explanations can produce `25`—and then try rewriting `parse_size` with `try { ... } catch { ... }` so that `std.Overflow` clamps to `100` while `std.Malformed` falls back to `25`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "failure-defaults-concept",
      "kind": "concept",
      "prompt": "When should you avoid silently defaulting?",
      "options": [
        {
          "id": "a",
          "label": "Whenever a function returns a number."
        },
        {
          "id": "b",
          "label": "When missing or invalid input would change a consequential decision."
        }
      ],
      "correctId": "b",
      "explanation": "When missing or invalid input would change a consequential decision. A default is suitable only when it preserves the program's meaning; silently continuing can hide a serious problem."
    },
    {
      "id": "failure-defaults-trace",
      "kind": "trace",
      "prompt": "What does `std.num.parse_u64(\"oops\") ?? std.num.parse_u64(\"40\") ?? 25` evaluate to?",
      "options": [
        {
          "id": "a",
          "label": "`25` — the rightmost default always wins."
        },
        {
          "id": "b",
          "label": "`40` — the first call fails, the second succeeds with `40`, and `25` is skipped."
        },
        {
          "id": "c",
          "label": "Compile error — `??` requires `try` around `parse_u64`."
        }
      ],
      "correctId": "b",
      "explanation": "`??` is right-associative and short-circuits on the first succeeding expression. `parse_u64(\"oops\")` fails, so Blood evaluates `parse_u64(\"40\")`, which succeeds with `40`."
    },
    {
      "id": "failure-defaults-lint",
      "kind": "concept",
      "prompt": "Why does `blood lint` warn with `SilentCatch` on `try { save()? } catch { _ => () }`?",
      "options": [
        {
          "id": "a",
          "label": "Because `catch` cannot return `()`."
        },
        {
          "id": "b",
          "label": "Because dropping every error in a catch-all arm hides failures without logging, recovering meaningfully, or propagating them."
        },
        {
          "id": "c",
          "label": "Because `_ => ()` is a syntax error in Blood."
        }
      ],
      "correctId": "b",
      "explanation": "The code type-checks, but `SilentCatch` flags dropping catch-alls that discard failures without action. Log the error, return a meaningful domain fallback, or forward it with `_ => ?`."
    }
  ]
}
```

```challenge
{
  "id": "failure-defaults-edit",
  "filename": "lesson_failure_defaults.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_failure_defaults\n\nfn parse_size(s: str) -> u64 { std.num.parse_u64(s) ?? 0 }\n\ntest \"size\" {\n    assert parse_size(\"7\") == 7\n    assert parse_size(\"oops\") == 25\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Parse a whole number from text. If the input is invalid, the exercise uses 25 as an explicitly documented default. In a payment workflow a default like this might be unacceptable.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_failure_defaults.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_failure_defaults.blood"
}
```
