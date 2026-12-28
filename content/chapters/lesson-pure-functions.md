---
title: Pure computation and effects
subtitle: A pure computation derives its result from its inputs and does not need an operating-system service.
readTime: 10 MIN READ
---

## The mental model {#pure-mental-model}

Every program eventually interacts with the outside world: it reads files, checks the clock, inspects environment variables, or writes to standard output. Yet most of the *interesting* logic in an application—deciding whether a booking fits, computing a discount, validating a configuration value, or counting unfinished tasks—does not need the operating system at all.

In Blood, this distinction is not just a style guideline; it is enforced by the type system. A function without a `needs { ... }` clause is **statically pure**: its result depends only on its arguments, and the compiler guarantees it cannot reach out to the filesystem, the system clock, random number generators, or standard I/O.

Separating pure computation from side effects gives you a clean architecture often called **functional core, imperative shell**:

- **Pure core:** Business rules take plain data as arguments and return plain values. They have no `needs` clause and can be tested with simple `assert` calls in microseconds.
- **Explicit boundary:** Thin edge functions declare `needs { std.sys.Fs }` or `needs { std.sys.Clock }`, fetch the raw inputs from the environment, and hand them to the pure core.

```deep-dive label="CONCEPT DEEP DIVE" title="Why Static Purity Matters"
In languages without effect tracking, a function like `available(used: u64, capacity: u64) -> bool` could secretly read a config file or check the current date before returning. That hidden dependency makes tests flaky and forces you to set up temporary files or mock clocks just to verify a `<` comparison. In Blood, the absence of `needs` in a function's signature is a compiler-verified promise: no hidden I/O, no ambient state, and deterministic results every time.
```

## Work through the example {#pure-example}

Calculate whether a reservation is permitted from a supplied occupancy count. Because both `used` and `capacity` are passed directly as arguments, `available` needs no services, and the test does not depend on a real clock, file, or server.

```blood snippet="lesson_pure_functions.blood"
```

Notice how `available` reads like a mathematical specification: `used < capacity`. When 4 of 5 seats are taken, one seat remains and `available(4, 5)` returns `true`. When all 5 seats are taken, `available(5, 5)` returns `false`.

### Tracing the boundary cases {#pure-trace-table}

When testing a pure function, you do not need to spin up a test harness—you can enumerate the boundary inputs directly in a trace table and turn every row into an assertion:

| `used` | `capacity` | `used < capacity` | Meaning |
| --- | --- | --- | --- |
| `0` | `0` | `false` | Zero capacity never admits a reservation |
| `0` | `5` | `true` | Empty room accepts the first reservation |
| `4` | `5` | `true` | Exact final seat is still open |
| `5` | `5` | `false` | Room is full; no more reservations allowed |
| `6` | `5` | `false` | Over-booked state still refuses new entries |

Every row above is completely deterministic. Running the test on Monday morning or Friday night, on Linux or Windows, with or without a network connection, produces the exact same answer.

## What happens when a pure function reaches for a service? {#pure-compile-error}

Suppose someone tries to be "helpful" and have `available` read the room's capacity directly from a file on disk, without updating its signature.

**This code does not compile!**

```blood title="bad.blood" status="compile-error"
namespace lesson_pure_functions

fn available(used: u64) -> bool {
    let raw = std.sys.Fs.read_text("capacity.txt") ?? "0"
    let capacity = std.num.parse_u64(raw.trim()) ?? 0
    used < capacity
}
```

Blood rejects this with `service_wiring`: `available` calls `std.sys.Fs.read_text`, which requires the `std.sys.Fs` service, but `available` declared no `needs { std.sys.Fs }` clause. The compiler will not let a filesystem dependency sneak into a pure function.

```terminal
error[service_wiring]: call requires service `std.sys.Fs`, which is not in scope
  --> bad.blood:4:15
  help: add `needs { std.sys.Fs }` to `available`, or pass `capacity` as a parameter
```

Look closely at the compiler's two suggestions—they represent the fundamental design choice of this chapter:

1. **Keep the rule pure** by passing `capacity: u64` as a parameter to `available(used, capacity)`.
2. **Isolate the effect** in a thin wrapper that declares `needs { std.sys.Fs }`, reads the file, parses the number, and calls the pure `available` function.

