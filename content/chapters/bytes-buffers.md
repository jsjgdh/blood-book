---
title: Bytes, Buffers & Zero-Copy I/O
subtitle: Work directly with raw byte slices, stack-inline strings, zero-copy transfers, and binary cursors without hidden allocations.
readTime: 10 MIN READ
---

## Why bytes matter in systems code

Every network packet, file format, terminal escape sequence, and compressed archive arrives as raw bytes — not valid UTF-8 text. Treating arbitrary input as `str` before validating it either crashes or forces unnecessary copies.

Blood separates these three jobs cleanly:

- **Borrow raw bytes** with `[u8]` — arrays, `str`, `Vec<u8>`, and `std.bytes.Bytes` all auto-borrow to `[u8]` parameters without calling `.view_of()`.
- **Build or mutate bytes** in `std.bytes.Bytes` (or `Vec<u8>`), then transfer storage with zero copies via `b.into_vec()` or `Bytes.into_str(move b)`.
- **Parse binary streams** with `std.bytes.Reader`, a `Copy` cursor that borrows `[u8]` with zero heap allocation.

## Borrow vs transfer vs copy

Knowing which operation allocates is the difference between a fast tool and a sluggish one.

| Operation | Ownership | Copies memory? |
| --- | --- | --- |
| `d[a..b]`, `v.view_of()` | Borrows `[u8]` | Never |
| `Bytes.from_vec(move v)` / `b.into_vec()` | Transfers buffer | Never |
| `Bytes.into_str(move b)` | Validates UTF-8 & transfers | Never |
| `std.bytes.validate_utf8(d)` | Borrows `[u8]`, SIMD scan | Never |
| `std.text.from_utf8_slice(d)` | Allocates owned `str` | Yes (if > 23B) |
| `std.text.from_utf8_lossy(d)` | Owned `str`, invalid -> `U+FFFD` | Yes |

```widget:memory-layout
{
  "type": "memory-layout",
  "title": "Inline `str` vs Heap Buffer (`Bytes` / `Vec<u8>`)",
  "subtitle": "On 64-bit targets, both `str` and `buf<T>` occupy 24 bytes on the stack. Short strings up to 23 bytes live completely inline with zero heap allocation.",
  "items": [
    {
      "typeName": "str (inline <= 23 bytes)",
      "sizeBytes": 24,
      "maxBytes": 24,
      "note": "No heap pointer needed — cloning an inline string is a free stack copy.",
      "segments": [
        { "label": "23 bytes UTF-8 payload", "bytes": 23, "tone": "accent" },
        { "label": "tag/len", "bytes": 1, "tone": "niche" }
      ]
    },
    {
      "typeName": "Vec<u8> / std.bytes.Bytes",
      "sizeBytes": 24,
      "maxBytes": 24,
      "note": "24-byte stack header pointing to one owned heap allocation.",
      "segments": [
        { "label": "ptr (8B)", "bytes": 8, "tone": "solid" },
        { "label": "len (8B)", "bytes": 8, "tone": "accent" },
        { "label": "cap (8B)", "bytes": 8, "tone": "muted" }
      ]
    }
  ]
}
```

## Length-prefixed framing and `std.bytes.Reader`

A classic systems pattern is writing a big-endian length header followed by a payload, then decoding it with a zero-allocation `Reader`. Notice how `frame_message` takes `[u8]` (so callers can pass a fixed `[u8; 4]`, a `Vec<u8>`, or a `str` slice) and reserves exact capacity up front.

```blood snippet="bytes_buffers.blood"
```

`std.bytes.Reader.new(raw)` is `@derive(Copy)`. That means you can save a bookmark (`let mark = r`) before speculatively reading a header, and if `r.u32_be()` returns `.None`, the cursor never leaves you in a half-consumed state.

