---
title: Files, folders and the terminal
subtitle: A source file is plain text saved on disk, and the terminal runs commands from one current folder at a time.
readTime: 8 MIN READ
---

## Find your starting folder

### Why the terminal matters

Programming uses two tools side by side:

- An **editor** (such as VS Code, Zed, or Notepad++) changes the text inside a source file and saves it to disk.
- A **terminal** (PowerShell on Windows, Terminal on macOS or Linux) lets you issue text commands directly to your computer—including running the Blood compiler and test runner.

Every terminal window always sits inside one **current working directory** (folder). When you run a command like `blood test`, Blood looks for your project files starting in that folder, not in whichever tab happens to be open in your editor.

### Navigating folders step by step

Open PowerShell on Windows or Terminal on macOS or Linux. Type one line at a time and press Enter after each command:

```terminal title="Try these commands before installing anything"
pwd
mkdir trail-notes
cd trail-notes
pwd
```

Here is what each command does:

| Command | Stands for | What it does |
| --- | --- | --- |
| `pwd` | print working directory | Shows the full path of the folder your terminal is currently inside. |
| `mkdir trail-notes` | make directory | Creates a new empty folder named `trail-notes` inside the current folder. |
| `cd trail-notes` | change directory | Moves the terminal into `trail-notes`. |
| `ls` | list | Lists the files and subfolders inside the current folder. |
| `cd ..` | change directory (parent) | Moves up one level to the parent folder. |

Compare the two paths printed by `pwd`. Notice that `mkdir` created the folder without moving into it—only `cd trail-notes` changed the current folder. If `trail-notes` already exists on your machine, you can skip the `mkdir` line and run `cd trail-notes` directly.

## Save your first source file

### Plain text and the `.blood` extension

A Blood source file is **plain text**—just characters and line breaks, with no bold formatting, fonts, or hidden document markup. Never write code in a word processor like Microsoft Word; use a code or plain-text editor instead.

Open the `trail-notes` folder in your text editor. Create a new file named `lesson_terminal_files.blood`, copy this five-line example into it, and save:

```blood snippet="lesson_terminal_files.blood"
```

### Anatomy of a minimal test file

Even in five lines, you can see the three building blocks every Blood test file shares:

1. `namespace lesson_terminal_files` declares the namespace for this file.
2. `test "file loaded" { ... }` registers a named test that the test runner can discover and run.
3. `assert 2u64 + 3 == 5` asks Blood to verify a claim: does `2 + 3` equal `5`?

The `u64` suffix gives the first number a type. A bare `2 + 3` has no type to infer from here, so Blood rejects it with `untyped_literal`.

Read line 4 aloud: "assert that two plus three equals five." Blood evaluates `2u64 + 3` first to get `5`, then uses `==` to check whether the two sides match.

## Single equals vs. double equals: a compile error

What happens if you accidentally type a single `=` instead of `==` inside an `assert`?

```blood title="bad_assert.blood" status="compile-error"
namespace bad_terminal_files

test "file loaded" {
    assert 2u64 + 3 = 5
}
```

This code does not compile! Blood refuses it with a `syntax_error` on line 4 because `=` is assignment, not a comparison, and `2u64 + 3` is not a binding you can assign to. Replace `=` with `==` so `assert` receives a boolean expression (`2u64 + 3 == 5`).

## Check your work

Switch back to your terminal—still inside `trail-notes`—and confirm the file is on disk with the exact name you expect:

```terminal title="Verify the file and step back out"
ls
cd ..
pwd
```

Look closely at the output of `ls`:

- If the filename ends in `.blood.txt` (common on Windows when file extensions are hidden), rename it so it ends cleanly in `.blood`.
- Close the file in your editor and reopen it. If your assertion is still there, you saved it to disk properly.

```deep-dive label="TROUBLESHOOTING" title="I edited the file, why didn't anything change?"
When a compiler or test runner seems to ignore your edits, check these three things in order:

1. **Did you save the file?** An editor buffer with an unsaved dot or asterisk has not been written to disk yet; Blood only reads what is saved on disk.
2. **Are you in the right folder?** Run `pwd` and `ls` in your terminal to confirm it is sitting in the same folder you edited.
3. **Did you edit the right copy?** Having two folders with similar names is a classic trap—compare the full path in your editor's title bar against `pwd`.
```

After [installing Blood](#ch/installation) and creating the `hut` project in the next lesson, you can copy `lesson_terminal_files.blood` into `hut` beside `package.blood` and run just this test by name:

```terminal title="Run a single test by name inside hut"
blood test -k "file loaded"
```

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "terminal-files-concept",
      "kind": "concept",
      "prompt": "You edited a `.blood` file in your editor, ran `blood test`, and saw the exact same old error. What is a likely cause?",
      "options": [
        {
          "id": "a",
          "label": "Blood never reads files from disk after the first run."
        },
        {
          "id": "b",
          "label": "You forgot to save the file, or the terminal is in a different folder."
        },
        {
          "id": "c",
          "label": "You must restart your computer after every edit."
        }
      ],
      "correctId": "b",
      "explanation": "The compiler reads saved files from the terminal's current project directory. An unsaved editor buffer or a terminal pointing at a different folder will run stale code."
    },
    {
      "id": "terminal-files-q2",
      "kind": "concept",
      "prompt": "After running `mkdir trail-notes` (without `cd`), what does `pwd` print?",
      "options": [
        {
          "id": "a",
          "label": "The new `trail-notes` folder."
        },
        {
          "id": "b",
          "label": "The same starting folder you were already in."
        },
        {
          "id": "c",
          "label": "The parent folder above your starting folder."
        }
      ],
      "correctId": "b",
      "explanation": "`mkdir` only creates a folder. You must run `cd trail-notes` to move the terminal into it."
    },
    {
      "id": "terminal-files-q3",
      "kind": "concept",
      "prompt": "Why does `assert 2 + 3 = 5` fail to compile?",
      "options": [
        {
          "id": "a",
          "label": "Because `assert` cannot perform addition."
        },
        {
          "id": "b",
          "label": "Because `=` is assignment; checking equality requires `==`."
        },
        {
          "id": "c",
          "label": "Because every `assert` must end with a semicolon."
        }
      ],
      "correctId": "b",
      "explanation": "In Blood, `=` assigns a value to a binding while `==` compares two values for equality."
    }
  ]
}
```

```challenge
{
  "id": "terminal-files-edit",
  "filename": "lesson_terminal_files.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_terminal_files\n\ntest \"file loaded\" {\n    assert 2 + 2 == 5\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Read the two sides of the equality. Keep the answer 5 and change the second number on the left.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test -k \"file loaded\"",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_terminal_files.blood"
}
```
