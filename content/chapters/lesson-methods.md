---
title: Methods and receivers
subtitle: A method is a function associated with a type.
readTime: 10 MIN READ
---

## The mental model

A method is a function associated with a type. In Blood, you define a method with a type-qualified name (`fn Rect.area(r: Rect) -> u64`) whose first parameter has type `Rect`. That first parameter is the **receiver**—the value the method operates on.

Free functions like `area(r)` work fine when a file has one or two operations. As a type grows—`area`, `perimeter`, `can_hold`, `scale`, `square`—attaching those operations directly to `Rect` gives readers and autocomplete one obvious place to look, and lets call sites read left-to-right in the order data flows: `r.area()`.

## Work through the example

A rectangle's area belongs naturally with its dimensions. The expression `r.area()` calls the method using `r` as the receiver.

```blood snippet="lesson_methods.blood"
```

Blood treats `r.area()` as direct shorthand for calling the type-qualified function with `r` in the first slot:

| Call syntax | Bound receiver `r` | Expression evaluated | Result |
| --- | --- | --- | --- |
| `r.area()` | `Rect { w: 4, h: 5 }` (read borrow) | `r.w * r.h` -> `4 * 5` | `20` |
| `Rect.area(r)` | `Rect { w: 4, h: 5 }` (read borrow) | `r.w * r.h` -> `4 * 5` | `20` |

Notice that Blood does not use a special `self` keyword or a separate `impl Rect { ... }` block for inherent methods. You choose a clear parameter name (`r`, `rect`, `line`, `s`) and write the exact type (`Rect`, `mut Rect`, or `move Rect`) right in the signature.

## Read, `mut`, and `move` receivers

Every parameter in Blood has an explicit passing mode, and receivers follow the exact same rules:

| Receiver signature | What the method can do | Call site with dot syntax |
| --- | --- | --- |
| `fn Rect.area(r: Rect) -> u64` | Read fields only; caller keeps `r` unchanged | `r.area()` |
| `fn Rect.scale(mut r: Rect, factor: u64)` | Modify fields of `r` in place | `r.scale(2)` (`mut` is automatic on dot receivers) |
| `fn Rect.into_area(move r: Rect) -> u64` | Consume `r`; caller cannot use `r` afterward (unless `Copy`) | `r.into_area()` |

Here is a rectangle with a read method, a multi-parameter method, and a `mut` method working together:

```blood title="src/rect_methods.blood"
namespace rect_methods

struct Rect {
    w: u64,
    h: u64,
}

fn Rect.area(r: Rect) -> u64 {
    r.w * r.h
}

fn Rect.can_hold(r: Rect, other: Rect) -> bool {
    r.w >= other.w && r.h >= other.h
}

fn Rect.scale(mut r: Rect, factor: u64) {
    r.w = r.w * factor
    r.h = r.h * factor
}

test "read and mut receivers" {
    let small = Rect { w: 3, h: 4 }
    let box = Rect { w: 4, h: 5 }
    assert box.can_hold(small)
    assert !small.can_hold(box)

    box.scale(2)
    assert box.w == 8 && box.h == 10
    assert box.area() == 80
}
```

### Trying to mutate through a read receiver

If you forget `mut` on the receiver parameter, Blood refuses any write to `r`'s fields at compile time:

```blood title="bad.blood" status="compile-error"
namespace bad_mut_receiver

struct Rect {
    w: u64,
    h: u64,
}

fn Rect.grow_width(r: Rect, extra: u64) {
    // Error: `r` is a read-only borrow; add `mut` to mutate it in place.
    r.w = r.w + extra
}
```

Adding `mut` to the parameter (`fn Rect.grow_width(mut r: Rect, extra: u64)`) fixes the signature. Remember that in Blood, `let` bindings are already mutable by default (there is no `let mut`), so `let box = Rect { w: 4, h: 5 }` can immediately call `box.grow_width(3)`.

## Associated constructors

Not every function attached to a type needs an existing instance as its first parameter. A function named `T.new`, `T.square`, or `T.from_*` whose first parameter is *not* `T` is an **associated function**—most commonly a constructor:

```blood title="src/rect_constructors.blood"
namespace rect_constructors

struct Rect {
    w: u64,
    h: u64,
}

fn Rect.square(side: u64) -> Rect {
    Rect { w: side, h: side }
}

fn Rect.area(r: Rect) -> u64 {
    r.w * r.h
}

test "associated constructor" {
    let sq = Rect.square(5)
    assert sq.w == 5 && sq.h == 5
    assert sq.area() == 25
}
```

