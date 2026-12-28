---
title: Borrow, mutate or move?
subtitle: Choose a parameter by asking what the caller should be able to do after the call.
readTime: 10 MIN READ
---

## One notebook, three requests {#one-notebook}

A ranger asks to read a log, add an entry, or take the log to the archive. Each request needs a different level of authority over the notebook. Before reading a function's body in Blood, you can tell which authority it demands just by looking at its signature—and even better, you can tell just by looking at the **call site**.

```blood snippet="modes.blood"
```

In Blood, every parameter chooses one of three access modes:

| Parameter syntax | Call-site syntax | Access granted to callee | What the caller keeps afterward |
| --- | --- | --- | --- |
| `log: str` | `size(log)` | **Read borrow (`R`)** — inspect only | Full ownership (`R`, `W`, `O`) restored immediately |
| `mut log: str` | `stamp(mut log)` | **Exclusive borrow (`R + W`)** — inspect and edit in place | Full ownership of the updated value |
| `move log: str` | `archive(move log)` | **Ownership transfer (`R + W + O`)** — consume or store | Nothing (`⊗`); `log` is invalid until reassigned |

Notice that Blood puts `mut` and `move` at the **call site** as well as in the function signature. When you read `stamp(mut log)` in a code review, you do not have to jump to `stamp`'s definition to know that `log` may change. When you read `archive(move log)`, you know immediately that `log` has been handed away.

## Trace the caller {#trace-the-caller}

Walk through `test "three permissions"` line by line and watch how the permissions on `log` and `saved` evolve:

| Step | Statement | `log` permissions | `saved` permissions | What happened |
| --- | --- | --- | --- | --- |
| 1 | `let log = "A"` | `R`, `W`, `O` | — | `log` owns `"A"` |
| 2 | `assert size(log) == 1` | `R` during call → `R`, `W`, `O` | — | `size` borrowed `log` read-only; caller kept ownership |
| 3 | `stamp(mut log)` | Locked during call → `R`, `W`, `O` | — | `stamp` had exclusive write access and appended `"!"` |
| 4 | `let saved = archive(move log)` | `⊗` (moved) | `R`, `W`, `O` | Ownership transferred to `archive`, then returned into `saved` |
| 5 | `assert saved == "A!"` | `⊗` (moved) | `R`, `W`, `O` | `saved` now owns `"A!"` |

The final function returns its input, but returning a moved parameter does **not** restore the caller's old binding. The returned value belongs to `saved`, and `log` remains empty (`⊗`) until you assign a new value to it.

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Borrowing vs. Moving in Memory",
  "subtitle": "Watch how `size(log)` borrows a dashed read-only view while `archive(move log)` transfers ownership to `saved`.",
  "code": "fn size(s: [u8]) -> u64 { s.len() }\nfn archive(move s: Vec<u8>) -> Vec<u8> { move s }\n\npub fn main() {\n    let log: Vec<u8> = b\"LOG\".to_vec()\n    let n = size(log)\n    let saved = archive(move log)\n}",
  "snapshots": [
    {
      "badge": "L1",
      "line": 6,
      "tone": "normal",
      "caption": "During `size(log)`, `s` holds a temporary read-only borrow (dashed arrow) to `log`'s heap bytes. `main` still owns `log`.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "log", "state": "owned", "pointsTo": "heap_log" }
          ]
        },
        {
          "name": "size",
          "vars": [
            { "name": "s", "state": "borrowed", "pointsTo": "heap_log" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_log", "label": "Vec<u8>", "cells": ["L", "O", "G"], "state": "live" }
      ]
    },
    {
      "badge": "L2",
      "line": 7,
      "tone": "ok",
      "caption": "After `archive(move log)` returns into `saved`, `saved` owns the exact same heap buffer with zero copies, and `log` is invalidated (`⊗`).",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "log", "state": "moved" },
            { "name": "saved", "state": "owned", "pointsTo": "heap_log" }
          ]
        }
      ],
      "heap": [
        { "id": "heap_log", "label": "zero-copy transfer", "cells": ["L", "O", "G"], "state": "live" }
      ]
    }
  ]
}
```

### This code does not compile: reading after `move` {#modes-use-after-move}

If you try to read `log` after `archive(move log)`, Blood rejects the program at compile time with `use_after_move`:

```blood title="bad_use_after_move.blood" status="compile-error"
namespace records

priv fn archive(move log: str) -> str { log }

test "cannot read moved log" {
    let log = "A!"
    let saved = archive(move log)
    assert log == "A!"      // ERROR [use_after_move]: `log` was moved above
    assert saved == "A!"
}
```

Moving `assert log == "A!"` to the line **before** `archive(move log)` fixes the error, because `log` still owns its text prior to the transfer. You can also reuse the variable name by assigning a fresh owner (`log = "B"`), which refills the slot and restores `R`, `W`, and `O`.

### This code does not compile: exceeding a read borrow {#modes-exceed-read}

A read parameter (`log: str`) gives the callee `R` permission only—never `W` and never `O`. Attempting to mutate a read parameter triggers `cannot_mutate_immutable_borrow`, and attempting to move out of a read parameter into a sink triggers `moved_read_param`:

```blood title="bad_read_param.blood" status="compile-error"
namespace records

priv fn broken_stamp(log: str) {
    log.push("!")           // ERROR [cannot_mutate_immutable_borrow]: `log` is a read borrow
}

