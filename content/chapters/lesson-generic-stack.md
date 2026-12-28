---
title: Project: a generic stack
subtitle: Build one small container that stores any type, keeps its bounds local, and reports an empty pop as a typed failure.
readTime: 14 MIN READ
---

## Why a stack for the search tool

The search tool you are building walks a folder tree. It keeps a list of folders it has not opened yet: push a folder, pop the next one. A stack is that list, and its logic does not depend on what it stores. Folders today, matches tomorrow, numbers in a test.

This project builds `Stack<T>` and shows three rules that every generic container follows:

1. The struct stores `T` with no bound.
2. Only the method that needs a capability carries the bound.
3. A failure from the inner container stays a typed failure.

## Try the example

```blood snippet="lesson_generic_stack.blood"
```

### The struct has no bound

```blood title="src/lesson_generic_stack.blood"
pub struct Stack<T> {
    items: Vec<T>,
}
```

`Stack<T>` stores a `Vec<T>` and nothing else. There is no `<T: std.Clone>` and no `<T: Summary>`, so `Stack<str>` and `Stack<u64>` both exist. Each one is a separate type, made when the compiler needs it.

### One method adds its own bound

```blood title="src/lesson_generic_stack.blood"
pub fn Stack.peek<T: std.Clone>(s: Stack<T>) -> Option<T> {
    let last = s.items.len()
    if last == 0 { .None } else { s.items.get_cloned(last - 1) }
}
```

`get_cloned` copies the value out of the vector, so `peek` needs `T: std.Clone`. Without the bound the compiler refuses the method with `trait_impl: no impl of std.Clone for T`. The bound sits on `peek` alone: `push`, `pop`, and `len` still accept any `T`.

### A failure travels as a failure

```blood title="src/lesson_generic_stack.blood"
pub fn Stack.pop<T>(mut s: Stack<T>) -> T fails { std.NotFound } {
    s.items.pop()?
}
```

`Vec.pop` fails with `std.NotFound` when the vector is empty. `Stack.pop` declares the same failure and passes it on with `?`. A caller decides what to do: `?? 0` for a fallback in a test, or `?` to hand it up to the search loop.

### Companion methods for a generic type

`pub fn Stack.new<T>() -> Stack<T>` prefixes the type name, so the constructor is written `Stack.new()`. The type argument comes from the annotation:

```blood title="src/lesson_generic_stack.blood"
let s: Stack<u64> = Stack.new()
```

With no annotation, `Stack.new()` has nothing to fill `T` from. That is the same rule as `Vec.new()`.

## When the item is only borrowed

`push` takes ownership of the item. A parameter borrows by default, so the mistake below is easy to make:

```blood title="bad_push.blood" status="compile-error"
namespace lesson_generic_stack

pub struct Stack<T> {
    items: Vec<T>,
}

pub fn Stack.push<T>(mut s: Stack<T>, item: T) {
    s.items.push(item)
}
```

Blood reports `convention_mismatch`: the vector's `push` takes its argument by `move`, but `item` is only a read borrow here. The fix needs two words: `move item: T` on the parameter, and `move item` at the call. The hint names both choices: write `move` to transfer ownership, or `.clone()` to keep the value usable.

```deep-dive label="COMPILER DIAGNOSTIC" title="convention_mismatch"
Blood writes ownership at every call site. A function that hands a value to a container must say `move`, because the container now owns it. A read borrow is the default, and it is not enough.
```

## Practice independently

1. Add `pub fn Stack.is_empty<T>(s: Stack<T>) -> bool` and one test for it.
2. Write a test that pops from an empty stack. Read the failure name in the output and explain how `?? 0` hides it.
3. Add `Stack.push_all<T>(mut s: Stack<T>, move items: Vec<T>)`. Loop over `items` and push each one. Watch for `move`.
4. Try to remove the `std.Clone` bound from `peek`. Run `blood check` and write down the error code.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "generic-stack-bound",
      "kind": "concept",
      "prompt": "Why does `peek` need `<T: std.Clone>` while `push` does not?",
      "options": [
        {
          "id": "a",
          "label": "`peek` calls `get_cloned`, which copies the value out; `push` only stores it."
        },
        {
          "id": "b",
          "label": "Because every method of a generic type needs the same bound."
        },
        {
          "id": "c",
          "label": "Because `Option` requires `Clone`."
        }
      ],
      "correctId": "a",
      "explanation": "A bound lives where a call needs it. `push` only moves the item into the vector."
    },
    {
      "id": "generic-stack-pop",
      "kind": "trace",
      "prompt": "`s.pop()` is called on an empty `Stack<u64>`. What happens in `let n = s.pop() ?? 0`?",
      "options": [
        {
          "id": "a",
          "label": "`pop` fails with `std.NotFound` and `?? 0` turns that failure into `0`."
        },
        {
          "id": "b",
          "label": "`pop` returns `0` and no failure occurs."
        },
        {
          "id": "c",
          "label": "The program traps with `integer_overflow`."
        }
      ],
      "correctId": "a",
      "explanation": "`pop` declares `fails { std.NotFound }`. `??` is a fallback at the call site, so the failure never leaves the expression."
    },
    {
      "id": "generic-stack-push",
      "kind": "compile",
      "prompt": "Inside `Stack.push`, the body is `s.items.push(item)` with no `move`. What does the compiler say?",
      "options": [
        {
          "id": "a",
          "label": "`convention_mismatch`: the vector takes the argument by `move`, but `item` is a read borrow."
        },
        {
          "id": "b",
          "label": "Nothing; the compiler inserts a move for you."
        },
        {
          "id": "c",
          "label": "`unbound_name`, because `item` is not declared."
        }
      ],
      "correctId": "a",
      "explanation": "Ownership is written at the call site. Without `move`, the vector would hold a borrow that ends when `push` returns."
    }
  ]
}
```

```challenge
{
  "id": "generic-stack-edit",
  "filename": "lesson_generic_stack.blood",
  "prompt": "`Stack.push` borrows its item, so the vector cannot keep it. Add `move` to the parameter and to the call.",
  "starterCode": "pub fn Stack.push<T>(mut s: Stack<T>, item: T) {\n    s.items.push(item)\n}",
  "solutionCode": "pub fn Stack.push<T>(mut s: Stack<T>, move item: T) {\n    s.items.push(move item)\n}",
  "note": "Two words change: one on the parameter, one at the call.",
  "hints": [
    "Start with the parameter list: `item: T` borrows, so it cannot be stored.",
    "Then give the value to the vector with `move item`."
  ],
  "passMessage": "The vector now takes ownership at the call site. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "s\\.items\\.push\\(\\s*move\\s+item\\s*\\)",
      "message": "Write `s.items.push(move item)`."
    },
    {
      "kind": "must_match",
      "pattern": "move\\s+item\\s*:\\s*T",
      "message": "Change the parameter to `move item: T`."
    },
    {
      "kind": "must_not_match",
      "pattern": "push\\(\\s*item\\s*\\)",
      "message": "The call still passes `item` without `move`."
    }
  ]
}
```
