---
title: Channels and message passing
subtitle: Send values from one task to another through a linear channel, and close both ends on every path.
readTime: 13 MIN READ
---

## Why a channel

Two tasks often need to pass values. Shared memory makes you choose between a lock and a copy. A **channel** is a queue with two ends: one task sends, another receives. The queue does the handover, so the two tasks never touch the same memory.

In Blood a channel is a **linear** value. Linear means the compiler counts every use: a channel must be released exactly once, and a sink must be shared and then released. That rule removes the classic bug where one side keeps a channel open and the other side waits for ever.

The search tool you are building uses this shape: one task walks folders and sends each file path, while other tasks read paths and search them.

## Try the example

```blood snippet="lesson_channels.blood"
```

The test wires the deterministic layer first:

```blood title="src/lesson_channels.blood"
provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
```

`Tasks.Deterministic` runs forks on fibers instead of threads, and `SimClock` advances virtual time. The same code compiles for a native build, where you provide `std.tasks.PoolTasks` instead.

### The two ends

| Value | Made by | Rule |
| --- | --- | --- |
| `ch` (`std.sync.Channel<u64>`) | `std.sync.Channel.new<u64>(4)` | Must be released with `std.sync.Channel.release(move ch)` |
| `sink` (`std.sync.Sink<u64>`) | `ch.sink()` | Must be released too |
| `s` (a shared sink) | `std.sync.Sink.share(sink)` inside the task | Must be released inside that task |

The capacity `4` is the number of values the queue holds before `send` blocks. Pass `0` for an unbounded queue.

### Why the producer task returns no failure

```blood title="src/lesson_channels.blood"
let producer = fork {
    let s = std.sync.Sink.share(sink)
    assert s.send(7).is_ok()
    assert s.send(9).is_ok()
    std.sync.Sink.release(move s)
}
```

`send` fails when the channel is closed. A `?` inside a fork arm would try to leave the arm early, and Blood refuses that: an arm is its own task, so it cannot return from the enclosing function. The test therefore checks `is_ok()` inside the arm. The receiver handles the other direction:

```blood title="src/lesson_channels.blood"
let a = ch.recv() ?? 0u64
```

`recv` fails with `std.sync.ChannelClosed`. `?? 0u64` turns a closed channel into a value here, and the assertion then decides whether the test passes.

### Join before release

```blood title="src/lesson_channels.blood"
std.tasks.Task.join_ok(move producer)
std.sync.Sink.release(move sink)
std.sync.Channel.release(move ch)
```

The task handle is linear too, so `join_ok` consumes it. The releases come after the join, because the task still holds a shared view of the sink until it ends. Releasing first is refused with `live_view`.

## When an end is never released

Delete the two `release` lines and Blood refuses the file:

```blood title="bad_leak.blood" status="compile-error"
namespace lesson_channels

test "forgets to release" {
    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
        let ch = std.sync.Channel.new<u64>(4)
        let sink = ch.sink()
        scope {
            let v = ch.recv() ?? 0u64
            assert v == 0
        }
    }
}
```

Blood reports `linear_not_consumed` for `sink`: a linear value must be consumed exactly once. The same message appears for `ch` if only the sink is released. The hint names the two ways out: hand the value to the function that consumes it, or return it.

```deep-dive label="CONCEPT DEEP DIVE" title="A closed channel is a failure, not a hang"
`recv` on a channel whose senders are gone fails with `std.sync.ChannelClosed` instead of blocking for ever. `try_recv` goes further: it never blocks, and returns `.Err(.Empty)` when the queue is empty. Use `try_recv` in a loop when one task must also check `scope_token().is_cancelled()`.
```

## Practice independently

1. Change the capacity from `4` to `0`. Run the test. Explain why the result does not change.
2. Send four values instead of two, and receive them into a `Vec<u64>`. Assert the order.
3. Delete only `std.sync.Channel.release(move ch)` and read the error. Which line does the compiler point to?
4. Write down, in one sentence, what the test would do if `recv` blocked on a closed channel.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "channels-linear",
      "kind": "concept",
      "prompt": "Why must a channel be released with `std.sync.Channel.release(move ch)`?",
      "options": [
        {
          "id": "a",
          "label": "The channel is linear, so the compiler counts its uses and requires exactly one consumption."
        },
        {
          "id": "b",
          "label": "Because `release` flushes buffered values to disk."
        },
        {
          "id": "c",
          "label": "Because a channel cannot be dropped at the end of a function."
        }
      ],
      "correctId": "a",
      "explanation": "Linear values must be consumed exactly once. `release` is the function that consumes a channel."
    },
    {
      "id": "channels-early-exit",
      "kind": "compile",
      "prompt": "Why is `s.send(7)?` refused inside a `fork` arm?",
      "options": [
        {
          "id": "a",
          "label": "The arm is its own task, so `?` would have to leave that task early; Blood refuses the jump."
        },
        {
          "id": "b",
          "label": "Because `send` cannot fail."
        },
        {
          "id": "c",
          "label": "Because `?` is not allowed inside a `scope`."
        }
      ],
      "correctId": "a",
      "explanation": "Each arm runs as its own task. Its failure must be held inside the arm or returned as the arm's value."
    },
    {
      "id": "channels-order",
      "kind": "trace",
      "prompt": "The producer sends `7` and then `9`. What do `a` and `b` hold after the two `recv` calls?",
      "options": [
        {
          "id": "a",
          "label": "`a` is `7` and `b` is `9`, because a channel is first in, first out."
        },
        {
          "id": "b",
          "label": "`a` is `9` and `b` is `7`, because the last value wins."
        },
        {
          "id": "c",
          "label": "Both are `0`, because `??` always replaces the value."
        }
      ],
      "correctId": "a",
      "explanation": "A channel is a FIFO queue. `??` only replaces a value when `recv` fails."
    }
  ]
}
```

```challenge
{
  "id": "channels-edit",
  "filename": "lesson_channels.blood",
  "prompt": "The sink is never released. Add the missing line that releases the shared sink inside the producer task.",
  "starterCode": "let producer = fork {\n    let s = std.sync.Sink.share(sink)\n    assert s.send(7).is_ok()\n    assert s.send(9).is_ok()\n}",
  "solutionCode": "let producer = fork {\n    let s = std.sync.Sink.share(sink)\n    assert s.send(7).is_ok()\n    assert s.send(9).is_ok()\n    std.sync.Sink.release(move s)\n}",
  "note": "The shared sink is linear, so the task that made it must consume it.",
  "hints": [
    "The call is `std.sync.Sink.release(move s)`.",
    "It goes inside the arms braces, after the last send."
  ],
  "passMessage": "The task now consumes its shared sink. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "std\\.sync\\.Sink\\.release\\(\\s*move\\s+s\\s*\\)",
      "message": "Add `std.sync.Sink.release(move s)` inside the task."
    }
  ]
}
```
