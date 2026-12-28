---
title: Project: Guess the number
subtitle: Build a complete command-line guessing game step by step—pure logic first, safe parsing second, and host I/O last.
readTime: 16 MIN READ
---

## What we are building

Let's put everything from Chapters 1 through 3—types, `if`/`else` expressions, functions, `for` loops, `break`, string interpolation, and `test` blocks—together into a real command-line program: **Guess the number**.

Here is the contract for our game:

- The secret number is between `1` and `100` (we will use `42` for our first runnable build).
- A player supplies one or more guesses on the command line after `--`.
- For each guess:
  - If it is not a whole number between `1` and `100`, print `Enter 1 to 100` and keep going.
  - If it is below the secret, print `Higher`.
  - If it is above the secret, print `Lower`.
  - If it matches the secret, print `Correct` and **stop immediately**, ignoring any remaining guesses.
- If the player runs the program with no guesses at all, print a short `Usage:` line.

## Setting up a new project

Create a fresh executable package with `blood new` and enter its directory:

```terminal title="Create the guess project"
blood new guess
cd guess
```

Open `main.blood`. Keep `namespace guess` at the top—we will build the program in three deliberate layers, running `blood test` after each layer so every piece is proven before we wire the next one.

## Step 1: Decide what counts as a turn

Resist the urge to start in `main()`. The core of the game is a pure comparison: given a numeric `value` and a `secret`, return `"Higher"`, `"Lower"`, or `"Correct"`.

Add `hint` and its test to `main.blood`:

```blood title="Step 1 — pure comparison in main.blood"
namespace guess

priv fn hint(value: u64, secret: u64) -> str {
    if value < secret { "Higher" }
    else if value > secret { "Lower" }
    else { "Correct" }
}

test "both sides and a match" {
    assert hint(9, 10) == "Higher"
    assert hint(11, 10) == "Lower"
    assert hint(10, 10) == "Correct"
}
```

Run `blood test` now:

```terminal title="Verify Step 1"
blood test
```

Notice two design choices that already pay off:

1. **`secret` is a parameter, not hardcoded inside `hint`.** That makes `hint` completely deterministic in tests—you can test `9`, `10`, and `11` against `10` without caring what `main()` picks.
2. **All three branches are tested.** If you accidentally swap `"Higher"` and `"Lower"`, both `assert hint(9, 10) == "Higher"` and `assert hint(11, 10) == "Lower"` fail immediately.

## Step 2: Translate text once

Command-line arguments arrive as text (`str`), even when the player types `42`. We need a boundary function `turn(raw: str, secret: u64) -> str` that converts untrusted text into a validated number *once*, and then delegates to `hint`.

Blood's `std.num.parse_u64(raw)` attempts to parse a `str` into a `u64` and fails if the text is not a valid unsigned integer (such as `"ten"`, `"-5"`, or a number too large for `u64`). We combine it with Blood's default-on-failure operator `??`:

```blood title="Step 2 — parsing and range validation"
priv fn turn(raw: str, secret: u64) -> str {
    let value = std.num.parse_u64(raw) ?? 0
    if value == 0 || value > 100 { "Enter 1 to 100" }
    else { hint(value, secret) }
}

test "reject invalid guesses" {
    assert turn("ten", 42) == "Enter 1 to 100"
    assert turn("101", 42) == "Enter 1 to 100"
    assert turn("42", 42) == "Correct"
}
```

Trace every kind of input through `turn(raw, 42)` to see how cleanly the sentinel works:

| `raw` | `parse_u64(raw)` | `value` after `?? 0` | `value == 0 \|\| value > 100` | Returned reply |
| --- | --- | --- | --- | --- |
| `"ten"` | fails | `0` | `true` | `"Enter 1 to 100"` |
| `"0"` | `0` | `0` | `true` | `"Enter 1 to 100"` |
| `"101"` | `101` | `101` | `true` | `"Enter 1 to 100"` |
| `"10"` | `10` | `10` | `false` | `hint(10, 42)` -> `"Higher"` |
| `"70"` | `70` | `70` | `false` | `hint(70, 42)` -> `"Lower"` |
| `"42"` | `42` | `42` | `false` | `hint(42, 42)` -> `"Correct"` |

