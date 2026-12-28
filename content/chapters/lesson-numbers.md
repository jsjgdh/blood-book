---
title: Integer ranges and conversions
subtitle: An unsigned integer such as `u8` can represent 0 through 255.
readTime: 9 MIN READ
---

## The mental model {#numbers-mental-model}

Computers store numbers in fixed-size boxes of binary digits (bits). A smaller box uses less memory and matches wire formats like network packets or pixel channels, while a larger box holds bigger counts. Choosing the right integer type means matching the box size to your domain—and checking boundaries *before* you squeeze a wider number into a narrower box.

### Fixed-width integer ranges {#integer-ranges}

Every integer type in Blood states both its sign (`u` for unsigned, `i` for signed) and its exact bit width:

| Type | Bits | Minimum | Maximum | Typical use |
| --- | --- | --- | --- | --- |
| `u8` | 8 | `0` | `255` | Raw bytes, RGB channels, small packet fields |
| `u16` | 16 | `0` | `65,535` | TCP/UDP ports, short lengths |
| `u32` | 32 | `0` | `4,294,967,295` | Unicode scalar values, 32-bit counters |
| `u64` | 64 | `0` | `18,446,744,073,709,551,615` | Default counts, sizes, byte offsets |
| `i8` | 8 | `-128` | `127` | Tiny signed offsets |
| `i16` | 16 | `-32,768` | `32,767` | Audio samples |
| `i32` | 32 | `-2,147,483,648` | `2,147,483,647` | Signed coordinates |
| `i64` | 64 | `-9,223,372,036,854,775,808` | `9,223,372,036,854,775,807` | Signed balances, temperatures, deltas |

Notice the asymmetry on signed types: `i8` reaches `-128` on the negative side but only `127` on the positive side because `0` occupies one of the non-negative patterns.

### Why overflow traps instead of wrapping {#overflow-trapping}

If you hold `255u8` and add `1u8`, the true answer `256` does not fit in 8 bits. In C, unsigned overflow silently wraps to `0`, which has caused countless buffer-allocation bugs. In Blood, `+`, `-`, `*`, and unary `-` trap with `integer_overflow` whenever a result leaves the type's range.

```deep-dive label="OPTING INTO WRAPPING" title="When wrap-around is intentional: @overflow(wrap)"
Algorithms like CRC checksums, hash mixers, and modular counters rely on two's-complement wrap-around. You can annotate a function or block with `@overflow(wrap)` to request wrapping arithmetic and masked shift counts. Even inside `@overflow(wrap)`, division by zero (`/ 0`) and signed `MIN / -1` (for example `-128i8 / -1i8`) still trap because they have no representable quotient.
```

## Work through the example {#numbers-example}

Suppose a network protocol stores a payload length in a single header byte (`u8`), while the rest of your program counts lengths in `u64`. Before converting the length into a `u8`, write a guard function that checks whether the `u64` actually fits.

```blood snippet="lesson_numbers.blood"
```

Trace `fits_byte(n)` around the upper boundary of `u8`:

| Call | Comparison `n <= 255` | Result | Fits in `u8`? |
| --- | --- | --- | --- |
| `fits_byte(0)` | `0 <= 255` | `true` | Yes (minimum `u8`) |
| `fits_byte(254)` | `254 <= 255` | `true` | Yes |
| `fits_byte(255)` | `255 <= 255` | `true` | Yes (maximum `u8`) |
| `fits_byte(256)` | `256 <= 255` | `false` | No (needs 9 bits) |

If you accidentally wrote `n < 255`, then `fits_byte(254)` and `fits_byte(256)` would both look right, and only testing the exact edge `255` exposes the off-by-one bug.

## Explicit conversions without `as` {#explicit-conversions}

Blood does **not** have an `as` cast operator. Writing `n as u8` fails to parse:

```blood title="no_as_cast.blood" status="compile-error"
namespace bad_cast

fn to_header_byte(n: u64) -> u8 {
    n as u8
}
```

Instead, call explicit conversion methods such as `.to_u8()`, `.to_u64()`, or `.to_i64()`.

### Narrowing wraps silently—guard first {#narrowing-wraps}

There is a crucial difference between **arithmetic** and **conversions** in Blood:

