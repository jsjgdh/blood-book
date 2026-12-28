---
title: Project: Reading settings
subtitle: Read a limit from a file, substitute an in-memory filesystem and test the fallback policy.
readTime: 12 MIN READ
---

## Specify the policy before choosing a service {#specify-policy}

Before writing any I/O code, write down the exact product rule you want to enforce.

A display shows a limited number of trail reports. A local text file (`limit.txt`) can override the default of `20`. The policy has four rules:

1. Accept integers from `1` through `100` inclusive.
2. Ignore surrounding whitespace (leading spaces, trailing newlines).
3. Fall back to `20` if the file is missing or unreadable.
4. Fall back to `20` if the text is malformed or outside `1..=100`.

Notice how cleanly this splits into two layers:

- **Pure parsing layer (`parse`):** Takes `raw: str`, trims whitespace, parses `u64`, and applies the `1..=100` range guard. It has **no `needs`** and **no `fails`**.
- **Thin I/O boundary (`limit`):** Declares `needs { std.sys.Fs }`, reads `"limit.txt"` with a fallback to `""`, and hands the text to `parse`.

```blood snippet="config.blood"
```

```deep-dive label="ARCHITECTURE NOTE" title="Why `parse` Is `priv` and `limit` Is `pub`"
External callers only need `settings.limit()`—they should not have to know where `"limit.txt"` lives or how raw text is trimmed. Marking `parse` as `priv` keeps the package's public surface minimal while still allowing unit tests in the same file (`test "edges of the interval"`) to exercise every parsing boundary directly with plain strings.
```

## Follow one failure through two layers {#trace-two-layers}

Let's trace what happens step by step for several different file states. Pay special attention to how `??` turns a failure at each stage into a sentinel value that the next stage handles uniformly.

For a **missing file**:
1. `std.sys.Fs.read_text("limit.txt")` fails with `std.sys.IoError`.
2. `?? ""` catches that failure and produces the empty string `""`.
3. `parse("")` calls `std.num.parse_u64("")`, which fails.
4. `?? 0` catches that parse failure and produces `0`.
5. `0` fails the range guard `n >= 1 && n <= 100`, so `parse` returns `20`.

Now compare that with a file containing `"0"`, `" 7\n"`, or `"seven"`:

| File state | `read_text` result | `raw` passed to `parse` | `raw.trim()` | `parse_u64(...) ?? 0` | Range guard `1..=100` | Final `limit()` |
| --- | --- | --- | --- | --- | --- | --- |
| *(absent)* | fails (`IoError`) | `""` | `""` | `0` (fallback) | `false` | `20` |
| `"0"` | ok (`"0"`) | `"0"` | `"0"` | `0` (parsed) | `false` | `20` |
| `" 1\n"` | ok (`" 1\n"`) | `" 1\n"` | `"1"` | `1` (parsed) | `true` | `1` |
| `" 7\n"` | ok (`" 7\n"`) | `" 7\n"` | `"7"` | `7` (parsed) | `true` | `7` |
| `"100"` | ok (`"100"`) | `"100"` | `"100"` | `100` (parsed) | `true` | `100` |
| `"101"` | ok (`"101"`) | `"101"` | `"101"` | `101` (parsed) | `false` | `20` |
| `"seven"` | ok (`"seven"`) | `"seven"` | `"seven"` | `0` (fallback) | `false` | `20` |

Notice why `0` is a safe sentinel for `?? 0`: because `0` is outside the valid interval `1..=100`, a parse failure and a literal `"0"` converge to the exact same default `20`. If `0` *were* a valid setting, using `?? 0` would be a bug—you would instead handle the `Option` or `Result` explicitly with `try { ... } catch { ... }`.

### Scoping `MemFs` in the test {#config-memfs-scope}

In `test "a local override"`, `provide { std.sys.MemFs } { ... }` scopes a fresh in-memory filesystem. The first `assert limit() == 20` sees no file. Then `std.sys.write_text("limit.txt", " 7\n")?` writes into that same `MemFs`, so the second `assert limit() == 7` observes the override. If you moved the second `assert` into a *separate* `provide { std.sys.MemFs } { ... }` block, it would see an empty filesystem again and return `20`.

## Make the tradeoff explicit {#config-tradeoff}

The `?? ""` fallback in `limit()` deliberately erases *why* the read failed—whether `"limit.txt"` was missing, permission was denied, or the disk threw an I/O error. For a non-critical display preference, silently falling back to `20` is a thoughtful product choice.

For a setting that protects a resource (such as a rate limit or memory cap), silently swallowing an I/O error could hide an operational outage. Suppose you try to propagate the read error with `?`, without updating the function signature.

