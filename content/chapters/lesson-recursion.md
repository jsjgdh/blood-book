---
title: Recursion and call frames
subtitle: Solve a problem by calling a function on a smaller input, trace the call stack, and know when to switch to a stateful loop.
readTime: 10 MIN READ
---

## The mental model

A **recursive function** calls itself on a smaller version of the same problem. Every sound recursive function has two parts:

1. **Base case**: the smallest input(s) whose answer is known immediately without making another recursive call.
2. **Recursive case**: breaks the input into a strictly smaller input, calls itself, and combines the result.

Each active call gets its own **call frame** on the call stack, holding its own parameter value and whatever work is still waiting for the inner call to return.

## Work through the example

Factorial ($n!$) is defined as $0! = 1$, $1! = 1$, and $n! = n \times (n - 1)!$ for $n > 1$. We keep inputs small because `21!` already exceeds `u64.MAX` and traps with `integer_overflow`.

```blood snippet="lesson_recursion.blood"
```

Watch the call stack **grow** on the way down and **unwind** on the way back up for `factorial(3)`:

| Phase | Active call | `n <= 1`? | Pending work on stack | Return value |
| --- | --- | --- | --- | --- |
| Call 1 | `factorial(3)` | false | `3 * <waiting for factorial(2)>` | — |
| Call 2 | `factorial(2)` | false | `2 * <waiting for factorial(1)>` | — |
| Call 3 | `factorial(1)` | **true** | *(base case)* | `1` |
| Unwind 2 | `factorial(2)` resumes | — | `2 * 1` | `2` |
| Unwind 1 | `factorial(3)` resumes | — | `3 * 2` | `6` |

Notice why `n <= 1` is safer than `n == 1`: when the test calls `factorial(0)`, `0 <= 1` hits the base case immediately and returns `1`.

### What goes wrong when the base case misses `0`?

Look at what happens if you accidentally write `if n == 1 { 1 }` instead of `if n <= 1 { 1 }`:

```blood title="src/bad_base_case.blood"
namespace lesson_recursion

// Compiles, but traps at runtime on factorial(0)!
fn broken_factorial(n: u64) -> u64 {
    if n == 1 { 1 } else { n * broken_factorial(n - 1) }
}
```

For `broken_factorial(3)`, the recursion hits `1` and looks fine. For `broken_factorial(0)`, `0 == 1` is false, so it tries to evaluate `0u64 - 1u64` and immediately traps with `integer_overflow`! (In a language with signed integers, it would recurse into `-1, -2, -3, ...` until it overflowed the call stack.)

### This code does not compile!

Remember that both branches of an `if` expression must return the same type, and recursive functions always need an explicit return type so the compiler knows the type of the recursive call:

```blood title="bad.blood" status="compile-error"
namespace lesson_recursion

fn factorial(n: u64) {
    if n <= 1 { 1 } else { n * factorial(n - 1) }
}
```

Omitting `-> u64` causes Blood to treat `factorial`'s return type as `()`, so `n * factorial(n - 1)` fails to compile immediately.

## Recursion vs. stateful `loop` in Blood

Recursion is wonderful for naturally tree-shaped data (expressions, file trees, nested JSON) where the depth is bounded. For flat numeric loops like factorial, however, Blood has an important rule to keep in mind:

```deep-dive label="CONCEPT DEEP DIVE" title="Blood does not guarantee tail-call optimization"
Every recursive call pushes a new frame onto the call stack. Because Blood does **not** guarantee tail-call optimization, a deep recursive chain (thousands of frames) can exhaust the stack. Whenever a recursion is really a flat step-by-step state transition, rewrite it with a stateful `loop (...) { ... continue(...) }` so it runs in constant stack space.
```

Compare the recursive `factorial` with its constant-stack stateful-loop equivalent:

```blood title="src/factorial_loop.blood"
namespace lesson_recursion

pub fn factorial_iter(n: u64) -> u64 {
    loop (k: u64 = n, acc: u64 = 1) {
        if k <= 1 { break acc }
        continue(k - 1, acc * k)
    }
}

test "loop and recursion agree" {
    assert factorial_iter(0) == 1
    assert factorial_iter(3) == 6
    assert factorial_iter(5) == 120
}
```

Both produce the exact same answers, but `factorial_iter` never grows the call stack beyond a single frame.

## Practice independently

Unroll `factorial(4)` on paper until you reach the base case `factorial(1) == 1`, then multiply back out (`4 * (3 * (2 * 1)) = 24`). Add `assert factorial(4) == 24` and `assert factorial(5) == 120` to your test block, and verify that `factorial(0)` returns `1`.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "recursion-concept",
      "kind": "concept",
      "prompt": "What is the purpose of the base case in a recursive function?",
      "options": [
        {
          "id": "a",
          "label": "It stops recursion by returning directly without making another recursive call."
        },
        {
          "id": "b",
          "label": "It makes every recursive function constant-time."
        },
        {
          "id": "c",
          "label": "It prevents the compiler from checking types."
        }
      ],
      "correctId": "a",
      "explanation": "Without a reachable base case, every call would trigger another call until the program traps on underflow or stack overflow."
    },
    {
      "id": "recursion-q2",
      "kind": "trace",
      "prompt": "If `factorial` uses `if n == 1 { 1 }` instead of `if n <= 1 { 1 }`, what happens when you call `factorial(0)`?",
      "options": [
        {
          "id": "a",
          "label": "It returns `0`."
        },
        {
          "id": "b",
          "label": "It traps with `integer_overflow` when evaluating `0u64 - 1u64`."
        },
        {
          "id": "c",
          "label": "It returns `1`."
        }
      ],
      "correctId": "b",
      "explanation": "`0 == 1` is false, so execution enters the `else` branch and attempts `0 - 1` on an unsigned `u64`, triggering Blood's checked-arithmetic trap."
    },
    {
      "id": "recursion-q3",
      "kind": "concept",
      "prompt": "When should you replace a flat numeric recursion with a stateful `loop (...) { ... continue(...) }` in Blood?",
      "options": [
        {
          "id": "a",
          "label": "Whenever the recursion could run deeply, because Blood does not guarantee tail-call optimization."
        },
        {
          "id": "b",
          "label": "Never—Blood always converts recursion into a loop automatically."
        },
        {
          "id": "c",
          "label": "Only when the function returns a `str`."
        }
      ],
      "correctId": "a",
      "explanation": "Blood does not guarantee tail calls, so deep linear recursions should use `loop (...)` + `continue(...)` to guarantee constant stack space."
    }
  ]
}
```

```challenge
{
  "id": "recursion-edit",
  "filename": "lesson_recursion.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_recursion\n\nfn factorial(n: u64) -> u64 {\n    if n == 1 { 1 } else { n * factorial(n - 1) }\n}\n\ntest \"factorial\" { assert factorial(3) == 6\n    assert factorial(0) == 1\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "For factorial(3), the pending multiplications are 3 times factorial(2), then 2 times factorial(1). Use small values; integer size and call depth both limit this technique.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_recursion.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_recursion.blood"
}
```
