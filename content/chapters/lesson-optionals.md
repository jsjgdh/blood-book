---
title: Optional values
subtitle: An optional value represents presence or absence explicitly.
readTime: 10 MIN READ
---

## The mental model

An optional value represents presence or absence explicitly. `Option<T>` is useful whenever a lookup, configuration key, or computation may legitimately produce no value—such as the first item of an empty list or an unset page-size preference.

Supplying a default is always a **domain decision**, not proof that a value was found. As soon as you unwrap an `Option<u64>` into a plain `u64`, you erase the difference between "the user asked for 25" and "the user left the field blank and we fell back to 25."

## Work through the example

A configuration may supply a page size. When no size is present, use `25`. A supplied zero is still present; validation belongs to a separate rule.

```blood snippet="lesson_optionals.blood"
```

Blood's `??` (null-coalescing) operator unwraps `.Some(v)` to `v` and evaluates the right-hand fallback only when the left-hand side is `.None`:

| Input `value` | Left-hand variant | Fallback `25` used? | Returned `u64` |
| --- | --- | --- | --- |
| `.None` | `.None` | Yes | `25` |
| `.Some(0)` | `.Some(0)` | No | `0` |
| `.Some(25)` | `.Some(25)` | No | `25` |
| `.Some(100)` | `.Some(100)` | No | `100` |

