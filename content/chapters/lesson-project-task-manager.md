---
title: Project: persistent task manager
subtitle: A task manager is a good way to separate a domain model from the filesystem.
readTime: 14 MIN READ
---

## The mental model {#task-manager-mental-model}

Everything in Chapter 08 comes together when you build a small stateful application that persists data to disk. A task manager is the ideal proving ground because it has two cleanly separable halves:

1. **The pure domain model:** What is a `Task`? How many tasks remain unfinished? What happens when you mark a task done twice? How does a list of tasks serialize to text and parse back? None of these questions need an operating system.
2. **The persistence boundary:** Saving the serialized text to a file (`save_tasks`) and reading it back (`load_tasks`). These functions declare `needs { std.sys.Fs }` and explicit `fails` clauses, and nothing in the domain model knows they exist.

By keeping the domain model pure and pushing `std.sys.Fs` to the edge, you can unit-test every rule with plain values, test full save/load round trips in microseconds with `std.sys.MemFs`, and wire `std.sys.Host` in a three-line `main`.

## Work through the example {#task-manager-example}

Start with the smallest pure core: a `Task` struct and a `remaining` function that counts how many tasks are not yet done.

```blood snippet="lesson_project_task_manager.blood"
```

Notice how `remaining` borrows the slice `[Task]` read-only (`for task in tasks`), declares no `needs`, and declares no `fails`. Even before you design a file format, the core invariant—counting unfinished work—is already tested.

## Growing the pure domain model {#task-manager-domain}

Now extend `Task` with an `id: u64` and a `title: str`, add an idempotent `mark_done` operation, and write pure `serialize` / `parse_tasks` helpers. Keeping serialization pure means you can test malformed lines without creating a single file.

```blood title="src/tasks_core.blood"
namespace tasks

@derive(Eq, Show)
pub struct Task {
    id: u64,
    title: str,
    done: bool,
}

pub fn remaining(tasks: [Task]) -> u64 {
    let n: u64 = 0
    for task in tasks {
        if !task.done { n = n + 1 }
    }
    n
}

pub fn mark_done(mut tasks: Vec<Task>, target_id: u64) -> bool {
    let changed = false
    for task in mut tasks {
        if task.id == target_id && !task.done {
            task.done = true
            changed = true
        }
    }
    changed
}

pub fn serialize(tasks: [Task]) -> str {
    let out = ""
    for task in tasks {
        let flag = if task.done { "1" } else { "0" }
        out.push("${task.id}|$flag|${task.title}\n")
    }
    out
}

@derive(Copy, Eq, Show)
pub struct ParseError { line: u64 }

pub fn parse_tasks(raw: str) -> Vec<Task> fails { ParseError } {
    let result: Vec<Task> = Vec.new()
    let line_no: u64 = 0
    for line in raw.lines() {
        line_no = line_no + 1
        let trimmed = line.trim()
        if trimmed.len() == 0 { continue }
        let parts = trimmed.split("|")
        if parts.len() != 3 { fail ParseError { line: line_no } }
        let id = try { std.num.parse_u64(parts[0])? } catch { _ => fail ParseError { line: line_no } }
        let done = match parts[1] {
            "1" => true,
            "0" => false,
            _ => fail ParseError { line: line_no },
        }
        result.push(Task { id, title: parts[2].clone(), done })
    }
    result
}
```

### Tracing a full task lifecycle {#task-manager-trace}

Trace a two-task list through completion, idempotent repetition, and serialization:

| Step | Operation | Task 1 (`Write docs`) | Task 2 (`Run tests`) | Return / `remaining` |
| --- | --- | --- | --- | --- |
| 1 | Initial `Vec<Task>` | `done: false` | `done: false` | `remaining == 2` |
| 2 | `mark_done(mut list, 1)` | `done: true` | `done: false` | returns `true`; `remaining == 1` |
| 3 | `mark_done(mut list, 1)` again | `done: true` | `done: false` | returns `false`; `remaining == 1` |
| 4 | `serialize(list)` | `"1\|1\|Write docs\n2\|0\|Run tests\n"` | — | pure `str` |
| 5 | `parse_tasks(text)?` | `done: true` | `done: false` | `remaining == 1` |

Because Step 3 returns `false` and leaves `remaining` at `1`, repeating the same completion command is safely idempotent.

## Adding the persistence boundary {#task-manager-persistence}

Now wrap the pure `serialize` and `parse_tasks` functions in two thin filesystem adapters. Notice how every capability and failure is visible in the signature:

```blood title="src/tasks_store.blood"
namespace tasks

pub fn save_tasks(path: str, tasks: [Task])
    needs { std.sys.Fs } fails { std.sys.IoError } {
    let text = serialize(tasks)
    std.sys.write_text(path, text)?
}

pub fn load_tasks(path: str) -> Vec<Task>
    needs { std.sys.Fs } fails { std.sys.IoError, std.Malformed, ParseError } {
    let raw = std.sys.Fs.read_text(path)?
    parse_tasks(raw)?
}
```

### What happens if you hide the effect or drop the failure? {#task-manager-compile-error}

Suppose someone writes `save_tasks` and forgets `needs { std.sys.Fs }`, or tries to smuggle `provide { std.sys.Host }` inside `save_tasks` so callers do not have to think about storage.

**This code does not compile!**

```blood title="bad.blood" status="compile-error"
namespace tasks

pub fn save_tasks(path: str, tasks: [Task]) fails { std.sys.IoError } {
    provide { std.sys.Host } {
        std.sys.write_text(path, serialize(tasks))?
    }
}
```

Blood rejects this immediately with `service_wiring`:

