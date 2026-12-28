---
title: Instructions and state
subtitle: A recipe gives a fixed sequence of instructions. A running program also tracks state as those instructions execute.
readTime: 8 MIN READ
---

## The mental model

### Instructions vs. state

A recipe printed on an index card never changes: "measure two cups of flour, crack one egg, stir." Those are **instructions**—a fixed sequence of steps written down ahead of time.

When you actually cook, however, something else exists on the counter: the bowl. Before step 1 the bowl is empty; after step 1 it holds flour; after step 2 it holds flour and an egg. That changing snapshot of what is currently in memory is the program's **state**.

In `welcome.blood` from the previous lesson, we created three separate bindings (`guests`, `arrivals`, `beds`) and never changed any of them. Most real programs also **update** existing bindings as events happen—counting tickets sold, tracking a score, or accumulating a total. The same fixed instructions can produce different answers when they start from different initial state.

### Reading state over time

When you read a program that updates a binding, resist the urge to read `=` as a permanent mathematical equation. In algebra, `x = x - 3` is impossible. In Blood, `tickets = tickets - 3` is an **instruction in time**:

1. Look up the current value stored in `tickets`.
2. Subtract `3` from that value.
3. Store the new result back into `tickets`, replacing the old value.

## Work through the example

Trace a small ticket counter at the trailhead. One binding stores the current count; an assignment updates that count; the assertion observes the final state.

```blood snippet="lesson_program_state.blood"
```

### Tracing the ticket counter step by step

Walk through the test one line at a time, writing down the value of `tickets` before and after each line executes:

| Line | Instruction | `tickets` before | Computation | `tickets` after |
| --- | --- | --- | --- | --- |
| 4 | `let tickets: u64 = 8` | *(does not exist yet)* | Create binding with `8` | `8` |
| 5 | `tickets = tickets - 3` | `8` | `8 - 3` → `5` | `5` |
| 6 | `assert tickets == 5` | `5` | `5 == 5` → `true` | `5` (unchanged) |

Notice the difference between line 4 and line 5:

- Line 4 starts with `let` and includes `: u64`. It **declares** a brand-new binding named `tickets` and sets its type to `u64` for the rest of the block.
- Line 5 has no `let` and no type annotation. It **reassigns** the existing `tickets` binding to a new `u64` value.

```deep-dive label="WHY NO MUT?" title="Local bindings are mutable by default in Blood"
In Blood, every local `let` binding can be reassigned without a special keyword. Blood saves `mut` for function parameters and loops—places where a caller needs to see clearly that another piece of code might modify its data. We will cover `mut` parameters in Chapter 2 and Chapter 4.
```

## Order matters: a program that does not compile

Because instructions run strictly from top to bottom, you cannot read or update a binding before the line that creates it. What happens if you accidentally swap lines 4 and 5?

```blood title="bad_order.blood" status="compile-error"
namespace bad_program_state

test "used before declared" {
    tickets = tickets - 3
    let tickets: u64 = 8
    assert tickets == 5
}
```

This code does not compile! Blood stops with an `unbound_name` refusal on line 4 because `tickets` has not been declared yet. The compiler checks every name in order so you can never read uninitialized memory by accident. Move `let tickets: u64 = 8` above the subtraction to fix it.

## Practice independently

Grab a scrap of paper and trace a slightly longer shift at the ticket counter. Start with `8` tickets:

1. Sell `3` tickets (`tickets = tickets - 3`).
2. A hiker returns `1` ticket (`tickets = tickets + 1`).
3. Sell `2` more tickets (`tickets = tickets - 2`).

Record the state after each line:

| Step | Event | `tickets` after |
| --- | --- | --- |
| Start | `let tickets: u64 = 8` | `8` |
| 1 | Sell 3 | `5` |
| 2 | Return 1 | `6` |
| 3 | Sell 2 | `4` |

Now reorder the events: move the return of `1` ticket **before** both sales. Trace the new table before reading the deep dive below. Does the final count change? Which intermediate counts change?

```deep-dive label="TRACE COMPARISON" title="Same ending, different journey"
When the return happens first, the sequence of states becomes:

- Start: `8`
- Return 1: `9`
- Sell 3: `6`
- Sell 2: `4`

The final state is still `4`, because addition and subtraction of whole numbers give the same net change (`+1 - 3 - 2 = -4`). Yet the **intermediate** states changed (`9` and `6` instead of `5` and `6`). In real programs, intermediate states matter enormously: if the counter started at `2` tickets and you tried to sell `3` before the return arrived, `2 - 3` would underflow `u64` and trap with `integer_overflow`, whereas receiving the return first (`2 + 1 = 3`, then `3 - 3 = 0`) succeeds!
```

When you have Blood installed later in this chapter, you can run this file directly with:

```terminal title="Run the ticket counter test"
blood test lesson_program_state.blood
```

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "program-state-concept",
      "kind": "concept",
      "prompt": "In `lesson_program_state.blood`, what happens if `tickets` begins at `9` instead of `8`?",
      "options": [
        {
          "id": "a",
          "label": "The final count is still 5 and the test passes."
        },
        {
          "id": "b",
          "label": "The final count is 6 and `assert tickets == 5` fails."
        },
        {
          "id": "c",
          "label": "The program refuses to compile."
        }
      ],
      "correctId": "b",
      "explanation": "The subtraction instruction stays `tickets - 3`, so starting from `9` leaves `6`. Because the assertion still expects `5`, the test fails."
    },
    {
      "id": "program-state-q2",
      "kind": "concept",
      "prompt": "In `tickets = tickets - 3`, which side of `=` is evaluated first?",
      "options": [
        {
          "id": "a",
          "label": "The right-hand side (`tickets - 3`), using the current value of `tickets`."
        },
        {
          "id": "b",
          "label": "The left-hand side clears `tickets` to `0` before subtracting `3`."
        },
        {
          "id": "c",
          "label": "Both sides are compared for equality."
        }
      ],
      "correctId": "a",
      "explanation": "Assignment always computes the right-hand expression using the existing state first, then stores the resulting value into the binding on the left."
    },
    {
      "id": "program-state-q3",
      "kind": "concept",
      "prompt": "Why does line 5 write `tickets = tickets - 3` without `let`?",
      "options": [
        {
          "id": "a",
          "label": "`let` is only allowed once per file."
        },
        {
          "id": "b",
          "label": "Because `tickets` already exists, and line 5 is updating its value rather than declaring a new binding."
        },
        {
          "id": "c",
          "label": "Because `u64` bindings cannot use `let`."
        }
      ],
      "correctId": "b",
      "explanation": "`let` introduces a new binding. Reassignment omits `let` to update the existing binding in place."
    }
  ]
}
```

```challenge
{
  "id": "program-state-edit",
  "filename": "lesson_program_state.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_program_state\n\ntest \"ticket counter\" {\n    let tickets: u64 = 8\n    tickets = tickets - 2\n    assert tickets == 5\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Trace a ticket counter. A binding stores the current count; assignment changes that count. The assertion observes the final state.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_program_state.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_program_state.blood"
}
```
