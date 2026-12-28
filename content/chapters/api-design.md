---
title: Design a small public API
subtitle: Keep a capacity rule in one place and test what a caller can observe.
readTime: 11 MIN READ
---

## Start with a promise {#start-with-promise}

The hut has a fixed capacity. Accept a booking exactly when the whole group fits. A refused booking must leave the free count unchanged. That second sentence is easy to forget when you test only the return value.

Write down the smallest set of operations a client needs before writing any code. Here a client creates a room, asks for the remaining space, and attempts a reservation. Exposing a writable counter (`pub free: u64`) would let any caller bypass the capacity rule, create negative-like underflows, or silently overbook the hut.

```blood snippet="api_design.blood"
```

### Why sealing fields with `priv` matters {#sealing-fields}

Because `free` is marked `priv`, `namespace lodge` is the only place in the entire program allowed to construct a `Room` literal or modify `room.free`. If an external caller tries to bypass `book` and edit the field directly, the compiler rejects it:

```blood title="bad_bypass.blood" status="compile-error"
namespace reception

pub fn force_book(mut room: lodge.Room) {
    room.free = 0
}

pub fn fake_room() -> lodge.Room {
    lodge.Room { free: 99 }
}
```

This code does not compile! Blood reports `sealed_field_write` on `room.free = 0` and `privacy_violation` on `lodge.Room { free: 99 }`. External code *must* go through `lodge.create`, `lodge.available`, and `lodge.book`, guaranteeing that the capacity invariant holds everywhere.

## Review the order of operations {#order-of-operations}

Check the request against the free count **before** subtracting. Reversing those lines would subtract `count` from a smaller `u64`, and in Blood unsigned arithmetic is checked—underflow traps immediately with `integer_overflow` (exit status `101`) instead of wrapping silently.

A comparison using `>=` would reject a group that fits the remaining beds exactly. The final check in the test covers that exact-fit edge:

| Step | Request | Guard `count > room.free` | Accepted | Remaining `available(room)` |
| --- | --- | --- | --- | --- |
| Start | capacity 3 | — | — | `3` |
| 1 | 2 of 3 | `2 > 3` (`false`) | `true` | `1` |
| 2 | 2 of 1 | `2 > 1` (`true`) | `false` | `1` (unchanged) |
| 3 | 1 of 1 | `1 > 1` (`false`) | `true` | `0` |

Notice how the test verifies both the return value (`assert !book(mut room, 2)`) **and** the surviving state (`assert available(room) == 1`). Testing only the Boolean would miss a buggy implementation that mutated `room.free` before returning `false`.

## Try a change in representation {#change-representation}

Because `Room`'s fields are `priv`, you can change its internal representation without breaking a single caller or test. Suppose you later need to report total capacity alongside occupancy, so you replace `free` with `capacity` and `used`:

```blood title="src/lodge_v2.blood"
namespace lodge

pub struct Room {
    priv capacity: u64
    priv used: u64
}

pub fn create(capacity: u64) -> Room {
    Room { capacity, used: 0 }
}

pub fn available(room: Room) -> u64 {
    room.capacity - room.used
}

pub fn book(mut room: Room, count: u64) -> bool {
    if count > available(room) { return false }
    room.used += count
    true
}
```

Look at the public surface: `create`, `available`, and `book` have the **exact same signatures and observable behaviour**. Every existing test passes untouched. If a test had to change after a representation refactor, that is a clue that either the test reached into private internals or your policy quietly changed.

## Evolving from `bool` to typed failures {#typed-failures}

Now decide what a request for zero guests should do. The current implementation accepts `book(mut room, 0)` and returns `true`. Write a test documenting that choice before deciding whether callers need distinct error reasons.

A `bool` works well when there is only one reason an operation can fail ("did it fit?"). Once "empty party" and "not enough beds" require different UI messages or recovery actions, upgrade the contract to a typed `fails { Error }` clause:

| Return style | When to use it | Caller experience |
| --- | --- | --- |
| `-> bool` | Single obvious rejection reason | Simple `if book(mut room, n) { ... }` |
| `-> () fails { Error }` | Multiple failure causes that callers handle differently | Compiler forces callers to handle or propagate every variant |

Following the Blood naming lexicon, a package's primary error enum is named `Error` (so callers write `lodge.Error`, never `lodge.LodgeErr`):

```blood title="src/lodge_typed.blood"
namespace lodge

@derive(Copy, Eq, Show)
pub enum Error {
    EmptyParty
    InsufficientSpace
}

pub struct Room {
    priv free: u64
}

pub fn create(capacity: u64) -> Room {
    Room { free: capacity }
}

pub fn available(room: Room) -> u64 { room.free }

pub fn book(mut room: Room, count: u64) fails { Error } {
    if count == 0 { fail .EmptyParty }
    if count > room.free { fail .InsufficientSpace }
    room.free -= count
}
```

Now a caller inspecting `try lodge.book(mut room, n)` can match `.Err(.EmptyParty)` separately from `.Err(.InsufficientSpace)` without guessing from a bare `false`.

```deep-dive label="BLOOD LEXICON" title="Naming constructors, getters, and mutating calls"
Keep your public API aligned with `std` conventions so callers already know how it behaves:
- **Getters are bare nouns**: `available(room)` or `len()`, not `get_available(room)`.
- **Explicit call-site `mut`**: `book(mut room, 2)` makes state mutation visible where the call happens, so readers never have to guess whether a function modifies its argument.
- **Typed errors over magic values**: use `pub enum Error` with `fails { Error }` instead of returning `-1` or ambiguous booleans when callers need to distinguish causes.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "api-design-0",
      "kind": "concept",
      "prompt": "What catches a partial update on failure?",
      "options": [
        {
          "id": "a",
          "label": "Checking the initial capacity alone."
        },
        {
          "id": "b",
          "label": "Checking `available(room)` after rejection."
        },
        {
          "id": "c",
          "label": "Only checking the returned Boolean."
        }
      ],
      "correctId": "b",
      "explanation": "State and return value are two independent observations. Asserting `available(room)` after a failed `book` proves the failure left the room intact."
    },
    {
      "id": "api-design-1",
      "kind": "concept",
      "prompt": "Which change rejects an exact fit?",
      "options": [
        {
          "id": "a",
          "label": "Subtracting after the guard"
        },
        {
          "id": "b",
          "label": "Returning `true` after success"
        },
        {
          "id": "c",
          "label": "Using `>=` instead of `>`"
        }
      ],
      "correctId": "c",
      "explanation": "Equality (`count == room.free`) is an exact fit and should reach the subtraction rather than returning `false`."
    },
    {
      "id": "api-design-2",
      "kind": "concept",
      "prompt": "Why can you replace `priv free: u64` with `priv capacity: u64` and `priv used: u64` without breaking external callers?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood automatically maps old field names to new ones."
        },
        {
          "id": "b",
          "label": "Because `priv` prevents external namespaces from constructing `Room` or reading its fields directly."
        },
        {
          "id": "c",
          "label": "Because `u64` fields are always interchangeable."
        }
      ],
      "correctId": "b",
      "explanation": "Sealing fields with `priv` guarantees that external code only depends on `pub` functions (`create`, `available`, `book`), leaving you free to evolve the internal layout."
    }
  ]
}
```

```challenge
{
  "id": "edit-api-design",
  "filename": "api_design.blood",
  "prompt": "Reject oversized groups while allowing an exact fit.",
  "starterCode": "if count >= room.free { return false }",
  "solutionCode": "if count > room.free { return false }",
  "note": "Reject only counts strictly greater than the free space.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Reject only counts strictly greater than the free space."
    }
  ]
}
```