### Keeping the effect at the boundary {#pure-boundary-wrapper}

Here is how the clean two-layer design looks in Blood:

```blood title="src/booking.blood"
namespace booking

pub fn available(used: u64, capacity: u64) -> bool {
    used < capacity
}

pub fn can_book_from_file(used: u64, path: str) -> bool needs { std.sys.Fs } {
    let raw = std.sys.Fs.read_text(path) ?? "0"
    let capacity = std.num.parse_u64(raw.trim()) ?? 0
    available(used, capacity)
}
```

Look at what this split achieves:

- `available` has **zero `needs`**. You can test every numeric edge case (`0`, `capacity - 1`, `capacity`, `u64` overflow edges) without touching `provide` or `MemFs`.
- `can_book_from_file` explicitly declares `needs { std.sys.Fs }`. Any caller reading its signature immediately sees that it reads from a filesystem—and in tests, you can run it against `std.sys.MemFs` without touching your disk.

## Practice independently {#pure-practice}

Test capacity zero and the exact final seat. Then sketch a caller that reads capacity from a file. Keep that dependency out of the function comparing the two numbers.

Try adding a second pure rule alongside `available`:

- `seats_left(used: u64, capacity: u64) -> u64` that returns `0` whenever `used >= capacity` (avoiding unsigned underflow).
- A thin boundary function `seats_left_from_file(used: u64, path: str) -> u64 needs { std.sys.Fs }` that reads the file and delegates the arithmetic to `seats_left`.

## Check your understanding {#pure-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "pure-functions-concept",
      "kind": "concept",
      "prompt": "Why supply occupancy as an argument?",
      "options": [
        {
          "id": "a",
          "label": "It guarantees that the entire application has no effects."
        },
        {
          "id": "b",
          "label": "The decision can be tested with any input without accessing storage."
        },
        {
          "id": "c",
          "label": "Blood does not allow functions to read files at all."
        }
      ],
      "correctId": "b",
      "explanation": "The decision can be tested with any input without accessing storage. A pure computation derives its result from its inputs and does not need an operating-system service. Keep business rules pure where practical, and put filesystem, randomness, and time at explicit boundaries."
    },
    {
      "id": "pure-functions-compile",
      "kind": "compile",
      "prompt": "What happens if a function with signature `fn check_expiry(created: u64) -> bool` calls `std.sys.Clock.now()` in its body?",
      "options": [
        {
          "id": "a",
          "label": "It compiles and automatically uses the host system clock."
        },
        {
          "id": "b",
          "label": "It fails to compile with `service_wiring` because `std.sys.Clock` is not in `needs`."
        },
        {
          "id": "c",
          "label": "It compiles in tests, but fails only in `blood build --release`."
        }
      ],
      "correctId": "b",
      "explanation": "A function without `needs { std.sys.Clock }` cannot call `std.sys.Clock.now()`. Either declare `needs { std.sys.Clock }` on the boundary function or pass `now: u64` as a plain parameter to keep `check_expiry` pure."
    },
    {
      "id": "pure-functions-boundary",
      "kind": "trace",
      "prompt": "Using `available(used, capacity)` (`used < capacity`), what does `available(0, 0)` return?",
      "options": [
        {
          "id": "a",
          "label": "`true`, because no seats are used yet."
        },
        {
          "id": "b",
          "label": "`false`, because `0 < 0` is false and a zero-capacity room has no seats."
        },
        {
          "id": "c",
          "label": "It traps at runtime because capacity cannot be zero."
        }
      ],
      "correctId": "b",
      "explanation": "`0 < 0` evaluates to `false`. Testing zero capacity catches off-by-one bugs like `used <= capacity`, which would wrongly allow a reservation when capacity is zero."
    }
  ]
}
```

```challenge
{
  "id": "pure-functions-edit",
  "filename": "lesson_pure_functions.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_pure_functions\n\nfn available(used: u64, capacity: u64) -> bool { used <= capacity }\n\ntest \"capacity\" {\n    assert available(4, 5)\n    assert !available(5, 5)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Calculate whether a reservation is permitted from a supplied occupancy count. The test does not depend on a real clock, file, or server.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_pure_functions.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_pure_functions.blood"
}
```
