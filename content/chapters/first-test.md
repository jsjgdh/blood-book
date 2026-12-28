---
title: Your first test
subtitle: Turn a prediction into an executable check, filter test runs, and break the rule on purpose to verify your safety net.
readTime: 9 MIN READ
---

## Make a practice library

### Libraries vs. applications

Keep your `hut` greeting project intact. Step back up to its parent folder and create a second project with `--lib`:

```terminal title="Create a fresh practice library"
blood new practice --lib
cd practice
```

An **application** (like `hut`) has a `main.blood` with `pub fn main()` because you run it directly with `blood run`. A **library** (created with `--lib`) supplies reusable functions and tests in `lib.blood`—it does not need a `main` entry point at all.

Leave the generated `lib.blood` alone. Save the following example as `first_test.blood` right beside `lib.blood`. You can keep using this `practice` folder for standalone lessons throughout the book, one example per file, because files that declare different namespaces coexist cleanly in the same package.

```blood snippet="first_test.blood"
```

## Read the test as a story

### Arrange, act, assert

Read each `test` block like a short story:

1. **Arrange**: A party already has `2` reserved beds and requests `3` more.
2. **Act**: Call `reserve(2, 3)` and let the function compute the total.
3. **Assert**: Compare what `reserve` actually returned against the `5` we counted independently.

`first_test.blood` includes a second test, `"empty hut"`, checking `reserve(0, 0) == 0`. Notice that `reserve` takes two `u64` parameters separated by a comma (`booked: u64, extra: u64`) and returns a `u64`.

### Filtering and listing tests

When a project grows to dozens of tests, you do not always want to run every single one while editing one function. Blood gives you `--list` to inspect test names and `-k` to filter by a substring of the test title:

```terminal title="List, filter, and run all tests"
blood test --list
blood test -k "more beds"
blood test
```

- `blood test --list` prints the matching test names without running them.
- `blood test -k "more beds"` runs only tests whose title contains `more beds` (skipping `"empty hut"`).
- `blood test` without `-k` runs the entire suite, including `"empty hut"`.

If your `-k` filter matches **zero** tests, `blood test` exits with status code `2` instead of silently claiming success.

## Watch it catch a mistake

### Why some inputs hide bugs

A test is only as trustworthy as its ability to fail when the code is wrong. Prove that your tests actually work by breaking `reserve` on purpose: change `booked + extra` to `booked * extra` (where `*` means multiply), save, and predict which test will catch the bug before running `blood test`.

| Inputs (`booked`, `extra`) | Addition (`booked + extra`) | Multiplication (`booked * extra`) | Catches the bug? |
| --- | --- | --- | --- |
| `2` and `3` | `5` | `6` | Yes (`6 != 5`) |
| `0` and `0` | `0` | `0` | No (`0 == 0`) |
| `2` and `2` | `4` | `4` | No (`4 == 4`) |
| `4` and `1` | `5` | `4` | Yes (`4 != 5`) |

Look at the middle two rows: `0 + 0 == 0 * 0` and `2 + 2 == 2 * 2`. Even two passing tests can completely miss a wrong operator if you only pick coincidental inputs! Restore `booked + extra`, then add an assertion for `4` and `1` yourself and run `blood test` again.

### Wrong argument types: a compile error

What if a test accidentally passes text (`"3"`) instead of a number (`3`) to `reserve`?

```blood title="bad_reserve_call.blood" status="compile-error"
namespace bad_bookings

pub fn reserve(booked: u64, extra: u64) -> u64 {
    booked + extra
}

test "wrong argument type" {
    assert reserve(2, "3") == 5
}
```

This code does not compile! Blood checks argument types before running any test and refuses `"3"` on line 8 because `reserve` expects a `u64` for `extra`, not a `str`. You never have to write unit tests just to check whether someone passed text where a number belongs—the type checker catches that class of mistake automatically. Remove the quotes around `3` to fix it.

## A useful routine

Build this four-step rhythm whenever you write new code:

1. Write one concrete example by hand (inputs and expected answer).
2. Watch a failing test fail for the exact reason you predicted.
3. Make the smallest edit to fix the implementation.
4. Run the whole test group (`blood test` without `-k`) to confirm nothing else broke.

```deep-dive label="GOOD HABIT" title="Never trust a filter that ran zero tests"
Suppose you mistype `blood test -k "more bedz"`. Because no test title contains `"more bedz"`, zero tests run and Blood exits with code `2`. Whenever a test run finishes suspiciously fast—or reports zero matched tests—check your `-k` spelling and confirm with `pwd` that you are inside the `practice` folder before trusting the result.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "first-test-0",
      "kind": "concept",
      "prompt": "Which example distinguishes addition (`booked + extra`) from multiplication (`booked * extra`)?",
      "options": [
        {
          "id": "a",
          "label": "`reserve(2, 2)`"
        },
        {
          "id": "b",
          "label": "`reserve(1, 4)`"
        },
        {
          "id": "c",
          "label": "`reserve(0, 0)`"
        }
      ],
      "correctId": "b",
      "explanation": "`1 + 4` is `5`, while `1 * 4` is `4`. Both `0, 0` and `2, 2` produce identical answers under `+` and `*`, hiding the bug."
    },
    {
      "id": "first-test-1",
      "kind": "concept",
      "prompt": "A filtered `blood test -k ...` run matched zero tests. What do you know?",
      "options": [
        {
          "id": "a",
          "label": "Everything in the project passed."
        },
        {
          "id": "b",
          "label": "The function returned zero."
        },
        {
          "id": "c",
          "label": "The intended test did not run yet; check the filter and folder."
        }
      ],
      "correctId": "c",
      "explanation": "A filter only selects which tests to execute. Zero matched tests means nothing was verified, and Blood exits with code 2 to warn you."
    },
    {
      "id": "first-test-q3",
      "kind": "concept",
      "prompt": "Why did we pass `--lib` when creating the `practice` project?",
      "options": [
        {
          "id": "a",
          "label": "Because a library supplies functions and tests without needing a `main` entry point."
        },
        {
          "id": "b",
          "label": "Because applications cannot contain `test` blocks."
        },
        {
          "id": "c",
          "label": "Because `--lib` disables the type checker."
        }
      ],
      "correctId": "a",
      "explanation": "Both applications and libraries can have `test` blocks, but `--lib` skips `main.blood` when you only want reusable functions and tests."
    }
  ]
}
```

```challenge
{
  "id": "edit-first-test",
  "filename": "first_test.blood",
  "prompt": "Finish the check for four existing beds and one more.",
  "starterCode": "assert reserve(4, 1) == 4",
  "solutionCode": "assert reserve(4, 1) == 5",
  "note": "Four plus one gives five. Keep the two arguments.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Four plus one gives five. Keep the two arguments."
    }
  ]
}
```
