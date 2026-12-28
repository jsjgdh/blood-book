---
title: Bytes and UTF-8
subtitle: A byte is eight bits.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

A byte (`u8`) is eight bits, holding an integer from `0` to `255`. Human text is much richer than 256 symbols, so Unicode assigns every character a numeric **Unicode scalar value** (a code point like `U+0061` for `'a'` or `U+00E9` for `'é'`), and **UTF-8** encodes each scalar value into **one to four bytes**.

Every `str` in Blood is guaranteed to contain valid UTF-8. Because UTF-8 is variable-width, two different questions can have two different answers on the same string:

1. **How many bytes does it occupy?** — `s.len()` (an O(1) lookup).
2. **How many Unicode scalar values does it contain?** — count with `for _c in s.chars()`.

And even a single user-perceived character (like an emoji with a skin-tone modifier or a letter with a combining accent) can span multiple scalar values. That is why Blood refuses to pretend that "byte index `i`" means "character `i`".

## How UTF-8 encodes text {#utf8-encoding}

ASCII characters (`0x00`..`0x7F`) always take 1 byte, so valid ASCII is automatically valid UTF-8. Non-ASCII characters use a lead byte followed by one to three continuation bytes (whose top two bits are `10`).

Compare the byte layout of three strings:

| String | Byte offset `0` | `1` | `2` | `3` | `4` | `5` | `s.len()` (bytes) | Scalars (`s.chars()`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `"blood"` | `'b'` (`62`) | `'l'` (`6C`) | `'o'` (`6F`) | `'o'` (`6F`) | `'d'` (`64`) | — | `5` | `5` |
| `"café"` | `'c'` (`63`) | `'a'` (`61`) | `'f'` (`66`) | `C3` (lead of `'é'`) | `A9` (cont. of `'é'`) | — | `5` | `4` |
| `"€1"` | `E2` (lead of `'€'`) | `82` (cont.) | `AC` (cont.) | `'1'` (`31`) | — | — | `4` | `2` |

Look closely at `"café"`: byte offsets `0`, `1`, `2`, `3`, and `5` are valid **character boundaries**. Byte offset `4` sits right in the middle of `'é'` (`C3 A9`). Cutting the string at byte `4` would leave a lone `C3` byte—invalid UTF-8.

## Work through the example {#work-through}

The literal below is pure ASCII, so its byte length happens to match its letter count. Keep in mind that `.len()` always measures bytes, not letters.

```blood snippet="lesson_utf8.blood"
```

If you change `"blood"` to `"café"`, `text.len()` is still `5`, even though there are only 4 letters.

## Slicing, boundaries, and zero-copy views {#slicing-boundaries}

You can slice a `str` with byte ranges `s[a..b]`, `s[..b]`, or `s[a..]`. Annotate a local slice binding with `: view str` so Blood borrows directly from `s` in O(1) without allocating a copy:

```blood title="src/utf8_slices.blood"
namespace utf8_slices

pub fn safe_prefix(s: str, max_bytes: u64) -> str {
    let end = s.floor_char_boundary(max_bytes)
    let head: view str = s[0..end]
    head.to_owned()
}

test "check and clamp UTF-8 boundaries" {
    let word = "café"
    assert word.len() == 5
    assert word.is_char_boundary(0)
    assert word.is_char_boundary(3)
    assert !word.is_char_boundary(4)
    assert word.is_char_boundary(5)

    assert word.floor_char_boundary(4) == 3
    assert safe_prefix(word, 4) == "caf"
    assert safe_prefix(word, 5) == "café"
}
```

If you skip the boundary check and evaluate `"café"[0..4]`, Blood traps at runtime with `utf8_boundary` rather than producing corrupted text. Calling `s.floor_char_boundary(n)` snaps any byte offset down to the nearest valid UTF-8 boundary (and clamps offsets past `s.len()` to `s.len()`).

### This code does not compile {#compile-error-str}

Two habits from other languages do not compile in Blood: indexing a `str` with a single integer `s[0]`, and joining strings with `+`.

```blood title="bad.blood" status="compile-error"
namespace bad_str

pub fn greet(name: str) -> str {
    // Error: `str` does not support `+`; use interpolation `"hi, $name"` or `s.push(t)`
    let msg = "hi, " + name
    msg
}
```

Use string interpolation (`"hi, $name"` or `"${user.name}"`) when formatting a new `str`, `s.push(other)` to append in place, `std.text.join(parts, ", ")` to join a `Vec<str>`, or `std.bytes.Bytes` when building text across a loop.

## Walking scalars vs. raw bytes {#chars-vs-bytes}

Because `for` does not guess whether you want bytes or Unicode scalars, Blood asks you to state which view you mean:

- **Unicode scalar values (`u32`)**: iterate `for c in s.chars()`.
- **Raw UTF-8 bytes (`u8`)**: pass `s` directly to any function taking `[u8]` (auto-borrow) or call `std.bytes.of_str(s)` and iterate `for b in std.bytes.of_str(s)`.

```blood title="src/chars_and_bytes.blood"
namespace chars_and_bytes

pub fn scalar_count(s: str) -> u64 {
    let n: u64 = 0
    for _c in s.chars() { n = n + 1 }
    n
}

pub fn ascii_only(s: str) -> bool {
    for b in std.bytes.of_str(s) {
        if b >= 128 { return false }
    }
    true
}

test "scalars vs bytes" {
    assert scalar_count("café") == 4
    assert "café".len() == 5
    assert ascii_only("blood")
    assert !ascii_only("café")
}
```

When raw bytes arrive from a file or socket, validate them at the boundary:

- `std.bytes.validate_utf8(raw)?` checks UTF-8 in place with SIMD and zero allocation (`fails { std.Malformed }`).
- `std.text.from_utf8_slice(raw)?` validates and returns an owned `str`.
- `std.text.from_utf8_lossy(raw)` replaces invalid byte sequences with `U+FFFD` (``).
- `std.bytes.Bytes.into_str(move buf)?` validates a `Bytes` builder and transfers its buffer to `str` with zero copy.

```deep-dive label="MEMORY LAYOUT" title="24-byte inline str and ASCII-only push_byte"
On 64-bit targets, every `str` occupies 24 bytes on the stack. Strings up to **23 bytes** long—like `"blood"`, `"café"`, or most identifiers and short keys—are stored completely **inline** inside those 24 bytes with zero heap allocation, making `.clone()` a free stack copy.

Also watch out for `s.push_byte(b)` on `str`: because appending an arbitrary byte could break UTF-8, `s.push_byte(b)` accepts **ASCII bytes only** (`b < 128`) and traps with `requires_violation` on non-ASCII bytes. When assembling multi-byte UTF-8 from raw bytes, collect into `std.bytes.Bytes` first and finish with `std.bytes.Bytes.into_str(move buf)?`.
```

## Practice independently {#practice}

1. Replace `"blood"` with `"café"` in a local test. Confirm `text.len() == 5` and `scalar_count(text) == 4`.
2. Check `text.is_char_boundary(i)` for every `i` from `0` to `5` on `"café"`. Which single offset returns `false`?
3. Write a function `fn ellipsis(s: str, max_bytes: u64) -> str` that returns `s` unchanged if `s.len() <= max_bytes`, or truncates safely at `floor_char_boundary` and appends `"..."`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "utf8-concept",
      "kind": "concept",
      "prompt": "Can you split arbitrary UTF-8 at any byte?",
      "options": [
        {
          "id": "a",
          "label": "No, an offset may cut a multi-byte encoding."
        },
        {
          "id": "b",
          "label": "Yes, every byte is an independent Unicode character."
        }
      ],
      "correctId": "a",
      "explanation": "No, an offset may cut a multi-byte encoding. A byte is eight bits. UTF-8 encodes Unicode scalar values using one to four bytes. A user-perceived character can even contain multiple scalar values. Therefore byte offsets need a defined boundary policy."
    },
    {
      "id": "utf8-boundary-clamp",
      "kind": "trace",
      "prompt": "For `let s = \"café\"` (5 bytes, where `'é'` occupies bytes 3..5), what does `s.floor_char_boundary(4)` return?",
      "options": [
        {
          "id": "a",
          "label": "`4`"
        },
        {
          "id": "b",
          "label": "`3`"
        },
        {
          "id": "c",
          "label": "`5`"
        }
      ],
      "correctId": "b",
      "explanation": "Byte 4 is in the middle of `'é'` (bytes 3..5), so `floor_char_boundary(4)` snaps down to byte 3—the start of `'é'`, leaving the valid prefix `\"caf\"`."
    },
    {
      "id": "utf8-inline-storage",
      "kind": "concept",
      "prompt": "Why is cloning a short `str` like `\"pine\"` free of heap allocation in Blood?",
      "options": [
        {
          "id": "a",
          "label": "Blood stores strings up to 23 bytes inline inside the 24-byte `str` value."
        },
        {
          "id": "b",
          "label": "Blood uses a garbage collector that shares all strings globally."
        },
        {
          "id": "c",
          "label": "All `str` values are fixed-length `[u8; 8]` arrays."
        }
      ],
      "correctId": "a",
      "explanation": "On 64-bit targets, `str` is 24 bytes and stores up to 23 bytes inline with zero heap allocation. Cloning an inline `str` is just a 24-byte stack copy."
    }
  ]
}
```

```challenge
{
  "id": "utf8-edit",
  "filename": "lesson_utf8.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_utf8\n\ntest \"ascii bytes\" {\n    let text = \"blood!\"\n    assert text.len() == 5\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The literal below is ASCII, so its byte length equals the number of letters. With non-ASCII text do not assume one byte per letter.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_utf8.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_utf8.blood"
}
```