Notice why `0` works as a fallback marker here: **only because our valid range starts at `1`**. If we ever expanded the game to allow `0..=100`, `?? 0` would confuse a parse failure (`"ten"`) with a valid guess (`"0"`). Keeping the parsing policy inside `turn`—and out of `hint`—means changing that rule later will never touch `hint` or its tests.

Run `blood test` again to confirm both test blocks pass.

## Step 3: Put the pieces together in `main`

Now we add the thin outer shell that reads command-line arguments and writes replies to standard output. Replace `main.blood` with the complete program below:

```blood snippet="guessing_game.blood"
```

Read `main()` line by line—there are four important Blood concepts working together in just twelve lines:

1. **`pub fn main() fails { std.sys.IoError }`**: Writing to standard output can fail (for example, if the output pipe is closed). Declaring `fails { std.sys.IoError }` lets us use `?` on `write_out(...)` to propagate any I/O error cleanly.
2. **`provide { std.sys.Host } { ... }`**: Blood does not silently hand every function access to the operating system. Wrapping the body of `main` in `provide { std.sys.Host }` wires up the real host services (CLI arguments and stdio) at the program's entry point.
3. **`let args = std.os.args()` and `for raw in args`**: `std.os.args()` returns the command-line arguments passed after `--`. If `args.is_empty()` is true, we print a usage hint. Otherwise the `for` loop borrows each argument `raw` in order.
4. **`std.sys.Stdio.write_out("$reply\n")?` and `if reply == "Correct" { break }`**: String interpolation (`"$reply\n"`) formats each line, and `break` exits the `for` loop immediately as soon as the player guesses correctly—so any trailing arguments after the winning guess are never processed.

```deep-dive label="CONCEPT DEEP DIVE" title="Why we built main() last"
Notice that `hint` and `turn` do **not** declare `needs` or `fails`, and do **not** touch `std.os.args()` or `std.sys.Stdio`. Because 100% of the game's rules live in pure functions, `blood test` verifies every branch in milliseconds with zero I/O setup. `main()` is just 12 lines of glue connecting the OS to those tested functions.
```

## This code does not compile!

What happens if you forget `provide { std.sys.Host }` or forget `?` on `write_out`? Blood catches both at compile time instead of letting an unhandled I/O failure slip into production:

```blood title="bad.blood" status="compile-error"
namespace guess

pub fn main() {
    let args = std.os.args()
    for raw in args {
        std.sys.Stdio.write_out("$raw\n")
    }
}
```

Two compiler refusals fire here:
1. **`service_wiring`**: `std.os.args()` and `std.sys.Stdio.write_out` require host services, so `main` must wrap them in `provide { std.sys.Host } { ... }`.
2. **Unhandled failure**: `write_out` can fail with `std.sys.IoError`, so you must handle it or propagate it with `?` (and declare `fails { std.sys.IoError }` on `main`).

## Play a round

Run `blood check`, `blood test`, and then play a round with a mix of invalid, low, high, winning, and post-win guesses:

```terminal title="From the guess folder"
blood check
blood test
blood run -- ten 10 70 42 99
```

The `--` separates `blood run`'s own options from the arguments passed to your game. Trace the loop on `ten 10 70 42 99`:

| Iteration | `raw` | `turn(raw, 42)` | Output printed | `reply == "Correct"`? |
| --- | --- | --- | --- | --- |
| 1 | `"ten"` | `"Enter 1 to 100"` | `Enter 1 to 100` | false (continue) |
| 2 | `"10"` | `"Higher"` | `Higher` | false (continue) |
| 3 | `"70"` | `"Lower"` | `Lower` | false (continue) |
| 4 | `"42"` | `"Correct"` | `Correct` | **true -> `break`!** |
| *(skipped)* | `"99"` | *(never called)* | *(none)* | loop already exited |

