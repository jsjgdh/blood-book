---
title: Enums and alternatives
subtitle: An enum describes a fixed set of possible alternatives.
readTime: 10 MIN READ
---

## The mental model

A struct combines fields with **and**: a `Line` has a quantity *and* a price. An **enum** chooses between alternatives with **or**: an order is `Pending` *or* `Shipped`—never both at the same time, and never neither.

If you try to model mutually exclusive states with boolean flags on a struct (`is_pending: bool`, `is_shipped: bool`, `is_cancelled: bool`), you immediately create impossible combinations such as `is_shipped: true` alongside `is_cancelled: true`. An enum eliminates those states from the type system altogether: a value of `enum State` holds exactly one variant tag at a time.

## Unit variants and dot-shorthand

The simplest enum lists unit variants—named alternatives that carry no extra data. Whenever Blood already knows the expected enum type (from a function parameter, return type, typed `let`, or `match` scrutinee), you write **dot-shorthand** (`.Pending`, `.Shipped`) instead of repeating `State.Pending`.

## Work through the example

Use an enum to ensure a status is one of two possible values. The `match` expression chooses a readable label for each variant.

```blood snippet="lesson_enums.blood"
```

Trace how `label` evaluates every possible value of `State`:

| Input `s` | Expected type context | Matched arm | Returned `str` |
| --- | --- | --- | --- |
| `.Pending` | Parameter `s: State` resolves `.Pending` to `State.Pending` | `.Pending => "waiting"` | `"waiting"` |
| `.Shipped` | Parameter `s: State` resolves `.Shipped` to `State.Shipped` | `.Shipped => "sent"` | `"sent"` |

When the type is *not* known from context—for instance, `let s = State.Pending` without a type annotation—write the full enum name `State.Pending`. Once `s` has type `State`, every `match` arm and comparison (`s == .Shipped`) can use dot-shorthand.

## Variants that carry data

Blood enums are far more expressive than integer tag lists in C: **each variant can carry its own payload**, with different types and different numbers of fields.

- **Unit variants** carry no payload: `Pending`.
- **Single-field variants** can be constructed and matched positionally: `Cancelled { reason: str }` accepts `.Cancelled("out of stock")`.
- **Multi-field variants** use named braces: `Shipped { carrier: str, tracking: str }` accepts `.Shipped { carrier: "UPS", tracking: "1Z999" }`.

Just like structs, enums can have methods defined with `fn OrderState.method(...)`:

```blood title="src/order_state.blood"
namespace order_state

enum OrderState {
    Pending,
    Shipped { carrier: str, tracking: str },
    Cancelled { reason: str },
}

fn OrderState.summary(s: OrderState) -> str {
    match s {
        .Pending => "awaiting fulfillment"
        .Shipped { carrier, tracking } => "sent via $carrier ($tracking)"
        .Cancelled(reason) => "cancelled: $reason"
    }
}

test "variants with data" {
    let pending: OrderState = .Pending
    let shipped: OrderState = .Shipped { carrier: "UPS", tracking: "1Z999" }
    let cancelled: OrderState = .Cancelled("customer request")

    assert pending.summary() == "awaiting fulfillment"
    assert shipped.summary() == "sent via UPS (1Z999)"
    assert cancelled.summary() == "cancelled: customer request"
}
```

Look closely at what that representation guarantees: a `.Pending` order cannot accidentally carry a tracking number, and a `.Shipped` order is *required* to have both `carrier` and `tracking`.

## When the compiler stops you

### Missing a variant in `match`

Every `match` in Blood is **exhaustive**. If you add a new variant to `State` and forget to update `label`, the compiler refuses the program with `non_exhaustive_match`:

```blood title="bad.blood" status="compile-error"
namespace bad_non_exhaustive

enum State {
    Pending,
    Shipped,
    Cancelled,
}

fn label(s: State) -> str {
    // Error: non_exhaustive_match — missing pattern `State.Cancelled`
    match s {
        .Pending => "waiting"
        .Shipped => "sent"
    }
}
```

