---
title: Installing Blood
subtitle: Install the Blood toolchain, create a disposable project, and verify that check, test, and run all work before writing code.
readTime: 10 MIN READ
---

## Open a terminal

A **terminal** is a window where you type commands. On Windows open PowerShell; on macOS open Terminal; on Linux open your terminal app. Start in a folder where you keep projects, type one line at a time, and press Enter.

First check whether Blood is already available on your machine:

```terminal title="Check for an existing installation"
blood --version
```

If you see a version number (such as `0.0.25`), your terminal already found the `blood` toolchain—a single command that bundles the compiler, test runner, and package manager. If the terminal reports that `blood` is unknown, install it using the instructions for your platform below.

## Install for your platform

Check the [official releases](https://github.com/anomalyco/blood/releases) for your machine first and look for **0.0.25** when available. Pre-alpha snapshots evolve quickly and may disagree about syntax, so always keep the compiler binary and standard library from the same release archive together.

### macOS and Linux

Use Apple Silicon with macOS 15 or later and Xcode Command Line Tools, or supported Linux with Clang 16 or later. On Linux, confirm you match your CPU architecture (`x86_64` or `arm64`). Download the official installer into an empty folder, inspect it, and run it once you trust it:

```terminal title="macOS or Linux: download and inspect"
curl -fsSLO https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.sh
less install.sh
```

Press `q` to leave `less`. Continue in the same terminal to run the installer and add Blood to your `PATH`:

```terminal title="Run the installer and verify"
sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version
```

If a brand-new terminal window forgets `blood`, add `export PATH="$HOME/.blood/bin:$PATH"` to your shell's startup file (`~/.zshrc` on macOS or `~/.bashrc` on Linux) and open a fresh terminal.

### Windows

Native Windows support is experimental. For 64-bit Windows 10 or 11 you need LLVM with Clang 16+ and `lld-link`, the Visual Studio C++ desktop build tools, and a Windows SDK. Follow the [Windows instructions](https://github.com/anomalyco/blood/blob/HEAD/docs/windows-bootstrap.md) if no matching ZIP is listed for your version. With a matching release, download and inspect the PowerShell installer first:

```terminal title="PowerShell: download and inspect"
Invoke-WebRequest https://raw.githubusercontent.com/anomalyco/blood/HEAD/tools/install/install.ps1 -OutFile install.ps1
Get-Content ./install.ps1
```

Run `powershell -File ./install.ps1` once you have reviewed the script. Open a fresh PowerShell window and run `blood --version` again to confirm it is on your `PATH`.

```deep-dive label="TOOLING NOTE" title="What does blood actually install?"
The `blood` binary is both your **compiler** (which checks types, ownership, and effects, then compiles native machine code) and your **project tool** (creating packages, running tests, and launching executables). Keeping the bundled standard library (`std`) from the exact same release ensures built-in modules like `std.sys.Stdio` match the compiler's expectations.
```

## Create a project

Now create a small disposable project called `hut` and run through the entire compile-test-run loop:

```terminal title="Run from your projects folder"
blood new hut
cd hut
blood check
blood test
blood run
```

### Inside the generated `hut` folder

Open the `hut` folder in your text editor. `blood new hut` created two key files:

- `package.blood` describes the package metadata and points Blood to the entry namespace (`hut.main`). Every `blood check`, `blood test`, or `blood run` command expects to find a `package.blood` (or `workspace.blood`) in the current folder or an ancestor folder.
- `main.blood` holds a small greeting function, the `main` entry point, and a starter test. In this snapshot, `blood run` prints `hello from hut`.

### The four everyday commands

| Command | What it does | When to use it |
| --- | --- | --- |
| `blood new <name>` | Creates a new project folder with `package.blood` and starter source. | Starting a fresh program or library (`--lib`). |
| `blood check` | Type-checks and validates the entire package without running it. | Fast feedback on every file, including code no test calls yet. |
| `blood test` | Compiles and runs every `test "..."` block in the package. | After every edit to verify behavior. |
| `blood run` | Compiles and executes `pub fn main()`. | Seeing the finished program run end to end. |

## Your first real compiler refusal

Once `blood check` succeeds on `hut`, it helps to know what a normal compiler refusal looks like. Blood requires every numeric literal to have a known type—if you write an unconstrained `let count = 5` with no type annotation or suffix (`5u64`), the compiler refuses to guess:

```blood title="untyped_check.blood" status="compile-error"
namespace hut

test "missing type" {
    let count = 5
    assert count == 5
}
```

This code does not compile! Blood stops with an `untyped_literal` refusal pointing at `5`. Because Blood has several integer types (`u8` through `u64`, `i8` through `i64`), it will not silently pick one behind your back. Fix it by annotating the binding (`let count: u64 = 5`) or suffixing the literal (`let count = 5u64`).

## Diagnose the first failure

If one of the commands above does not behave as expected, match your symptom to the first check below:

| Symptom | First check |
| --- | --- |
| Command missing (`blood: command not found`) | Open a new shell and inspect `PATH`, the list of folders searched for tools. |
| Project already exists | Open the existing folder or pick a fresh project name; keep your old files. |
| No package found (exits with code `2`) | Run `pwd` and confirm you are inside `hut` beside `package.blood`. |
| Tests pass but linking fails | Run `clang --version` and verify your platform's C/C++ build tools are installed. |

Run `blood check` to validate the whole package, and `blood test` after each edit. Blood caches intermediate build work automatically, so repeated runs stay fast while you edit files in any editor you like.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "installation-0",
      "kind": "concept",
      "prompt": "What does `cd hut` do?",
      "options": [
        {
          "id": "a",
          "label": "Changes the terminal’s current directory."
        },
        {
          "id": "b",
          "label": "Compiles the project."
        },
        {
          "id": "c",
          "label": "Creates a new project."
        }
      ],
      "correctId": "a",
      "explanation": "`cd hut` moves your terminal into the `hut` folder so subsequent `blood` commands find `package.blood`."
    },
    {
      "id": "installation-1",
      "kind": "concept",
      "prompt": "Which command starts the generated application's `main` function?",
      "options": [
        {
          "id": "a",
          "label": "`blood check`"
        },
        {
          "id": "b",
          "label": "`blood run`"
        },
        {
          "id": "c",
          "label": "`blood test`"
        }
      ],
      "correctId": "b",
      "explanation": "`blood check` validates the package without running it, `blood test` runs named `test` blocks, and `blood run` executes `main`."
    },
    {
      "id": "installation-q3",
      "kind": "concept",
      "prompt": "You run `blood check` and get a \"no package found\" error (exit code 2). What should you check first?",
      "options": [
        {
          "id": "a",
          "label": "Run `pwd` to confirm your terminal is inside the project folder containing `package.blood`."
        },
        {
          "id": "b",
          "label": "Reinstall Blood from scratch."
        },
        {
          "id": "c",
          "label": "Delete `main.blood`."
        }
      ],
      "correctId": "a",
      "explanation": "Outside a `package.blood` or `workspace.blood` directory tree, `blood check` and `blood test` exit with code 2."
    }
  ]
}
```

```challenge
{
  "id": "edit-installation",
  "filename": "practice.blood",
  "prompt": "You are inside the project. Change the terminal command to run its tests.",
  "starterCode": "blood run",
  "solutionCode": "blood test",
  "note": "Use the test verb after blood.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use the test verb after blood."
    }
  ]
}
```
