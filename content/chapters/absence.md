---
title: Handling missing values
subtitle: Distinguish an empty list from a real zero and decide where to supply a default.
readTime: 10 MIN READ
---

## Two different mornings

Yesterday the hut reported zero visitors. Today nobody has sent the report. If both cases produce `0`, your weekly average silently counts a day that was never measured—pulling the average down as if the hut were empty when the sensor was simply offline.

Blood has no `null` and no `undefined`. Instead, `Option<u64>` represents either a whole number wrapped in `.Some(n)` or the explicit absence of a number, `.None`. Keep that distinction intact until you reach the code that actually knows how to handle a missing day.

```blood snippet="absence.blood"
```

## Indexing traps vs. optional lookups

When you look up an element in a `Vec<T>`, Blood offers two distinct contracts:

| Lookup | Behavior when in bounds | Behavior when out of bounds | When to use |
| --- | --- | --- | --- |
| `counts[0]` | Returns the element directly | Traps at runtime (`bounds_check`) | When a prior check or invariant guarantees the index exists |
| `counts.get_cloned(0)` | Returns `.Some(value)` (owned copy) | Returns `.None` | When the list may be shorter than the requested index |
| `counts.get_view(0)` | Returns `.Some(view_value)` (read borrow) | Returns `.None` | When elements are large (like `str` or structs) and you want to inspect without cloning |

### You cannot do math directly on an `Option<u64>`

Because `Option<u64>` and `u64` are different types, Blood refuses to let an unexamined optional value slip into arithmetic. You must explicitly handle the `.None` case first:

```blood title="bad.blood" status="compile-error"
namespace bad_option_math

fn next_visitor_count(counts: Vec<u64>) -> u64 {
    // Error: cannot add `Option<u64>` and `u64`
    counts.get_cloned(0) + 1
}
```

That type error is the core benefit of `Option<T>`: the compiler forces you to decide whether an empty list should return `.None`, default to `0`, or exit early—never letting a sentinel `0` masquerade as a measurement.

## Trace both routes

`get_cloned(0)` asks for an owned copy of the first element. On an empty list it returns `.None`. Indexing with `[0]` would instead trap. The `if ... is .Some(n)` expression opens the wrapper only when a value exists; the binding `n` is in scope only inside that branch.

| Input `counts` | `counts.get_cloned(0)` | `counts.get_cloned(1)` | `label(counts)` |
| --- | --- | --- | --- |
| `[]` | `.None` | `.None` | `"Missing"` |
| `[0]` | `.Some(0)` | `.None` | `"0 visitors"` |
| `[9]` | `.Some(9)` | `.None` | `"9 visitors"` |
| `[4, 9]` | `.Some(4)` | `.Some(9)` | `"4 visitors"` |
| `[9, 0]` | `.Some(9)` | `.Some(0)` | `"9 visitors"` |

Look closely at `[9]` versus `[9, 0]` when looking up index `1`: the first list has no second report (`.None`), while the second list has a real second report of zero (`.Some(0)`).

## Early exits with `let ... else`

When a missing value means the current function has nothing more to compute, `let .Some(n) = expr else { ... }` lets you bail out immediately and keep the main logic unindented:

```blood title="src/early_exit.blood"
namespace early_exit

pub fn describe_first(counts: Vec<u64>) -> str {
    let .Some(n) = counts.get_cloned(0) else { return "Missing" }
    if n == 1 {
        "1 visitor"
    } else {
        "$n visitors"
    }
}

test "singular and missing" {
    assert describe_first([]) == "Missing"
    assert describe_first([0]) == "0 visitors"
    assert describe_first([1]) == "1 visitor"
    assert describe_first([4, 9]) == "4 visitors"
}
```

### The `else` branch must diverge

The `else` block of `let ... else` is not allowed to fall through—it must exit the enclosing scope with `return`, `fail`, `break`, or `continue`. Otherwise `n` would be uninitialized on the next line, and Blood rejects it with `let_else_falls_through`:

```blood title="bad.blood" status="compile-error"
namespace bad_let_else

fn first_or_zero(counts: Vec<u64>) -> u64 {
    // Error: let_else_falls_through — `else` block must return, fail, break, or continue
    let .Some(n) = counts.get_cloned(0) else { 0 }
    n
}
```

