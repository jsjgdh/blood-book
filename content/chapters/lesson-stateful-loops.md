---
title: Stateful loops
subtitle: Declare loop-carried state in the header, advance it atomically with `continue(...)`, and return a value with `break`.
readTime: 10 MIN READ
---

## The mental model

In an ordinary `while` loop, loop state is scattered across several `let` bindings declared above the loop and mutated at different lines inside the body. It is easy to update one variable and forget another, or to accidentally read a half-updated state when two variables depend on each other (like Fibonacci numbers `a` and `b`).

Blood gives you a cleaner primitive: the **stateful `loop`**.

```blood title="Stateful loop shape"
loop (state1: T1 = init1, state2: T2 = init2) {
    if done { break result }
    continue(next_state1, next_state2)
}
```

Three rules make stateful loops remarkably hard to get wrong:

1. **All loop-carried state lives in the header** with explicit types and initial values.
2. **Every path through the body must end in either `continue(...)` or `break value`** (or `return`). You can never silently fall off the bottom of a branch with a stale variable.
3. **`continue(...)` computes all next values before replacing the state**, and **`break value` makes the entire `loop` an expression** that evaluates to `value`.

## Work through the example

To compute $2^n$, we count `left` down from `n` to `0` while doubling `value` from `1` at every step. Inputs are kept small because $2^{64}$ overflows `u64`.

```blood snippet="lesson_stateful_loops.blood"
```

Trace `power_two(3)` as a sequence of `(left, value)` pairs:

| Step | `left` | `value` | `left == 0`? | Transition |
| --- | --- | --- | --- | --- |
| 0 (entry) | `3` | `1` | false | `continue(3 - 1, 1 * 2)` |
| 1 | `2` | `2` | false | `continue(2 - 1, 2 * 2)` |
| 2 | `1` | `4` | false | `continue(1 - 1, 4 * 2)` |
| 3 | `0` | `8` | **true** | `break 8` |

The loop expression evaluates directly to `8`, which is the final expression of `power_two`—no outer `let result` variable needed.

### Simultaneous state updates without a temporary variable

Stateful loops shine when two variables depend on each other's *previous* values. Consider computing the $n$-th Fibonacci number:

```blood title="src/fib.blood"
namespace lesson_stateful_loops

pub fn fib(n: u64) -> u64 {
    loop (i: u64 = 0, a: u64 = 0, b: u64 = 1) {
        if i == n { break a }
        continue(i + 1, b, a + b)
    }
}

test "fibonacci with simultaneous update" {
    assert fib(0) == 0
    assert fib(1) == 1
    assert fib(6) == 8
}
```

Because `continue(i + 1, b, a + b)` evaluates `b` and `a + b` using the *current* iteration's `a` and `b` before binding them to the next iteration, you do not need a `let next = a + b` temporary variable.

## This code does not compile!

The compiler enforces the stateful-loop contract strictly. Here are the two most common compile-time refusals and how to read them.

### 1. Wrong number of arguments in `continue(...)`

```blood title="bad_arity.blood" status="compile-error"
namespace lesson_stateful_loops

fn bad_power_two(n: u64) -> u64 {
    loop (left: u64 = n, value: u64 = 1) {
        if left == 0 { break value }
        continue(left - 1)
    }
}
```

The header declares **two** state variables (`left` and `value`), so `continue(left - 1)` fails immediately with `loop_arity_mismatch`: you must supply the next value for *every* state variable in the header.

### 2. A `loop` with no `break` or `return`

```blood title="bad_infinite.blood" status="compile-error"
namespace lesson_stateful_loops

fn never_stops(n: u64) -> u64 {
    loop (left: u64 = n) {
        continue(left + 1)
    }
}
```

A `loop` expression produces a value via `break value`. If there is no `break` (and no `return`), Blood refuses it with `infinite_loop_without_type`. If you genuinely want an event loop that runs forever, write `while true { ... }` instead.

