---
title: In-memory filesystem tests
subtitle: A service provider can substitute a controlled implementation for an operating-system dependency.
readTime: 10 MIN READ
---

## The mental model {#memfs-mental-model}

Once you have pushed I/O to the boundary of your program, you still need to test those boundary functions. If a function reads a configuration file, writes a report, or falls back when a file is missing, testing it against the real host filesystem creates immediate friction:

- Tests must invent unique temp paths and remember to clean them up.
- Leftover files from a previous run can silently pollute the next test.
- Running tests in parallel can race on shared filenames like `"setting.txt"`.

In Blood, a function that declares `needs { std.sys.Fs }` does not ask for your computer's hard drive—it asks for *some* provider of the `std.sys.Fs` service. In `main`, you wire `std.sys.Host`. In tests, you wire `std.sys.MemFs`, a fast, isolated, in-memory filesystem that lives only for the duration of its `provide` block.

```deep-dive label="CONCEPT DEEP DIVE" title="Choosing Between `MemFs`, `Fs.Empty`, and `TempDir`"
Blood gives you three filesystem tools for tests, each with a clear purpose:
- `provide { std.sys.MemFs }`: A fresh, empty, writable in-memory filesystem per `provide` block. Use this as your default for unit and integration tests—zero disk I/O, zero cleanup.
- `provide { std.sys.Fs.Empty }`: A stateless, always-empty filesystem. Useful when you only want to verify how code behaves when every file is absent.
- `std.r#test.TempDir`: A linear handle to a real temporary directory on the host OS (`new()`, `join(rel)`, `close(move t)`). Reserve this for tests that specifically need OS-level behavior such as symlinks or external processes.
```

## Work through the example {#memfs-example}

The `setting` function declares `needs { std.sys.Fs }` and reads `"setting.txt"`, falling back to `"default"` if the read fails. The test supplies `std.sys.MemFs`, writes `"quiet"` to `"setting.txt"`, and asserts that `setting()` sees the exact text just written.

```blood snippet="lesson_memfs.blood"
```

Notice two subtle details in the test:

1. `setting()` is called **without** passing a filesystem handle. The `provide { std.sys.MemFs } { ... }` block wires `std.sys.Fs` lexically for everything called inside its braces.
2. `std.sys.write_text("setting.txt", "quiet")?` uses `?` directly inside `test "reads setting"`. In Blood, `test` blocks infer `fails` automatically, so any unexpected I/O error fails the test cleanly.

### Tracing fresh state across `provide` scopes {#memfs-trace-table}

Every `provide { std.sys.MemFs } { ... }` block creates a **brand-new, empty** filesystem tree. When the closing brace `}` is reached, that in-memory tree is discarded. Files written in one `provide` block never leak into a second `provide` block or into another test.

Trace what happens when you call `setting()` before writing, after writing, and inside a second `provide` block:

```blood title="src/setting_tests.blood"
test "fresh MemFs per provide" {
    provide { std.sys.MemFs } {
        assert setting() == "default"
        std.sys.write_text("setting.txt", "quiet")?
        assert setting() == "quiet"
    }

    provide { std.sys.MemFs } {
        assert setting() == "default"
    }
}
```

| Step | Active `provide` scope | Contents of `"setting.txt"` | `setting()` returns | Why |
| --- | --- | --- | --- | --- |
| 1 | First `MemFs` | *(absent)* | `"default"` | `read_text` fails; `?? "default"` triggers |
| 2 | First `MemFs` | `"quiet"` | `"quiet"` | `write_text` populated this scope's `MemFs` |
| 3 | First `MemFs` exits | *(dropped)* | — | Scope ends; in-memory tree is freed |
| 4 | Second `MemFs` | *(absent)* | `"default"` | New `provide` starts with a clean tree |

If Step 4 ever returned `"quiet"`, it would mean your second assertion was still inside the first `provide` block's braces rather than in a new one.

## Common compile errors when wiring `MemFs` {#memfs-compile-errors}

Because Blood checks effect wiring at compile time, forgetting `provide` or forgetting a service in `needs` fails immediately rather than surprising you at runtime.

### Calling a service-dependent function without `provide` {#memfs-missing-provide}

**This code does not compile!**

```blood title="bad.blood" status="compile-error"
namespace lesson_memfs

fn setting() -> str needs { std.sys.Fs } {
    std.sys.Fs.read_text("setting.txt") ?? "default"
}

test "forgot provide" {
    assert setting() == "default"
}
```

Unlike `main` with defaultable services, a `test` block does not silently attach the host filesystem. Calling `setting()` directly in a test fails with `service_wiring`:

```terminal
error[service_wiring]: call requires service `std.sys.Fs`, which has no provider in scope
  --> bad.blood:8:12
  help: wrap the call in `provide { std.sys.MemFs } { ... }`