If you want an inline fallback value without returning, write `counts.get_cloned(0) ?? 0`. If you want an early return, write `let .Some(n) = counts.get_cloned(0) else { return 0 }`.

## Decide where information can disappear

For a dashboard badge showing the minimum number of known visitors, `counts.get_cloned(0) ?? 0` might be acceptable. For a weekly average, substituting `0` for `.None` corrupts the denominator. The lookup should return `Option<u64>` and leave the policy to each caller:

| Caller | What `.None` means | Right policy |
| --- | --- | --- |
| Minimum-known badge | No report yet, at least 0 visitors | `report ?? 0` |
| Daily status banner | Report has not arrived | `if report is .Some(n) { "$n visitors" } else { "Missing" }` |
| Weekly average | Unmeasured day — exclude from sum and count | Skip `.None`; divide only by measured days |

Here is how the average calculation preserves the distinction between a quiet day (`.Some(0)`) and an unmeasured day (`.None`):

```blood title="src/hut_average.blood"
namespace hut_average

pub fn measured_average(week: Vec<Option<u64>>) -> Option<u64> {
    let total: u64 = 0
    let days: u64 = 0
    for entry in week {
        if entry is .Some(n) {
            total = total + n
            days = days + 1
        }
    }
    if days == 0 {
        .None
    } else {
        .Some(total / days)
    }
}

test "unmeasured days do not lower the average" {
    // Two measured days: 0 and 10 -> average is 5.
    assert measured_average([.Some(0), .None, .Some(10)]) == .Some(5)
    // No measured days at all -> average itself is missing.
    assert measured_average([.None, .None]) == .None
}
```

```deep-dive label="TYPE DESIGN" title="Why sentinel values fail quietly"
Before algebraic types were mainstream, APIs routinely returned `-1`, `0`, or `""` to mean "not found." Those sentinel values share the same type as real data, so nothing stops a caller from passing `-1` into a sum, a division, or a string formatter.

`Option<T>` moves that boundary into the type system. A function returning `Option<u64>` documents in its signature that absence is a first-class outcome, and the compiler guarantees every caller acknowledges it before touching the inner `u64`.
```

## Practice independently

Change the function to label the second report instead. Write tests for `[9]` and `[9, 0]` before you edit the index. Add a singular label for one visitor without changing the missing case.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "absence-0",
      "kind": "concept",
      "prompt": "What does `[0]` produce through `counts.get_cloned(0)`?",
      "options": [
        {
          "id": "a",
          "label": "`.None`"
        },
        {
          "id": "b",
          "label": "`.Some(0)`"
        },
        {
          "id": "c",
          "label": "A trap"
        }
      ],
      "correctId": "b",
      "explanation": "The element exists at index 0 even though its numeric value is zero, so `get_cloned(0)` returns `.Some(0)`."
    },
    {
      "id": "absence-1",
      "kind": "concept",
      "prompt": "Where should the weekly average's missing-day policy live?",
      "options": [
        {
          "id": "a",
          "label": "In all vector lookups."
        },
        {
          "id": "b",
          "label": "In a default of zero for every caller."
        },
        {
          "id": "c",
          "label": "In the calculation that knows how to treat missing days."
        }
      ],
      "correctId": "c",
      "explanation": "A display banner and a statistical average have different rules for missing days. Keep the lookup returning `Option<u64>` and let each caller apply its own policy."
    },
    {
      "id": "absence-2",
      "kind": "trace",
      "prompt": "What happens if you evaluate `counts[1]` when `counts` is `[9]`?",
      "options": [
        {
          "id": "a",
          "label": "It returns `.None`."
        },
        {
          "id": "b",
          "label": "It returns `0`."
        },
        {
          "id": "c",
          "label": "It traps at runtime with `bounds_check`."
        }
      ],
      "correctId": "c",
      "explanation": "Direct indexing (`counts[1]`) assumes the index is in bounds and traps with `bounds_check` when the vector only has one element. Use `counts.get_cloned(1)` when the element may be absent."
    }
  ]
}
```

```challenge
{
  "id": "edit-absence",
  "filename": "absence.blood",
  "prompt": "Ask for an optional copy of the second count.",
  "starterCode": "counts[1]",
  "solutionCode": "counts.get_cloned(1)",
  "note": "Use get_cloned with index 1.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use get_cloned with index 1."
    }
  ]
}
```
