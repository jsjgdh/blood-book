---
title: Project: Build bloodgrep
subtitle: Build a complete, testable UTF-8 command-line search tool from scratch using declarative CLI parsing, pure matching, and capability injection.
readTime: 18 MIN READ
---

## Defining the `bloodgrep` Contract {#bloodgrep-contract}

In this capstone project, we will build `bloodgrep`—a fast, self-contained command-line search tool inspired by `grep` and *The Rust Book*'s `minigrep`, redesigned around Blood's strengths: declarative `@derive(cli.Command)` parsing, explicit `needs` capabilities, typed `fails` clauses, and deterministic in-memory testing with `MemFs` and `Stdio.Capture`.

Before writing a single line of code, lock down the external contract:

- **Input**: a query string, a path to a UTF-8 file, and an optional `-i` flag for ASCII case-insensitive matching.
- **Output**: print each matching line **once** in its original file order, preserving the original spelling even when `-i` is enabled.
- **Blank query**: an empty query `""` matches every line yielded by `text.lines()`.
- **Exit statuses**: distinguish matches, empty results, and errors cleanly so shell scripts can compose `bloodgrep` safely.

| Outcome | Standard output | Standard error | Exit status |
| --- | --- | --- | --- |
| One or more lines matched | Matching lines in original order and case | Empty | `0` |
| File read succeeded, zero matches | Empty | Empty | `1` |
| Missing file, I/O error, or invalid UTF-8 | Empty (or partial before write failure) | Diagnostic message | `2` |
| Invalid CLI arguments or `--help` | Usage text (for `--help`) | Usage diagnostic (on error) | Reported by `cli.report` |

Start a fresh package and create a small three-line fixture file before touching `main.blood`. Write down on paper what you expect `blood run -- -i pine notes.txt` to print so you can verify your intuition against the real binary later.

```terminal title="Create the bloodgrep package and fixture"
$ blood new bloodgrep
$ cd bloodgrep
$ printf "Pine\noak\npine ridge\n" > notes.txt
```

## Architecture: Four Clean Boundaries {#bloodgrep-architecture}

The secret to a maintainable CLI tool is keeping `main()` tiny and pushing every testable decision into pure functions or capability-injected helpers. We will build `bloodgrep` across four explicit boundaries:

| Milestone | Symbol | Responsibility | Effects |
| --- | --- | --- | --- |
| **1. CLI parsing** | `pub struct Args` | Parse positional `query`, `path`, and `-i` flag | Pure (`cli.parse<Args>` in tests) |
| **2. Pure matcher** | `priv fn matches` | Compare one line against `query` with optional ASCII folding | Pure (zero I/O) |
| **3. Search engine** | `pub fn search` | Read file, stream matching lines to stdout, return match count | `needs { std.sys.Fs, std.sys.Stdio }`, `fails { std.sys.IoError, std.Malformed }` |
| **4. Host boundary** | `pub fn main` | Provide `std.sys.Host`, parse env args, map errors to exit codes `0`/`1`/`2` | Provides host layer at the top |

## Milestone 1: Declarative CLI Parsing {#bloodgrep-m1}

Instead of indexing raw `argv` slices by hand and forgetting to handle `--help` or missing positional arguments, Blood derives a typed parser directly from a struct annotated with `@derive(cli.Command)`:

```blood title="Milestone 1: Args struct"
@derive(cli.Command)
pub struct Args {
    @cli.Command(positional: true)
    pub query: str
    @cli.Command(positional: true)
    pub path: str
    @cli.Command(short: "i")
    pub ignore_case: bool = false
}
```

Notice two ergonomic details here:

- Attribute arguments use Blood's colon syntax (`positional: true`, `short: "i"`).
- Giving `ignore_case` a default value (`= false`) makes `-i` optional without wrapping it in an option type.

Because parsing is decoupled from the operating system environment, tests can call `cli.parse<Args>(["-i", "pine", "notes.txt"])?` in memory, while `main` calls `cli.try_parse_env_as<Args>("bloodgrep", "0.1.0")?` to inspect real process arguments.

## Milestone 2: Pure Line Matching Without Losing Case {#bloodgrep-m2}

Next, write the matching core and its unit test before touching the filesystem. If you are typing along in `main.blood`, keep a temporary `pub fn main() {}` while you verify this milestone.

