---
title: Bounds on types and impl blocks
subtitle: A generic type can store anything. Its trait bound belongs on the impl block or the function that needs it.
readTime: 11 MIN READ
---

## Where does the bound go?

You have seen `<T: std.Ord>` on a function. A generic struct adds a second question: does `struct Pair<T>` need a bound too?

The answer is usually no. `Pair<T>` only stores two values. Storing needs no trait. The bound belongs where a method actually calls something on `T`:

- `impl<T: Summary> Summary for Pair<T>` — the impl block needs the bound.
- `fn brief<T: Summary>(item: T) -> str` — the function needs the bound.
- `struct Pair<T>` — no bound, so `Pair` works for every type.

## Try the example

```blood snippet="lesson_generic_bounds.blood"
```

Read the file as three declaration sites:

| Site | Bound | What it lets the code do |
| --- | --- | --- |
| `struct Pair<T>` | none | Store a `T` in `first` and `second` |
| `impl<T: Summary> Summary for Pair<T>` | `T: Summary` | Call `.summarize()` on each field |
| `fn brief<T: Summary>` | `T: Summary` | Pass the item to `.summarize()` |

### The bound on the impl block

```blood title="src/lesson_generic_bounds.blood"
impl<T: Summary> Summary for Pair<T> {
    fn summarize(x: Self) -> str {
        "${x.first.summarize()} then ${x.second.summarize()}"
    }
}
```

This block says: whenever the inner type satisfies `Summary`, the pair satisfies `Summary` too. Pairs of other types are still legal values; they simply have no `summarize`. That is the rule that keeps `Pair<u64>` usable without inventing a `Summary` for numbers.

### The bound on the struct is optional

`struct Pair<T>` has no bound. That is not an oversight. Writing `struct Pair<T: Summary>` would forbid `Pair<u64>` everywhere, including places that never call `summarize`. Add bounds to the struct only when the fields themselves need them, such as a stored function type.

### The function repeats the bound

`brief<T: Summary>` states the bound again. The compiler checks each item on its own, so a function cannot borrow a bound from an impl block. One line of repetition buys a function that reads correctly on its own.

## When `T` is not declared

The generic parameter must be written on the `impl` block. Without it, `T` is not a name the block can use:

```blood title="bad_unbound_impl.blood" status="compile-error"
namespace lesson_generic_bounds

pub trait Summary {
    fn summarize(x: Self) -> str
}

pub struct Pair<T> {
    pub first: T,
    pub second: T,
}

impl Summary for Pair<T> {
    fn summarize(x: Self) -> str {
        x.first.summarize()
    }
}
```

Blood reports `unbound_name: T`. The fix is to declare the parameter and its bound on the impl: `impl<T: Summary> Summary for Pair<T>`.

```deep-dive label="COMPILER DIAGNOSTIC" title="unbound_name on an impl header"
A `T` in `Pair<T>` names the struct's parameter, not a parameter of the impl block. Each item starts a fresh scope, so the impl block must write `<T: Summary>` before it can use `T` or call methods that need the bound.
```

## Practice independently

1. Add a `Triple<T>` struct and `impl<T: Summary> Summary for Triple<T>`. Run `blood test` and add one test for it.
2. Build a `Pair<u64>` value. Confirm it compiles, then try calling `.summarize()` on it and read the message.
3. Remove `: Summary` from `brief` and run `blood check`. Write down the error code and the line it points to.
4. Explain in one sentence why `impl<T: Summary> Summary for Pair<T>` is allowed while a blanket `impl<T> Summary for T` is not.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "generic-bounds-where",
      "kind": "concept",
      "prompt": "Where should the `Summary` bound live for a container that stores values and summarizes them?",
      "options": [
        {
          "id": "a",
          "label": "On the `impl` block and on any function that calls `summarize`."
        },
        {
          "id": "b",
          "label": "On the struct declaration only."
        },
        {
          "id": "c",
          "label": "Nowhere; the compiler finds it."
        }
      ],
      "correctId": "a",
      "explanation": "The bound is needed only where a call requires it. Putting it on the struct would restrict every value of the container."
    },
    {
      "id": "generic-bounds-struct",
      "kind": "trace",
      "prompt": "Does `let n = Pair { first: 1u64, second: 2u64 }` compile in the example file?",
      "options": [
        {
          "id": "a",
          "label": "Yes, because `Pair<T>` has no bound; only its `Summary` impl has one."
        },
        {
          "id": "b",
          "label": "No, because `u64` does not implement `Summary`."
        },
        {
          "id": "c",
          "label": "No, because `Pair` needs an explicit type argument."
        }
      ],
      "correctId": "a",
      "explanation": "The struct stores any `T`. The bound applies only to the impl block that calls `summarize`."
    },
    {
      "id": "generic-bounds-missing-param",
      "kind": "compile",
      "prompt": "What does Blood report for `impl Summary for Pair<T>` in a file that has `struct Pair<T>`?",
      "options": [
        {
          "id": "a",
          "label": "`unbound_name: T`, because the impl block never declares `T`."
        },
        {
          "id": "b",
          "label": "It accepts the impl and infers `T` from the struct."
        },
        {
          "id": "c",
          "label": "`overlapping_impl`, because the impl matches every `T`."
        }
      ],
      "correctId": "a",
      "explanation": "Each item has its own scope. The impl header must declare `<T: Summary>` to use `T`."
    }
  ]
}
```

```challenge
{
  "id": "generic-bounds-edit",
  "filename": "lesson_generic_bounds.blood",
  "prompt": "Add the missing type parameter and bound to the `Summary` impl block for `Pair`.",
  "starterCode": "impl Summary for Pair<T> {\n    fn summarize(x: Self) -> str {\n        \"${x.first.summarize()} then ${x.second.summarize()}\"\n    }\n}",
  "solutionCode": "impl<T: Summary> Summary for Pair<T> {\n    fn summarize(x: Self) -> str {\n        \"${x.first.summarize()} then ${x.second.summarize()}\"\n    }\n}",
  "note": "Declare `T` with the bound on the impl header, then use `Pair<T>` as the type.",
  "hints": [
    "The header has the shape `impl<...> Trait for Type`.",
    "The bound is written `T: Summary`."
  ],
  "passMessage": "The impl block declares `T` with the bound it needs. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "impl\\s*<\\s*T\\s*:\\s*Summary\\s*>\\s*Summary\\s+for\\s+Pair\\s*<\\s*T\\s*>",
      "message": "Write `impl<T: Summary> Summary for Pair<T>`."
    }
  ]
}
```
