---
title: Text and interpolation
subtitle: A string is text.
readTime: 9 MIN READ
---

## The mental model {#strings-mental-model}

Text in Blood has one primary type: `str`. Unlike some languages that split text across `String`, `str`, and `Substring`, Blood uses `str` directly for owned UTF-8 text (and `view str` when borrowing a slice of text without copying).

### UTF-8 text: bytes are not characters {#utf8-bytes}

Every `str` is guaranteed to be valid **UTF-8**. Plain English letters take 1 byte each, while accented letters and non-Latin scripts take 2 to 4 bytes per character:

| Text | Visible characters | UTF-8 bytes | Notes |
| --- | --- | --- | --- |
| `"Ada"` | `3` | `3` | 1 byte per ASCII letter |
| `""` | `0` | `0` | Empty string is valid `str` |
| `"café"` | `4` | `5` | `é` encodes as 2 UTF-8 bytes |
| `"山"` | `1` | `3` | 3-byte UTF-8 character |

Because a single character can span multiple bytes, slicing a `str` at an index that lands in the middle of a multi-byte character traps at runtime with `utf8_boundary`. When you need to inspect characters one by one, iterate over `text.chars()` rather than indexing raw bytes.

### Interpolation: `$name` vs `${expr}` {#interpolation-syntax}

String **interpolation** inserts the formatted value of a variable or expression directly inside double quotes using `$`:

- **Simple local or parameter:** `"Hello, $name"` inserts `name`.
- **Complex expression or field access:** wrap it in braces, such as `"${rolls / people} each"` or `"${user.name}"`.
- **Watch the dot!** `"$user.name"` interpolates `user` and then appends the literal text `.name`. Whenever you read a field or call a method, use `${...}`.
- **Literal dollar sign:** double it as `$$`, so `"$$5"` produces `"$5"`.
- **Raw strings:** write `r#"C:\logs\hut.txt"#` when you want backslashes and quotes treated literally without escape sequences.

## Work through the example {#strings-example}

A greeting is built from fixed text and a name. Wrapping the rule in a function turns `name` into an input so one definition works for every visitor.

```blood snippet="lesson_strings.blood"
```

Trace `welcome(name)` across three different inputs:

| Call | Value of `name` | Result of `"Hello, $name"` |
| --- | --- | --- |
| `welcome("Ada")` | `"Ada"` | `"Hello, Ada"` |
| `welcome("Lin")` | `"Lin"` | `"Hello, Lin"` |
| `welcome("")` | `""` | `"Hello, "` |

Notice the third row: interpolation does not invent special cases. Passing an empty string still keeps the comma and space.

## Growing text: `push` instead of `+` {#growing-text}

If you have used Python, JavaScript, or Rust, your fingers might try to join two strings with `+`. Blood does **not** overload `+` for strings:

```blood title="no_string_plus.blood" status="compile-error"
namespace bad_concat

fn welcome(name: str) -> str {
    "Hello, " + name
}
```

Blood rejects `+` on `str` with `type_mismatch` because `+` is reserved strictly for numeric addition. You have two idiomatic alternatives:

1. **Use interpolation** when building a formatted string in one step: `"Hello, $name"`.
2. **Use `.push(...)`** on a local `str` when appending pieces over multiple lines:

```blood title="push_text.blood"
namespace push_text

fn banner(name: str) -> str {
    let out: str = "Hello, "
    out.push(name)
    out.push("!")
    out
}

test "append with push" {
    assert banner("Ada") == "Hello, Ada!"
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="What can be interpolated? Anything with Show"
Interpolation works for numbers, booleans, strings, and any custom type that implements the `std.Show` trait (or derives it with `@derive(std.Show)`). For example, `"$each rolls left"` formats a `u64` automatically. Derived `Show` prints qualified enum variant names such as `Status.Open` rather than bare `Open`, keeping debug output unambiguous.
```

## Practice independently {#strings-practice}

Trace `welcome("Li")`, then trace `welcome("")`. The empty case still includes the space after the comma (`"Hello, "`). Decide what your policy should be for an unnamed guest—for example, returning `"Hello, guest"`—and write down the expected assertion before you touch the function. (Once you reach [Making decisions](#ch/decisions), you will be able to check `if name == ""` directly.)

## Check your understanding {#strings-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "strings-concept",
      "kind": "concept",
      "prompt": "What changes when you call `welcome(\"Lin\")` instead of `welcome(\"Ada\")`?",
      "options": [
        {
          "id": "a",
          "label": "The function source code changes to contain `Lin`."
        },
        {
          "id": "b",
          "label": "The returned value becomes `\"Hello, Lin\"`."
        },
        {
          "id": "c",
          "label": "It fails to compile because `name` is already bound to `Ada`."
        }
      ],
      "correctId": "b",
      "explanation": "The parameter `name` receives a fresh argument on each call, so `\"Hello, $name\"` produces `\"Hello, Lin\"`."
    },
    {
      "id": "strings-q2",
      "kind": "concept",
      "prompt": "How do you interpolate a calculation like `rolls + 1` inside a Blood string?",
      "options": [
        {
          "id": "a",
          "label": "`\"Total: $rolls + 1\"`"
        },
        {
          "id": "b",
          "label": "`\"Total: ${rolls + 1}\"`"
        },
        {
          "id": "c",
          "label": "`\"Total: \" + (rolls + 1)`"
        }
      ],
      "correctId": "b",
      "explanation": "Use `${...}` for any expression longer than a single identifier. `\"$rolls + 1\"` would interpolate `rolls` and leave ` + 1` as literal text."
    },
    {
      "id": "strings-q3",
      "kind": "concept",
      "prompt": "How do you write a literal dollar sign followed by `5` in a Blood string?",
      "options": [
        {
          "id": "a",
          "label": "`\"$$5\"`"
        },
        {
          "id": "b",
          "label": "`\"$5\"`"
        },
        {
          "id": "c",
          "label": "`\"dollar\" + \"5\"`"
        }
      ],
      "correctId": "a",
      "explanation": "In Blood strings, `$$` escapes a literal `$` character, and `+` is not defined for `str`."
    }
  ]
}
```

```challenge
{
  "id": "strings-edit",
  "filename": "lesson_strings.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_strings\n\nfn welcome(name: str) -> str {\n    \"Hello, name\"\n}\n\ntest \"greeting\" { assert welcome(\"Ada\") == \"Hello, Ada\" }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A greeting is built from fixed text and a name. A function makes the name an input so the same rule works for many people.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_strings.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_strings.blood"
}
```