```blood title="Milestone 2: Pure matcher and unit test"
priv fn matches(line: str, query: str, fold: bool) -> bool {
    if fold {
        std.text.ascii_lower_str(line).contains(std.text.ascii_lower_str(query))
    } else {
        line.contains(query)
    }
}

test "original case matters unless requested" {
    assert !matches("Pine", "pine", false)
    assert matches("Pine", "pine", true)
}
```

Notice why `matches` borrows `line` and lowercases only inside the `if fold` branch:

- Lowercasing the entire file up front before splitting lines would destroy the original capitalization (`"Pine"` would print as `"pine"`).
- Keeping `matches` private (`priv fn`) lets you refactor its internals later—such as pre-lowering `query` once—without breaking public callers.
- ASCII folding (`std.text.ascii_lower_str`) intentionally leaves non-ASCII characters untouched so byte layout stays predictable.

Run just this test by filtering with `-k`:

```terminal title="Verify the pure matcher first"
$ blood test -k "original case"
  test "original case matters unless requested" ... ok
```

## Milestone 3: Service-Injected Search and Typed Failures {#bloodgrep-m3}

Now connect the matcher to file reading and standard output inside `search(args: Args) -> u64`. Instead of reaching for global OS singletons, `search` declares its exact dependencies in its signature:

```blood title="Milestone 3: Capability-injected search"
pub fn search(args: Args) -> u64
    needs { std.sys.Fs, std.sys.Stdio }
    fails { std.sys.IoError, std.Malformed } {
    let text = std.sys.Fs.read_text(args.path)?
    let count: u64 = 0
    for line in text.lines() {
        if matches(line, args.query, args.ignore_case) {
            std.sys.Stdio.write_out("$line\n")?
            count += 1
        }
    }
    count
}
```

Look closely at what happens if you forget to declare `std.sys.Stdio` in `needs`:

```blood title="bad_search.blood" status="compile-error"
namespace bad_search

pub fn search_missing_cap(path: str, query: str) -> u64
    needs { std.sys.Fs }
    fails { std.sys.IoError, std.Malformed } {
    let text = std.sys.Fs.read_text(path)?
    let count: u64 = 0
    for line in text.lines() {
        if line.contains(query) {
            // Error: `std.sys.Stdio` is not declared in `needs { ... }`
            std.sys.Stdio.write_out("$line\n")?
            count += 1
        }
    }
    count
}
```

Blood refuses to compile `search_missing_cap` because `std.sys.Stdio.write_out` requires `std.sys.Stdio`. You can never accidentally hide console output inside a function whose signature claims it only reads files.

```deep-dive label="TESTABLE I/O" title="Swapping real disk and terminal for `MemFs` and `Stdio.Capture`"
Because `search` only asks for `std.sys.Fs` and `std.sys.Stdio`, an inline test can wrap it in `provide { std.sys.MemFs, std.sys.Stdio.Capture } { ... }`. `MemFs` gives the test an isolated in-memory filesystem that cleans itself up automatically, and `Stdio.CaptureControl.stdout_text()?` lets you assert the **exact** printed bytes—verifying both line order and preserved capitalization in a single millisecond.
```

## Milestone 4: The Thin `main` Boundary {#bloodgrep-m4}

With parsing, matching, and searching cleanly separated, `main` has only three jobs:

1. Enter `provide { std.sys.Host } { ... }` so real filesystem, environment, and terminal capabilities exist.
2. Parse arguments with `cli.try_parse_env_as<Args>("bloodgrep", "0.1.0")?` and call `search(args)?`.
3. Map every outcome to the documented exit code: `0` when `count > 0`, `1` when `count == 0`, `2` on `std.sys.IoError` or `std.Malformed` (non-UTF-8 input), and `cli.report(move usage)` for CLI usage errors or `--help`.

Notice that `main` returns `u8`—the process exit status—so every error path is visible in one compact `try { ... } catch { ... }` block.

## The Complete `bloodgrep` Program {#bloodgrep-complete}

Replace `main.blood` with this complete listing. The final test provides both `MemFs` and `Stdio.Capture`, verifying exact output without touching your local `notes.txt` file.

```blood snippet="bloodgrep.blood"
```

