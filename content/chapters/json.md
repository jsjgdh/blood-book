---
title: JSON at the boundary
subtitle: Decode a record, validate a domain rule and separate a broken document from an invalid value.
readTime: 11 MIN READ
---

## A successful parse can still be wrong {#parse-vs-validate}

A partner sends a JSON object describing a booking. The wire format is text containing named fields, and your domain contract requires an integer `beds` between `1` and `8` inclusive. A JSON decoder can reject broken punctuation or a string where an integer belongs, but the number `9` is completely valid JSON and fits cleanly inside a `u64`.

Good boundary engineering splits incoming data into **two distinct stages**:

1. **Decoding (syntax & schema)**: `std.json.decode<Request>(text)` verifies valid JSON grammar, expected field names, and field types.
2. **Policy validation (domain rules)**: your namespace checks business invariants (`1 <= beds <= 8`) and rejects values that violate them.

Keeping those two stages separate makes error reporting honest: a malformed payload is a wire/protocol error, whereas `{"beds":9}` is a well-formed request that violated a booking rule.

```blood snippet="json.blood"
```

## Trace every request at the boundary {#trace-requests}

Walk through six payloads and see exactly which stage stops each one:

| Document | Stage 1: `std.json.decode<Request>` | Stage 2: `allowed(r)` | Reason |
| --- | --- | --- | --- |
| `{"beds":2}` | succeeds (`Request { beds: 2 }`) | accept (`true`) | Valid JSON and inside `1..=8` |
| `{"beds":8}` | succeeds (`Request { beds: 8 }`) | accept (`true`) | Inclusive upper boundary |
| `{"beds":0}` | succeeds (`Request { beds: 0 }`) | reject (`false`) | Valid `u64`, below minimum of `1` |
| `{"beds":9}` | succeeds (`Request { beds: 9 }`) | reject (`false`) | Valid `u64`, above maximum of `8` |
| `{"beds":"2"}` | fails (`.Err`) | never called | Type mismatch: string instead of `u64` |
| `{` | fails (`.Err`) | never called | Truncated, invalid JSON syntax |

Look at the Blood features working together in the snippet:

- `r#"{"beds":2}"#` is a **raw string literal**, so JSON double quotes inside it need no backslash escapes.
- `@derive(std.Json)` asks the compiler to generate JSON encoding and decoding support for `Request`.
- `std.json.decode<Request>(...)` specifies the target record type explicitly.
- `?` propagates unexpected decode failures in tests that supply valid JSON, while `try std.json.decode<Request>("{") is .Err` captures an expected failure as data so the test can assert on it.

### Missing `@derive(std.Json)` does not compile {#missing-derive}

JSON support in Blood is opt-in, not magical reflection over arbitrary structs. If you forget `@derive(std.Json)` on `Request`, `std.json.decode<Request>` is refused at compile time:

```blood title="bad_json.blood" status="compile-error"
namespace intake

pub struct Request {
    pub beds: u64
}

pub fn parse(raw: str) -> Request fails { std.json.Error } {
    std.json.decode<Request>(raw)?
}
```

This code does not compile! `Request` does not implement `std.Json`. Adding `@derive(std.Json)` above `pub struct Request` generates the codec automatically—and ensures every field inside `Request` is also JSON-compatible.

## From wire DTO to sealed domain type {#wire-to-domain}

In a small script, calling `allowed(r)` right after decoding is enough. In a larger codebase, checking `allowed(r)` in one place and passing the raw `Request` through five other functions invites a classic bug: someone forgets to call `allowed` on a new code path.

Instead, **parse once at the boundary** into a sealed domain type whose fields are `priv`:

