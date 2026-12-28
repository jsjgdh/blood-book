---
title: Loops and ranges
subtitle: Compute a total one day at a time, predict the first and last iteration, and choose the right loop for the job.
readTime: 11 MIN READ
---

## Instead of four additions

Suppose you are planning a four-day hike where you walk 1 kilometre on the first day, 2 on the second, 3 on the third, and 4 on the fourth. You could write `1 + 2 + 3 + 4`, and for four days that works fine. The moment the trip grows to 14 days—or to a number of days supplied by a user at runtime—writing out the additions by hand is impossible.

A **loop** repeats a block of code without duplicating it. Each pass through the block is called an **iteration**. In Blood, when you know the sequence of numbers you want to visit, a `for` loop over a **range** is the clearest tool.

```blood snippet="loops.blood"
```

Read `distance` from top to bottom:

1. `let total: u64 = 0` creates a mutable local binding named `total` before the loop starts. In Blood, `let` bindings are mutable by default, so `total += day` updates it in place.
2. `for day in 1..=days` steps `day` through every integer from `1` up to and including `days`.
3. After the final iteration finishes, the last expression `total` becomes the function's return value.

## Stop after each addition

Whenever a loop surprises you, stop guessing and trace it on paper. Run `distance(4)` row by row, checking the value of `total` at the start and end of each iteration.

| Iteration | `day` | `total` on entry | Operation | `total` on exit |
| --- | --- | --- | --- | --- |
| 1 | 1 | 0 | `0 + 1` | 1 |
| 2 | 2 | 1 | `1 + 2` | 3 |
| 3 | 3 | 3 | `3 + 3` | 6 |
| 4 | 4 | 6 | `6 + 4` | 10 |

The variable `total` is an **accumulator**: it carries information from one iteration to the next. Its placement matters. An accumulator must be declared *before* the loop header so it survives across iterations and remains in scope after the closing brace.

### This code does not compile!

If you accidentally declare `total` inside the loop body, two things go wrong at once: it would reset to `0` on every iteration, and it disappears the moment the loop ends, so the final line cannot even name it.

```blood title="bad.blood" status="compile-error"
namespace route

pub fn distance(days: u64) -> u64 {
    for day in 1..=days {
        let total: u64 = 0
        total += day
    }
    total
}
```

The compiler rejects line 8 with `unbound_name`: `total` only exists inside the `{ ... }` block of the `for` loop. Moving `let total: u64 = 0` one line above the `for` header fixes both the scope error and the logic bug.

## The end of a range

Blood has two range operators, and mixing them up is the classic **off-by-one error**:

| Range | Elements visited | Iteration count | Typical use |
| --- | --- | --- | --- |
| `1..=4` | `1, 2, 3, 4` | 4 | Inclusive human counts (day 1 through day 4) |
| `1..4` | `1, 2, 3` | 3 | Half-open intervals excluding the upper bound |
| `0..4` | `0, 1, 2, 3` | 4 | Zero-based indices into a slice or `Vec` of length 4 |
| `0..0` | *(none)* | 0 | Empty range; loop body runs zero times |

Try replacing `1..=days` in `loops.blood` with `1..days`. Before running `blood test`, predict what `distance(4)` returns: it only adds `1 + 2 + 3 = 6`, skipping day 4 entirely, so `assert distance(4) == 10` fails immediately.

Restore `1..=days` and add a boundary test for `distance(0) == 0`. When `days` is `0`, the range `1..=0` is empty: the loop body executes zero times, and `total` stays at its starting value of `0`.

```deep-dive label="CONCEPT DEEP DIVE" title="Why empty ranges are a feature, not an error"
When a range has no elements (`0..0` or `1..=0`), Blood does not trap or throw an exception—the loop simply runs zero times and leaves the accumulator untouched. That means a well-chosen initial value (like `0` for a sum, or `1` for a product) automatically handles the zero-item edge case without an extra `if days == 0 { return 0 }` branch.
```

## Repeat until something changes

A `for` loop works best when you know the collection or numeric range ahead of time. When you instead know a **stopping condition**—keep going as long as work remains—reach for `while`.

Imagine carrying bags from a car where each trip can hold at most 3 bags. You do not know the number of trips upfront, so you loop while `bags > 0`:

