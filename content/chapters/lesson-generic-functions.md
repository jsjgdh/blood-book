---
title: Generic functions
subtitle: Write one function for many types, check its capabilities at definition time, and let Blood monomorphize it with zero runtime overhead.
readTime: 11 MIN READ
---

## The mental model {#mental-model}

Every programmer runs into the same duplication sooner or later. You write a small helper that takes a `u64` and passes it to a callback:

```blood title="duplicate_apply.blood" status="Verbose: Duplicated Logic" tone="info"
namespace duplicate_apply

fn apply_u64(x: u64, f: u64 -> u64) -> u64 { f(x) }
fn apply_i64(x: i64, f: i64 -> i64) -> i64 { f(x) }
fn apply_str(x: str, f: str -> str) -> str { f(x) }
```

All three functions have the exact same body—`f(x)`—and the exact same control flow. The only thing that changes is the concrete type name. Copy-pasting the function for every type in your program is tedious, noisy, and fragile when the logic evolves.

A **generic function** removes that duplication by replacing the concrete type with a **type parameter**, written in angle brackets right after the function name:

```blood title="generic_apply.blood"
namespace generic_apply

fn apply<T>(x: T, f: T -> T) -> T { f(x) }
```

Read `fn apply<T>(x: T, f: T -> T) -> T` out loud as: *"For any type `T`, given a borrowed value `x` of type `T` and a callback `f` that maps a `T` to a `T`, return a `T`."*

### Type parameters vs. concrete types {#type-parameters-vs-concrete}

When a function is generic over `<T>`, `T` is not a wildcard that lets you do anything you want inside the body. It is a **contract** between the function author and every future caller:

- **What the caller promises:** to supply a concrete type for `T` (either inferred from the arguments or written explicitly, such as `apply<u64>(...)`) that satisfies every trait bound listed on `T`.
- **What the function promises:** to use *only* operations justified by `T`'s type signature and its declared bounds.

Because `apply<T>` declares no trait bounds on `T`, the body of `apply` knows nothing about `T`'s internals—not whether `T` is a number, not whether `T` can be compared with `==`, and not whether `T` has any fields. The *only* things `apply` can do with `x` are pass it to `f` (which expects a `T`) and return the `T` that `f(x)` produces.

### Definition-site checking: this code does not compile! {#definition-site-checking}

Unlike C++ templates—which wait until someone instantiates a function to report errors—Blood type-checks a generic function **once, at its definition site**. If the body assumes an operation that `T` has not promised, compilation fails immediately, even if no caller ever invokes the function.

Suppose you try to write a generic function that adds `2` directly inside the body:

```blood title="bad_add.blood" status="compile-error"
namespace bad_add

// This code does not compile!
// `T` is unconstrained, so Blood cannot assume `T` supports `+`.
fn add_two<T>(x: T) -> T {
    x + 2
}
```

Blood refuses `add_two` because `T` could be `str`, `bool`, or a user-defined `struct`—none of which support `+`. In Blood, arithmetic operators (`+`, `-`, `*`, `/`) are built in for numeric types rather than trait-dispatched, so a function that performs addition on a value either takes a concrete numeric type (`u64`, `i64`, `f64`) or delegates the type-specific step to a callback, exactly as `apply<T>` does.

The same definition-site rule applies to operators that *do* dispatch through traits, such as `==` and `!=` (which dispatch through `std.Eq`) or `<`, `<=`, `>`, `>=` (which dispatch through `std.Ord`). Leaving off the bound fails immediately:

```blood title="bad_eq.blood" status="compile-error"
namespace bad_eq

// This code does not compile!
// `==` requires `T: std.Eq`, which is not declared on `<T>`.
fn same<T>(a: T, b: T) -> bool {
    a == b
}
```

Once you declare the capability in the signature, the compiler accepts the function and guarantees that every valid caller will compile cleanly:

```blood title="good_eq.blood"
namespace good_eq

fn same<T: std.Eq>(a: T, b: T) -> bool {
    a == b
}

test "same works for any Eq type" {
    assert same(4u64, 4u64)
    assert !same("blood", "rust")
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Monomorphization and Type Inference"
Generic functions in Blood have **zero runtime overhead**. When you call `apply` with a `u64` and again with a `str`, the compiler performs **monomorphization**: it generates a specialized machine-code version of `apply` for `u64` and another for `str`. Nothing is boxed onto the heap, and no virtual dispatch table is consulted at runtime.

Blood also infers type arguments automatically from the call's arguments and expected return type. You only need explicit angle brackets (such as `apply<u64>(3) { n => n + 2 }` or `Vec.with_capacity<u64>(8)`) when an untyped numeric literal or an empty container gives the checker no concrete type to lock onto.
```

