---
title: Reading your first program
subtitle: Follow a number through a short Blood test. You can do this entire chapter in your browser.
readTime: 8 MIN READ
---

## Two hikers arrive

A mountain hut has three guests. Two more hikers walk in before dark. How many beds should the keeper prepare?

You already know the answer is five. To make a computer answer tomorrow—when four hikers arrive, or ten, or none—you separate the **inputs** (the current guests and the new arrivals) from the **rule** (add them together). A program is a sequence of instructions written in a strict notation so a computer can apply that rule reliably every time.

Before you install a single tool, read this complete eight-line Blood program:

```blood snippet="welcome.blood"
```

Every line in this file has one job. You do not need to memorize any syntax yet—just trace how the numbers move from top to bottom.

## Read from the inside out

### Namespaces and test blocks

Line 1 begins with `namespace arrival`. A **namespace** groups related code under a single name so different files in a project do not collide. Everything from `namespace arrival` to the end of the file belongs to `arrival`.

Skip down to `test "beds for tonight" { ... }`. A **test** is a named experiment wrapped in curly braces `{` and `}`. The quoted string `"beds for tonight"` is a human-readable title so you know which check passed or failed when you run a whole suite later. Blood runs the lines inside the braces from top to bottom, one at a time.

### Bindings, types, and inference

Inside the curly braces, the first two lines attach names to numbers, the third computes a new number from those names, and the fourth checks the answer:

| Line | Code | What changes in your head |
| --- | --- | --- |
| 4 | `let guests: u64 = 3` | Creates a name `guests` holding `3` (an unsigned 64-bit integer). |
| 5 | `let arrivals: u64 = 2` | `guests` is still `3`; a second name `arrivals` now holds `2`. |
| 6 | `let beds = guests + arrivals` | Evaluates `3 + 2` to get `5` and binds it to `beds`. `guests` and `arrivals` stay `3` and `2`. |
| 7 | `assert beds == 5` | Checks whether `beds` equals `5`. Because `5 == 5` is true, the test passes. |

The colon in `let guests: u64 = 3` introduces a **type**—a description of the kind of values a name can hold and the operations allowed on it. Here `u64` means an unsigned (non-negative) whole number stored in 64 bits, ranging from `0` up to `18_446_744_073_709_551_615`.

Notice that line 6 writes `let beds = guests + arrivals` without `: u64`. Because both `guests` and `arrivals` are already known to be `u64`, Blood uses **type inference** to deduce that `beds` is also `u64`. Notice too that Blood does not require semicolons at the end of lines—each line break ends the statement cleanly.

### Assignment (`=`) vs. equality (`==`)

Look closely at lines 4 and 7:

- One equals sign (`=`) **binds or assigns** a value to a name: `let guests: u64 = 3`.
- Two equals signs (`==`) **ask a question**: does the value on the left equal the value on the right? `beds == 5` evaluates to either `true` or `false`.

That single extra character changes the job of the line completely. Mixing them up is one of the most common early mistakes in any programming language, and Blood's compiler will stop you immediately if you write `=` where it expects a comparison.

## Make it fail on paper

Before trusting any test, trace what happens when the inputs change. Suppose `arrivals` changes from `2` to `4`, while everything else stays untouched:

| Step | Expression | Value |
| --- | --- | --- |
| 1 | `let guests: u64 = 3` | `guests` is `3` |
| 2 | `let arrivals: u64 = 4` | `arrivals` is `4` |
| 3 | `let beds = guests + arrivals` | `beds` is `7` |
| 4 | `assert beds == 5` | `7 == 5` is `false` — test fails! |

The calculation follows its inputs automatically, but the literal `5` in the assertion stays fixed until you update it. A **test** is simply a named experiment with a fixed expectation. It verifies your logic without printing a single line to the screen.

Now suppose the keeper tells you one guest checked out before the new group arrived. Which line needs to change? Write the revised calculation on paper before opening the worked example below.

```deep-dive label="WORKED EXAMPLE" title="Account for a departure"
With the original three guests and two arrivals, subtracting one departure gives:

- `let beds = guests - 1 + arrivals`
- `assert beds == 4`

This assumes at least one guest was already in the hut. If `guests` were `0`, subtracting `1` from a `u64` would dip below zero. Unlike languages that silently wrap around to a huge number, Blood checks arithmetic by default and stops the program with an `integer_overflow` trap. In Chapter 2 you will learn how to check conditions before subtracting.
```

