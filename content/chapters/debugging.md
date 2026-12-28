---
title: Finding a bug
subtitle: Use a tiny failing example to separate a compile-time mistake from a logic bug, inspect values with `dbg`, and lock in a regression test.
readTime: 10 MIN READ
---

## Three kinds of bugs in Blood

When a program does not behave the way you expect, start by identifying *which* stage caught the problem:

| Bug kind | When it appears | Example | First move |
| --- | --- | --- | --- |
| Compile-time error | During `blood check` / `blood test` | Passing `"1"` where `u64` is expected | Read the very first diagnostic and fix the mismatch |
| Runtime trap | While running a test or binary | Subtracting below `0` on `u64` (`integer_overflow`) | Inspect the failing input and add a guard |
| Logic bug | Program compiles and runs, but produces the wrong answer | Off-by-one range `1..count` | Shrink to the smallest failing input and trace |

Compile-time errors and traps are loud; logic bugs are quiet because the code is completely valid Blood—it just computes the wrong thing.

## Reproduce a complaint

Suppose a user reports that your fare calculator charges for one passenger too few. Each passenger costs `4`, so three passengers should cost `12`. Paste this deliberately broken function into `lib.blood` in a fresh practice library and run `blood test`:

```blood title="A broken first draft" status="Find the bug"
pub fn fare(count: u64) -> u64 {
    let total: u64 = 0
    for i in 1..count {
        total += 4
    }
    total
}

test "three passengers" {
    assert fare(3) == 12
}
```

The code type-checks cleanly, yet `blood test` fails because `fare(3)` returns `8` instead of `12`. Trace `i` across `1..3`:

| Iteration | `i` | `total` on entry | `total` on exit |
| --- | --- | --- | --- |
| 1 | `1` | `0` | `4` |
| 2 | `2` | `4` | `8` |

Because `..` excludes the upper bound `3`, passenger 3 is never counted.

## Shrink the example

Before jumping straight to a fix, ask: *what is the smallest input that still fails?*

| `count` | Expected fare | Broken `1..count` visits | Broken result | Fails? |
| --- | --- | --- | --- | --- |
| `0` | `0` | *(none)* | `0` | No (hides the bug) |
| `1` | `4` | *(none)* | `0` | **Yes — smallest failing input!** |
| `3` | `12` | `1, 2` | `8` | Yes |

One passenger (`count = 1`) is the smallest failing input because `1..1` is empty. Keep `assert fare(1) == 4` as a permanent test. A test kept specifically to prevent a known bug from ever returning is called a **regression test**.

Now look at the repair. You could change the range to `1..=count` or `0..count`. Even better: because every passenger costs the exact same amount (`4`), multiplication removes the loop and the range-bound decision altogether. Replace the broken draft with the clean version below:

```blood snippet="debugging.blood"
```

## When the program cannot start

Sometimes the bug happens before any test can run. Change `fare(1)` to `fare("1")`:

### This code does not compile!

```blood title="bad.blood" status="compile-error"
namespace tickets

pub fn fare(count: u64) -> u64 {
    count * 4
}

test "wrong argument type" {
    assert fare("1") == 4
}
```

A `str` argument (`"1"`) cannot fill a `u64` parameter slot. Always start with the **first** diagnostic the compiler prints, compare the argument at the call site with the parameter declaration in `fare`, and fix that mismatch before chasing later cascading errors.

## Inspecting values with `dbg`

When a logic bug happens inside a multi-step calculation, you can wrap any expression in `dbg(expr)` to print its value to stderr during a development test run:

```blood title="Temporary probe during debugging"
let total = dbg(count * 4)
```

`dbg(expr)` evaluates `expr`, prints it to stderr, and **returns `expr` unchanged**, so you can wrap a sub-expression without restructuring your code.

```deep-dive label="CONCEPT DEEP DIVE" title="When dbg(expr) prints—and when it stays silent"
In Blood, `dbg(expr)` prints to stderr in development runs and tests (`blood test --show-output`), and is automatically silent in `--release` builds, Wasm builds, and `blood build` without `--dev`. Even so, remove temporary `dbg(...)` probes once you have fixed the bug and captured what you learned in a permanent `assert`.
```

## Challenge the fix

Suppose a new family-ticket policy makes the third rider free. Write a failing test for `fare(3)` *before* changing the function. Then ask a sharp design question: **is the sixth rider also free, or is the discount one-time only?**

Both policies agree on `0`, `1`, `2`, `3`, `4`, and `5` passengers—they only diverge at `6` passengers! Writing a test for `fare(6)` forces the specification to be unambiguous before you write the code.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "debugging-0",
      "kind": "concept",
      "prompt": "Which is the smallest failing input for the original `1..count` loop?",
      "options": [
        {
          "id": "a",
          "label": "One passenger (`fare(1)`)"
        },
        {
          "id": "b",
          "label": "Zero passengers (`fare(0)`)"
        },
        {
          "id": "c",
          "label": "Three passengers (`fare(3)`)"
        }
      ],
      "correctId": "a",
      "explanation": "Zero passengers accidentally passes (`0 == 0`). One passenger should cost `4`, but `1..1` runs zero times and returns `0`."
    },
    {
      "id": "debugging-1",
      "kind": "concept",
      "prompt": "What input separates a one-time free third rider from 'every third rider is free'?",
      "options": [
        {
          "id": "a",
          "label": "Two riders"
        },
        {
          "id": "b",
          "label": "Six riders"
        },
        {
          "id": "c",
          "label": "Three riders"
        }
      ],
      "correctId": "b",
      "explanation": "At three riders both policies give one free rider. At six riders, only the repeating policy triggers a second free rider."
    },
    {
      "id": "debugging-2",
      "kind": "concept",
      "prompt": "What does `dbg(expr)` return in Blood?",
      "options": [
        {
          "id": "a",
          "label": "Unit `()`, so it can only be used as a standalone statement."
        },
        {
          "id": "b",
          "label": "The value of `expr` itself, after printing it to stderr in dev builds."
        },
        {
          "id": "c",
          "label": "A `str` containing the formatted value."
        }
      ],
      "correctId": "b",
      "explanation": "`dbg(expr)` passes through `expr`'s value unchanged, so you can wrap any sub-expression without changing surrounding types."
    }
  ]
}
```

```challenge
{
  "id": "edit-debugging",
  "filename": "debugging.blood",
  "prompt": "Fix the original loop by changing its start to zero. Keep the end exclusive.",
  "starterCode": "for i in 1..count {",
  "solutionCode": "for i in 0..count {",
  "note": "Start at zero and keep ..count.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Start at zero and keep ..count."
    }
  ]
}
```