```deep-dive label="CONCEPT DEEP DIVE" title="Stateful loops are Blood's guaranteed constant-stack recursion"
Blood does **not** guarantee tail-call optimization on recursive functions—a deep recursive chain can eventually overflow the call stack. A stateful `loop (...) { ... continue(...) }` expresses the exact same tail-recursive state machine, compiles to a flat jump in a single stack frame, and uses constant stack space no matter how many millions of iterations it runs.
```

## Practice independently

Trace the `(left, value)` pairs for `power_two(4)` by hand: `(4, 1)`, `(3, 2)`, `(2, 4)`, `(1, 8)`, `(0, 16)`.

Now ask yourself two questions before touching the code:

1. What happens for `power_two(0)`? On entry `left` is already `0`, so `if left == 0 { break value }` fires immediately and returns `1`.
2. What happens if you accidentally write `continue(left - 0, value * 2)` (updating `value` without decreasing `left`)? For any positive `n`, `left` stays stuck at `n`, `value` doubles on every iteration, and within 64 iterations `value * 2` traps with `integer_overflow` instead of ever reaching `left == 0`!

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "stateful-loops-concept",
      "kind": "concept",
      "prompt": "In `power_two`, what would happen if `left` never decreased?",
      "options": [
        {
          "id": "a",
          "label": "The compiler would automatically decrease it."
        },
        {
          "id": "b",
          "label": "The loop would never reach its stopping condition for positive inputs."
        },
        {
          "id": "c",
          "label": "The loop would stop after one iteration."
        }
      ],
      "correctId": "b",
      "explanation": "The loop only stops when `left == 0`. If `left` stays positive, the loop never reaches `break value` (and `value * 2` soon overflows `u64`)."
    },
    {
      "id": "stateful-loops-q2",
      "kind": "compile",
      "prompt": "Why does `continue(left - 1)` fail to compile inside `loop (left: u64 = n, value: u64 = 1)`?",
      "options": [
        {
          "id": "a",
          "label": "Because `continue` cannot take arguments in Blood."
        },
        {
          "id": "b",
          "label": "Because `continue(...)` must pass a new value for every state variable declared in the loop header (`loop_arity_mismatch`)."
        },
        {
          "id": "c",
          "label": "Because `left - 1` must be stored in a `let` binding first."
        }
      ],
      "correctId": "b",
      "explanation": "Stateful loops require `continue(...)` to match the exact arity of the loop header so no state variable can be silently forgotten."
    },
    {
      "id": "stateful-loops-q3",
      "kind": "trace",
      "prompt": "What does `fib(4)` return in `loop (i: u64 = 0, a: u64 = 0, b: u64 = 1) { if i == n { break a }; continue(i + 1, b, a + b) }`?",
      "options": [
        {
          "id": "a",
          "label": "2"
        },
        {
          "id": "b",
          "label": "3"
        },
        {
          "id": "c",
          "label": "5"
        }
      ],
      "correctId": "b",
      "explanation": "The states `(i, a, b)` are `(0, 0, 1) -> (1, 1, 1) -> (2, 1, 2) -> (3, 2, 3) -> (4, 3, 5)`. At `i == 4`, `break a` returns `3`."
    }
  ]
}
```

```challenge
{
  "id": "stateful-loops-edit",
  "filename": "lesson_stateful_loops.blood",
  "prompt": "Repair line 6 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_stateful_loops\n\nfn power_two(n: u64) -> u64 {\n    loop (left: u64 = n, value: u64 = 1) {\n        if left == 0 { break value }\n        continue(left - 0, value * 2)\n    }\n}\n\ntest \"powers\" { assert power_two(3) == 8 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Count down to zero while doubling a value at each step. For input 3 the states are (3,1), (2,2), (1,4), (0,8). Inputs are deliberately small to avoid overflow.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_stateful_loops.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 6 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_stateful_loops.blood"
}
```
