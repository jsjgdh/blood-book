---
title: Test and ship a CLI
subtitle: Rehearse every failure mode with deterministic providers, build an optimized release binary, and extend `bloodgrep` without a walkthrough.
readTime: 15 MIN READ
---

## Rehearsing Failure Modes Before Release {#ship-failure-modes}

Keep the [bloodgrep project](#ch/capstone-bloodgrep) open. Before you hand a CLI tool to another engineer, look for outputs that **appear identical on stdout** but mean completely different things.

In `bloodgrep`, a successful search with zero hits and a failed search against a missing file both print **nothing** to standard output. If you only tested the happy path (`notes.txt` with matches), you could accidentally return `0` on a missing file or swallow an I/O error without ever noticing.

### Testing Empty Results vs. Missing Files {#ship-empty-vs-missing}

Append these two tests below the existing code in `main.blood`. The first supplies an in-memory readable file with no matching lines; the second supplies `std.sys.Fs.Empty`, a filesystem that contains no files at all. Because neither test inspects stdout text, both pass `std.sys.Stdio.Null` to discard output cleanly.

```blood title="Append to main.blood"
test "no hits is a successful read" {
    provide { std.sys.MemFs, std.sys.Stdio.Null } {
        std.sys.write_text("a.txt", "oak\n")?
        let args = cli.parse<Args>(["pine", "a.txt"])?
        assert search(args)? == 0
    }
}

test "missing file is a failure" {
    provide { std.sys.Fs.Empty, std.sys.Stdio.Null } {
        let args = cli.parse<Args>(["pine", "missing.txt"])?
        assert (try search(args)) is .Err
    }
}
```

### Testing Broken Output Pipes (`Stdio.BrokenPipe`) {#ship-broken-pipe}

What happens when a user pipes your binary into `head -n 1` and the downstream reader closes the pipe early? Real CLIs fail on `write_out` all the time, yet almost nobody tests write failures because they are awkward to trigger against a real terminal.

In Blood, simulating a broken output stream is one provider swap—just make sure the input file actually contains a match so `search` attempts to write:

```blood title="Append to main.blood: test broken stdout"
test "broken output pipe surfaces as IoError" {
    provide { std.sys.MemFs, std.sys.Stdio.BrokenPipe } {
        std.sys.write_text("hit.txt", "pine ridge\n")?
        let args = cli.parse<Args>(["pine", "hit.txt"])?
        assert (try search(args)) is .Err
    }
}
```

Notice also that Blood prevents you from writing an incomplete test harness. If you provide `MemFs` but forget to provide a `Stdio` implementation when calling `search(args)`, the compiler refuses the test immediately:

```blood title="bad_test_provide.blood" status="compile-error"
namespace bloodgrep

test "forgot to provide Stdio" {
    provide { std.sys.MemFs } {
        std.sys.write_text("a.txt", "pine\n")?
        let args = cli.parse<Args>(["pine", "a.txt"])?
        // Error: `search` needs `std.sys.Stdio`, which is not provided in this scope!
        assert search(args)? == 1
    }
}
```

## Building and Verifying the Release Binary {#ship-build-release}

Once your unit and boundary tests pass, run the complete pre-release verification pipeline and build an optimized native executable with `blood build --release` (Clang 16+ required for native codegen):

```terminal title="From the bloodgrep project"
$ blood test
$ blood check
$ blood lint
$ blood build --release
```

Read the build output for the generated executable path (or pass `-o ./bloodgrep` explicitly with `blood build bloodgrep.main --release -o ./bloodgrep`).

Next, exercise the compiled binary directly—not through `blood run`—and record **both** the printed text and the numeric exit status immediately after each command, because any later command overwrites the shell's status variable:

```terminal title="Verify exit codes on macOS / Linux"
$ ./bloodgrep -i pine notes.txt
Pine
pine ridge
$ echo $?
0
$ ./bloodgrep cedar notes.txt
$ echo $?
1
$ ./bloodgrep pine missing.txt
bloodgrep: read or write failed
$ echo $?
2
```

On Windows PowerShell, run `.\bloodgrep.exe -i pine notes.txt` followed immediately by `$LASTEXITCODE` for each case. Every row in the contract table below must match before you ship:

| Arguments | Standard output | Standard error | Status |
| --- | --- | --- | --- |
| `-i pine notes.txt` | `Pine` and `pine ridge` on separate lines | empty | `0` |
| `cedar notes.txt` | empty | empty | `1` |
| `pine missing.txt` | empty | `bloodgrep: read or write failed` | `2` |

## Independent Extension: Adding `-n` Source Line Numbers {#ship-extension}

Now extend `bloodgrep` on your own—without a full code listing—the same way you will evolve real production tools:

1. **Add the flag**: add `@cli.Command(short: "n") pub line_numbers: bool = false` to `Args`.
2. **Write a failing test first**: with `notes.txt` containing `"Pine\noak\npine ridge\n"`, running `["-i", "-n", "pine", "notes.txt"]` must print `"1:Pine\n3:pine ridge\n"`, while omitting `-n` must keep the existing output byte-for-byte unchanged.
3. **Track source line numbers, not match counts**: introduce a `line_no: u64 = 1` counter incremented once for **every** line yielded by `text.lines()`, independent of whether `matches(...)` returned `true`.
4. **Cover every edge case**:
   - A blank line before the first hit (line 2 must report `2:`, not `1:`).
   - Both `-i` and `-n` enabled together.
   - Repeated occurrences of the query on the same line (still printed once with its single line number).
   - A final line without a trailing `\n`.
   - Write failure via `std.sys.Stdio.BrokenPipe` when a match triggers a write.
   - All three exit statuses (`0`, `1`, `2`) still match the table above.

```deep-dive label="CLASSIC OFF-BY-ONE TRAP" title="Why you must never use `count` as the line number"
If you increment a counter only inside `if matches(...)`, `"Pine\noak\npine ridge\n"` prints `1:Pine` and `2:pine ridge`—lying to the user about where `pine ridge` actually lives in the file! Even worse, if you start `line_no` at `0` instead of `1`, editors and terminals jump to the wrong line. Increment `line_no` unconditionally at the end of every loop iteration.
```

## Shipping to Another Human: The Release Checklist {#ship-checklist}

Before handing your binary or repository to a teammate, write a concise `README.md` that lets a stranger reproduce your exact result without asking you a single question:

- **Pinned toolchain**: `toolchain: "0.0.25"` and the exact `blood build --release` command.
- **Fixture and expected output**: the three-line `notes.txt` input, sample commands, expected stdout/stderr, and exit codes `0`, `1`, and `2`.
- **Known limits**: explicit note that `bloodgrep` reads the whole file into memory and performs ASCII-only case folding.
- **Manifest capabilities**: confirm `package.blood` restricts `caps` to `[.Fs, .Stdio, .Env]` and that `package.lock` is committed if you added any packages.

Ask another person (or test in a fresh clone) to follow your `README.md` from scratch.

### Your Final Architecture Review {#ship-final-review}

You have now built, tested, audited, and shipped a complete Blood application. As your final review—and as a habit for every Blood project you write next—answer these four questions about your codebase:

| Design question | What it checks in `bloodgrep` |
| --- | --- |
| **1. Which functions own data vs. borrow?** | `Args` owns parsed strings; `matches` borrows `line` and `query` read-only without copying on case-sensitive runs. |
| **2. Which functions require capabilities (`needs`)?** | Only `search` declares `needs { std.sys.Fs, std.sys.Stdio }`; only `main` calls `provide { std.sys.Host }`. |
| **3. Which functions can fail (`fails`)?** | `search` declares `fails { std.sys.IoError, std.Malformed }`; `main` catches every failure explicitly and maps it to status `2`. |
| **4. Which tests catch an accidental regression?** | Pure unit tests cover `matches`; `MemFs` + `Stdio.Capture` / `Stdio.Null` / `Stdio.BrokenPipe` cover order, case, empty results, missing files, and broken pipes. |

Those four questions are the heart of writing reliable systems software in Blood.

## Checkpoint {#ship-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "release-0",
      "kind": "concept",
      "prompt": "Where must you update a source line number?",
      "options": [
        {
          "id": "a",
          "label": "Only when printing."
        },
        {
          "id": "b",
          "label": "Once for every input line."
        },
        {
          "id": "c",
          "label": "Only when matching fails."
        }
      ],
      "correctId": "b",
      "explanation": "A nonmatching line still occupies a position in the source file, so the line counter must advance on every input line."
    },
    {
      "id": "release-1",
      "kind": "concept",
      "prompt": "What input exercises a broken output stream?",
      "options": [
        {
          "id": "a",
          "label": "An absent file."
        },
        {
          "id": "b",
          "label": "A query with no hits."
        },
        {
          "id": "c",
          "label": "A readable file with a hit."
        }
      ],
      "correctId": "c",
      "explanation": "The program must actually attempt a write to stdout for `std.sys.Stdio.BrokenPipe` to trigger an `IoError`."
    },
    {
      "id": "release-2",
      "kind": "concept",
      "prompt": "Why should you inspect `$?` (POSIX) or `$LASTEXITCODE` (PowerShell) immediately after running the compiled `bloodgrep` binary?",
      "options": [
        {
          "id": "a",
          "label": "Because any subsequent shell command overwrites the previous exit status."
        },
        {
          "id": "b",
          "label": "Because `blood build --release` resets exit codes to `0` after 5 seconds."
        },
        {
          "id": "c",
          "label": "Because exit status `1` and status `2` print identical messages to stderr."
        }
      ],
      "correctId": "a",
      "explanation": "Shell status variables reflect only the most recently executed command, so checking immediately confirms `bloodgrep`'s `0` / `1` / `2` contract accurately."
    }
  ]
}
```

```challenge
{
  "id": "edit-release",
  "filename": "practice.blood",
  "prompt": "Select a provider that simulates a broken output pipe.",
  "starterCode": "std.sys.Stdio.Null",
  "solutionCode": "std.sys.Stdio.BrokenPipe",
  "note": "Replace Null with BrokenPipe.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Replace Null with BrokenPipe."
    }
  ]
}
```