```

### Combining `MemFs` with other test layers {#memfs-multi-layer}

Real boundary functions often need more than one service—for example, reading a file *and* printing a status line or checking the clock. You can list multiple test layers in a single `provide` block, and Blood wires all of them together with fresh isolated state:

```blood title="src/report_tests.blood"
namespace report

fn print_setting() needs { std.sys.Fs, std.sys.Stdio } {
    let mode = std.sys.Fs.read_text("setting.txt") ?? "default"
    std.sys.Stdio.println("mode=$mode")
}

test "captures stdout with MemFs" {
    provide { std.sys.MemFs, std.sys.Stdio.Capture } {
        std.sys.write_text("setting.txt", "quiet")?
        print_setting()
        assert std.sys.Stdio.CaptureControl.stdout() == "mode=quiet\n"
    }
}
```

Here `std.sys.MemFs` satisfies `std.sys.Fs` and `std.sys.Stdio.Capture` satisfies `std.sys.Stdio`—both scoped strictly to that test, with zero side effects on your terminal or hard drive.

## Practice independently {#memfs-practice}

Read before the write, immediately afterward, and inside a second fresh provider. Predict `"default"`, `"quiet"`, `"default"`. If the third read returns `"quiet"`, check the placement of the closing braces.

Next, write a second test called `test "missing setting uses default"` that uses `provide { std.sys.Fs.Empty }` instead of `std.sys.MemFs` and verifies `setting() == "default"`.

## Check your understanding {#memfs-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "memfs-concept",
      "kind": "concept",
      "prompt": "What does `std.sys.MemFs` change when you pass it to `provide`?",
      "options": [
        {
          "id": "a",
          "label": "The function's declared result type."
        },
        {
          "id": "b",
          "label": "The filesystem implementation used by the function."
        },
        {
          "id": "c",
          "label": "The host operating system's temporary directory path."
        }
      ],
      "correctId": "b",
      "explanation": "The filesystem implementation used by the function. A service provider substitutes a controlled implementation for an operating-system dependency without changing the function's signature or touching the host disk."
    },
    {
      "id": "memfs-isolation",
      "kind": "trace",
      "prompt": "A test writes `\"quiet\"` to `\"setting.txt\"` inside one `provide { std.sys.MemFs } { ... }` block, then opens a second `provide { std.sys.MemFs } { ... }` block and calls `setting()`. What does the second call return?",
      "options": [
        {
          "id": "a",
          "label": "`\"quiet\"`, because `MemFs` shares one global map across the test file."
        },
        {
          "id": "b",
          "label": "`\"default\"`, because each `provide { std.sys.MemFs }` starts with a fresh, empty filesystem."
        },
        {
          "id": "c",
          "label": "A compile error, because a test can only contain one `provide` block."
        }
      ],
      "correctId": "b",
      "explanation": "`std.sys.MemFs` creates fresh state per `provide` block. When the first block closes, its in-memory files are discarded, so the second block starts empty and falls back to `\"default\"`."
    },
    {
      "id": "memfs-compile-check",
      "kind": "compile",
      "prompt": "What happens if a test calls `setting()` (which has `needs { std.sys.Fs }`) without wrapping it in `provide { ... }`?",
      "options": [
        {
          "id": "a",
          "label": "It fails to compile with `service_wiring` because `std.sys.Fs` has no provider."
        },
        {
          "id": "b",
          "label": "It compiles and automatically runs against `std.sys.Host`."
        },
        {
          "id": "c",
          "label": "It compiles and returns `\"default\"`."
        }
      ],
      "correctId": "a",
      "explanation": "Tests never implicitly wire host capabilities. You must explicitly provide a filesystem layer such as `std.sys.MemFs` or `std.sys.Fs.Empty`."
    }
  ]
}
```

```challenge
{
  "id": "memfs-edit",
  "filename": "lesson_memfs.blood",
  "prompt": "Repair line 7 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_memfs\n\nfn setting() -> str needs { std.sys.Fs } { std.sys.Fs.read_text(\"setting.txt\") ?? \"default\" }\n\ntest \"reads setting\" {\n    provide { std.sys.MemFs } {\n        std.sys.write_text(\"setting.txt\", \"loud\")?\n        assert setting() == \"quiet\"\n    }\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The function declares Fs as a dependency and reads a setting. The test supplies MemFs and prepares the text that should be read. A second test should cover an absent file.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_memfs.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 7 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_memfs.blood"
}
```