Because `Rect.square` takes a `u64` rather than a `Rect`, you call it through the type name (`Rect.square(5)`), not with dot syntax on an existing rectangle.

### Calling a constructor with dot syntax does not compile

Trying to call an associated function that does not take `Rect` as its first parameter on a `Rect` value is rejected by the compiler:

```blood title="bad.blood" status="compile-error"
namespace bad_dot_call

struct Rect {
    w: u64,
    h: u64,
}

fn Rect.square(side: u64) -> Rect {
    Rect { w: side, h: side }
}

fn broken() -> Rect {
    let r = Rect { w: 2, h: 3 }
    // Error: `Rect.square` does not take a `Rect` receiver
    r.square(5)
}
```

```deep-dive label="DESIGN NOTE" title="Why Blood uses `fn T.name(x: T)` instead of `impl` blocks"
In Blood, inherent methods live as top-level `fn T.name(...)` declarations in the same namespace rather than inside a nested `impl T { ... }` block. That design has two practical benefits:

1. **No invisible `this` or `&self` rules.** Every parameter—including the receiver—shows its exact passing mode (`r: Rect`, `mut r: Rect`, `move r: Rect`) with the same syntax as every other function.
2. **Uniform call syntax.** A method `fn Rect.area(r: Rect) -> u64` can be invoked either as `r.area()` or as `Rect.area(r)`, which makes it easy to pass `Rect.area` as a function value or resolve ambiguity explicitly.
```

## Practice independently

Build a rectangle of width 3 and height 5. Add a perimeter method. The values 15 and 16 distinguish the two methods. Also test a square of side 4 and explain why it is a weaker example.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "methods-concept",
      "kind": "concept",
      "prompt": "In `r.area()`, which value is passed as the receiver?",
      "options": [
        {
          "id": "a",
          "label": "`20`"
        },
        {
          "id": "b",
          "label": "`r`"
        },
        {
          "id": "c",
          "label": "The type `Rect` itself"
        }
      ],
      "correctId": "b",
      "explanation": "`r` is passed as the first parameter to `Rect.area(r: Rect)`. The expression `r.area()` is shorthand for `Rect.area(r)`."
    },
    {
      "id": "methods-mut-receiver",
      "kind": "compile",
      "prompt": "Which signature allows `r.scale(2)` to double `r.w` and `r.h` in place?",
      "options": [
        {
          "id": "a",
          "label": "`fn Rect.scale(r: Rect, factor: u64)`"
        },
        {
          "id": "b",
          "label": "`fn Rect.scale(mut r: Rect, factor: u64)`"
        },
        {
          "id": "c",
          "label": "`fn Rect.scale(move r: Rect, factor: u64)`"
        }
      ],
      "correctId": "b",
      "explanation": "A `mut` receiver borrows `r` mutably so the method can update its fields in place. At a dot call site like `r.scale(2)`, Blood passes `mut` automatically."
    },
    {
      "id": "methods-constructor",
      "kind": "trace",
      "prompt": "Why is a 4x4 square a weaker test case than a 3x5 rectangle when checking `area` and `perimeter`?",
      "options": [
        {
          "id": "a",
          "label": "Because a square cannot be stored in `Rect`."
        },
        {
          "id": "b",
          "label": "Because for a 4x4 square, both `w * h` and `2 * (w + h)` equal 16, so swapping the formulas would still pass."
        },
        {
          "id": "c",
          "label": "Because `4 * 4` overflows `u64`."
        }
      ],
      "correctId": "b",
      "explanation": "For `w = 4, h = 4`, area (`16`) and perimeter (`16`) coincide. Choosing asymmetric inputs like `w = 3, h = 5` gives distinct expected outputs (`15` vs `16`) and also catches accidentally using `w * w` instead of `w * h`."
    }
  ]
}
```

```challenge
{
  "id": "methods-edit",
  "filename": "lesson_methods.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_methods\n\nstruct Rect { w: u64, h: u64 }\nfn Rect.area(r: Rect) -> u64 { r.w + r.h }\n\ntest \"method\" {\n    let r = Rect { w: 4, h: 5 }\n    assert r.area() == 20\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A rectangle's area belongs naturally with its dimensions. The expression `r.area()` calls the method using r as the receiver.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_methods.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_methods.blood"
}
```
