---
title: Hello, Blood!
subtitle: Edit the generated greeting, trace a function call, and separate returned text from printed output.
readTime: 10 MIN READ
---

## Change one thing

Open `main.blood` inside the `hut` project you created in the previous lesson. Find the text returned by `greet` and change just the word `hello` to `welcome`, then save the file. Now run both commands from inside `hut`:

```terminal title="Watch the test disagree with the new output"
blood test
blood run
```

Look closely at what just happened:

- `blood test` fails because the old test still expects the original greeting. Read the two strings in the failure output and locate the first character where they differ.
- `blood run` still succeeds and prints your new greeting to the terminal.

That gap is useful, not a nuisance. `blood run` shows what the program currently does; `blood test` checks whether that matches what you promised. Always decide whether you want to keep a behavior change *before* updating a test's expectation.

## Give the greeting an input

Right now the greeting is hardcoded. Replace the entire contents of `main.blood` with this version, which lets the caller supply any name. The `namespace hut` line must match the project created in the previous lesson.

```blood snippet="hello.blood"
```

## Follow a call

### Parameters, arguments, and return values

A **function** names a reusable piece of work. Read line 3 from left to right:

`pub fn greet(name: str) -> str`

In plain English, that signature says: "anyone can call `greet`, pass it some text (`str`) called `name`, and get text (`str`) back."

- `name` is a **parameter**—a placeholder defined by the function.
- `"Ada"` in `greet("Ada")` is an **argument**—the concrete value supplied by a particular call.
- `-> str` is the **return type**. In Blood, the last expression inside a function's braces (`"Hello, $name!"`) is automatically returned to the caller—no `return` keyword or semicolon needed.

Trace what happens step by step when you run `blood run`:

| Step | Where execution is | What happens |
| --- | --- | --- |
| 1 | `main` (line 8) | Execution starts at `main`, then pauses at `greet("Ada")`. |
| 2 | `greet` (line 3) | Inside `greet`, the parameter `name` receives `"Ada"`. |
| 3 | `greet` (line 4) | `"Hello, $name!"` substitutes `"Ada"` to produce `"Hello, Ada!"` and returns it. |
| 4 | `main` (line 8) | `main` resumes and binds `message` to `"Hello, Ada!"`. |
| 5 | `main` (line 9) | `std.sys.Stdio.write_out("$message\n")?` writes `Hello, Ada!` followed by a newline to your terminal. |

### String interpolation with `$name`

Inside a double-quoted string, a dollar sign (`$`) inserts the value of a binding directly into the text:

- `"Hello, $name!"` inserts `name`.
- `"$message\n"` inserts `message` and appends `\n`, two source characters that represent a single line break.
- For longer expressions such as a field access, wrap them in braces (`"${user.name}"`). To write a literal dollar sign, double it (`"$$5"`).

### Separating pure logic from I/O

Run all three everyday commands from inside `hut`:

```terminal title="From the hut folder"
blood check
blood test
blood run
```

Expect `blood run` to print **Hello, Ada!**. Notice something important about `test "greets Ada"` on line 12: it calls `greet("Ada")` directly and never touches `std.sys.Stdio`. Because `greet` computes and returns text instead of printing it directly, you can test it instantly without capturing terminal output. That habit—keeping calculation separate from I/O—will pay off all the way through this book.

## Read the longer line

Line 7 looks denser than the rest of the file:

`pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError }`

Every piece on that line is a plain, checkable promise to the compiler:

| Syntax | Meaning |
| --- | --- |
| `namespace hut` | Groups the names in this file under `hut`. Blood uses dot paths (`std.sys.Stdio`) with no `import` statements and no `::`. |
| `pub` | Exports `greet` and `main` so code outside this file—including the runtime entry point—can call them. |
| `needs { std.sys.Stdio }` | Declares that `main` uses the standard input/output service. |
| `fails { std.sys.IoError }` | Declares that writing to the terminal can fail with an `IoError`. |
| `?` | At the end of `write_out(...)`, passes any `IoError` back out of `main` instead of ignoring it. |

