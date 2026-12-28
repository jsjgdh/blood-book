---
title: Combining conditions
subtitle: Sometimes a decision depends on two facts.
readTime: 9 MIN READ
---

## The mental model {#conditions-mental-model}

Real-world rules rarely depend on a single comparison. Most decisions combine two or more Boolean facts using three logical operators:

- `&&` (**AND**): `true` only when *both* sides are `true`.
- `||` (**OR**): `true` when *at least one* side is `true`.
- `!` (**NOT**): flips `true` to `false` and `false` to `true`.

### Truth tables for `&&`, `||`, and `!` {#truth-tables}

| `a` | `b` | `a && b` | `a || b` | `!a` |
| --- | --- | --- | --- | --- |
| `true` | `true` | `true` | `true` | `false` |
| `true` | `false` | `false` | `true` | `false` |
| `false` | `true` | `false` | `true` | `true` |
| `false` | `false` | `false` | `false` | `true` |

Notice how `&&` and `||` mirror each other: `a && b` is `true` in only **one** row, whereas `a || b` is `false` in only **one** row.

### Precedence: `!`, then `&&`, then `||` {#logical-precedence}

Just as `*` binds tighter than `+`, `!` binds tightest, followed by `&&`, followed by `||`. That means:

- `has_pass || has_ticket && open` parses as `has_pass || (has_ticket && open)`.
- `!suspended && open` parses as `(!suspended) && open`.

Whenever you mix `&&` and `||` in the same expression, add explicit parentheses—`has_pass || (has_ticket && open)`—so the next reader never has to guess your grouping.

Both sides of `&&` and `||` must be `bool`. Passing an integer where a `bool` is expected is a compile error (`type_mismatch`):

```blood title="non_bool_and.blood" status="compile-error"
namespace bad_logic

fn can_enter(age: u64, open: bool) -> bool {
    age && open
}
```

Fix it by turning `age` into an explicit comparison: `age >= 16 && open`.

## Work through the example {#conditions-example}

A venue admits a visitor only when they have a valid `ticket` **and** the door is `open`. Notice that the test checks all four rows of the truth table—the three `false` combinations are just as important as the single `true` one.

```blood snippet="lesson_conditions.blood"
```

Compare the correct `ticket && open` against the buggy `ticket || open`:

| `ticket` | `open` | `ticket && open` (correct) | `ticket || open` (buggy) |
| --- | --- | --- | --- |
| `true` | `true` | `true` | `true` |
| `true` | `false` | `false` | `true` (wrong: door is shut!) |
| `false` | `true` | `false` | `true` (wrong: no ticket!) |
| `false` | `false` | `false` | `false` |

If your test only checked `enter(true, true)` and `!enter(false, false)`, the buggy `||` version would pass every assertion! Including the two mixed rows (`(true, false)` and `(false, true)`) makes it impossible for `||` to masquerade as `&&`.

## Naming intermediate conditions {#naming-conditions}

When a condition grows past two or three checks, give each piece a clear local name before combining them:

```blood title="named_conditions.blood"
namespace venue_policy

fn can_enter(has_ticket: bool, has_vip: bool, open: bool, suspended: bool) -> bool {
    let has_pass = has_ticket || has_vip
    let is_allowed = !suspended
    has_pass && open && is_allowed
}

test "named intermediate conditions" {
    assert can_enter(true, false, true, false)
    assert can_enter(false, true, true, false)
    assert !can_enter(true, false, true, true)
    assert !can_enter(true, false, false, false)
}
```

Naming `has_pass` and `is_allowed` turns a dense tangle of `&&`, `||`, and `!` into a sentence you can read aloud.

```deep-dive label="LOGIC TOOLKIT" title="De Morgan's laws prevent negation bugs"
Negating a combined condition is a classic source of subtle bugs. Keep **De Morgan's laws** handy:

- `!(a && b)` is equivalent to `!a || !b` (entry is denied if you lack a ticket **or** the door is closed).
- `!(a || b)` is equivalent to `!a && !b` (you have no pass if you lack a ticket **and** you are not a VIP).

When you distribute `!` inside parentheses, remember to flip `&&` to `||` and `||` to `&&`.
```

## Practice independently {#conditions-practice}

Add a third parameter `suspended: bool` to `enter`. Entry now requires a ticket, an open door, **and** not being suspended (`ticket && open && !suspended`). Double the four-row table to eight rows and count how many rows evaluate to `true`—exactly **one** combination (`true`, `true`, `false`) should admit the visitor.

## Check your understanding {#conditions-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "conditions-concept",
      "kind": "concept",
      "prompt": "With `ticket && open`, can a ticket alone guarantee entry?",
      "options": [
        {
          "id": "a",
          "label": "Yes, `||` and `&&` are interchangeable."
        },
        {
          "id": "b",
          "label": "No, `open` must also be `true`."
        },
        {
          "id": "c",
          "label": "Yes, as long as `ticket` is checked first."
        }
      ],
      "correctId": "b",
      "explanation": "Logical AND (`&&`) requires both operands to be `true`; if `open` is `false`, `ticket && open` evaluates to `false`."
    },
    {
      "id": "conditions-q2",
      "kind": "concept",
      "prompt": "Which expression is equivalent to `!(ticket && open)` by De Morgan's law?",
      "options": [
        {
          "id": "a",
          "label": "`!ticket && !open`"
        },
        {
          "id": "b",
          "label": "`!ticket || !open`"
        },
        {
          "id": "c",
          "label": "`ticket || !open`"
        }
      ],
      "correctId": "b",
      "explanation": "Distributing `!` across `&&` flips the operator to `||`: entry fails if either the ticket is missing OR the door is closed."
    },
    {
      "id": "conditions-q3",
      "kind": "concept",
      "prompt": "With `has_pass = true`, `has_ticket = false`, `open = false`, what does `has_pass || has_ticket && open` evaluate to?",
      "options": [
        {
          "id": "a",
          "label": "`true`"
        },
        {
          "id": "b",
          "label": "`false`"
        },
        {
          "id": "c",
          "label": "It does not compile without parentheses."
        }
      ],
      "correctId": "a",
      "explanation": "`&&` binds tighter than `||`, so this parses as `has_pass || (has_ticket && open)`. Since `has_pass` is `true`, `||` short-circuits and returns `true`."
    }
  ]
}
```

```challenge
{
  "id": "conditions-edit",
  "filename": "lesson_conditions.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_conditions\n\nfn enter(ticket: bool, open: bool) -> bool { ticket || open }\n\ntest \"entry\" {\n    assert enter(true, true)\n    assert !enter(true, false)\n    assert !enter(false, true)\n    assert !enter(false, false)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A venue requires a ticket and an open door. The three false combinations are just as important as the true one.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_conditions.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_conditions.blood"
}
```
