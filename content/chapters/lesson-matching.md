---
title: Pattern matching and guards
subtitle: Pattern matching both selects a branch and can extract data from an alternative.
readTime: 11 MIN READ
---

## The mental model

Think of `match` as a coin-sorting machine: a value slides down the chute from top to bottom and falls into the **first** slot whose shape—and optional condition—it satisfies. Unlike a chain of `if`/`else if` checks, `match` simultaneously checks the tag, binds the inner fields to local names, and proves at compile time that no value can slip past the bottom unhandled.

Sometimes the structural shape of a variant is not specific enough on its own. A **pattern guard** (`if condition`) adds an extra boolean test to a `match` arm. When the pattern matches *and* the guard is `true`, that arm runs. When the guard is `false`, matching continues downward to the next arm.

## Work through the example

An optional score is either missing or holds a number. Separate the passing score (`>= 50`), the remaining numeric case, and the missing case.

```blood snippet="lesson_matching.blood"
```

Trace five boundary inputs through `score_label` to see how Blood evaluates arms in order:

| Input `score` | Arm 1: `.Some(n) if n >= 50` | Arm 2: `.Some(_)` | Arm 3: `.None` | Result |
| --- | --- | --- | --- | --- |
| `.None` | Tag mismatch | Tag mismatch | Matches | `"missing"` |
| `.Some(0)` | Tag matches (`n = 0`), guard `0 >= 50` is `false` | Matches | Not reached | `"retry"` |
| `.Some(49)` | Tag matches (`n = 49`), guard `49 >= 50` is `false` | Matches | Not reached | `"retry"` |
| `.Some(50)` | Tag matches (`n = 50`), guard `50 >= 50` is `true` | Not reached | Not reached | `"pass"` |
| `.Some(51)` | Tag matches (`n = 51`), guard `51 >= 50` is `true` | Not reached | Not reached | `"pass"` |

Notice the boundary at `50`: changing `>=` to `>` shifts `50` from `"pass"` into `"retry"`. Testing both sides of a guard boundary (`49` and `50`) is one of the highest-leverage habits in Blood.

## How arm order and guards interact

Because `match` tests arms strictly from top to bottom, **specific guarded arms must always come before broader catch-all arms**. If you placed `.Some(_) => "retry"` above `.Some(n) if n >= 50 => "pass"`, every `.Some` value—including `.Some(50)` and `.Some(99)`—would match `.Some(_)` first and never reach the passing arm.

### Guards do not count toward exhaustiveness

The compiler cannot prove at compile time that an arbitrary boolean expression like `n >= 50` and `n < 50` covers every `u64`. Therefore, a guarded arm never satisfies exhaustiveness on its own—you still need an unguarded fallback arm for the remaining cases:

```blood title="bad.blood" status="compile-error"
namespace bad_guarded_match

fn score_label(score: Option<u64>) -> str {
    // Error: non_exhaustive_match — `.Some(n)` with a guard does not cover all `.Some` values
    match score {
        .Some(n) if n >= 50 => "pass"
        .None => "missing"
    }
}
```

### Guards must stay read-only

A pattern guard may only inspect values—it cannot mutate variables, move values, fail, or call effectful services. Attempting to mutate state inside a guard is rejected with `invalid_pattern_guard`:

```blood title="bad.blood" status="compile-error"
namespace bad_mutating_guard

fn check(score: Option<u64>) -> str {
    let seen: u64 = 0
    match score {
        // Error: invalid_pattern_guard — guards are read-only
        .Some(n) if { seen = seen + 1; n >= 50 } => "pass"
        .Some(_) => "retry"
        .None => "missing"
    }
}
```

Keep guards pure predicates and perform any state updates inside the arm body after the match succeeds.

## Combining patterns: `|`, tuples, and `..`

Real code often matches more than a single flat variant. Blood gives you three clean pattern combinators:

- **Or-patterns (`|`)** share one body across several alternatives: `.Pending | .Queued => "open"`.
- **Tuple patterns** let you match two or more values together in one `match`: `match (a, b) { ... }`.
- **Rest patterns (`..`)** ignore fields you do not need inside braced struct or variant patterns: `.Rect { w, .. }`.

```blood title="src/pattern_combinators.blood"
namespace pattern_combinators

enum Status { Pending, Queued, Shipped, Delivered }

fn is_active(s: Status) -> bool {
    match s {
        .Pending | .Queued => true
        .Shipped | .Delivered => false
    }
}

fn sum_pair(a: Option<u64>, b: Option<u64>) -> u64 {
    match (a, b) {
        (.Some(x), .Some(y)) => x + y
        (.Some(x), .None) => x
        (.None, .Some(y)) => y
        (.None, .None) => 0
    }
}

test "or-patterns and tuple matching" {
    assert is_active(.Queued)
    assert !is_active(.Delivered)
    assert sum_pair(.Some(4), .Some(6)) == 10
    assert sum_pair(.Some(4), .None) == 4
    assert sum_pair(.None, .None) == 0
}
```