Leave this plumbing in place for now; Chapters 6 and 7 will unpack services and failure handling in full.

## Forgetting a service: a compile error

What happens if you try to write to the terminal from a function that did not declare `needs { std.sys.Stdio }`?

```blood title="missing_needs.blood" status="compile-error"
namespace hut

pub fn main() fails { std.sys.IoError } {
    std.sys.Stdio.write_out("Hello, Ada!\n")?
}
```

This code does not compile! Blood stops with a `service_wiring` refusal because `main` calls `std.sys.Stdio.write_out` without listing `std.sys.Stdio` in its `needs { ... }` clause. Blood never lets a function perform hidden I/O—you can tell from `greet`'s signature alone that it cannot touch the screen, the disk, or the network. Add `needs { std.sys.Stdio }` back to `main` to satisfy the compiler.

```deep-dive label="TRY THIS EXPERIMENT" title="Change main without touching the test"
Edit only line 8 of `main.blood` so `main` calls `greet("Sam")`. Save, then predict two things before running `blood test` and `blood run`:

1. What will `blood run` print? (`Hello, Sam!`)
2. Will `test "greets Ada"` still pass? (Yes—the test calls `greet("Ada")` with its own argument, completely independent of `main`.)

If `blood run` still prints `Hello, Ada!`, check that you saved `main.blood` and edited line 8 inside `main`, not line 13 inside the test.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "hello-blood-0",
      "kind": "concept",
      "prompt": "What does `greet(\"Sam\")` return?",
      "options": [
        {
          "id": "a",
          "label": "`\"Hello, name!\"`"
        },
        {
          "id": "b",
          "label": "A line break"
        },
        {
          "id": "c",
          "label": "`\"Hello, Sam!\"`"
        }
      ],
      "correctId": "c",
      "explanation": "The `$name` interpolation substitutes the argument `\"Sam\"`. `greet` returns `\"Hello, Sam!\"`; `main` is what adds the trailing `\\n`."
    },
    {
      "id": "hello-blood-1",
      "kind": "concept",
      "prompt": "Changing only the argument in `main` from `\"Ada\"` to `\"Sam\"` does what to `test \"greets Ada\"`?",
      "options": [
        {
          "id": "a",
          "label": "It still passes."
        },
        {
          "id": "b",
          "label": "It fails."
        },
        {
          "id": "c",
          "label": "It now tests `\"Sam\"`."
        }
      ],
      "correctId": "a",
      "explanation": "The test calls `greet(\"Ada\")` directly with its own argument, so changing `main` does not affect it."
    },
    {
      "id": "hello-blood-q3",
      "kind": "concept",
      "prompt": "Why does `main` declare `needs { std.sys.Stdio }`, while `greet` does not?",
      "options": [
        {
          "id": "a",
          "label": "Because only `main` writes to the terminal; `greet` only returns a `str`."
        },
        {
          "id": "b",
          "label": "Because functions with parameters are not allowed to have `needs`."
        },
        {
          "id": "c",
          "label": "Because `greet` inherits `main`'s services automatically."
        }
      ],
      "correctId": "a",
      "explanation": "Blood tracks effects explicitly: `main` calls `std.sys.Stdio.write_out`, so it must list `std.sys.Stdio` in `needs`, whereas pure `greet` needs no services."
    }
  ]
}
```

```challenge
{
  "id": "edit-hello-blood",
  "filename": "hello.blood",
  "prompt": "Use interpolation to greet whoever is passed in. Keep the punctuation.",
  "starterCode": "\"Hello, name!\"",
  "solutionCode": "\"Hello, $name!\"",
  "note": "Insert a dollar sign immediately before name.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Insert a dollar sign immediately before name."
    }
  ]
}
```