**This code does not compile!**

```blood title="bad.blood" status="compile-error"
namespace settings

pub fn strict_limit() -> u64 needs { std.sys.Fs } {
    let raw = std.sys.Fs.read_text("limit.txt")?
    parse(raw)
}
```

Blood rejects this with `unhandled_failure`: `std.sys.Fs.read_text` can fail with `std.sys.IoError`, and `strict_limit` used `?` without declaring `fails { std.sys.IoError }` (and `std.Malformed` if decoding invalid UTF-8).

```terminal
error[unhandled_failure]: unhandled failure `std.sys.IoError` propagated by `?`
  --> bad.blood:4:15
  help: add `fails { std.sys.IoError }` to `strict_limit`, or handle it with `??` or `try ... catch`
```

### The stricter version {#config-strict-version}

Adding the `fails` clause makes the error contract explicit in the signature while keeping the pure `parse` fallback for malformed numbers:

```blood title="src/strict_settings.blood"
namespace settings

pub fn strict_limit() -> u64
    needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed } {
    let raw = std.sys.Fs.read_text("limit.txt")?
    parse(raw)
}

test "strict limit propagates missing file" {
    provide { std.sys.MemFs } {
        let missing = try {
            let _ = strict_limit()?
            false
        } catch {
            std.sys.IoError { .. } => true,
            _ => false,
        }
        assert missing

        std.sys.write_text("limit.txt", "seven")?
        assert strict_limit()? == 20

        std.sys.write_text("limit.txt", "42")?
        assert strict_limit()? == 42
    }
}
```

Compare the two signatures side by side:

- `pub fn limit() -> u64 needs { std.sys.Fs }` — *never fails*; always produces a valid limit in `1..=100`.
- `pub fn strict_limit() -> u64 needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed }` — *propagates I/O and encoding errors* to the caller, while still normalizing malformed numbers to `20`.

In Blood, the signature alone tells every caller which policy they are opting into.

## Acceptance cases {#config-acceptance}

| File | Expected limit |
| --- | --- |
| absent | 20 |
| `" 1\n"` | 1 |
| `"100"` | 100 |
| `"101"` | 20 |
| `"seven"` | 20 |

Add the two missing examples (`" 1\n"` and `"seven"`) to the pure test `test "edges of the interval"`. Then change the default from `20` to `25` in one place and check whether you accidentally changed the valid interval `1..=100`.

## Checkpoint {#config-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "config-0",
      "kind": "concept",
      "prompt": "Which function can you test with just a string?",
      "options": [
        {
          "id": "a",
          "label": "parse"
        },
        {
          "id": "b",
          "label": "limit"
        },
        {
          "id": "c",
          "label": "read_text"
        }
      ],
      "correctId": "a",
      "explanation": "Only `parse` has no `needs` clause and accepts raw text directly, so it can be tested without any filesystem provider."
    },
    {
      "id": "config-1",
      "kind": "concept",
      "prompt": "What does a fresh `MemFs` contain from the last test?",
      "options": [
        {
          "id": "a",
          "label": "Its last write."
        },
        {
          "id": "b",
          "label": "None of its files."
        },
        {
          "id": "c",
          "label": "A snapshot of the host."
        }
      ],
      "correctId": "b",
      "explanation": "Each `provide { std.sys.MemFs }` scope starts with its own fresh, empty state."
    },
    {
      "id": "config-2",
      "kind": "compile",
      "prompt": "If you replace `?? \"\"` with `?` inside `limit()` without changing its signature `pub fn limit() -> u64 needs { std.sys.Fs }`, what happens?",
      "options": [
        {
          "id": "a",
          "label": "It compiles and returns `0` when the file is missing."
        },
        {
          "id": "b",
          "label": "It fails to compile with `unhandled_failure` because `limit` has no `fails` clause."
        },
        {
          "id": "c",
          "label": "It compiles, but panics at runtime if `limit.txt` does not exist."
        }
      ],
      "correctId": "b",
      "explanation": "Propagating a failure with `?` requires the enclosing function to declare the error type in `fails { ... }` (except inside `test` blocks, which infer `fails`)."
    }
  ]
}
```

```challenge
{
  "id": "edit-config",
  "filename": "config.blood",
  "prompt": "Replace the host with a filesystem held in memory.",
  "starterCode": "provide { std.sys.Host } {",
  "solutionCode": "provide { std.sys.MemFs } {",
  "note": "Select std.sys.MemFs inside provide.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Select std.sys.MemFs inside provide."
    }
  ]
}
```
