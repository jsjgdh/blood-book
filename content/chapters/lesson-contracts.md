---
title: Refinements and runtime contracts
subtitle: Separate what the type checker proves at compile time from what runtime contracts verify at execution time.
readTime: 9 MIN READ
---

## Contracts vs. Refinements {#the-mental-model}

In the previous section, you saw how **refinement types** (`where self <= 100`) move domain bounds into the type system. A **contract** is the broader idea: a clear statement of what inputs a function expects (**preconditions**) and what outputs or invariants it guarantees (**postconditions**).

Blood gives you two distinct tools for expressing contracts, and keeping them mentally separate is essential:

- **Refinement types** (`type Percent = u64 where self <= 100`) are enforced **statically by the compiler** on every internal call site once a value has been narrowed at the boundary.
- **Runtime `requires` and `ensures` contracts** are checked **dynamically when the function runs**. They are executable guardrails and living documentation—**not** static mathematical proofs. If a caller violates a runtime `requires` clause on an untested code path, the program will still compile and only trap when that path executes.

| Mechanism | Checked When | What It Prevents | Untrusted External Input? |
| --- | --- | --- | --- |
| **Refinement type (`where`)** | Compile time (after boundary narrowing) | Passing unvalidated raw integers into internal APIs | Must still narrow once at boundary via `.check` or `if` |
| **Runtime `requires` / `ensures`** | Runtime (when function executes) | Silent corruption from broken preconditions or postconditions | Checks dynamically, but does not prove absence of bugs statically |
| **Unit / property `test`** | Test time (`blood test`) | Regressions and logic bugs across concrete or generated inputs | Exercises boundary and edge cases explicitly |

## Narrowing Percentages at the Boundary {#work-through-the-example}

A percentage is a number constrained to `0` through `100`. Because `u64` is already unsigned (`>= 0`), `where self <= 100` captures the exact valid range. Untrusted numbers from JSON, forms, or CLI flags start as plain `u64`, so we validate them once with `Percent.check(...)` before constructing a `Percent`:

```blood snippet="lesson_contracts.blood"
```

Notice the two boundary cases in the test:

- `Percent.check(100)` returns `.Some(_)` because `100` is the inclusive upper endpoint.
- `Percent.check(101)` returns `.None` because `101` crosses the upper boundary by one.

If someone accidentally wrote `type Percent = u64 where self < 100` (strict less-than), `Percent.check(100)` would return `.None` and the test would fail immediately.

### When You Tighten a Refinement {#tightening-breaks-callers}

Suppose your product later changes the rule: a discount percentage must be **strictly positive** (`1..=100`), excluding `0`:

```blood
type PositivePercent = u64 where self >= 1 && self <= 100
```

Because the invariant lives in the type, tightening the predicate immediately surfaces every call site that used to pass `0` or an unnarrowed `u64`—at compile time, before a single test even runs:

```widget:code
{
  "type": "code",
  "filename": "src/discount.blood",
  "statusLabel": "This code does not compile!",
  "statusTone": "error",
  "code": "namespace discount\n\ntype PositivePercent = u64 where self >= 1 && self <= 100\n\nfn apply_discount(price: u64, pct: PositivePercent) -> u64 {\n    price - (price * pct) / 100\n}\n\npub fn checkout(price: u64, raw_pct: u64) -> u64 {\n    apply_discount(price, 0)\n}",
  "diagnostic": {
    "afterLine": 10,
    "code": "type_mismatch",
    "title": "literal `0` does not satisfy `PositivePercent` (`self >= 1 && self <= 100`)",
    "lines": [
      "expected `PositivePercent`, found `0` in call to `apply_discount`",
      "help: validate with `PositivePercent.check(raw_pct)` at the boundary and handle `.None`"
    ]
  }
}
```

Trace what happens to every caller when you tighten `Percent` (`0..=100`) to `PositivePercent` (`1..=100`):

| Call Site | With `Percent` (`<= 100`) | With `PositivePercent` (`>= 1 && <= 100`) | Required Action |
| --- | --- | --- | --- |
| `apply_discount(price, 0)` | Compiles | **Compile error** | Handle "no discount" explicitly instead of passing `0` |
| `if raw <= 100 { apply_discount(price, raw) }` | Compiles | **Compile error** | Tighten guard to `if raw >= 1 && raw <= 100` |
| `PositivePercent.check(raw)` | `.Some(0)` accepted | Returns `.None` for `0` | Caller already handles `.None`—update boundary test for `0` |

