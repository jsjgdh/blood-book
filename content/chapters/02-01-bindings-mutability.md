---
title: Variables and mutation
subtitle: Track what changes, what stays fixed and when a function can edit your value.
readTime: 10 MIN READ
---

## When does a name change? {#when-name-changes}

A **variable** is a local name that holds a value while a block runs. A **binding** (`let beds: u64 = 3`) introduces a brand-new name. An **assignment** (`beds = beds + 2`) replaces the value inside a name that already exists.

Read the next example slowly. Cover the two `assert` lines at the bottom and write down the final values of `beds` and `before` on paper before checking.

```blood snippet="bindings_mutability.blood"
```

## Keep a small ledger {#small-ledger}

Whenever a program mutates state, keep a two-column ledger of every variable after each line executes:

| After the operation | `beds` | `before` |
| --- | --- | --- |
| `let beds: u64 = 3` | `3` | not yet defined |
| `let before = beds` | `3` | `3` |
| `beds = beds + 2` | `5` | `3` |
| `add_one(mut beds)` | `6` | `3` |

### Evaluation order in assignment {#evaluation-order}

In `beds = beds + 2`, Blood evaluates the entire right-hand side first using the **old** value of `beds` (`3 + 2`, producing `5`). Only after that calculation finishes does the assignment store `5` back into `beds`. That is why `x = x + 2` makes complete sense in a program even though it would be a contradiction in algebra.

### Copy values vs owned values {#copy-vs-owned}

Notice that `before` stays `3` even after `beds` becomes `5` and then `6`. `let before = beds` copies the 64-bit integer at that exact instant—there is no live formula linking `before` to `beds`. Whole numbers, booleans, and floats are `Copy` types: duplicating them is a cheap bitwise copy. Larger heap-backed collections like `Vec<T>` follow move-by-default [ownership rules](#ch/modes) so your program never copies megabytes by accident.

## Local `let` is mutable—no `let mut` {#local-let-mutable}

If you are coming from Rust, pause here: in Blood, **every local `let` binding is mutable by default**. There is no `let mut` keyword. Writing `let mut` is a compile error:

```blood title="no_let_mut.blood" status="compile-error"
namespace bad_mut

test "let mut is rejected" {
    let mut beds: u64 = 3
    beds = beds + 2
    assert beds == 5
}
```

Why did Blood make this choice? Inside a single short function, you can see every assignment to a local variable right on screen. What actually surprises readers is when a **function call** reaches into your local variable and changes it behind your back. Blood puts `mut` where it carries the most signal: at the function boundary, on both the parameter and the call site.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Where `mut` lives: Blood vs. Rust",
  "tabs": [
    {
      "id": "rust-mut",
      "label": "Coming from Rust",
      "summary": "Rust marks mutability on local bindings (`let mut`) and passes mutable references (`&mut x`). Blood makes local `let` bindings mutable and marks `mut` explicitly on both the parameter and the call.",
      "otherLangLabel": "Rust",
      "otherCode": "fn add_one(count: &mut u64) {\n    *count += 1;\n}\n\nlet mut beds: u64 = 3;\nadd_one(&mut beds);",
      "bloodCode": "priv fn add_one(mut count: u64) {\n    count += 1\n}\n\nlet beds: u64 = 3\nadd_one(mut beds)"
    }
  ]
}
```

## Give a helper permission {#helper-permission}

Inside `add_one`, `count += 1` is shorthand for `count = count + 1` (Blood supports `+=`, `-=`, `*=`, `/=`, and `%=`). Because the parameter is declared `mut count: u64`, `count` refers directly to the caller's variable `beds`.

Notice that `mut` appears **twice**:

1. In the function signature (`priv fn add_one(mut count: u64)`), the callee requests write permission.
2. At the call site (`add_one(mut beds)`), the caller explicitly grants write permission for that call.

If you forget `mut` at the call site, Blood refuses to compile:

```blood title="missing_call_mut.blood" status="compile-error"
namespace missing_mut

priv fn add_one(mut count: u64) {
    count += 1
}

test "forgot mut at call site" {
    let beds: u64 = 3
    add_one(beds)
    assert beds == 4
}
```

Because `mut` is mandatory at the call site, you can scan any block of Blood code and tell at a glance which calls can modify your local variables and which calls are strictly read-only.

```deep-dive label="READ BORROWS BY DEFAULT" title="Bare parameters cannot mutate the caller"
When a parameter has no modifier—like `fn double(n: u64) -> u64`—it is a **read borrow**. The function can inspect `n` and compute a new return value, but it cannot modify the caller's variable. The only place `mut` is inferred automatically is on a **dot-method receiver**, such as `out.push("!")` or `items.push(42)`, where the receiver is visibly to the left of the dot.
```

Try calling `add_one(mut beds)` twice in a row and updating the expected total. Then predict what would happen if you moved `let before = beds` below `beds = beds + 2`—`before` would capture `5` instead of `3`.

## Scope {#scope}

The curly braces `{ ... }` around a test, function, or `if` branch create a **scope**. A local variable exists from its `let` declaration until the closing `}` of its enclosing block. Once that block ends, the name disappears, and trying to use it outside its scope fails with `unbound_name`:

```blood title="out_of_scope.blood" status="compile-error"
namespace bad_scope

test "name does not escape its block" {
    if true {
        let extra: u64 = 2
        assert extra == 2
    }
    assert extra == 2
}
```

Two separate tests (or two sibling blocks) can each declare their own `beds` without colliding—each block keeps its own independent ledger.

## Checkpoint {#bindings-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "bindings-mutability-0",
      "kind": "concept",
      "prompt": "What is `before` after calling `add_one(mut beds)` twice?",
      "options": [
        {
          "id": "a",
          "label": "6"
        },
        {
          "id": "b",
          "label": "3"
        },
        {
          "id": "c",
          "label": "7"
        }
      ],
      "correctId": "b",
      "explanation": "Copying a `u64` captures the value at that instant. Later changes to `beds` never alter `before`."
    },
    {
      "id": "bindings-mutability-1",
      "kind": "concept",
      "prompt": "Which line introduces a new local name?",
      "options": [
        {
          "id": "a",
          "label": "`beds += 1`"
        },
        {
          "id": "b",
          "label": "`add_one(mut beds)`"
        },
        {
          "id": "c",
          "label": "`let beds: u64 = 3`"
        }
      ],
      "correctId": "c",
      "explanation": "Only `let` creates a new binding. The other lines require `beds` to exist already."
    },
    {
      "id": "bindings-mutability-q3",
      "kind": "concept",
      "prompt": "Why does Blood reject `let mut x: u64 = 1`?",
      "options": [
        {
          "id": "a",
          "label": "Numbers cannot be mutated in Blood."
        },
        {
          "id": "b",
          "label": "Local `let` bindings are already mutable; `mut` is only written on mutable parameters and their call sites."
        },
        {
          "id": "c",
          "label": "`u64` requires `@derive(Copy)` before mutation."
        }
      ],
      "correctId": "b",
      "explanation": "Blood has no `let mut` syntax. Write `let x: u64 = 1` locally, and use `mut` when passing a variable for in-place mutation to a function."
    }
  ]
}
```

```challenge
{
  "id": "edit-bindings-mutability",
  "filename": "bindings_mutability.blood",
  "prompt": "Give add_one permission to update beds.",
  "starterCode": "add_one(beds)",
  "solutionCode": "add_one(mut beds)",
  "note": "Put mut immediately before the argument.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Put mut immediately before the argument."
    }
  ]
}
```