priv fn broken_store(mut box_list: Vec<str>, log: str) {
    box_list.push(move log) // ERROR [moved_read_param]: cannot move out of a read borrow
}
```

To fix `broken_stamp`, change the parameter to `mut log: str` and pass `mut log` at the call site. To fix `broken_store`, either take `move log: str` so the caller explicitly surrenders ownership, or clone the text (`box_list.push(log.clone())`) if the caller needs to keep its copy.

## Call-site rules and evaluation order {#call-site-rules}

Four small rules govern how Blood checks arguments at every call site:

1. **Method receivers are the one shorthand for `mut`.** The dot in `log.push("!")` hides a deliberate convenience: a mutating method borrows its receiver exclusively without writing `mut` before `log`. Ordinary function arguments like `stamp(mut log)` still require `mut` explicitly.
2. **Direct receiver `mut` evaluates arguments first.** Writing `v.push(v.len())` compiles cleanly even though `push` mutates `v` and `v.len()` reads `v`. Blood evaluates the arguments (`v.len()`) before activating the exclusive borrow on the receiver `v`.
3. **Aliasing two arguments is refused.** Passing the same place twice when either parameter is `mut`—such as `merge(mut a, a)` or `swap(mut a, mut a)`—triggers `call_aliases` or `aliased_call_arguments`, because a place cannot be exclusively mutated and read (or mutated twice) at the same time.
4. **Array literals build owned temporaries.** Even if `total` takes a read-only slice `[T]`, calling `total([r])` moves a non-`Copy` `r` because `[r]` first constructs an owned `[T; 1]` temporary before borrowing it as `[T]`.

```deep-dive label="DESIGN RATIONALE" title="Why Blood puts `mut` and `move` at the call site"
In C++, `stamp(log)` looks identical whether `stamp` takes `log` by value, by `const&`, or by mutable `&`. In Rust, `stamp(&mut log)` marks mutation at the call site, but `archive(log)` looks identical to a `Copy` pass unless you know whether `log`'s type implements `Copy`. Blood makes **both** state changes visible where the call happens: bare `x` is a read borrow, `mut x` is an exclusive write borrow, and `move x` is a permanent hand-off. You can audit mutation and ownership transfers by scanning a single function body.
```

## Decide when to clone {#decide-when-to-clone}

If two rangers genuinely need independent editable copies of the same notebook, create `let backup = log.clone()` before transferring the original:

```blood title="clone_before_archive.blood"
namespace records

priv fn archive(move log: str) -> str { log }

test "independent backup" {
    let log = "A"
    let backup = log.clone()
    let saved = archive(move log)
    backup.push("?")
    assert saved == "A"
    assert backup == "A?"
}
```

Altering `backup` leaves `saved` untouched because `.clone()` created a second independent owner. Keep in mind that a clone costs work proportional to the size of the data—a function that merely inspects or displays a log should borrow it (`log: str`) instead of asking for an owned copy.

## Design from the last use {#design-from-last-use}

When designing a pipeline of functions, start by drawing a line after the **last point** where the caller still needs to read or edit a value. Everything above that line should borrow (`x` or `mut x`); only a consumer after that line should take `move x`.

Consider three functions operating on a shipping label:

| Function | Needs to mutate? | Caller still needs label afterward? | Idiomatic signature |
| --- | --- | --- | --- |
| `print_label` | No | Yes | `fn print_label(label: str)` |
| `correct_spelling` | Yes | Yes | `fn correct_spelling(mut label: str)` |
| `submit_final` | Consumes into queue | No (past last use) | `fn submit_final(move label: str)` |

If you accidentally give `print_label` a `move` parameter, every caller that wants to keep using the label is forced to call `.clone()` just to print it. Choosing the least-powerful parameter mode keeps your API fast and ergonomic.

## Checkpoint {#checkpoint-modes}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "modes-0",
      "kind": "concept",
      "prompt": "Which name owns the text at the end of `test \"three permissions\"`?",
      "options": [
        {
          "id": "a",
          "label": "log"
        },
        {
          "id": "b",
          "label": "Both"
        },
        {
          "id": "c",
          "label": "saved"
        }
      ],
      "correctId": "c",
      "explanation": "The return value gets a new owner (`saved`), and `log` remains moved (`⊗`) until reassigned."
    },
    {
      "id": "modes-1",
      "kind": "concept",
      "prompt": "Which operation needs to edit the caller’s text?",
      "options": [
        {
          "id": "a",
          "label": "stamp"
        },
        {
          "id": "b",
          "label": "size"
        },
        {
          "id": "c",
          "label": "A read-only display"
        }
      ],
      "correctId": "a",
      "explanation": "Only `stamp(mut log)` takes an exclusive mutable borrow to write through the caller’s binding."
    },
    {
      "id": "modes-2",
      "kind": "compile",
      "prompt": "What happens if a function declared as `fn store(mut list: Vec<str>, item: str)` tries to run `list.push(move item)`?",
      "options": [
        {
          "id": "a",
          "label": "It compiles and automatically clones `item`."
        },
        {
          "id": "b",
          "label": "Compile error `moved_read_param`: `item` is a read borrow and cannot be moved into `list`."
        },
        {
          "id": "c",
          "label": "It compiles, and the caller's variable is silently invalidated."
        }
      ],
      "correctId": "b",
      "explanation": "A plain parameter `item: str` grants Read (`R`) permission only. To push it into `list`, either change the parameter to `move item: str` or explicitly push `item.clone()`."
    }
  ]
}
```

```challenge
{
  "id": "edit-modes",
  "filename": "modes.blood",
  "prompt": "Transfer the log into the archive.",
  "starterCode": "let saved = archive(log)",
  "solutionCode": "let saved = archive(move log)",
  "note": "Place move before log.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Place move before log."
    }
  ]
}
```