```blood title="src/intake_boundary.blood"
namespace intake

@derive(Copy, Eq, Show)
pub enum Error {
    MalformedJson
    BedsOutOfRange
}

@derive(std.Json)
priv struct WireRequest {
    pub beds: u64
}

@derive(Copy, Eq, Show)
pub struct Booking {
    priv beds: u64
}

pub fn from_json(raw: str) -> Booking fails { Error } {
    let wire = match try std.json.decode<WireRequest>(raw) {
        .Ok(v) => v
        .Err(_) => fail .MalformedJson
    }
    if wire.beds < 1 || wire.beds > 8 {
        fail .BedsOutOfRange
    }
    Booking { beds: wire.beds }
}

pub fn beds(b: Booking) -> u64 { b.beds }
```

Because `WireRequest` is `priv` and `Booking.beds` is `priv`, no other namespace can forge a `Booking` with `0` or `9` beds. Every downstream function that takes `b: intake.Booking` knows the range check has already passed.

## Round-trip carefully {#round-trip}

Encoding and decoding your own value (`decode(encode(r)) == r`) checks that your encoder and decoder agree with each other—but **both can agree on the wrong field name**. If you accidentally rename `beds` to `bed_count`, a pure round-trip test still passes while every external partner's request starts failing.

Follow two rules when testing JSON boundaries:

1. **Keep at least one independent fixture** written as a literal JSON string (like `r#"{"beds":2}"#`) that mirrors the partner's specification.
2. **Compare reconstructed struct fields**, not raw encoded strings, so harmless whitespace or key-order differences never cause brittle test failures.

```deep-dive label="BOUNDARY HYGIENE" title="Keeping untrusted input from poisoning your core"
Treat every external JSON payload as untrusted until it crosses your boundary parser:
- Separate `priv` wire structs (`@derive(std.Json)`) from `pub` domain structs (`priv` fields) so wire format changes do not ripple through business logic.
- If a JSON object decodes into a dynamic map keyed by untrusted client strings, store those keys in `std.SecureMap` rather than an unseeded `Map` to prevent hash-flooding DoS.
- Keep `std.json` calls at the edges of your package so core domain modules stay pure, small, and independent of wire formats.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "json-0",
      "kind": "concept",
      "prompt": "Which input crosses the decoder but fails policy?",
      "options": [
        {
          "id": "a",
          "label": "`{`"
        },
        {
          "id": "b",
          "label": "`{\"beds\":9}`"
        },
        {
          "id": "c",
          "label": "`{\"beds\":2}`"
        }
      ],
      "correctId": "b",
      "explanation": "Nine is valid JSON and fits in a `u64`, so decoding succeeds, but it exceeds the room limit of 8."
    },
    {
      "id": "json-1",
      "kind": "concept",
      "prompt": "What does an independent JSON fixture test?",
      "options": [
        {
          "id": "a",
          "label": "The speed of encoding."
        },
        {
          "id": "b",
          "label": "JSON whitespace only."
        },
        {
          "id": "c",
          "label": "Agreement with the sender's wire format."
        }
      ],
      "correctId": "c",
      "explanation": "A round-trip test only proves your own encoder and decoder agree. An independent fixture catches field-name or schema drift against external senders."
    },
    {
      "id": "json-2",
      "kind": "concept",
      "prompt": "Why convert a decoded `priv struct WireRequest` into a `pub struct Booking` with `priv beds: u64` at the boundary?",
      "options": [
        {
          "id": "a",
          "label": "Because `std.json.decode` only works on `priv` structs."
        },
        {
          "id": "b",
          "label": "So downstream functions receive a type whose range invariant (`1..=8`) is already guaranteed and cannot be bypassed."
        },
        {
          "id": "c",
          "label": "To avoid using raw strings in tests."
        }
      ],
      "correctId": "b",
      "explanation": "Sealing validated data inside a domain struct with `priv` fields ensures no caller can construct an unvalidated `Booking` or forget to run the policy check."
    }
  ]
}
```

```challenge
{
  "id": "edit-json",
  "filename": "json.blood",
  "prompt": "Accept both endpoints of the booking range.",
  "starterCode": "r.beds > 1 && r.beds < 8",
  "solutionCode": "r.beds >= 1 && r.beds <= 8",
  "note": "Use >= and <= to include one and eight.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use >= and <= to include one and eight."
    }
  ]
}
```