```deep-dive label="MILESTONE CHECKLIST" title="Verify each layer in the terminal"
Press `Ctrl+\`` to open the terminal drawer and run `blood test bloodgrep.blood` or `blood run bloodgrep.blood` as you study each milestone. Notice how both inline tests run without creating any temporary files on disk.
```

## Running and Inspecting Every Exit Path {#bloodgrep-inspect}

Run the checker, the test suite, and all four behavioral paths against `notes.txt`:

```terminal title="Test before running with real files"
$ blood check
$ blood test
$ blood run -- pine notes.txt
pine ridge
$ blood run -- -i pine notes.txt
Pine
pine ridge
$ blood run -- cedar notes.txt
$ blood run -- pine missing.txt
bloodgrep: read or write failed
```

Compare each run against the contract you wrote at the start:

1. `pine notes.txt` prints only `pine ridge` (status `0`).
2. `-i pine notes.txt` prints `Pine` followed by `pine ridge`, preserving the capital `P` (status `0`).
3. `cedar notes.txt` prints nothing on stdout or stderr (status `1`).
4. `pine missing.txt` prints nothing on stdout, writes `bloodgrep: read or write failed` to stderr, and exits with status `2`—clearly distinguishing a missing file from an empty search.

## Performance and Streaming Trade-offs {#bloodgrep-costs}

Shipping a clean first version is only half the engineering habit; the other half is knowing what your implementation costs:

- **Repeated query normalization**: when `args.ignore_case` is `true`, `matches` currently calls `std.text.ascii_lower_str(query)` on every line in the file. Hoisting `let needle = if args.ignore_case { std.text.ascii_lower_str(args.query) } else { args.query }` outside the `for line in text.lines()` loop eliminates that redundant work immediately. Make that your first independent refactor—and run `blood test` before and after to prove output stays identical.
- **Whole-file memory**: `std.sys.Fs.read_text` loads the entire file into memory at once. That is fast and simple for source files and small logs, but a multi-gigabyte log file would require chunked streaming.
- **UTF-8 boundaries in streaming**: if you later upgrade `bloodgrep` to read fixed-size byte chunks, a multi-byte UTF-8 character or a single line can split across two reads; your buffer loop must carry any trailing incomplete sequence into the next chunk before decoding.

In the next sections, you will learn how to manage Blood toolchains, rehearse release builds, test broken pipes, and extend `bloodgrep` with `-n` line numbers.

## Checkpoint {#bloodgrep-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "capstone-bloodgrep-0",
      "kind": "concept",
      "prompt": "Why test the entire output as well as the count?",
      "options": [
        {
          "id": "a",
          "label": "A reversed or lowercased result could have the same count."
        },
        {
          "id": "b",
          "label": "The count changes the encoding."
        },
        {
          "id": "c",
          "label": "Capturing output changes the search."
        }
      ],
      "correctId": "a",
      "explanation": "The contract covers both file order and original spelling. Checking `stdout_text()? == \"Pine\\npine ridge\\n\"` catches bugs that a count-only test would miss."
    },
    {
      "id": "capstone-bloodgrep-1",
      "kind": "concept",
      "prompt": "What should an absent word in a readable file produce?",
      "options": [
        {
          "id": "a",
          "label": "Status 2"
        },
        {
          "id": "b",
          "label": "Status 1"
        },
        {
          "id": "c",
          "label": "A read error"
        }
      ],
      "correctId": "b",
      "explanation": "An empty search result in a readable file is an ordinary outcome (status 1), distinct from an I/O or UTF-8 failure (status 2)."
    },
    {
      "id": "capstone-bloodgrep-2",
      "kind": "concept",
      "prompt": "Why does `bloodgrep` place `provide { std.sys.Host }` inside `main` rather than inside `search`?",
      "options": [
        {
          "id": "a",
          "label": "Because `provide` is a syntax error outside `main`."
        },
        {
          "id": "b",
          "label": "So `search` stays abstract over `Fs` and `Stdio`, letting tests inject `MemFs` and `Stdio.Capture`."
        },
        {
          "id": "c",
          "label": "Because `std.sys.Host` only works on Linux."
        }
      ],
      "correctId": "b",
      "explanation": "Keeping `provide { std.sys.Host }` at the thin `main` boundary lets tests run `search` against deterministic in-memory providers with zero disk I/O."
    }
  ]
}
```

```challenge
{
  "id": "edit-capstone-bloodgrep",
  "filename": "bloodgrep.blood",
  "prompt": "Declare the two services in the order shown in the example.",
  "starterCode": "needs { std.sys.Fs }",
  "solutionCode": "needs { std.sys.Fs, std.sys.Stdio }",
  "note": "The function reads files and writes to Stdio.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "The function reads files and writes to Stdio."
    }
  ]
}
```