## Work through the example {#work-through-example}

Now look closely at the lesson program. It defines a single generic `apply<T>` function and exercises it in a test with a trailing closure:

```blood snippet="lesson_generic_functions.blood"
```

Break down every piece of line 3 and line 5:

1. **`fn apply<T>`** declares a type parameter `T` scoped to `apply`.
2. **`x: T`** accepts `x` by **read borrow** (Blood's default parameter convention—no `mut`, no `move`).
3. **`f: T -> T`** accepts a callback that takes a read borrow of `T` and returns an owned `T`.
4. **`{ f(x) }`** invokes the callback with `x` and returns its result directly. Notice that `apply` never performs `+` itself; the callback owns the arithmetic.
5. **`apply(3u64) { n => n + 2 } == 5`** uses trailing-closure syntax to pass `{ n => n + 2 }` as `f`. The numeric suffix `u64` fixes `T` at the call site. A plain `3` leaves `T` undecided, because the function body works for any `T`, so the compiler reports `untyped_literal` until you annotate the argument, the binding or the field that receives it.

### Tracing inference and evaluation {#trace-table}

The table below traces how Blood instantiates `apply<T>` across three different calls—showing the inferred `T`, the monomorphized signature, the callback body, and the final value:

| Call Expression | Inferred `T` | Monomorphized Signature | Callback Evaluation | Result |
|---|---|---|---|---|
| `apply(3u64) { n => n + 2 }` | `u64` | `(u64, u64 -> u64) -> u64` | `3u64 + 2` | `5u64` |
| `apply(3u64) { n => n * 2 }` | `u64` | `(u64, u64 -> u64) -> u64` | `3u64 * 2` | `6u64` |
| `apply("blood") { s => "${s}!" }` | `str` | `(str, str -> str) -> str` | `"blood!"` | `"blood!"` |

Notice how `apply` never needed to know whether `T` is an integer or a string. The caller chose the concrete type and supplied the operation that knows how to work with it.

### Multiple type parameters: transforming `T` into `U` {#multiple-type-parameters}

Sometimes a callback does not return the same type it received—for instance, turning a `str` into its `u64` byte length, or checking whether a `u64` is even and returning a `bool`. Declare two type parameters separated by a comma, `<T, U>`:

```blood title="transform.blood"
namespace transform_demo

fn transform<T, U>(x: T, f: T -> U) -> U {
    f(x)
}

test "transform maps T to a different type U" {
    let n: u64 = transform("blood") { s => s.len() }
    assert n == 5

    let is_even = transform(8u64) { v => v % 2 == 0 }
    assert is_even
}
```

In the first call, Blood infers `T = str` from `"blood"` and `U = u64` from `s.len()`. In the second call, it infers `T = u64` and `U = bool`. Neither call needs explicit `<str, u64>` or `<u64, bool>` annotations because both parameters are determined by the arguments and closure body.

### Adding trait bounds when the body needs capabilities {#adding-trait-bounds}

Compare `apply<T>` with a function that checks whether applying `f` left `x` unchanged. Because the body itself evaluates `f(x) == x`, `T` must now promise `std.Eq`:

```blood title="fixed_point.blood"
namespace fixed_point

fn is_fixed_point<T: std.Eq>(x: T, f: T -> T) -> bool {
    f(x) == x
}

test "is_fixed_point checks equality after applying f" {
    assert is_fixed_point(7u64) { n => n }
    assert !is_fixed_point(7u64) { n => n + 1 }
}
```

Here is the rule of thumb for choosing bounds on a generic function:

- If the function only *forwards* `T` to a caller-supplied callback or wraps `T` inside a struct or enum, `T` usually needs **no trait bounds**.
- If the function body itself compares, orders, hashes, formats, or duplicates `T`, declare the minimal trait bound (`std.Eq`, `std.Ord`, `std.Hash`, `std.Show`, `std.Clone`) on `<T: ...>`.

```deep-dive label="CONCEPT DEEP DIVE" title="Structural Traits and `?Discard` on Generic Functions"
Three traits in Blood are **structural**—the compiler computes them automatically from a type's fields, and you must never write a manual `impl` for them:

- **`std.Clone`**: built in for every type whose fields can be cloned. Never write `@derive(Clone)` or `impl std.Clone`—just write `T: std.Clone` as a bound when a generic function calls `.clone()`.
- **`std.Copy`**: opt in on a plain-data struct or enum with `@derive(Copy)`; never write `impl std.Copy`.
- **`Discard`**: every plain `<T>` on a `fn`, `trait`, or `impl` carries an implicit `Discard` bound so the body is allowed to drop values of type `T`. If a generic function needs to accept a `linear` handle (like `std.os.Fd`) and promises to consume or return it on every path, relax the bound with `<T: ?Discard>`.
```

## Practice independently {#practice-independently}

Extend `lesson_generic_functions.blood` locally and run `blood test` after each experiment:

1. **Doubling and identity callbacks:** Add tests calling `apply(3u64) { n => n * 2 } == 6` and `apply(3u64) { n => n } == 3`. Notice that annotating the input as `3u64` (or writing `apply<u64>(3)`) helps whenever a literal's type would otherwise be ambiguous (`untyped_literal`).
2. **Apply twice:** Write `fn twice<T>(x: T, f: T -> T from { f }) -> T { f(f(x)) }` and test that `twice(3u64) { n => n + 2 } == 7`.
3. **Transform across types:** Write `fn transform<T, U>(x: T, f: T -> U) -> U { f(x) }` and pass a `str` with `{ s => s.len() }`.
4. **Pause and explain:** Why can `apply<T>` call `f(x)` on any `T`, yet cannot write `x + 2` directly inside its own body?

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "generic-functions-concept",
      "kind": "concept",
      "prompt": "Why does `apply<T>(x: T, f: T -> T) -> T` not perform addition itself?",
      "options": [
        {
          "id": "a",
          "label": "Every possible `T` has arithmetic operators, so `apply` just skips them for speed."
        },
        {
          "id": "b",
          "label": "A generic `T` is not necessarily a number, and Blood checks the body against `T`'s declared bounds at definition time."
        },
        {
          "id": "c",
          "label": "Generic functions in Blood are not allowed to contain operators of any kind."
        }
      ],
      "correctId": "b",
      "explanation": "A generic `T` is not necessarily a number. Blood checks generic bodies at their definition site, so `apply` can only use operations justified by its signature—passing `x` to `f` and returning the result."
    },
    {
      "id": "generic-functions-bounds",
      "kind": "compile",
      "prompt": "What happens when you compile `fn is_fixed_point<T>(x: T, f: T -> T) -> bool { f(x) == x }`?",
      "options": [
        {
          "id": "a",
          "label": "It fails at definition time because `==` dispatches through `std.Eq`, which `T` does not declare."
        },
        {
          "id": "b",
          "label": "It compiles cleanly as long as you only call it with `u64`."
        },
        {
          "id": "c",
          "label": "It compiles, but panics at runtime if `T` does not implement `std.Eq`."
        }
      ],
      "correctId": "a",
      "explanation": "Blood checks generic bodies once at definition time. Because `==` dispatches through `std.Eq`, the signature must declare `<T: std.Eq>` before the body can compare values of type `T`."
    },
    {
      "id": "generic-functions-inference",
      "kind": "trace",
      "prompt": "Given `fn transform<T, U>(x: T, f: T -> U) -> U { f(x) }`, what concrete types does Blood monomorphize for `transform(\"blood\") { s => s.len() }`?",
      "options": [
        {
          "id": "a",
          "label": "`T = str`, `U = str` — both type parameters must resolve to the same type."
        },
        {
          "id": "b",
          "label": "`T = str`, `U = u64` — inferred from the argument `\"blood\"` and the closure return `s.len()`."
        },
        {
          "id": "c",
          "label": "It fails to compile unless you write `transform<str, u64>(...)` explicitly."
        }
      ],
      "correctId": "b",
      "explanation": "Multiple type parameters can resolve to different concrete types. Blood infers `T = str` from the argument and `U = u64` from `s.len()`, then monomorphizes `transform` for `(str, u64)`."
    }
  ]
}
```

```challenge
{
  "id": "generic-functions-edit",
  "filename": "lesson_generic_functions.blood",
  "prompt": "Repair line 5 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_generic_functions\n\nfn apply<T>(x: T, f: T -> T) -> T { f(x) }\n\ntest \"apply a function\" { assert apply(3u64) { n => n + 3 } == 5 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Use a generic function that passes a value to a callback and returns the callback's result. The callback operates on unsigned values in this particular test.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_generic_functions.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 5 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_generic_functions.blood"
}
```