Notice the middle two rows: `.Some(0)` does *not* trigger the fallback (unlike JavaScript's `|| 25`, where `0` is falsy), and `.Some(25)` returns the exact same `u64` as `.None`.

## Chaining fallbacks with `??`

The `??` operator is **right-associative** and evaluates left to right until it hits the first `.Some` value—ideal for layered configuration such as CLI flag -> environment variable -> built-in default:

```blood title="src/config_chain.blood"
namespace config_chain

pub fn resolve_page_size(
    cli_flag: Option<u64>,
    env_var: Option<u64>,
) -> u64 {
    cli_flag ?? env_var ?? 25
}

test "layered fallback chain" {
    assert resolve_page_size(.Some(50), .Some(10)) == 50
    assert resolve_page_size(.None, .Some(10)) == 10
    assert resolve_page_size(.None, .None) == 25
}
```

### Both sides of `??` must agree on the inner type

The right-hand fallback of `Option<T> ?? fallback` must have type `T` (or another `Option<T>` when chaining). Mixing types is caught immediately at compile time:

```blood title="bad.blood" status="compile-error"
namespace bad_coalesce_type

fn page_size(value: Option<u64>) -> u64 {
    // Error: fallback has type `str`, expected `u64`
    value ?? "25"
}
```

Note also that `is` binds tighter than `??`. If you ever mix them in one expression, parenthesize clearly so the intent is obvious to readers.

## Separating presence from validation

Look again at `.Some(0)` in `lesson_optionals.blood`: `page_size(.Some(0))` returns `0`. That is intentional—`??` answers only **"was a value provided?"**, not **"is that value within allowed bounds?"**

Mixing presence and validation into one silent fallback hides user mistakes (for example, silently turning a typo of `0` into `25` instead of reporting an invalid setting). Keep the two steps distinct:

```blood title="src/validated_page_size.blood"
namespace validated_page_size

@derive(Copy, std.Eq)
enum PageConfig {
    Explicit { size: u64 },
    Defaulted { size: u64 },
    Invalid { raw: u64 },
}

fn parse_page_size(value: Option<u64>) -> PageConfig {
    match value {
        .None => .Defaulted { size: 25 }
        .Some(n) if n == 0 || n > 500 => .Invalid { raw: n }
        .Some(n) => .Explicit { size: n }
    }
}

test "presence, provenance, and validation" {
    assert parse_page_size(.None) == .Defaulted { size: 25 }
    assert parse_page_size(.Some(25)) == .Explicit { size: 25 }
    assert parse_page_size(.Some(0)) == .Invalid { raw: 0 }
}
```

With `PageConfig`, `.None` and `.Some(25)` no longer collide: the UI can show `"25 (default)"` for `.Defaulted { size: 25 }` and `"25"` for `.Explicit { size: 25 }`, while `.Some(0)` surfaces a clear validation error instead of being silently replaced.

## Choosing the right `Option<T>` tool

Blood gives you four ways to unpack an `Option<T>`. Picking the smallest one that fits keeps control flow flat and readable:

| Goal | Best construct | Example |
| --- | --- | --- |
| Supply a fallback value | `??` | `value ?? 25` |
| Run code only when present | `if ... is .Some(v)` | `if value is .Some(n) { ... }` |
| Bail out early when absent | `let .Some(v) = ... else { ... }` | `let .Some(n) = value else { return 25 }` |
| Handle multiple cases or guards | `match` | `match value { .Some(n) if n > 0 => ..., ... }` |

```deep-dive label="API DESIGN" title="When `Option<T>` is not enough"
`Option<T>` has only one absence case: `.None`. That is perfect when there is only one obvious reason a value might be missing (an index is out of range, a key is not in a map, a setting was not provided).

When callers need to distinguish *why* no value came back—missing key vs. malformed number vs. out-of-range value—promote the return type to a dedicated enum (like `PageConfig` above) or a `fails { ... }` error type. Never collapse multiple failure causes into `.None` if the caller has to explain the problem to a user.
```

## Practice independently

Add a test with `.Some(25)`. Compare it with `.None`. The displayed page size is identical. If you need to show whether the user chose the value, what information must you keep?

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "optionals-concept",
      "kind": "concept",
      "prompt": "What is the distinction between `.None` and `.Some(0)`?",
      "options": [
        {
          "id": "a",
          "label": "They both mean the same thing and both trigger `?? 25`."
        },
        {
          "id": "b",
          "label": "One represents absence; the other explicitly contains the value zero."
        },
        {
          "id": "c",
          "label": "`.Some(0)` is a compile error for `Option<u64>`."
        }
      ],
      "correctId": "b",
      "explanation": "`.None` means no value was provided, so `.None ?? 25` evaluates to `25`. `.Some(0)` is a present value equal to `0`, so `.Some(0) ?? 25` evaluates to `0`."
    },
    {
      "id": "optionals-chain",
      "kind": "trace",
      "prompt": "What does `cli ?? env ?? 25` evaluate to when `cli` is `.None` and `env` is `.Some(0)`?",
      "options": [
        {
          "id": "a",
          "label": "`25`"
        },
        {
          "id": "b",
          "label": "`0`"
        },
        {
          "id": "c",
          "label": "`.Some(0)`"
        }
      ],
      "correctId": "b",
      "explanation": "`??` checks left to right: `cli` is `.None`, so it moves to `env`, which is `.Some(0)`. Because `.Some(0)` is present, the chain stops and yields `0`."
    },
    {
      "id": "optionals-validation",
      "kind": "concept",
      "prompt": "If `page_size(.None)` and `page_size(.Some(25))` both return `25`, how can your program still remember whether the user explicitly chose `25`?",
      "options": [
        {
          "id": "a",
          "label": "Check whether `25 == 0` after calling `page_size`."
        },
        {
          "id": "b",
          "label": "Keep the `Option<u64>` or return a small enum distinguishing `.Explicit(25)` from `.Defaulted(25)`."
        },
        {
          "id": "c",
          "label": "Use `??` twice."
        }
      ],
      "correctId": "b",
      "explanation": "Once you collapse `Option<u64>` into a bare `u64`, provenance is gone. Preserve it by returning an enum (or struct with a source tag) instead of a raw number."
    }
  ]
}
```

```challenge
{
  "id": "optionals-edit",
  "filename": "lesson_optionals.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_optionals\n\nfn page_size(value: Option<u64>) -> u64 { value ?? 10 }\n\ntest \"default\" {\n    assert page_size(.None) == 25\n    assert page_size(.Some(0)) == 0\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A configuration may supply a page size. When no size is present use 25. A supplied zero is still present; validation belongs to a separate rule.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_optionals.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_optionals.blood"
}
```
