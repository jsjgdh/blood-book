---
title: Project: a config loader that names the failing key
subtitle: Carry the key that failed inside the error, so the caller can report where to look instead of guessing.
readTime: 14 MIN READ
---

## Why one error type is not enough

The search tool you are building needs settings: which folder to search, how many workers to start. Those settings arrive as text and may be missing or wrong. A single `std.Malformed` tells the caller that *something* was wrong. It cannot tell the caller *which key* was wrong.

This project solves that with the tool from the previous four lessons. The failure set stays small (`LoadError`), and the identity of the bad key travels inside the error value. The caller can then print `port` or `workers` without parsing a message.

## Try the example

```blood snippet="lesson_config_loader.blood"
```

Read the file from top to bottom as four jobs:

| Item | Job | Why it is separate |
| --- | --- | --- |
| `Key` | Names the two settings | The caller compares keys, so the enum derives `Eq` |
| `LoadError` | Says what went wrong **and** for which key | Two variants, both carrying a `Key` |
| `required` | Rejects a missing value | One rule in one place |
| `number` | Converts text to a number | Chooses which `LoadError` variant to raise |
| `key_of` | Reads the key back out of any error | The caller needs the key, not the variant |
| `load` | Builds `Settings`, failing on the first bad key | The project's public entry |

### The failure declares two facts

```blood title="src/lesson_config_loader.blood"
pub enum LoadError {
    Missing(Key),
    NotNumber(Key),
}
```

Every arm carries data. `LoadError.Missing(.Port)` says two things at once: the value was absent, and the absent value belongs to `port`. A caller can match on the variant, or use `key_of` when it only needs the key.

### `??` hides the key — and that is sometimes correct

```blood title="src/lesson_config_loader.blood"
let settings = load(.None, .Some("4")) ?? Settings { port: 0, workers: 0 }
```

The `??` fallback throws away the error value, so the key is lost. That is fine for a scratch tool that must start. It is wrong for a release binary that should tell the operator which line of the config file to fix. The next section keeps the key.

### Why the key needs `move` and `clone`

`key` is used twice: once to make the error, and once after a successful call. Blood tracks who owns that value:

- `move key: Key` on the parameter lets the function give the key to the error value.
- `key.clone()` at the call site keeps a second copy for the later failure.
- `move key.clone()` at the second call site moves the fresh copy into `number`.

The compiler checks all three. Delete the `move` and it stops with `moved_read_param`: the key would be moved into an error while the function still needs it. Delete the `.clone()` and it stops with `use_after_move`.

## When the failure is not declared

`?` checks the enclosing function's `fails` row. Forgetting the row is the most common mistake in this project:

```blood title="bad_unhandled.blood" status="compile-error"
namespace lesson_config_loader

@derive(Eq)
pub enum Key { Port, Workers }

pub enum LoadError {
    Missing(Key),
    NotNumber(Key),
}

priv fn required(raw: Option<str>, move key: Key) -> str fails { LoadError } {
    match raw {
        .Some(value) => value.clone(),
        .None => fail LoadError.Missing(move key),
    }
}

priv fn number(raw: Option<str>, move key: Key) -> u64 {
    let text = required(raw, move key)?
    std.num.parse_u64(text) ?? 0u64
}
```

Blood reports `unhandled_failure` on the `?` and gives three ways out: add `fails { LoadError }`, handle the error with `try { ... } catch { ... }`, or supply a default with `??`. Inside a `test "..." { ... }` block no `fails` row is needed: a `?` there simply fails the test with that error.

```deep-dive label="COMPILER DIAGNOSTIC" title="unhandled_failure"
`fn number(...) -> u64` promises a plain number. `required(...)?` can hand back a `LoadError`, and a function that promises `u64` has nowhere to put it. The fix is to widen the promise, not to swallow the error.
```

## Practice independently

1. **Add a third key.** Add `Root` to `Key`, add `root` to `Settings`, and load it as text with a new `text` helper. Run `blood test` and confirm the three existing tests still pass.
2. **Make a failing test first.** Write `test "names the missing workers key" { assert key_of(...) == Key.Workers }` and make it fail before you write the code that satisfies it.
3. **Explain the clone.** Remove each `clone` and each `move` in turn, run `blood check`, and read the message. Write one sentence that explains the message in your own words.
4. **Choose the policy.** Add `pub fn load_or_default(...)` that returns `Settings` and uses `??`. Then argue in two sentences when that function is the right choice for the search tool.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "config-loader-identity",
      "kind": "concept",
      "prompt": "Why does `LoadError` carry a `Key` instead of being a plain fieldless enum?",
      "options": [
        {
          "id": "a",
          "label": "So the caller can report which setting failed, not only that something failed."
        },
        {
          "id": "b",
          "label": "Because Blood cannot match on fieldless enums."
        },
        {
          "id": "c",
          "label": "Because a failure type must carry at least one value."
        }
      ],
      "correctId": "a",
      "explanation": "The payload is the whole point: `Missing(.Workers)` names the setting that the operator must repair."
    },
    {
      "id": "config-loader-move",
      "kind": "concept",
      "prompt": "What does `move key: Key` on the parameter allow?",
      "options": [
        {
          "id": "a",
          "label": "The function may give the key value to an error value, instead of only borrowing it."
        },
        {
          "id": "b",
          "label": "The key becomes mutable inside the function."
        },
        {
          "id": "c",
          "label": "The key is copied on every call."
        }
      ],
      "correctId": "a",
      "explanation": "Without `move`, the parameter is a read borrow and cannot be placed inside an owned error value."
    },
    {
      "id": "config-loader-fails",
      "kind": "compile",
      "prompt": "`number` calls `required(raw, move key)?` but declares no `fails` row. What does the compiler do?",
      "options": [
        {
          "id": "a",
          "label": "It reports `unhandled_failure` and names the type that needs a `fails` row."
        },
        {
          "id": "b",
          "label": "It turns the call into a default value automatically."
        },
        {
          "id": "c",
          "label": "It accepts the file, and the program traps at runtime."
        }
      ],
      "correctId": "a",
      "explanation": "Every `?` must have somewhere to deliver its failure. A function that returns `u64` has nowhere, so the file is refused."
    }
  ]
}
```

```challenge
{
  "id": "config-loader-edit",
  "filename": "lesson_config_loader.blood",
  "prompt": "The caller of `load` wants a working setup instead of a failure. Change the `??` fallback in the first test so a missing port becomes 8080, not 0.",
  "starterCode": "let settings = load(.None, .Some(\"4\")) ?? Settings { port: 0, workers: 0 }\nassert settings.port == 0",
  "solutionCode": "let settings = load(.None, .Some(\"4\")) ?? Settings { port: 8080, workers: 0 }\nassert settings.port == 8080",
  "note": "`??` supplies a whole `Settings` value. Edit the value, not the function.",
  "hints": [
    "The fallback is a struct literal, so change the number inside it in both places.",
    "The assertion must describe the same intent as the fallback."
  ],
  "passMessage": "The fallback and the assertion agree. Run blood test locally to see the real run.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Change the port in the fallback and in the assertion."
    }
  ]
}
```