```blood title="Inside a test"
let bags: u64 = 7
let trips: u64 = 0
while bags > 0 {
    trips += 1
    bags = if bags > 3 { bags - 3 } else { 0 }
}
assert trips == 3
```

Trace `bags` and `trips` through every iteration to confirm the loop makes progress and terminates cleanly:

| Check `bags > 0` | `bags` on entry | `trips` after `+= 1` | `bags` on exit |
| --- | --- | --- | --- |
| `7 > 0` (true) | 7 | 1 | `7 - 3 = 4` |
| `4 > 0` (true) | 4 | 2 | `4 - 3 = 1` |
| `1 > 0` (true) | 1 | 3 | `0` (else branch) |
| `0 > 0` (false) | 0 | — | loop exits (`trips == 3`) |

Notice the `else { 0 }` branch on the last line of the loop body. Because `bags` has type `u64` (unsigned), computing `1 - 3` would underflow and trigger Blood's checked-arithmetic trap (`integer_overflow`). Guarding the subtraction keeps `bags` at `0` and lets the `while` condition end the loop cleanly.

### Checking termination before you run

Every `while` loop needs a **variant**—a value that moves strictly closer to the stopping condition on every single path through the body. Here `bags` strictly decreases (`7 -> 4 -> 1 -> 0`) and cannot drop below `0`. If a branch ever forgets to update the variable tested by `while`, the loop will spin forever.

## Exiting early with `break` and `continue`

Sometimes you want to stop a loop as soon as you find what you came for, or skip a single iteration:

- `break` leaves the innermost loop immediately.
- `continue` skips the rest of the current iteration and jumps straight to the next one.

```blood title="src/early_exit.blood"
namespace route

pub fn first_day_reaching(target: u64, max_days: u64) -> u64 {
    let total: u64 = 0
    let reached: u64 = 0
    for day in 1..=max_days {
        total += day
        if total >= target {
            reached = day
            break
        }
    }
    reached
}

test "stops on the first day reaching target" {
    assert first_day_reaching(5, 10) == 3
    assert first_day_reaching(100, 4) == 0
}
```

For `first_day_reaching(5, 10)`, day 1 gives `1`, day 2 gives `3`, and day 3 gives `6 >= 5`, so `reached` becomes `3` and `break` skips days 4 through 10 completely.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "loops-0",
      "kind": "concept",
      "prompt": "In `distance(4)`, what is `total` just before day 3 is added?",
      "options": [
        {
          "id": "a",
          "label": "6"
        },
        {
          "id": "b",
          "label": "2"
        },
        {
          "id": "c",
          "label": "3"
        }
      ],
      "correctId": "c",
      "explanation": "Days 1 and 2 have finished (`1 + 2 = 3`). Day 3 has not yet added its distance."
    },
    {
      "id": "loops-1",
      "kind": "concept",
      "prompt": "How many times does the body of `for i in 0..0 { ... }` run?",
      "options": [
        {
          "id": "a",
          "label": "Zero times"
        },
        {
          "id": "b",
          "label": "Once"
        },
        {
          "id": "c",
          "label": "Forever"
        }
      ],
      "correctId": "a",
      "explanation": "The start (`0`) is already at the excluded end (`0`), so the range is empty and the loop body never executes."
    },
    {
      "id": "loops-2",
      "kind": "trace",
      "prompt": "In the bag-carrying `while` loop, what would happen if we wrote `bags = bags - 3` unconditionally instead of `if bags > 3 { bags - 3 } else { 0 }`?",
      "options": [
        {
          "id": "a",
          "label": "`bags` would become `-2` and the loop would stop."
        },
        {
          "id": "b",
          "label": "Blood traps with `integer_overflow` on the third trip when computing `1u64 - 3u64`."
        },
        {
          "id": "c",
          "label": "`bags` silently clamps to `0`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood checks unsigned subtraction by default. Subtracting `3` from `1` on a `u64` traps with `integer_overflow` instead of wrapping or becoming negative."
    }
  ]
}
```

```challenge
{
  "id": "edit-loops",
  "filename": "loops.blood",
  "prompt": "Include the last day in the loop header.",
  "starterCode": "for day in 1..days {",
  "solutionCode": "for day in 1..=days {",
  "note": "The inclusive operator is ..=.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "The inclusive operator is ..=."
    }
  ]
}
```