```widget:memory-diagram
{
  "type": "memory-diagram",
  "title": "Inline `str` vs. Zero-Copy `Bytes.into_str(move b)`",
  "subtitle": "Short strings live right inside the 24-byte stack slot; larger `Bytes` buffers hand off their heap pointer with zero copying.",
  "code": "let tag: str = \"pine\"\nlet b = std.bytes.Bytes.new()\nb.push_str(\"trail-marker\")\nlet owned: str = std.bytes.Bytes.into_str(move b)?",
  "snapshots": [
    {
      "badge": "L1",
      "line": 1,
      "tone": "ok",
      "caption": "`tag` is only 4 bytes (<= 23 bytes), so Blood stores `\"pine\"` completely inline on the stack with zero heap allocation.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "tag", "state": "owned", "inlineText": "\"pine\"" }
          ]
        }
      ],
      "heap": []
    },
    {
      "badge": "L2",
      "line": 3,
      "tone": "normal",
      "caption": "`b` builds mutable bytes in a single heap buffer.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "tag", "state": "owned", "inlineText": "\"pine\"" },
            { "name": "b", "state": "owned", "pointsTo": "buf" }
          ]
        }
      ],
      "heap": [
        { "id": "buf", "label": "Bytes heap", "cells": ["t", "r", "a", "i", "l"], "state": "live" }
      ]
    },
    {
      "badge": "L3",
      "line": 4,
      "tone": "ok",
      "caption": "`Bytes.into_str(move b)` validates UTF-8 and transfers the pointer straight into `owned` without reallocating or copying bytes.",
      "stack": [
        {
          "name": "main",
          "vars": [
            { "name": "b", "state": "moved" },
            { "name": "owned", "state": "owned", "pointsTo": "buf" }
          ]
        }
      ],
      "heap": [
        { "id": "buf", "label": "same buffer (0 copy)", "cells": ["t", "r", "a", "i", "l"], "state": "live" }
      ]
    }
  ]
}
```

```deep-dive label="ZERO-ALLOCATION LINE SCANNING" title="Scanning lines without splitting into a Vec"
When processing a large file in memory, avoid building a `Vec<str>` of every line. Instead, walk raw bytes with `std.bytes.next_line(src, mut at)` inside a `while at < src.len()` loop. It strips `\n` and a trailing `\r`, preserves empty lines, needs no services, cannot fail, and performs zero heap allocations.
```

## Canonical wire encoding with `bind.Pack`

When you need compact integer encoding on disk or over the wire, `bind.Pack` provides canonical unsigned varints (`u16`/`u32`/`u64`, rejecting overlong encodings like `80 00` with `std.Malformed`) and ZigZag encoding for signed integers (`-1` encodes as `0x01`, not LEB128 `0x7F`). For DWARF or WebAssembly LEB128 formats, use `binfmt`'s `read_uleb128` / `push_uleb128` instead.

## Raw I/O and safety boundaries

`Fs.read_text` validates UTF-8 and fails with `std.Malformed` on binary files. When writing a CLI tool that might encounter binary files or huge streams:

- Use `Fs.read_into(path, mut data)?` to read raw bytes into a reusable `Bytes` buffer (call `data.clear()` first to replace rather than append).
- Use `Stdio.read_all_bytes(cap)` to bound untrusted standard input — it probes one byte past `cap` and fails with `IoKind.Invalid` instead of exhausting memory.
- Remember that `s[a..b]` on a `str` traps with `utf8_boundary` if `a` or `b` cuts a multi-byte UTF-8 character in half. Validate or slice on `[u8]` first, then convert with `Bytes.into_str(move b)?`.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Test your mental model of Blood bytes, UTF-8, and zero-copy transfers.",
  "questions": [
    {
      "id": "bytes-0",
      "kind": "concept",
      "prompt": "You built valid UTF-8 text inside a `std.bytes.Bytes` buffer `b` and want an owned `str` without copying the heap allocation. Which call should you use?",
      "options": [
        { "id": "a", "label": "`Bytes.into_str(move b)?`" },
        { "id": "b", "label": "`std.text.from_utf8_lossy(b.view_of())`" },
        { "id": "c", "label": "`b.to_str()?.clone()`" }
      ],
      "correctId": "a",
      "explanation": "`Bytes.into_str(move b)` validates UTF-8 and transfers the existing buffer ownership straight into `str` with zero copies."
    },
    {
      "id": "bytes-1",
      "kind": "concept",
      "prompt": "What happens if you slice a `str` with `s[0..1]` when byte 0 is the start of a 3-byte UTF-8 character?",
      "options": [
        { "id": "a", "label": "Blood silently replaces it with `U+FFFD`." },
        { "id": "b", "label": "It traps at runtime with `utf8_boundary`." },
        { "id": "c", "label": "It automatically widens the slice to `s[0..3]`." }
      ],
      "correctId": "b",
      "explanation": "Slicing a `str` inside a multi-byte character traps with `utf8_boundary`. Use byte slices `[u8]` or `text.chars()` when splitting arbitrary UTF-8."
    },
    {
      "id": "bytes-2",
      "kind": "concept",
      "prompt": "Why does `frame_message` take `payload: [u8]` instead of `payload: Vec<u8>`?",
      "options": [
        { "id": "a", "label": "Because `Vec<u8>` cannot be passed to functions." },
        { "id": "b", "label": "Arrays, `str`, `Vec<u8>`, and `Bytes` all auto-borrow to `[u8]` without copying." },
        { "id": "c", "label": "Because `[u8]` is always heap-allocated." }
      ],
      "correctId": "b",
      "explanation": "Taking `[u8]` lets callers pass any contiguous byte source without cloning or converting containers."
    }
  ]
}
```

```challenge
{
  "id": "edit-bytes-buffers",
  "filename": "bytes_buffers.blood",
  "prompt": "Fix `frame_message` so it reserves `4 + payload.len()` bytes instead of `payload.len()`, keeping the rest of the file intact.",
  "starterCode": "namespace bytes_buffers\n\npub fn frame_message(payload: [u8]) -> Vec<u8> {\n    let out: Vec<u8> = Vec.with_capacity(payload.len())\n    out.push_u32_be(payload.len().to_u32())\n    out.push_bytes(payload)\n    out\n}\n\npub fn read_frame_len(raw: [u8]) -> Option<u32> {\n    let r = std.bytes.Reader.new(raw)\n    r.u32_be()\n}\n\ntest \"length-prefixed frame round-trips header\" {\n    let body: [u8; 4] = [66, 76, 79, 68]\n    let framed = frame_message(body)\n    assert framed.len() == 8\n    assert read_frame_len(framed.view_of()) == .Some(4)\n}",
  "solutionSnippet": "bytes_buffers.blood",
  "note": "Account for the 4-byte big-endian length prefix in `Vec.with_capacity(...)`.",
  "hints": [
    "Look at line 4: `Vec.with_capacity(...)` currently reserves only `payload.len()`, forcing a reallocation when the 4-byte header is pushed.",
    "Change `Vec.with_capacity(payload.len())` to `Vec.with_capacity(4 + payload.len())`."
  ],
  "tests": "blood test bytes_buffers.blood",
  "passMessage": "Capacity now fits both the 4-byte length prefix and the payload in a single allocation.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Update `Vec.with_capacity(...)` to `4 + payload.len()` and keep the rest unchanged."
    }
  ]
}
```