## Reading a compiler refusal {#first-refusal}

A great programming book shows you broken code early so compiler messages feel like a helpful teammate rather than a brick wall.

If you have seen Rust before, you might instinctively write `let mut` whenever you plan to update a number. In Blood, every local `let` binding is already mutable—there is no `mut` keyword on `let`. Writing `let mut` is refused before the program ever runs:

```blood title="first_mistake.blood" status="compile-error"
namespace welcome_mistake

test "accidental let mut" {
    let mut beds: u64 = 3
    beds = beds + 2
    assert beds == 5
}
```

Blood refuses this file with a syntax error pointing directly to `mut` on line 4. The fix is simply to delete `mut` and write `let beds: u64 = 3`.

Once you have Blood installed (or right now in the built-in terminal via `Ctrl+\``), running a test file from the command line looks like this:

```terminal title="Running your first test once Blood is installed"
blood test welcome.blood
```

A passing test finishes quietly and reports success; a failing assertion prints `blood failure: assert failed` along with the test name so you know exactly which expectation broke.

## Where to go next

Here is the roadmap for Chapter 1:

1. **Next (`1.2`)**: Trace how a program's **state** changes line by line as instructions execute.
2. **Then (`1.3`–`1.4`)**: Practice basic terminal commands, save a `.blood` source file, and install Blood on your machine.
3. **Finish (`1.5`–`1.7`)**: Edit a real `Hello, Blood!` program, write your own functions, and learn how to test whether a test can actually catch bugs.

If you are reading on a phone or without a terminal, you can work through this lesson and the next with pencil and paper, then jump to [installation](#ch/installation) when you are at a keyboard.

Blood is evolving quickly; this edition targets the **0.0.25** language snapshot. Browser challenges check specific edits, while running `blood test` locally shows you everything the compiler accepts and checks.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "welcome-0",
      "kind": "concept",
      "prompt": "Only `guests` changes to 6. What happens when the test runs?",
      "options": [
        {
          "id": "a",
          "label": "The result stays 5."
        },
        {
          "id": "b",
          "label": "The result is 8 and the test fails."
        },
        {
          "id": "c",
          "label": "The test automatically updates its expectation to 8."
        }
      ],
      "correctId": "b",
      "explanation": "The addition recomputes `6 + 2 = 8`, but the literal `5` in `assert beds == 5` stays fixed, so the assertion fails."
    },
    {
      "id": "welcome-1",
      "kind": "concept",
      "prompt": "Which line asks a true/false question instead of binding a name?",
      "options": [
        {
          "id": "a",
          "label": "`let beds = guests + arrivals`"
        },
        {
          "id": "b",
          "label": "`let guests: u64 = 3`"
        },
        {
          "id": "c",
          "label": "`assert beds == 5`"
        }
      ],
      "correctId": "c",
      "explanation": "Lines starting with `let` and a single `=` bind names to values; `assert beds == 5` uses `==` to test equality."
    },
    {
      "id": "welcome-q3",
      "kind": "concept",
      "prompt": "Why does Blood accept `let beds = guests + arrivals` without `: u64`?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood infers `beds` is `u64` from the types of `guests` and `arrivals`."
        },
        {
          "id": "b",
          "label": "Because `beds` has no type at all."
        },
        {
          "id": "c",
          "label": "Because only the first two lines of a test may have types."
        }
      ],
      "correctId": "a",
      "explanation": "Every binding in Blood has a static type. When the compiler can deduce it from the right-hand side (`u64 + u64`), you may omit the annotation."
    }
  ]
}
```

```challenge
{
  "id": "edit-welcome",
  "filename": "welcome.blood",
  "prompt": "Four hikers arrive instead of two. Keep the three original guests. Edit only the expected number.",
  "starterCode": "assert beds == 5",
  "solutionCode": "assert beds == 7",
  "note": "Add 3 and 4. Keep the double equals sign.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Add 3 and 4. Keep the double equals sign."
    }
  ]
}
```
