---
title: Public interfaces and contracts
subtitle: A public API is a promise to callers: types, results, dependencies and failure behaviour.
readTime: 10 MIN READ
---

## The mental model {#mental-model}

A public API is a promise to callers: types, results, dependencies, and failure behaviour. Every time you put `pub` on a function, struct, or field, you are signing a contract that other namespaces—or other teams—will depend on. Hide implementation details that callers do not need behind `priv`, and test the intended public interface instead of private implementation steps.

In Blood, that promise is unusually concrete because the compiler tracks more than parameter and return types. A function's signature also announces whether it can fail (`fails { ... }`), which host services it requires (`needs { ... }`), and whether it mutates or consumes its arguments (`mut` and `move`).

### The five surfaces of a Blood contract {#contract-surfaces}

Before changing any `pub` item, check all five surfaces that callers observe:

| Contract surface | Example in Blood | Breaking change | Non-breaking change |
| --- | --- | --- | --- |
| Types & arity | `pub fn shipping(weight: u64) -> u64` | Adding a required parameter or changing `u64` to `i64` | Renaming a local variable inside the function body |
| Failure surface | `fails { ShippingError }` | Adding a new `fails` error type that callers did not expect | Removing a `fails` error case you no longer produce |
| Effect surface | `needs { std.sys.Clock }` | Adding a `needs` capability requirement to a pure function | Refactoring internal pure helpers with no new `needs` |
| Ownership & mutability | `mut cart: Cart` or `move label: str` | Switching a borrowed parameter to `move` or `mut` | Switching internal storage without changing parameter modes |
| Observable behaviour | `shipping(10) == 4` | Changing `weight > 10` to `weight >= 10` | Replacing an `if` with a table lookup that returns identical values |

Notice that the compiler catches breaks in the first four rows automatically, while the fifth row—observable behaviour—is guarded by your tests.

## Work through the example {#worked-example}

A shipping calculation is public. The internal rule can evolve while its documented cases stay covered by tests. A new pricing tier, however, may still require a deliberate contract change.

```blood snippet="lesson_api_contracts.blood"
```

Look closely at the boundary at `weight == 10`:

| `weight` | Condition `weight > 10` | Returned cost | Contract meaning |
| --- | --- | --- | --- |
| `0` | `false` | `4` | Standard minimum rate |
| `9` | `false` | `4` | Just below the threshold |
| `10` | `false` | `4` | Exact threshold still gets standard rate |
| `11` | `true` | `8` | First weight that triggers heavy-parcel rate |

The test `assert shipping(10) == 4` pins the boundary value directly. If someone accidentally changes `>` to `>=`, the code still compiles—and the test immediately catches the silent contract break.

### Breaking changes that compile—and ones that do not {#breaking-changes}

When you add a failure or a host capability to a `pub` function, Blood's type system acts as a contract enforcer. Suppose a developer tries to add a `fails` clause to `shipping` without updating callers:

```blood title="bad_contract.blood" status="compile-error"
namespace lesson_api_contracts

pub enum ShippingError {
    Overweight
}

pub fn shipping(weight: u64) -> u64 fails { ShippingError } {
    if weight > 100 { fail .Overweight }
    if weight > 10 { 8 } else { 4 }
}

pub fn checkout(weight: u64) -> u64 {
    shipping(weight) + 2
}
```

This code does not compile! `checkout` calls `shipping(weight)` without propagating with `?` or handling the failure with `try`, and `checkout` itself does not declare `fails { ShippingError }`. Blood forces every affected caller to acknowledge the contract change explicitly.

The same discipline applies to `needs { ... }`: if a pure helper suddenly adds `needs { std.sys.Env }`, callers that do not declare or provide `std.sys.Env` fail to compile.

## Hiding implementation behind `priv` {#hiding-implementation}

The easiest way to keep your contracts stable is to keep your public surface small. Put helper constants, lookup tables, and intermediate calculations behind `priv`:

