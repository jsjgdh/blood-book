---
title: Trait methods and default bodies
subtitle: Write the shared behaviour once in the trait, and let each type add only what is different.
readTime: 12 MIN READ
---

## The problem with repeating yourself

A trait names what a type can do. If every type must write every method, each new type repeats the same sentences. Most of the time the sentences are not the same: `Hello, Sam` and `Welcome back, Ada` share a shape, and only one word changes.

Blood lets a trait method carry a **default body**. A type that implements the trait gets that body for free. A type that needs a different rule writes its own version, and the compiler uses it instead.

## Try the example

```blood snippet="lesson_trait_defaults.blood"
```

Three facts in that file carry the lesson:

| Part | What it does | What it proves |
| --- | --- | --- |
| `fn name(x: Self) -> str` | Has no body | Every type must supply it |
| `fn greet(x: Self) -> str { ... }` | Has a default body | `Hiker` writes only `name` |
| `impl Greet for Guide { ... greet ... }` | Repeats `greet` | An override wins for that type |

### A default body can call the required methods

```blood title="src/lesson_trait_defaults.blood"
fn greet(x: Self) -> str {
    "Hello, ${x.name()}"
}
```

The body calls `x.name()`, which the trait declares but does not define. Reading the trait tells you the whole contract: `name` is the piece each type must provide, and `greet` is the sentence built from it.

### A default body can call another default body

```blood title="src/lesson_trait_defaults.blood"
fn shout(x: Self) -> str {
    "${x.greet()}!"
}
```

`Guide` overrides `greet` and never mentions `shout`. The test still sees `Welcome back, Ada!`, because `shout` calls `x.greet()` and the compiler resolves that call on `Guide`, where the override lives. Change one method and every method built on it follows.

### An override is a promise, not a replacement

The override must keep the signature. `fn greet(x: Self) -> str` stays the same in the trait and in `impl Greet for Guide`; only the body changes. When a caller writes `g.greet()`, it does not know which body will run, and it does not need to.

## When a required method is missing

A default body only helps if the type supplies what the default calls. Delete `name` and the impl no longer satisfies the trait:

```blood title="bad_missing_method.blood" status="compile-error"
namespace lesson_trait_defaults

pub trait Greet {
    fn name(x: Self) -> str
    fn greet(x: Self) -> str { "Hello, ${x.name()}" }
}

pub struct Hiker {
    pub label: str,
}

impl Greet for Hiker {
}
```

Blood reports `type_mismatch`: the impl is missing the required method `name` of trait `lesson_trait_defaults.Greet`. The message names the method and the trait, so the fix is one line.

```deep-dive label="COMPILER DIAGNOSTIC" title="impl is missing required method"
A default body is not an optional feature. Every method without a body is a debt that each impl must pay. Blood checks the debt when it compiles the impl, not when somebody calls the method.
```

## Practice independently

1. Add a `Location` type with a `label`, implement `Greet`, and confirm that `shout()` works without writing it.
2. Add a second default method `twice(x: Self) -> str` that returns `${x.greet()} ${x.greet()}`. Predict the output for a `Guide` before you run the test.
3. Break the override in `Guide` so it returns `Welcome back, ${x.name}`. Run `blood check` and read the message about the missing call parentheses.
4. Write one sentence that explains why `shout` does not need a new body in `Guide`.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "trait-defaults-body",
      "kind": "concept",
      "prompt": "What does a default body on a trait method let an implementing type do?",
      "options": [
        {
          "id": "a",
          "label": "Skip that method, and keep the trait's version."
        },
        {
          "id": "b",
          "label": "Skip every method in the trait."
        },
        {
          "id": "c",
          "label": "Change the method's signature."
        }
      ],
      "correctId": "a",
      "explanation": "A default body is used unless the type writes its own version with the same signature."
    },
    {
      "id": "trait-defaults-override",
      "kind": "trace",
      "prompt": "`Guide` overrides `greet` but not `shout`. What does `g.shout()` return?",
      "options": [
        {
          "id": "a",
          "label": "`Welcome back, Ada!`, because `shout` calls the `Guide` version of `greet`."
        },
        {
          "id": "b",
          "label": "`Hello, Ada!`, because `shout` keeps the version it was written with."
        },
        {
          "id": "c",
          "label": "The program does not compile."
        }
      ],
      "correctId": "a",
      "explanation": "Calls inside a default body resolve on the concrete type. The override therefore reaches every method built on it."
    },
    {
      "id": "trait-defaults-missing",
      "kind": "compile",
      "prompt": "`Hiker` implements `Greet` but does not write `name`. What happens?",
      "options": [
        {
          "id": "a",
          "label": "The compiler refuses the impl, because `name` has no body in the trait."
        },
        {
          "id": "b",
          "label": "The compiler treats `name` as empty text."
        },
        {
          "id": "c",
          "label": "The program traps when `greet` is first called."
        }
      ],
      "correctId": "a",
      "explanation": "Only methods with a default body are optional. `name` has none, so every impl must supply it."
    }
  ]
}
```

```challenge
{
  "id": "trait-defaults-edit",
  "filename": "lesson_trait_defaults.blood",
  "prompt": "The guide should greet hikers like everyone else. Delete the override in `impl Greet for Guide` so it uses the default body.",
  "starterCode": "    /// Override the default body with a rule for guides only.\n    fn greet(x: Self) -> str {\n        \"Welcome back, ${x.name()}\"\n    }",
  "solutionCode": "impl Greet for Guide {\n    fn name(x: Self) -> str {\n        x.label.clone()\n    }\n}",
  "note": "Deleting the override is enough. The trait keeps `greet` and `shout`.",
  "hints": [
    "The override sits inside `impl Greet for Guide`.",
    "After the change, `guide.greet()` returns `Hello, Ada`."
  ],
  "passMessage": "The override is gone, so the default body runs. Run blood test locally to see it.",
  "rules": [
    {
      "kind": "must_not_contain",
      "pattern": "Welcome back",
      "message": "Remove the greeting that starts with `Welcome back`."
    },
    {
      "kind": "must_contain",
      "pattern": "impl Greet for Guide",
      "message": "Keep the impl block itself."
    }
  ]
}
```