## Choosing Between Refinements and Runtime Contracts {#practice-independently}

Use **refinement types** whenever a constraint belongs to a single value and travels across multiple functions (`Month`, `Port`, `Percent`, `NonZeroU64`). Use **runtime `requires` / `ensures` contracts** when a condition relates *multiple* parameters or depends on dynamic state that a single-value type predicate cannot express—for example, `requires booked <= capacity` or `ensures result <= input`.

```deep-dive label="HONEST VERIFICATION" title="Why Blood Separates Refinements from Runtime Contracts"
A common mistake in software engineering is treating a runtime assertion or `requires` clause as if it were a proof. A runtime contract only fires *if* a test or a user actually reaches that line with a bad input.

In Blood, the distinction is explicit:
1. **Refinements (`where`)** are checked by the compiler across every call site—once narrowed at the boundary, invalid values become unrepresentable.
2. **Runtime contracts (`requires` / `ensures`)** catch unexpected states at runtime during development and testing, turning silent corruption into an immediate, localized failure.
3. **Boundary tests, property tests, and `pkg/verify` models** actively hunt for inputs that violate your runtime contracts before users ever do.
```

To practice independently, test both endpoints (`0` and `100`) and the first out-of-range value (`101`) for `Percent`. Then define `PositivePercent = u64 where self >= 1 && self <= 100`, write tests for `0`, `1`, `100`, and `101`, and trace which call sites in a checkout flow must now handle `.None`.

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "contracts-concept",
      "kind": "concept",
      "prompt": "Does a refinement type remove the need to validate external input?",
      "options": [
        {
          "id": "a",
          "label": "Yes, external bytes automatically satisfy the constraint."
        },
        {
          "id": "b",
          "label": "No, you must validate or narrow untrusted input once at the boundary."
        },
        {
          "id": "c",
          "label": "Yes, because `Type.check` silently clamps out-of-range values to `100`."
        }
      ],
      "correctId": "b",
      "explanation": "External input always arrives unrefined. You validate it once at the boundary with `Type.check(raw)` or a guard `if raw <= 100`, after which the compiler carries the proof internally."
    },
    {
      "id": "contracts-runtime-vs-proof",
      "kind": "concept",
      "prompt": "How should you treat Blood's runtime `requires` and `ensures` contracts?",
      "options": [
        {
          "id": "a",
          "label": "As formal compile-time proofs that guarantee the function can never fail."
        },
        {
          "id": "b",
          "label": "As executable runtime checks that catch violated preconditions or postconditions when reached."
        },
        {
          "id": "c",
          "label": "As comments ignored by the compiler and runtime."
        }
      ],
      "correctId": "b",
      "explanation": "Runtime `requires` and `ensures` contracts are dynamically checked when executed—not formal compile-time proofs. Pair them with refinement types, property tests, or model checking when you need stronger guarantees."
    },
    {
      "id": "contracts-tighten",
      "kind": "compile",
      "prompt": "If `type Percent = u64 where self <= 100` is tightened to `where self >= 1 && self <= 100`, what happens to `Percent.check(0)`?",
      "options": [
        {
          "id": "a",
          "label": "It returns `.None`."
        },
        {
          "id": "b",
          "label": "It returns `.Some(1)`."
        },
        {
          "id": "c",
          "label": "It traps at runtime."
        }
      ],
      "correctId": "a",
      "explanation": "`Type.check` never traps or clamps; it returns `.Some(value)` when the predicate holds and `.None` when it does not. With `self >= 1`, `0` fails the predicate and produces `.None`."
    }
  ]
}
```

```challenge
{
  "id": "contracts-edit",
  "filename": "lesson_contracts.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_contracts\n\ntype Percent = u64 where self < 100\n\ntest \"percentage\" {\n    assert Percent.check(100) is .Some(_)\n    assert Percent.check(101) is .None\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A percentage is a number constrained to 0 through 100. Check an untrusted value before constructing it. Compare a boundary input and one above it.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_contracts.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_contracts.blood"
}
```