You should see exactly four lines printed in order:

```terminal title="Expected output"
Enter 1 to 100
Higher
Lower
Correct
```

There is no output for `99`. Now run `blood run` with no arguments at all and confirm it prints `Usage: guess NUMBER ...`.

## Extend the game independently

Now that the core game works, try two extensions on your own:

1. **Count valid turns**: Declare `let valid_turns: u64 = 0` before the `for` loop in `main()`. Increment it only when `reply != "Enter 1 to 100"`, and after the loop print `"Valid turns: $valid_turns\n"` (only when `args` is non-empty). Test with `blood run -- oops 0 10 42 99`—you should see `Valid turns: 2` (`10` and `42`; `oops` and `0` are invalid, and `99` is after the win).
2. **Think ahead to Chapter 4**: Notice how checking `reply != "Enter 1 to 100"` couples `main()` to the exact wording of an error string—if someone changes `"Enter 1 to 100"` to `"Pick 1..100"`, the turn counter silently breaks! In [Structs, enums and pattern matching](#ch/structs-enums), you will replace string comparisons with an `enum Outcome { Invalid, Higher, Lower, Correct }` so the compiler enforces every branch.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "guessing-game-0",
      "kind": "trace",
      "prompt": "What does `blood run -- 42 12` print when the secret is `42`?",
      "options": [
        {
          "id": "a",
          "label": "`Correct` then `Higher`."
        },
        {
          "id": "b",
          "label": "Only `Correct`."
        },
        {
          "id": "c",
          "label": "Only `Higher`."
        }
      ],
      "correctId": "b",
      "explanation": "On the first argument (`42`), `turn` returns `\"Correct\"`, `write_out` prints it, and `if reply == \"Correct\" { break }` exits the loop before `12` is ever examined."
    },
    {
      "id": "guessing-game-1",
      "kind": "concept",
      "prompt": "Why can `0` safely represent a parse failure in `std.num.parse_u64(raw) ?? 0` here?",
      "options": [
        {
          "id": "a",
          "label": "Because `parse_u64` can never return `0`."
        },
        {
          "id": "b",
          "label": "Because `0` is the secret number."
        },
        {
          "id": "c",
          "label": "Because `0` is outside the valid interval `1..=100`, so both parse failures and `\"0\"` hit the same invalid branch."
        }
      ],
      "correctId": "c",
      "explanation": "Sentinel values only work when they lie outside the valid domain. If `0` ever becomes a valid guess, you must keep the parse failure separate instead of collapsing it to `0`."
    },
    {
      "id": "guessing-game-2",
      "kind": "concept",
      "prompt": "Why did we write `hint` and `turn` as separate pure functions instead of putting all the logic directly inside `main()`?",
      "options": [
        {
          "id": "a",
          "label": "Because `main()` cannot contain `if` expressions."
        },
        {
          "id": "b",
          "label": "So every comparison and validation rule can be verified directly with fast `test` blocks without needing CLI arguments or terminal I/O."
        },
        {
          "id": "c",
          "label": "Because `for` loops cannot call `parse_u64`."
        }
      ],
      "correctId": "b",
      "explanation": "Keeping pure logic out of `main()` lets you test edge cases (`\"ten\"`, `\"101\"`, `9`, `10`, `11`) directly and keeps `main()` a tiny I/O shell."
    }
  ]
}
```

```challenge
{
  "id": "edit-guessing-game",
  "filename": "guessing_game.blood",
  "prompt": "Repair the advice for a guess below the secret.",
  "starterCode": "if value < secret { \"Lower\" }",
  "solutionCode": "if value < secret { \"Higher\" }",
  "note": "A low guess needs the word Higher.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "A low guess needs the word Higher."
    }
  ]
}
```
