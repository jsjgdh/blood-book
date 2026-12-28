---
title: Parameters and arguments
subtitle: Distinguish a function's parameter list from the arguments passed at each call site, and understand Blood's borrow-by-default rules.
readTime: 9 MIN READ
---

## The mental model

Two words get used loosely in conversation, but keeping them distinct makes compiler diagnostics much easier to read:

- A **parameter** is a named input slot in a function's *definition* (`price: u64, count: u64`).
- An **argument** is the actual value supplied at a particular *call site* (`7` and `3` in `cost(7, 3)`).

Together with the return type, the parameter list forms the function's **contract**. Callers do not need to read the function body to know what types to supply or what type comes back, and the compiler checks every call against that contract before the program ever runs.

## Work through the example

Here `cost` takes a unit price and a quantity, and returns their product. Because it takes plain values instead of reading from a terminal, you can verify it in a one-line `test` block.

```blood snippet="lesson_parameters.blood"
```

When `cost(7, 3)` runs, Blood binds the arguments positionally:

| Position | Parameter name | Parameter type | Argument supplied |
| --- | --- | --- | --- |
| 1st | `price` | `u64` | `7` |
| 2nd | `count` | `u64` | `3` |

Inside the body, `price * count` evaluates `7 * 3 = 21` and returns it to the test.

## Parameter passing modes in Blood

Every parameter in Blood has an explicit passing mode. By default, a parameter is a **read-only borrow**—the function can inspect it, but cannot mutate the caller's variable or steal ownership of it.

| Mode | Definition | Call site | Effect |
| --- | --- | --- | --- |
| Read borrow (default) | `fn f(x: u64)` | `f(val)` | Reads `val`; caller keeps ownership unchanged |
| Mutable borrow | `fn f(mut x: u64)` | `f(mut val)` | Edits caller's `val` in place (`mut` repeated at call site) |
| Move (take ownership) | `fn f(move v: Vec<u64>)` | `f(move buf)` | Transfers ownership into `f` (`move` repeated at call site) |

Repeating `mut` and `move` at the call site is deliberate: you can glance at a caller and immediately tell which calls can modify or consume your local variables without jumping to the function definition.

### This code does not compile!

If a function tries to assign to a default read-borrow parameter, or if a caller passes the wrong type (such as a `str` where `u64` is expected), the compiler refuses the program:

```blood title="bad.blood" status="compile-error"
namespace lesson_parameters

fn add_tax(price: u64) -> u64 {
    price = price + 1
    price
}

test "bad call" {
    assert add_tax("7") == 8
}
```

Two errors fire here:
1. Inside `add_tax`, `price` is a read-only parameter—you cannot reassign it unless you either bind a new local (`let taxed = price + 1`) or explicitly take `mut price: u64`.
2. In the test, `"7"` has type `str`, not `u64`, so the call violates `add_tax`'s parameter contract.

## Watch out for same-type parameter swaps

Compare `cost(7, 3)` with `cost(3, 7)`. Both return `21` because multiplication is commutative ($a \times b = b \times a$). That hides a subtle risk: if a caller accidentally passes `(count, price)` instead of `(price, count)`, the types match (`u64`, `u64`) and the test still passes!

The moment you add a flat fee or a per-item rule, the symmetry breaks:

```blood title="src/order_total.blood"
namespace lesson_parameters

fn order_total(price: u64, count: u64, flat_shipping: u64) -> u64 {
    price * count + flat_shipping
}

test "swapping arguments changes the result" {
    assert order_total(7, 3, 5) == 26
    assert order_total(5, 3, 7) == 22
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Designing tests that catch swapped arguments"
Whenever a function accepts two or more parameters of the same type (like `price: u64` and `count: u64`, or `width: u64` and `height: u64`), pick **distinct, asymmetric test inputs** so that swapping arguments produces a different answer. Later, when you learn structs in Chapter 4, you can wrap related options in a struct and pass named fields (`order_total(price: 7, ...)` via struct labels) so swaps become impossible at compile time.
```

## Practice independently

Extend `cost(price: u64, count: u64)` with a handling fee of `2` per item *plus* a flat packaging fee of `5` per order, or write a new function `invoice(price: u64, count: u64) -> u64`. Then design a test with inputs like `(10, 2)` and verify that `invoice(10, 2) != invoice(2, 10)` so a swapped call can never slip past your test suite.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "parameters-concept",
      "kind": "concept",
      "prompt": "In `cost(7, 3)` for `fn cost(price: u64, count: u64) -> u64`, what is the argument for `count`?",
      "options": [
        {
          "id": "a",
          "label": "The name `price`."
        },
        {
          "id": "b",
          "label": "`3`"
        },
        {
          "id": "c",
          "label": "`7`"
        }
      ],
      "correctId": "b",
      "explanation": "`count` is the second parameter in `cost`'s definition, so it receives the second argument supplied at the call site: `3`."
    },
    {
      "id": "parameters-q2",
      "kind": "concept",
      "prompt": "If a function is declared `fn reset(mut score: u64)`, how must a caller invoke it on a local variable `s`?",
      "options": [
        {
          "id": "a",
          "label": "`reset(s)`"
        },
        {
          "id": "b",
          "label": "`reset(mut s)`"
        },
        {
          "id": "c",
          "label": "`reset(move s)`"
        }
      ],
      "correctId": "b",
      "explanation": "Blood requires callers to repeat `mut` (or `move`) at the call site so mutations and ownership transfers are always visible where the call happens."
    },
    {
      "id": "parameters-q3",
      "kind": "concept",
      "prompt": "Why did `assert cost(7, 3) == 21` not catch a caller accidentally swapping `price` and `count`?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood automatically reorders arguments."
        },
        {
          "id": "b",
          "label": "Because both parameters have type `u64` and `7 * 3 == 3 * 7`."
        },
        {
          "id": "c",
          "label": "Because `assert` ignores argument order."
        }
      ],
      "correctId": "b",
      "explanation": "Both parameters share the type `u64`, and multiplication is commutative, so swapping them compiles and produces the same number."
    }
  ]
}
```

```challenge
{
  "id": "parameters-edit",
  "filename": "lesson_parameters.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_parameters\n\nfn cost(price: u64, count: u64) -> u64 { price + count }\n\ntest \"cost\" { assert cost(7, 3) == 21 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The first argument is a unit price and the second is a quantity. The function can be tested without reading from a terminal or asking for money.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_parameters.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_parameters.blood"
}
```