- Arithmetic (`+`, `-`, `*`, unary `-`) **traps** on overflow.
- Integer conversions (`.to_u8()`, `.to_u64()`, etc.) **never trap**—if the value does not fit in the target type, it wraps modulo the target width.

For example, `256u64.to_u8()` produces `0`, and `(-4i64).to_u64()` produces `18446744073709551612`. That is why you should check or clamp a value *before* narrowing:

```blood title="safe_narrowing.blood"
namespace safe_narrowing

fn clamp_to_byte(n: i64) -> u8 {
    std.num.clamp(n, 0, 255).to_u8()
}

fn non_negative(n: i64) -> u64 {
    std.num.max(n, 0).to_u64()
}

test "guard before converting" {
    assert clamp_to_byte(-10) == 0u8
    assert clamp_to_byte(255) == 255u8
    assert clamp_to_byte(900) == 255u8
    assert non_negative(-4) == 0u64
}
```

Floating-point conversions behave differently from integer conversions: converting a float to an integer **saturates** at the target type's minimum or maximum instead of wrapping, and `NaN` converts to `0`.

### Mixing integer types is a compile error {#mixing-types}

Blood never silently widens `u8` to `u64` inside an expression. Adding two different integer types is rejected with `type_mismatch`:

```blood title="mixed_widths.blood" status="compile-error"
namespace mixed_widths

test "cannot mix u8 and u64" {
    let header: u8 = 4
    let payload: u64 = 120
    let total = header + payload
    assert total == 124
}
```

Convert explicitly so both sides share one type: `let total = header.to_u64() + payload`.

## Practice independently {#numbers-practice}

Classify `254`, `255`, and `256` without attempting a conversion. The first two fit in a byte; `256` does not. A check performed only *after* `.to_u8()` comes too late because `256u64.to_u8()` has already wrapped to `0`, which looks completely valid!

Pause and explain to yourself why `fits_byte` takes a `u64` parameter rather than a `u8`: if the parameter were already `u8`, the caller could never pass `256` in the first place without having already narrowed it.

## Check your understanding {#numbers-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "numbers-concept",
      "kind": "concept",
      "prompt": "Why should you test 255 as well as 256?",
      "options": [
        {
          "id": "a",
          "label": "An off-by-one comparison (`n < 255`) can reject the largest valid `u8` value."
        },
        {
          "id": "b",
          "label": "Both numbers fit in a `u8`."
        },
        {
          "id": "c",
          "label": "255 is negative in `u8`."
        }
      ],
      "correctId": "a",
      "explanation": "A `u8` holds 0 through 255 inclusive. Testing both 255 (just inside) and 256 (just outside) catches `n < 255` immediately."
    },
    {
      "id": "numbers-q2",
      "kind": "concept",
      "prompt": "What happens if you evaluate `(-4i64).to_u64()` without clamping first?",
      "options": [
        {
          "id": "a",
          "label": "It traps at runtime with `integer_overflow`."
        },
        {
          "id": "b",
          "label": "It silently wraps to `18446744073709551612`."
        },
        {
          "id": "c",
          "label": "It returns `0u64`."
        }
      ],
      "correctId": "b",
      "explanation": "In Blood, integer conversions never trap—values outside the target range wrap. Clamp first with `std.num.max(n, 0).to_u64()`."
    },
    {
      "id": "numbers-q3",
      "kind": "concept",
      "prompt": "How do you convert `header: u8` to `u64` in Blood?",
      "options": [
        {
          "id": "a",
          "label": "`header as u64`"
        },
        {
          "id": "b",
          "label": "`u64(header)`"
        },
        {
          "id": "c",
          "label": "`header.to_u64()`"
        }
      ],
      "correctId": "c",
      "explanation": "Blood has no `as` cast operator; numeric conversions use explicit methods like `.to_u64()` and `.to_u8()`."
    }
  ]
}
```

```challenge
{
  "id": "numbers-edit",
  "filename": "lesson_numbers.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_numbers\n\nfn fits_byte(n: u64) -> bool { n < 255 }\n\ntest \"byte boundary\" {\n    assert fits_byte(255)\n    assert !fits_byte(256)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Store a packet length as `u64`. A range test can establish whether it fits into one byte before a later conversion. Compare the boundaries 255 and 256.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_numbers.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_numbers.blood"
}
```