### Writing a bare variant name without a leading dot

Blood never puts bare enum variant names into scope. Writing `Pending` instead of `.Pending` (or `State.Pending`) is rejected with `unbound_name`:

```blood title="bad.blood" status="compile-error"
namespace bad_bare_variant

enum State { Pending, Shipped }

fn start() -> State {
    // Error: unbound_name `Pending` — write `.Pending` or `State.Pending`
    Pending
}
```

That rule keeps variant names from colliding with local variables or other enums in the same namespace, while `.Pending` keeps call sites concise.

```deep-dive label="DOMAIN MODELING" title="Making illegal states unrepresentable"
Compare two ways to store an order's lifecycle:

1. **Flat struct with optional fields:** `struct Order { status: str, carrier: Option<str>, tracking: Option<str>, cancel_reason: Option<str> }`. Every function that touches `Order` now has to wonder: what if `status == "shipped"` but `tracking` is `.None`? What if both `tracking` and `cancel_reason` are `.Some(...)`?
2. **Enum with per-variant payloads:** `enum OrderState { Pending, Shipped { carrier: str, tracking: str }, Cancelled { reason: str } }`.

With the enum, the compiler enforces the state machine's shape automatically. You never need defensive runtime checks for impossible combinations, because those combinations cannot be constructed in the first place.
```

## Practice independently

Add a `Cancelled` variant and check the file before updating `label`. Use the diagnostic to find the incomplete `match`. Then give the new state a distinct label and add a test.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "enums-concept",
      "kind": "concept",
      "prompt": "What happens when a new variant is added to an enum?",
      "options": [
        {
          "id": "a",
          "label": "Existing variants automatically change their meaning."
        },
        {
          "id": "b",
          "label": "Every exhaustive `match` without a catch-all must account for it."
        },
        {
          "id": "c",
          "label": "Old `match` expressions silently return an empty string for the new variant."
        }
      ],
      "correctId": "b",
      "explanation": "Every exhaustive `match` must cover all variants. When you add a variant, the compiler pinpoints every `match` expression that needs a new arm."
    },
    {
      "id": "enums-dot-shorthand",
      "kind": "compile",
      "prompt": "Which line compiles without error when `enum State { Pending, Shipped }` is in scope?",
      "options": [
        {
          "id": "a",
          "label": "`let s = .Pending`"
        },
        {
          "id": "b",
          "label": "`let s: State = Pending`"
        },
        {
          "id": "c",
          "label": "`let s: State = .Pending`"
        }
      ],
      "correctId": "c",
      "explanation": "Dot-shorthand (`.Pending`) requires an expected type context (`: State`). Without a type annotation, write `let s = State.Pending`. Bare `Pending` without a leading dot or type prefix is always an error."
    },
    {
      "id": "enums-payload",
      "kind": "concept",
      "prompt": "Why store `tracking: str` inside `Shipped { tracking: str }` instead of as an `Option<str>` field on a struct?",
      "options": [
        {
          "id": "a",
          "label": "Because structs in Blood cannot contain `Option<str>` fields."
        },
        {
          "id": "b",
          "label": "Because it guarantees a tracking number exists if and only if the order is in the `Shipped` state."
        },
        {
          "id": "c",
          "label": "Because enum payloads are always stored on the heap."
        }
      ],
      "correctId": "b",
      "explanation": "Attaching `tracking` directly to the `Shipped` variant makes it impossible to construct a shipped order without a tracking number or a pending order with one."
    }
  ]
}
```

```challenge
{
  "id": "enums-edit",
  "filename": "lesson_enums.blood",
  "prompt": "Repair line 7 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_enums\n\nenum State { Pending, Shipped }\nfn label(s: State) -> str {\n    match s {\n        .Pending => \"waiting\"\n        .Shipped => \"waiting\"\n    }\n}\n\ntest \"state label\" { assert label(.Shipped) == \"sent\" }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Use an enum to ensure a status is one of two possible values. The match expression chooses a readable label for each variant.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_enums.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 7 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_enums.blood"
}
```