## Lightweight matching with `is`

When you only care whether a value matches a single pattern—or one of a few variants—you do not need a full `match` block. Blood's `is` operator tests a pattern directly inside an `if` or boolean expression:

```blood title="src/is_patterns.blood"
namespace is_patterns

enum Status { Pending, Queued, Shipped, Delivered }

fn is_done(s: Status) -> bool {
    s is .Shipped | .Delivered
}

fn bonus_points(score: Option<u64>) -> u64 {
    if score is .Some(n) && n >= 90 {
        10
    } else {
        0
    }
}

test "is pattern predicates" {
    assert is_done(.Delivered)
    assert !is_done(.Pending)
    assert bonus_points(.Some(95)) == 10
    assert bonus_points(.Some(80)) == 0
    assert bonus_points(.None) == 0
}
```

Remember one small difference: `match` accepts tuple patterns like `match (a, b)`, whereas `is` tests a single value rather than a tuple.

```deep-dive label="MAINTAINABILITY" title="Think twice before writing a `_ =>` catch-all"
A wildcard arm `_ => ...` satisfies exhaustiveness immediately, which is convenient when you genuinely want "everything else." On a domain enum like `Status` or `OrderState`, however, a wildcard comes with a hidden cost: when you add a new variant six months later, the compiler will stay silent because `_` quietly absorbs the new case.

Prefer listing every variant explicitly (using `|` to group variants that share a result) whenever a new variant should force you to re-evaluate the logic. Reserve `_` for open-ended types like integers or when the fallback truly applies to any future variant.
```

## Practice independently

Trace no score, 0, 49, 50 and 51. Put the broad `.Some(_)` arm first on paper. Which specific case would it swallow? Keep the guarded arm above the general one.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "matching-concept",
      "kind": "concept",
      "prompt": "Why must `score_label` retain a second `.Some(_)` branch below `.Some(n) if n >= 50`?",
      "options": [
        {
          "id": "a",
          "label": "The first guard does not cover scores below 50, and guarded arms do not prove exhaustiveness."
        },
        {
          "id": "b",
          "label": "The compiler always executes both `.Some` branches."
        },
        {
          "id": "c",
          "label": "Guards only work when paired with a wildcard `_` pattern."
        }
      ],
      "correctId": "a",
      "explanation": "A guarded arm only matches when its boolean condition is true. Without an unguarded `.Some(_)` arm below it, scores like `.Some(49)` would have no matching branch and the compiler rejects the `match`."
    },
    {
      "id": "matching-order",
      "kind": "trace",
      "prompt": "Suppose you accidentally swap the first two arms so `.Some(_) => \"retry\"` comes before `.Some(n) if n >= 50 => \"pass\"`. What would `score_label(.Some(75))` return?",
      "options": [
        {
          "id": "a",
          "label": "`\"pass\"`, because the guarded arm is more specific."
        },
        {
          "id": "b",
          "label": "`\"retry\"`, because `match` takes the first arm that matches top to bottom."
        },
        {
          "id": "c",
          "label": "`\"missing\"`, because the two `.Some` arms cancel out."
        }
      ],
      "correctId": "b",
      "explanation": "Blood evaluates `match` arms strictly in source order. `.Some(_)` matches every `.Some` value unconditionally, swallowing `.Some(75)` before the guarded arm is ever reached."
    },
    {
      "id": "matching-guard-exhaustiveness",
      "kind": "compile",
      "prompt": "Does this `match` compile?",
      "code": "fn sign(n: i64) -> str {\n    match n {\n        x if x > 0 => \"pos\"\n        x if x == 0 => \"zero\"\n        x if x < 0 => \"neg\"\n    }\n}",
      "options": [
        {
          "id": "a",
          "label": "Yes — the three guards cover all `i64` values mathematically."
        },
        {
          "id": "b",
          "label": "No — the compiler does not prove exhaustiveness across guards; the last arm must be unguarded (`_ => \"neg\"`)."
        },
        {
          "id": "c",
          "label": "No — `match` cannot be used on `i64`."
        }
      ],
      "correctId": "b",
      "explanation": "Exhaustiveness checking treats guarded arms as potentially failing. Replacing `x if x < 0` with `_ => \"neg\"` gives the compiler an unconditional final arm."
    }
  ]
}
```

```challenge
{
  "id": "matching-edit",
  "filename": "lesson_matching.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_matching\n\nfn score_label(score: Option<u64>) -> str {\n    match score {\n        .Some(n) if n > 50 => \"pass\"\n        .Some(_) => \"retry\"\n        .None => \"missing\"\n    }\n}\n\ntest \"scores\" { assert score_label(.Some(50)) == \"pass\" }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "An optional score is either missing or has a number. Separate the passing score, the remaining numeric case and the missing case.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_matching.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_matching.blood"
}
```
