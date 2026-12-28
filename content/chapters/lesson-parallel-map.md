---
title: Project: count matches in parallel
subtitle: Turn a pure function into a data-parallel pass with `par_map`, keep the input order, and give the task system its layer.
readTime: 14 MIN READ
---

## The shape of the search loop

The search tool spends most of its time doing the same small job on many inputs: count how often the pattern occurs in one line. The lines do not depend on each other, and the count for line 1 does not change the count for line 2. That is **data parallelism**, the easiest kind to run at once.

Blood writes it as one call:

```blood title="src/lesson_parallel_map.blood"
let hits = std.tasks.par_map(lines, { line => count_ridge(line) })
```

`par_map` hands each item to a worker, keeps the results in input order, and joins every worker before it returns. You do not write a `scope`, a `fork`, or a join loop.

## Try the example

```blood snippet="lesson_parallel_map.blood"
```

### The pure part does the work

```blood title="src/lesson_parallel_map.blood"
fn count_ridge(line: str) -> u64 {
    let total: u64 = 0
    for word in line.split(" ") {
        if word == "ridge" { total = total + 1 }
    }
    total
}
```

`count_ridge` has no `needs` row and no `fails` row. It reads one line and returns a number. That is what lets `par_map` run it on any worker without extra setup.

### The map is the concurrent part

| Line | Meaning |
| --- | --- |
| `lines` (`Vec<str>`) | The inputs, unchanged |
| `{ line => count_ridge(line) }` | The work for one item |
| `hits` (`Vec<u64>`) | One result per input, in the order of `lines` |

The test asserts `hits[0] == 1`, `hits[1] == 0`, and `hits[2] == 3`. Any other order would make the result depend on timing, and Blood does not allow that.

### The task system needs a layer

`par_map` needs `std.tasks.Tasks`. A `test` block writes that layer itself:

```blood title="src/lesson_parallel_map.blood"
provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {
```

In a native build you provide `std.tasks.PoolTasks` instead, which runs the workers on OS threads. The code of `count_ridge` does not change between the two.

## When the layer is missing

Remove the `provide` block and the call has nowhere to get a task system:

```blood title="bad_no_layer.blood" status="compile-error"
namespace lesson_parallel_map

test "no layer" {
    let lines: Vec<str> = Vec.new()
    lines.push("ridge river")
    let hits = std.tasks.par_map(lines, { line => line.len() })
    assert hits[0] == 11
}
```

Blood reports `service_wiring`: this call needs `std.tasks.Tasks`, which the enclosing definition does not hold. The hint gives both fixes: write `needs { std.tasks.Tasks }` on a function that will receive the layer, or provide a layer at `main` or in the test.

```deep-dive label="CONCEPT DEEP DIVE" title="When the closure captures a value"
`{ line => count_ridge(line) }` captures nothing, so it can run on any worker. A closure that reads a local variable, such as a `needle: str` from the test, is a second-class callback: it borrows the stack frame of the caller for the length of the call. Blood accepts both forms inside `par_map`, because the call joins every worker before it returns. Keep the captured data small and read-only; the search tool passes the pattern as a parameter so each worker reads it directly.
```

## Practice independently

1. Add a fourth line `"river river river"` and one assertion for its count.
2. Change `count_ridge` to count any word you pass in. Write the new closure and check how you pass the word.
3. Print `std.tasks.Tasks.width()` inside the test. Run it under `Tasks.Deterministic` and explain the value.
4. Write one sentence that explains why `hits` does not need sorting after `par_map`.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "parallel-map-order",
      "kind": "concept",
      "prompt": "Two items take different time to count. What order does the `Vec` from `par_map` have?",
      "options": [
        {
          "id": "a",
          "label": "The order of the input items, not the order in which workers finished."
        },
        {
          "id": "b",
          "label": "The order in which the workers finished."
        },
        {
          "id": "c",
          "label": "Any order; the caller must sort it."
        }
      ],
      "correctId": "a",
      "explanation": "`par_map` keeps results in input order so the result cannot depend on timing."
    },
    {
      "id": "parallel-map-layer",
      "kind": "compile",
      "prompt": "A test calls `par_map` without a `provide` block. What does Blood report?",
      "options": [
        {
          "id": "a",
          "label": "`service_wiring`: the call needs `std.tasks.Tasks`, and nothing provides it."
        },
        {
          "id": "b",
          "label": "Nothing; the call runs on one thread."
        },
        {
          "id": "c",
          "label": "`test_engine_unavailable`, because `par_map` needs the VM."
        }
      ],
      "correctId": "a",
      "explanation": "Concurrency is an effect. A call that needs it must be given a layer, or must declare the need."
    },
    {
      "id": "parallel-map-pure",
      "kind": "concept",
      "prompt": "Why is `count_ridge` a good function to pass to `par_map`?",
      "options": [
        {
          "id": "a",
          "label": "It has no `needs` and no `fails`; it only reads its argument and returns a number."
        },
        {
          "id": "b",
          "label": "It uses a global counter to share progress between workers."
        },
        {
          "id": "c",
          "label": "It writes results into the input vector while other workers read it."
        }
      ],
      "correctId": "a",
      "explanation": "Work that needs nothing and changes nothing can run on any worker in any order."
    }
  ]
}
```

```challenge
{
  "id": "parallel-map-edit",
  "filename": "lesson_parallel_map.blood",
  "prompt": "The test calls `par_map` without a task layer. Add the `provide` block around the test body.",
  "starterCode": "test \"counts per line\" {\n    let lines: Vec<str> = Vec.new()\n    lines.push(\"ridge river\")\n    let hits = std.tasks.par_map(lines, { line => count_ridge(line) })\n    assert hits[0] == 1\n}",
  "solutionCode": "test \"counts per line\" {\n    provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } {\n        let lines: Vec<str> = Vec.new()\n        lines.push(\"ridge river\")\n        let hits = std.tasks.par_map(lines, { line => count_ridge(line) })\n        assert hits[0] == 1\n    }\n}",
  "note": "A `provide` block supplies the task system to everything inside it.",
  "hints": [
    "The layer names are `std.tasks.Tasks.Deterministic` and `std.tasks.SimClock`.",
    "The closing brace of `provide` goes before the closing brace of the test."
  ],
  "passMessage": "The test now provides the task system. Run blood test locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "provide\\s*\\{\\s*std\\.tasks\\.Tasks\\.Deterministic\\s*,\\s*std\\.tasks\\.SimClock\\s*\\}\\s*\\{",
      "message": "Wrap the test body in `provide { std.tasks.Tasks.Deterministic, std.tasks.SimClock } { ... }`."
    }
  ]
}
```