```blood title="src/shipping.blood"
namespace app.shipping

priv fn standard_rate() -> u64 { 4 }
priv fn heavy_rate() -> u64 { 8 }
priv fn heavy_threshold() -> u64 { 10 }

pub fn quote(weight: u64) -> u64 {
    if weight > heavy_threshold() {
        heavy_rate()
    } else {
        standard_rate()
    }
}
```

External callers only see `app.shipping.quote(weight)`. Tomorrow you can replace the three `priv` helpers with a piecewise bracket calculation, and as long as `quote` preserves the promised outputs for existing inputs, every caller continues to compile and pass its tests untouched.

```deep-dive label="API EVOLUTION" title="Testing the contract, not the internals"
Put tests in a sibling `shipping_tests.blood` file (which Blood compiles in its own test batch and skips during `blood build`) and assert against `pub` functions rather than `priv` helpers. When tests only observe public inputs, outputs, and errors, you can rewrite the entire private implementation without updating a single test—and any test failure is a genuine signal that you broke a caller's promise.
```

## Practice independently {#practice}

Your caller expects a parcel weighing exactly `10` units to cost `4`.

1. Add tests for `shipping(9) == 4` and `shipping(11) == 8` alongside `shipping(10) == 4`.
2. Predict which of those three assertions fails if you switch `weight > 10` to `weight >= 10`.
3. Suppose management introduces a new `20`-unit freight tier costing `15`. Because parcels weighing `25` previously cost `8`, explain why that change is a breaking contract update and how you would document it in tests.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "api-contracts-concept",
      "kind": "concept",
      "prompt": "What is a breaking API change?",
      "options": [
        {
          "id": "a",
          "label": "Renaming a purely local variable inside a function body."
        },
        {
          "id": "b",
          "label": "Changing behaviour callers rely on without preserving the contract."
        },
        {
          "id": "c",
          "label": "Extracting a `priv` helper function in the same namespace."
        }
      ],
      "correctId": "b",
      "explanation": "A breaking change alters behaviour, types, errors, or effects that callers rely on. Local renames and `priv` refactorings do not affect external callers."
    },
    {
      "id": "api-contracts-effects",
      "kind": "compile",
      "prompt": "You add `needs { std.sys.Clock }` to an existing `pub fn quote(weight: u64) -> u64`. What happens to existing pure callers?",
      "options": [
        {
          "id": "a",
          "label": "They compile unchanged and implicitly read the system clock."
        },
        {
          "id": "b",
          "label": "They fail to compile because the new capability requirement is part of the public contract."
        },
        {
          "id": "c",
          "label": "They only fail at runtime if the clock is unavailable."
        }
      ],
      "correctId": "b",
      "explanation": "In Blood, `needs { ... }` is part of a function's public contract. Adding a capability requirement breaks callers that neither declare nor provide it."
    },
    {
      "id": "api-contracts-boundaries",
      "kind": "trace",
      "prompt": "Given `pub fn shipping(weight: u64) -> u64 { if weight > 10 { 8 } else { 4 } }`, which test case catches an accidental change from `>` to `>=`?",
      "options": [
        {
          "id": "a",
          "label": "`assert shipping(9) == 4`"
        },
        {
          "id": "b",
          "label": "`assert shipping(11) == 8`"
        },
        {
          "id": "c",
          "label": "`assert shipping(10) == 4`"
        }
      ],
      "correctId": "c",
      "explanation": "Both `9` and `11` return the same values under `>` and `>=`. Only the exact boundary value `10` flips from `4` to `8`."
    }
  ]
}
```

```challenge
{
  "id": "api-contracts-edit",
  "filename": "lesson_api_contracts.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_api_contracts\n\npub fn shipping(weight: u64) -> u64 { if weight >= 10 { 8 } else { 4 } }\n\ntest \"public promise\" { assert shipping(10) == 4 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A shipping calculation is public. The internal rule can evolve while its documented cases stay covered by tests. A new rule may still require a deliberate contract change.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_api_contracts.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_api_contracts.blood"
}
```
