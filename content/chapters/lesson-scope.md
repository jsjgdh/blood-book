---
title: Scope and local names
subtitle: Understand where a binding lives, why functions get fresh call frames, and how block scope keeps locals isolated.
readTime: 9 MIN READ
---

## The mental model

A **scope** is the region of source code where a name is valid—typically the `{ ... }` block in which it was declared. Once execution leaves that closing `}`, the binding ends and its name can no longer be used.

Just as importantly, **every function call gets its own private frame** for its parameters and local variables. Even if a caller and a helper both happen to name a variable `tally`, those two bindings live in completely separate frames and never overwrite each other.

## Work through the example

In the snippet below, both `increment` and the `test` block declare a local named `tally`. Follow the call carefully to see why the outer `tally` remains `5`.

```blood snippet="lesson_scope.blood"
```

Trace the two call frames step by step:

| Step | Active frame | `test`'s `tally` | `increment`'s `n` | `increment`'s `tally` | Returned value |
| --- | --- | --- | --- | --- | --- |
| 1 | `test` | `5` | *(not created)* | *(not created)* | — |
| 2 | `increment(5)` enters | `5` (paused) | `5` | *(not created)* | — |
| 3 | `let tally = n + 1` | `5` (paused) | `5` | `6` | — |
| 4 | `increment` returns `tally` | `5` (resumes) | *(dropped)* | *(dropped)* | `6` |
| 5 | `assert increment(tally) == 6` | `5` | — | — | passes |
| 6 | `assert tally == 5` | `5` | — | — | passes |

Because `increment` computes a fresh value and returns it instead of mutating the caller's variable, the outer `tally` is untouched. If the caller *wants* to update its own `tally`, it writes `tally = increment(tally)` explicitly.

## Inner block scopes

Any `{ ... }` block creates a nested scope—including `if` branches, loop bodies, and standalone expression blocks. An inner block can read variables from the enclosing scope, but variables declared *inside* the inner block vanish at its closing brace:

```blood title="src/block_scope.blood"
namespace lesson_scope

fn net_score(raw: u64, bonus: u64) -> u64 {
    let adjusted = {
        let boosted = raw + bonus
        if boosted > 100 { 100 } else { boosted }
    }
    // `boosted` is out of scope here, keeping temporary math tidy
    adjusted
}

test "inner block evaluates to a value" {
    assert net_score(80, 15) == 95
    assert net_score(80, 40) == 100
}
```

### This code does not compile!

Trying to read a variable after its block has closed is caught immediately at compile time with `unbound_name`:

```blood title="bad.blood" status="compile-error"
namespace lesson_scope

fn broken_scope(n: u64) -> u64 {
    if n > 0 {
        let doubled = n * 2
    }
    doubled
}
```

`doubled` only exists inside the `if` block. To return a value computed inside a branch, make the `if` itself an expression: `if n > 0 { n * 2 } else { 0 }`.

```deep-dive label="CONCEPT DEEP DIVE" title="Why isolated scopes make refactoring safe"
Imagine if renaming a local variable inside a helper function could silently collide with a variable of the same name in a caller 200 lines away. Lexical scope prevents that entire class of bugs: you can rename `tally` to `result` inside `increment` with 100% confidence that no caller's behavior can change. And whenever a function *does* intend to edit a caller's binding, Blood forces `mut` on both the parameter and the call site so the mutation is impossible to miss.
```

## Practice independently

Try these two quick experiments in `lesson_scope.blood`:

1. Rename the inner `tally` inside `increment` to `result`. Run `blood test`—does either assertion in `test "separate local"` change? (No: internal local names are invisible to callers.)
2. Temporarily change `increment` to return `n` directly instead of `n + 1`. Which of the two assertions fails, and which still passes? Notice how `assert increment(tally) == 6` catches the missing increment while `assert tally == 5` confirms the caller's variable was never modified.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "scope-concept",
      "kind": "concept",
      "prompt": "Does calling `increment(tally)` change the caller's `tally`?",
      "options": [
        {
          "id": "a",
          "label": "Yes, every local named `tally` refers to the same storage."
        },
        {
          "id": "b",
          "label": "No, each function has its own local bindings and `increment` returns a new value."
        },
        {
          "id": "c",
          "label": "Only if `increment` is in the same namespace."
        }
      ],
      "correctId": "b",
      "explanation": "Parameters and locals belong to their function's call frame. Even with the same spelling, `increment`'s `tally` is completely separate from the test's `tally`."
    },
    {
      "id": "scope-q2",
      "kind": "compile",
      "prompt": "Why does referencing `let x = 1` outside the `{ ... }` block where it was declared fail to compile?",
      "options": [
        {
          "id": "a",
          "label": "Because `x` is out of scope once its enclosing block ends (`unbound_name`)."
        },
        {
          "id": "b",
          "label": "Because `1` needs a `u64` suffix."
        },
        {
          "id": "c",
          "label": "Because blocks cannot contain `let` bindings."
        }
      ],
      "correctId": "a",
      "explanation": "A binding's scope ends at the closing `}` of the block in which it was declared."
    },
    {
      "id": "scope-q3",
      "kind": "concept",
      "prompt": "If the test *wanted* its own `tally` to become `6` after calling `increment`, what should it write?",
      "options": [
        {
          "id": "a",
          "label": "`increment(tally)`"
        },
        {
          "id": "b",
          "label": "`tally = increment(tally)`"
        },
        {
          "id": "c",
          "label": "`let tally = increment` "
        }
      ],
      "correctId": "b",
      "explanation": "Reassigning `tally = increment(tally)` stores the returned value (`6`) back into the test's `tally` binding."
    }
  ]
}
```

```challenge
{
  "id": "scope-edit",
  "filename": "lesson_scope.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_scope\n\nfn increment(n: u64) -> u64 {\n    let tally = n + 2\n    tally\n}\n\ntest \"separate local\" {\n    let tally: u64 = 5\n    assert increment(tally) == 6\n    assert tally == 5\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The helper computes a new number. Its local tally does not replace the tally in the test. Follow the call and return to distinguish the two.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_scope.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_scope.blood"
}
```
