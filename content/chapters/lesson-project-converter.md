---
title: Project: unit converter
subtitle: Design pure conversion functions with explicit unit names, compose them into larger conversions, and test boundary values.
readTime: 9 MIN READ
---

## The mental model

A great first project has **pure functions**—inputs go in, outputs come out, with no terminal I/O or hidden state to complicate testing. Before writing the first line of code, nail down three things:

1. **Input units**: name parameters after their units (`hours: u64`, `mins: u64`), not vague letters like `x` or `n`.
2. **Output units**: name the function after what it returns (`minutes`, `seconds`, `total_minutes`).
3. **Boundaries and overflow**: check `0`, `1`, and a representative multi-unit value, and keep inputs within `u64` limits.

## Work through the example

Start with the smallest useful building block: converting whole hours to minutes.

```blood snippet="lesson_project_converter.blood"
```

Trace the three boundary tests in the snippet:

| Call | Calculation | Result | What it verifies |
| --- | --- | --- | --- |
| `minutes(0)` | `0 * 60` | `0` | Zero boundary (catches `hours + 60`!) |
| `minutes(1)` | `1 * 60` | `60` | Single-unit conversion factor |
| `minutes(3)` | `3 * 60` | `180` | Linear scaling (catches hardcoded `60`) |

Look at `minutes(0) == 0` in that table: if someone accidentally writes `hours + 60` instead of `hours * 60`, `minutes(0)` returns `60` and fails immediately.

## Composing conversions step by step

Once `minutes(hours)` is verified, build `seconds(mins)` and compose them for `hours_to_seconds(hours)` instead of scattering magic numbers like `3600` everywhere:

```blood title="src/converter.blood"
namespace lesson_project_converter

pub fn minutes(hours: u64) -> u64 {
    hours * 60
}

pub fn seconds(mins: u64) -> u64 {
    mins * 60
}

pub fn hours_to_seconds(hours: u64) -> u64 {
    seconds(minutes(hours))
}

pub fn total_minutes(hours: u64, extra_minutes: u64) -> u64 {
    minutes(hours) + extra_minutes
}

test "composed time conversions" {
    assert seconds(0) == 0
    assert seconds(2) == 120
    assert hours_to_seconds(1) == 3600
    assert total_minutes(2, 30) == 150
}
```

### This code does not compile!

Suppose you try to pass a text label like `"3"` into `minutes`, or return a formatted string from a function declared `-> u64`:

```blood title="bad.blood" status="compile-error"
namespace lesson_project_converter

fn minutes(hours: u64) -> u64 {
    "${hours * 60} min"
}
```

The compiler rejects the body with `type_mismatch`: the signature promises `u64`, while `"${hours * 60} min"` has type `str`. Keep numeric conversion functions returning `u64`, and write a separate `format_minutes(hours: u64) -> str` helper when you want display text.

```deep-dive label="CONCEPT DEEP DIVE" title="Separating calculation from validation policy"
What should happen if a caller passes `1` hour and `60` extra minutes? Should `total_minutes(1, 60)` accept `120` (treating `60` as an unnormalized overflow of minutes), or reject `extra_minutes >= 60` as invalid clock input? Keep the pure arithmetic function (`minutes(hours) + extra_minutes`) separate from the validation policy (`if extra_minutes >= 60 ...` or a refined type like `type MinutePart = u64 where self < 60`). That way, changing the policy never breaks the underlying math.
```

## Practice independently

Extend your converter in a local file with these two exercises:

1. Write `total_seconds(hours: u64, extra_minutes: u64, extra_seconds: u64) -> u64` by reusing `total_minutes` and `seconds`. Test `(0, 0, 0)`, `(0, 1, 30)`, and `(1, 2, 3)`.
2. Write a helper `is_valid_clock(extra_minutes: u64) -> bool` that returns `extra_minutes < 60`. Test `59` (true), `60` (false), and `0` (true) without altering `total_minutes`.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "project-converter-concept",
      "kind": "concept",
      "prompt": "Which assertion checks the zero boundary of `minutes(hours)`?",
      "options": [
        {
          "id": "a",
          "label": "`minutes(0) == 0`"
        },
        {
          "id": "b",
          "label": "`minutes(60) == 1`"
        },
        {
          "id": "c",
          "label": "`minutes(1) == 60`"
        }
      ],
      "correctId": "a",
      "explanation": "`minutes(0) == 0` checks the zero boundary and immediately catches bugs like `hours + 60`."
    },
    {
      "id": "project-converter-q2",
      "kind": "concept",
      "prompt": "Why is `seconds(minutes(hours))` preferable to repeating `* 60 * 60` in multiple functions?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood forbids multiplying twice in one expression."
        },
        {
          "id": "b",
          "label": "Because composing small, tested helpers keeps each conversion rule in one place."
        },
        {
          "id": "c",
          "label": "Because `seconds` can only be called from another function."
        }
      ],
      "correctId": "b",
      "explanation": "Small pure helpers compose cleanly, making the intent readable (`seconds(minutes(hours))`) and keeping each unit factor defined once."
    },
    {
      "id": "project-converter-q3",
      "kind": "trace",
      "prompt": "With `total_minutes(hours, extra_minutes) = minutes(hours) + extra_minutes`, what does `total_minutes(2, 45)` return?",
      "options": [
        {
          "id": "a",
          "label": "`105`"
        },
        {
          "id": "b",
          "label": "`165`"
        },
        {
          "id": "c",
          "label": "`245`"
        }
      ],
      "correctId": "b",
      "explanation": "`minutes(2)` is `120`, and `120 + 45 == 165`."
    }
  ]
}
```

```challenge
{
  "id": "project-converter-edit",
  "filename": "lesson_project_converter.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_project_converter\n\nfn minutes(hours: u64) -> u64 { hours + 60 }\n\ntest \"convert hours\" {\n    assert minutes(0) == 0\n    assert minutes(1) == 60\n    assert minutes(3) == 180\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Build a converter from whole hours to minutes, then add minutes-to-seconds and a combined conversion. Name units in parameters and test zero, one and a larger value. Restrict the exercise to small inputs.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_project_converter.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_project_converter.blood"
}
```