```terminal
error[service_wiring]: `provide { std.sys.Host }` is only allowed in `main` or `test` roots
  --> bad.blood:4:15
  help: declare `needs { std.sys.Fs }` on `save_tasks` and let the caller provide a layer
```

Because `std.sys.Host` is strictly roots-only, a library module can never bypass your test harness. Only `main` (for production) and `test` blocks (for verification) decide which filesystem layer backs `std.sys.Fs`.

## Testing round trips, missing files, and malformed input {#task-manager-tests}

With `std.sys.MemFs`, you can test all three persistence scenarios—round trip, absent file, and corrupted file—with zero temporary directories:

```blood title="src/tasks_tests.blood"
namespace tasks

test "save and load round trip" {
    provide { std.sys.MemFs } {
        let items: Vec<Task> = Vec.new()
        items.push(Task { id: 1, title: "Write docs", done: false })
        items.push(Task { id: 2, title: "Run tests", done: false })

        assert mark_done(mut items, 1)
        assert !mark_done(mut items, 1)
        assert remaining(items) == 1

        save_tasks("tasks.db", items)?
        let reloaded = load_tasks("tasks.db")?
        assert remaining(reloaded) == 1
        assert reloaded.len() == 2
    }
}

test "missing file fails cleanly" {
    provide { std.sys.MemFs } {
        let missing = try {
            let _ = load_tasks("missing.db")?
            false
        } catch {
            std.sys.IoError { .. } => true,
            _ => false,
        }
        assert missing
    }
}

test "malformed line reports line number" {
    provide { std.sys.MemFs } {
        std.sys.write_text("bad.db", "1|1|Good\nbroken-line\n")?
        let outcome = try {
            let _ = load_tasks("bad.db")?
            0
        } catch {
            ParseError { line } => line,
            _ => 0,
        }
        assert outcome == 2
    }
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Wiring `main` Once at the Root"
In your real CLI entry point, you wire `std.sys.Host` once at the top of `main`:
`pub fn main() -> u8 { provide { std.sys.Host } { ... } }`
Everything inside `main` runs against the real disk and terminal, while every unit and integration test runs against `std.sys.MemFs` and `std.sys.Stdio.Capture`. Not a single line of `tasks` changes between test and production.
```

## Practice independently {#task-manager-practice}

Add an identifier and a title to `Task`. Mark a single task done by ID. Repeat the command and verify the remaining count changes only once. Then serialize the list, reload it from `MemFs`, and check the count again.

For an extra stretch, add a `print_summary(path: str) needs { std.sys.Fs, std.sys.Stdio }` helper that loads `"tasks.db"` (treating a missing file as `0` tasks) and prints `"$n remaining"`, then test it with `provide { std.sys.MemFs, std.sys.Stdio.Capture }`.

## Check your understanding {#task-manager-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "project-task-manager-concept",
      "kind": "concept",
      "prompt": "Which test exercises persistence independently of host data?",
      "options": [
        {
          "id": "a",
          "label": "A test that reads an arbitrary existing user file."
        },
        {
          "id": "b",
          "label": "A round trip that uses a fresh `MemFs` provider."
        },
        {
          "id": "c",
          "label": "A test that skips `load_tasks` and only checks `remaining`."
        }
      ],
      "correctId": "b",
      "explanation": "A round trip inside `provide { std.sys.MemFs }` tests both `save_tasks` and `load_tasks` against a fresh, isolated filesystem without touching host files."
    },
    {
      "id": "project-task-manager-parse",
      "kind": "concept",
      "prompt": "Why keep `serialize` and `parse_tasks` free of `needs { std.sys.Fs }`?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood forbids calling `parse_tasks` from inside a function that has `needs { std.sys.Fs }`."
        },
        {
          "id": "b",
          "label": "So formatting and malformed-input edge cases can be tested directly on strings without any filesystem provider."
        },
        {
          "id": "c",
          "label": "Because `str` values cannot be passed across a `provide` boundary."
        }
      ],
      "correctId": "b",
      "explanation": "Pure functions can always be called from effectful functions, and keeping parsing pure lets you verify every formatting and error case directly on strings."
    },
    {
      "id": "project-task-manager-host",
      "kind": "compile",
      "prompt": "Where is `provide { std.sys.Host } { ... }` allowed when wiring the task manager for real disk storage?",
      "options": [
        {
          "id": "a",
          "label": "Inside `save_tasks` and `load_tasks`."
        },
        {
          "id": "b",
          "label": "Only at program roots (`main` and `test`); library helpers fail with `service_wiring`."
        },
        {
          "id": "c",
          "label": "Anywhere, as long as `std.sys.Fs` is also listed in `needs`."
        }
      ],
      "correctId": "b",
      "explanation": "`std.sys.Host` is roots-only. Library helpers declare `needs { std.sys.Fs }` so `main` can provide `Host` while tests provide `MemFs`."
    }
  ]
}
```

```challenge
{
  "id": "project-task-manager-edit",
  "filename": "lesson_project_task_manager.blood",
  "prompt": "Repair line 6 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_project_task_manager\n\nstruct Task { done: bool }\nfn remaining(tasks: [Task]) -> u64 {\n    let n: u64 = 0\n    for task in tasks { if task.done == true { n = n + 1 } }\n    n\n}\n\ntest \"unfinished tasks\" { assert remaining([Task { done: true }, Task { done: false }]) == 1 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Build the task count first. Extend the model with IDs, then write save and load using explicit Fs dependencies and a MemFs test. Test malformed files, missing files and a complete save/load round trip.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_project_task_manager.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 6 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_project_task_manager.blood"
}
```
