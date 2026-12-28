---
title: Callbacks and closures
subtitle: Pass behavior as an argument using trailing-brace closures, capture outer locals with zero allocation, and know when `fn` is required.
readTime: 9 MIN READ
---

## The mental model

Functions usually take data (`u64`, `str`, `Vec<u64>`). A **callback** is a function supplied as an argument so the caller can customize *what* a helper does without rewriting the helper itself.

An inline anonymous callback is called a **closure**: `{ n => n + offset }`. A closure can read (and even mutate) variables from its surrounding scope—a feature called **capturing**.

Blood keeps the performance model of closures completely transparent by separating two types:

- **Second-class callback (`u64 -> u64`)**: Can capture surrounding locals directly on the stack with **zero heap allocation**, because the compiler guarantees it is only called during the enclosing call and never stored or returned.
- **Stored function pointer (`fn(u64) -> u64`)**: Can be stored in structs, `Vec`s, or returned from functions, but **cannot capture** any outer local variables.

## Work through the example

Here `transform` takes a number `n` and a callback `f: u64 -> u64`, then returns `f(n)`. In the test, we pass the closure outside the parentheses using Blood's trailing-brace syntax: `transform(4) { n => n + offset }`.

```blood snippet="lesson_callbacks.blood"
```

Trace what happens during `transform(4) { n => n + offset }`:

| Step | What runs | Values in scope | Result |
| --- | --- | --- | --- |
| 1 | `let offset: u64 = 3` | `offset = 3` | binds `offset` in the test frame |
| 2 | `transform(4) { n => n + offset }` | `n = 4`, `f` borrows `offset = 3` | enters `transform` |
| 3 | `f(n)` invokes the closure with `n = 4` | `n = 4`, captured `offset = 3` | `4 + 3 = 7` |
| 4 | `transform` returns `7` | `f` is no longer live | `assert 7 == 7` passes |

Notice how the closure did not need `offset` passed as a separate parameter to `transform`: `transform` stays completely generic about *how* the caller computes the new `u64`.

### Reusing `transform` with different behaviors

Because `transform` accepts any `u64 -> u64` callback, you can pass completely different operations—some capturing locals, some not—without changing `transform`:

```blood title="src/multi_callbacks.blood"
namespace lesson_callbacks

fn transform(n: u64, f: u64 -> u64) -> u64 { f(n) }

test "different callbacks share one helper" {
    let factor: u64 = 5
    assert transform(4) { n => n * 2 } == 8
    assert transform(4) { n => n * factor } == 20
    assert transform(4) { n => n + factor + 1 } == 10
}
```

## This code does not compile!

Because `u64 -> u64` is a second-class callback and `fn(u64) -> u64` is a plain non-capturing function pointer, Blood refuses to let a capturing closure escape into a stored `fn` value:

```blood title="bad.blood" status="compile-error"
namespace lesson_callbacks

fn make_adder(offset: u64) -> fn(u64) -> u64 {
    { n => n + offset }
}
```

This fails at compile time. Blood reports an unsupported closure: a closure can be stored or returned only as `fn(T) -> R`, and only if it captures nothing. `offset` lives on `make_adder`'s stack frame, which disappears the moment `make_adder` returns. Rather than silently allocating a heap box behind your back, Blood rejects the escape. When you need to store behavior plus state, store the state in a `struct` (which you will build in Chapter 4).

```deep-dive label="CONCEPT DEEP DIVE" title="Why second-class callbacks matter for performance"
In garbage-collected languages, passing a capturing closure into a helper like `xs.filter { x => x > limit }` often allocates a small environment object on the heap. In Blood, second-class callbacks (`T -> U`) borrow the caller's stack frame directly and are guaranteed never to outlive the call—giving you expressive higher-order code with zero hidden allocations.
```

## Practice independently

In `lesson_callbacks.blood`, add a second assertion inside `test "capture"` that calls `transform(4)` with a callback that doubles `n` (`{ n => n * 2 }`), and a third that multiplies by `offset` (`{ n => n * offset }`). Notice that `transform` itself never changes—only the trailing closure at each call site changes.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "callbacks-concept",
      "kind": "concept",
      "prompt": "In `transform(4) { n => n + offset }`, where does `offset` come from?",
      "options": [
        {
          "id": "a",
          "label": "It is an implicit global defined by the compiler."
        },
        {
          "id": "b",
          "label": "It is captured from the enclosing `test` block."
        },
        {
          "id": "c",
          "label": "It is a second parameter passed by `transform`."
        }
      ],
      "correctId": "b",
      "explanation": "The closure `{ n => n + offset }` captures `offset` directly from the enclosing scope while `transform` is running."
    },
    {
      "id": "callbacks-q2",
      "kind": "compile",
      "prompt": "Why can't you store `{ n => n + offset }` in a variable of type `fn(u64) -> u64`?",
      "options": [
        {
          "id": "a",
          "label": "Because `fn(u64) -> u64` is a plain function pointer and cannot capture outer local variables."
        },
        {
          "id": "b",
          "label": "Because closures cannot use `+`."
        },
        {
          "id": "c",
          "label": "Because `offset` must be a `str`."
        }
      ],
      "correctId": "a",
      "explanation": "Stored `fn(A) -> B` values are 8-byte code pointers with no captured environment. Only second-class callbacks (`A -> B`) passed directly into calls may capture locals."
    },
    {
      "id": "callbacks-q3",
      "kind": "trace",
      "prompt": "If `let offset: u64 = 3`, what does `transform(transform(2) { n => n + offset }) { n => n * 2 }` return?",
      "options": [
        {
          "id": "a",
          "label": "7"
        },
        {
          "id": "b",
          "label": "10"
        },
        {
          "id": "c",
          "label": "12"
        }
      ],
      "correctId": "b",
      "explanation": "The inner call computes `2 + 3 = 5`, and the outer call doubles it to `5 * 2 = 10`."
    }
  ]
}
```

```challenge
{
  "id": "callbacks-edit",
  "filename": "lesson_callbacks.blood",
  "prompt": "Repair line 7 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_callbacks\n\nfn transform(n: u64, f: u64 -> u64) -> u64 { f(n) }\n\ntest \"capture\" {\n    let offset: u64 = 3\n    assert transform(4) { n => n * offset } == 7\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A helper calls the operation supplied by the caller. The closure captures an offset to calculate the result. The example only uses the callback while the call is active.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_callbacks.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 7 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_callbacks.blood"
}
```
