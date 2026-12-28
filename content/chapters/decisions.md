---
title: Making decisions
subtitle: Choose exactly one path with if and else. Protect a calculation from zero.
readTime: 10 MIN READ
---

## A question before an operation {#question-before-op}

Back at the picnic table, you want to hang a sign showing how many whole rolls each hiker receives. When nobody has arrived yet (`people == 0`), the sign should read `"Waiting"`. Otherwise it should show the per-person share, such as `"3 each"`.

The order of operations is non-negotiable. If you compute `rolls / people` *before* checking whether anyone arrived, the zero case has already trapped with `division_by_zero`. An `if` expression lets you ask the question first and execute the division only on the safe branch.

```blood snippet="decisions.blood"
```

## Walk each path {#walk-each-path}

An `if` expression evaluates its Boolean condition first. When the condition is `true`, **only** the first block runs. When it is `false`, **only** the `else` block runs. The skipped branch is never executed—which is why `rolls / people` is completely safe inside the `else` block when `people == 0`.

| `rolls` | `people` | `people == 0` | Branch taken | Evaluated result |
| --- | --- | --- | --- | --- |
| `17` | `0` | `true` | `if` branch | `"Waiting"` |
| `17` | `1` | `false` | `else` branch | `"17 each"` |
| `17` | `5` | `false` | `else` branch | `"3 each"` |
| `3` | `5` | `false` | `else` branch | `"0 each"` |
| `0` | `5` | `false` | `else` branch | `"0 each"` |

Look closely at the first row versus the last two rows. Having no hikers (`"Waiting"`) and having five hikers with fewer than five rolls (`"0 each"`) are completely different real-world situations. Returning a bare integer `0` for both would erase that distinction.

### `if` is an expression {#if-as-expression}

In Blood, `if` is an **expression**, not just a control-flow statement. The final expression of the chosen block becomes the value of the entire `if` expression—here, the `str` returned directly by `sign`.

Because the caller needs one concrete type regardless of which path runs, **both branches must produce compatible types**. Returning a `str` from one branch and a `u64` from the other fails at compile time with `type_mismatch`:

```blood title="mismatched_branches.blood" status="compile-error"
namespace bad_sign

pub fn sign(rolls: u64, people: u64) -> str {
    if people == 0 {
        "Waiting"
    } else {
        rolls / people
    }
}
```

Similarly, if you use an `if` expression to produce a value (such as returning from a function or initializing a `let`), you cannot omit the `else` branch—Blood requires every path to supply a value of the expected type.

## Combine conditions and short-circuiting {#combine-conditions}

Imagine a house rule that a picnic only starts if everyone gets at least two rolls. You can express both requirements in one condition:

```blood title="house_rule.blood"
namespace picnic_rule

pub fn enough_rolls(rolls: u64, people: u64) -> bool {
    people > 0 && rolls / people >= 2
}

test "at least two rolls each" {
    assert !enough_rolls(10, 0)
    assert !enough_rolls(9, 5)
    assert enough_rolls(10, 5)
    assert enough_rolls(11, 5)
}
```

The `&&` operator means logical **AND**. Blood evaluates `&&` from left to right using **short-circuit evaluation**:

| `rolls` | `people` | Left (`people > 0`) | Right (`rolls / people >= 2`) | Result |
| --- | --- | --- | --- | --- |
| `10` | `0` | `false` | *skipped (no division!)* | `false` |
| `9` | `5` | `true` | `1 >= 2` -> `false` | `false` |
| `10` | `5` | `true` | `2 >= 2` -> `true` | `true` |
| `11` | `5` | `true` | `2 >= 2` -> `true` | `true` |

With logical **OR** (`||`), short-circuiting works the other way around: as soon as the left side evaluates to `true`, the whole expression is already `true` and Blood skips the right side.

```deep-dive label="COMMON BUG" title="Order matters in short-circuit guards"
Short-circuiting only protects the **right** side of `&&` or `||`. If you flip the operands and write `rolls / people >= 2 && people > 0`, Blood evaluates `rolls / people` first—and when `people == 0`, the program traps with `division_by_zero` before `people > 0` is ever checked! Always place the safety guard on the left.
```

## Make the sign more helpful {#make-sign-helpful}

You can chain additional conditions between `if` and `else` using `else if`. Suppose that when hikers are present (`people > 0`) but there are fewer rolls than hikers (`rolls < people`), you want the sign to say `"Share"` instead of `"0 each"`:

```blood title="sign_share.blood"
namespace signboard_v2

pub fn sign(rolls: u64, people: u64) -> str {
    if people == 0 {
        "Waiting"
    } else if rolls < people {
        "Share"
    } else {
        let each = rolls / people
        "$each each"
    }
}

test "waiting, sharing, and serving" {
    assert sign(0, 0) == "Waiting"
    assert sign(3, 5) == "Share"
    assert sign(17, 5) == "3 each"
}
```

Blood checks each condition top to bottom and runs **only the first matching branch**. When `rolls == 0` and `people == 0`, `people == 0` matches first, so the sign still reads `"Waiting"` rather than falling into `else if` or dividing by zero.

## Checkpoint {#decisions-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "decisions-0",
      "kind": "concept",
      "prompt": "What does `sign(0, 5)` return in `decisions.blood`?",
      "options": [
        {
          "id": "a",
          "label": "`\"0 each\"`"
        },
        {
          "id": "b",
          "label": "`\"Waiting\"`"
        },
        {
          "id": "c",
          "label": "Division traps."
        }
      ],
      "correctId": "a",
      "explanation": "The divisor is `5`, not `0`. `0 / 5` evaluates to `0`, so the `else` branch returns `\"0 each\"`."
    },
    {
      "id": "decisions-1",
      "kind": "concept",
      "prompt": "Why does the house rule use `>= 2` instead of `> 2`?",
      "options": [
        {
          "id": "a",
          "label": "Two rolls per person is too few."
        },
        {
          "id": "b",
          "label": "At least two includes exactly two."
        },
        {
          "id": "c",
          "label": "There can only be two guests."
        }
      ],
      "correctId": "b",
      "explanation": "With 10 rolls and 5 people, `10 / 5 == 2`, which satisfies “at least two” under `>= 2` but would be rejected by `> 2`."
    },
    {
      "id": "decisions-q3",
      "kind": "concept",
      "prompt": "What happens when `people == 0` in `rolls / people >= 2 && people > 0`?",
      "options": [
        {
          "id": "a",
          "label": "It safely returns `false` because `people > 0` is false."
        },
        {
          "id": "b",
          "label": "It traps with `division_by_zero` because the left side runs first."
        },
        {
          "id": "c",
          "label": "It refuses to compile."
        }
      ],
      "correctId": "b",
      "explanation": "`&&` evaluates left to right. Putting `rolls / people` on the left divides by zero before `people > 0` is ever reached."
    }
  ]
}
```

```challenge
{
  "id": "edit-decisions",
  "filename": "decisions.blood",
  "prompt": "Correct the condition so only an empty group sees Waiting.",
  "starterCode": "if people > 0 { \"Waiting\" }",
  "solutionCode": "if people == 0 { \"Waiting\" }",
  "note": "Use == to compare people with zero.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use == to compare people with zero."
    }
  ]
}
```
