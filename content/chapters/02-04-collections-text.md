---
title: Collections & Text
subtitle: Growable lists (Vec), UTF-8 text (str) and byte builders (Bytes), lookup tables (Map, OrderedMap, Set), and HashDoS-safe SecureMap.
readTime: 16 MIN READ
---

## From Single Values to Real Collections {#collections-overview}

Earlier, we shaped individual domain values—a `Point`, an `Account`, a `Shape`—out of structs and enums. Real programs rarely stop at a single record. They collect streams of incoming events into lists, slice and join UTF-8 text, look up configuration by key, and deduplicate identifiers in sets.

Blood puts the three everyday collection types—`Vec<T>`, `Map<K, V>`, and `Set<T>`—directly in `@prelude`, so you can use them bare without imports or a `std.collections` prefix. Built-in `str` handles valid UTF-8 text, and `std.bytes.Bytes` gives you a growable byte buffer when assembling text or binary frames in a loop.

Every Blood collection is **single-owner and zero-GC**. There is no tracing garbage collector and no hidden reference count behind your back. On 64-bit targets, a `Vec<T>` wraps one 24-byte `{ ptr, len, cap }` buffer header, and a `str` is 24 bytes that stores up to 23 bytes **inline** with zero heap allocation. When you want a second independent copy of a collection, you ask for it explicitly with `.clone()`; when you only want to read it, Blood borrows a view for free.

## `Vec<T>`: Growable Lists and Safe Access {#vec-lists}

A `Vec<T>` is a contiguous, growable list of elements of type `T`. You can write one with a literal (`[]` for an empty list whose element type is inferred from context, or `[10, 20, 30]`), or construct it with `Vec.new<T>()` and `Vec.with_capacity<T>(n)` when you know the approximate size ahead of time.

Because `let` bindings are mutable by default until borrowed, mutating a `Vec` requires no extra mutability keyword. Dot calls automatically pass the receiver as `mut`, so `xs.push(move item)`, `xs.pop()`, `xs.sort()`, and `xs.clear()` work directly on a local `Vec`. Notice that `.push(move x)` takes ownership of `x`: for `Copy` scalars like `u64` or string literals, the call stays concise (`scores.push(42)`), and for a non-`Copy` local variable you write `names.push(move label)` to transfer ownership into the vector.

```blood title="src/vec_basics.blood"
namespace collections

pub fn top_two_sum(scores: Vec<u64>) -> u64 {
    let ranked = scores.clone()
    ranked.sort()

    let first = ranked.pop() ?? 0
    let second = ranked.pop() ?? 0
    first + second
}

pub fn scale_in_place(mut values: Vec<u64>, factor: u64) {
    for v in mut values {
        v *= factor
    }
}

test "Vec literals, push, pop, sort, and in-place iteration" {
    let nums: Vec<u64> = [30, 10, 50]
    nums.push(20)
    assert nums.len() == 4
    assert top_two_sum(nums) == 80

    scale_in_place(mut nums, 2)
    assert nums[0] == 60 && nums[3] == 40
}
```

### Reading Elements: Indexing vs. Safe Lookups {#vec-access}

Blood gives you four ways to read an element at index `i: u64`, and each makes a clear trade-off between ergonomics, failure handling, and cloning. Indexing with `v[i]` borrows the element directly without cloning, but **traps** with `bounds_check` if `i >= v.len()`. Use `v[i]` only when the index is guaranteed in bounds (for example, inside `for i in 0..v.len()`). Whenever an index might be out of range, reach for `.get_view(i)`, `.get_cloned(i)`, or `.get(i)`.

| Expression | Return Type | Out-of-Bounds Behavior | Clones `T`? | Best Used When |
|---|---|---|---|---|
| `v[i]` | Borrowed `T` (`view`) | Traps (`bounds_check`) | No | Index is provably in bounds (`0..v.len()`) |
| `v.get_view(i)` | `Option<view T>` | Returns `.None` | No | Absence is normal and you only need to read `T` |
| `v.get_cloned(i)` | `Option<T>` | Returns `.None` | Yes | Absence is normal and you need an owned `T` (pairs with `??`) |
| `v.get(i)` | `T fails { NotFound }` | Fails with `NotFound` | Yes | Propagating absence via `?` in a `fails { NotFound }` function |

A common surprise for newcomers coming from Rust is calling `v.get(0)` expecting an `Option`. In Blood, `Vec.get(i)` is a **failing** operation (`T fails { NotFound }`), not an `Option`-returning one. Calling it without `?`, `??`, or a `fails { NotFound }` clause is caught immediately at compile time.

```widget:code
{
  "type": "code",
  "filename": "src/first_item.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace demo\n\npub fn first_or_zero(scores: Vec<u64>) -> u64 {\n    // Vec.get(i) returns `T fails { NotFound }`, not `Option<T>`!\n    let head = scores.get(0)\n    head\n}\n\n// Fix 1 (Option + fallback): scores.get_cloned(0) ?? 0\n// Fix 2 (zero-clone borrow): if scores.get_view(0) is .Some(v) { v } else { 0 }",
  "diagnostic": {
    "afterLine": 5,
    "code": "unhandled_failure",
    "title": "unhandled failure `std.NotFound` from `Vec.get`",
    "lines": [
      "error[unhandled_failure]: `scores.get(0)` may fail with `std.NotFound`",
      "  help: add `fails { NotFound }` and propagate with `?`, provide a fallback with `?? 0`,",
      "        or use `scores.get_cloned(0)` / `scores.get_view(0)` for an `Option`"
    ]
  }
}
```

### Iterating Without Aliasing {#vec-iteration}

Blood supports three `for` loop modes over a `Vec<T>`:

`for x in xs` borrows each element read-only (`x` is a view, zero cloning). `for x in mut xs` lets you modify each element in place (`x += 1`). Because the loop holds an exclusive mutable borrow on `xs`'s backing buffer, you **cannot** push to, pop from, or pass `mut xs` inside the loop body—doing so could reallocate the buffer mid-iteration, and the checker rejects it with `aliased_loop_source`. Finally, `for x in move xs` consumes `xs` and transfers ownership of each element into the loop body.

## `str`, UTF-8 Text, and `std.bytes.Bytes` {#str-utf8-bytes}

Every `str` in Blood is guaranteed to be **valid UTF-8**. You can interpolate variables and expressions directly inside string literals with `$name` and `"${expr}"` (for any type implementing `Show`). There is no `+` operator on strings; to append to an existing `str` in place, call `s.push(other)` (or `std.text.push_u64(mut s, n)`), and to join a `Vec<str>` with a separator, call `std.text.join(parts, ", ")`.

Because UTF-8 is a variable-width encoding (1 to 4 bytes per Unicode scalar value), **`s.len()` returns the byte length (`u64`), not the character count**. The string `"café"` has 4 characters, but `'é'` takes 2 bytes in UTF-8, so `"café".len()` is `5`. To walk Unicode scalar values (`u32`), iterate over `s.chars()`.

Everyday text transformations are methods right on `str`: `.trim()`, `.split(",")`, `.lines()`, `.replace("old", "new")`, `.starts_with(...)`, `.ends_with(...)`, and `.contains(...)`.

### Slicing Safely on UTF-8 Boundaries {#utf8-boundaries}

Range slicing (`let head: view str = s[a..b]`, `s[..b]`, `s[a..]`) borrows a substring in O(1) without allocating—keep the `: view str` annotation on `let` bindings so Blood emits a zero-copy view instead of an owned copy. However, because `a` and `b` are **byte offsets**, slicing through the middle of a multi-byte character would produce invalid UTF-8 and **traps at runtime with `utf8_boundary`**.

Whenever a byte offset comes from external input or arithmetic, check `s.is_char_boundary(idx)` first, or snap it down safely to the nearest valid boundary with `s.floor_char_boundary(idx)`.

```widget:code
{
  "type": "code",
  "filename": "src/truncate.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace text_demo\n\npub fn bad_preview(s: str) -> str {\n    // \"café\" is 5 bytes: 'c'(0) 'a'(1) 'f'(2) 'é'(3..5)\n    // Byte 4 lands in the middle of 'é' -> traps utf8_boundary!\n    let cut: view str = s[0..4]\n    cut.to_owned()\n}\n\npub fn safe_preview(s: str, max_bytes: u64) -> str {\n    let end = s.floor_char_boundary(max_bytes)\n    let cut: view str = s[0..end]\n    cut.to_owned()\n}",
  "diagnostic": {
    "afterLine": 6,
    "code": "utf8_boundary",
    "title": "runtime trap: byte index 4 is not a UTF-8 char boundary in `\"café\"`",
    "lines": [
      "blood trap: utf8_boundary in text_demo.bad_preview",
      "  note: 'é' spans bytes 3..5; slicing at byte 4 splits a UTF-8 scalar",
      "  help: clamp byte offsets with `s.floor_char_boundary(n)` or inspect with `s.chars()`"
    ]
  },
  "timelineTitle": "UTF-8 Byte Layout of \"café\" (5 bytes, 4 scalars)",
  "timeline": [
    { "label": "0: 'c'", "edge": "1B", "status": "ok", "caption": "boundary 0" },
    { "label": "1: 'a'", "edge": "1B", "status": "ok", "caption": "boundary 1" },
    { "label": "2: 'f'", "edge": "1B", "status": "ok", "caption": "boundary 2" },
    { "label": "3..5: 'é'", "edge": "2B", "status": "error", "caption": "byte 4 is NOT a boundary" }
  ]
}
```

### Building Strings in Loops with `std.bytes.Bytes` {#bytes-builder}

If you assemble a large string across a loop—formatting CSV rows, rendering HTML, or building log lines—constructing temporary interpolated strings on every iteration wastes allocations. Instead, allocate a single `std.bytes.Bytes` buffer with `Bytes.with_capacity(n)`, append chunks using `.push_str(...)`, `.push_byte('\n')`, and `.push_u64(n)`, and convert the finished buffer into an owned `str` once at the end with `b.to_str()?` (or `std.bytes.Bytes.into_str(move b)?` to validate UTF-8 and transfer ownership with zero copy).

```blood title="src/text_and_bytes.blood"
namespace text_ops

pub fn csv_line(items: Vec<str>) -> str {
    let cleaned: Vec<str> = []
    for raw in items {
        cleaned.push(raw.trim().replace(",", ";"))
    }
    std.text.join(cleaned, ",")
}

pub fn count_chars(s: str) -> u64 {
    let n: u64 = 0
    for _c in s.chars() {
        n += 1
    }
    n
}

pub fn build_report(labels: Vec<str>) -> str fails { std.Malformed } {
    let out = std.bytes.Bytes.with_capacity(64)
    for i in 0..labels.len() {
        out.push_u64(i + 1)
        out.push_str(": ")
        out.push_str(labels[i])
        out.push_byte('\n')
    }
    std.bytes.Bytes.into_str(move out)?
}

test "UTF-8 lengths, char iteration, joining, and Bytes builder" {
    let word = "café"
    assert word.len() == 5
    assert count_chars(word) == 4
    assert word.is_char_boundary(3)
    assert !word.is_char_boundary(4)
    assert word.floor_char_boundary(4) == 3

    assert csv_line([" ada ", "a,b", "grace"]) == "ada,a;b,grace"
    assert build_report(["ok", "done"])? == "1: ok\n2: done\n"
}
```

## `Map<K, V>`, `OrderedMap`, `Set<T>`, and `SecureMap` {#maps-sets}

When you need key-value lookup or unique membership, Blood provides four focused hash collections. `Map<K, V>` and `Set<T>` live in `@prelude`; their keys/elements must implement `Eq + Hash` (built-in scalars and `str` already do, and your own structs/enums gain both via `@derive(Eq, Hash)`).

**`Map<K, V>`** stores key-value pairs in **insertion order**—until you call `.remove(k)`, which performs an O(1) swap-remove that moves the last entry into the vacated slot. If you want to preserve insertion order across deletions too, either call `m.shift_remove(k)` on `Map` or use **`std.OrderedMap<K, V>`**, whose `.remove(k)` always keeps order intact.

Like `Vec`, `Map` separates borrowing reads from cloning reads: `m.get_view(k)` returns `Option<view V>` with zero cloning, `m.lookup(k)` returns `Option<V>` (cloning the value), and `m.get(k)` returns `V fails { NotFound }` (cloning the value and integrating with `?`). Notice that `.contains(k)` and `.remove(k)` borrow the key, while `.insert(move k, move v)` takes ownership of both key and value.

**`Set<T>`** tracks unique elements with `Set.new()`, `.insert(move x) -> bool` (returns `true` if `x` was newly added), `.remove(x) -> bool`, `.contains(x) -> bool`, `.len()`, and `.items_view() -> [T]` for zero-clone iteration.

```deep-dive label="SECURITY PITFALL" title="Map and Set Are Unseeded — Use std.SecureMap for Untrusted Keys"
`Map<K, V>`, `Set<T>`, and `std.OrderedMap<K, V>` use a fast, **deterministic unseeded hash**. That makes them ideal for internal tables, compilers, and reproducible tests where keys are controlled by your program.

However, if keys arrive from **untrusted external input**—HTTP headers, query parameters, JSON object keys, or user-supplied IDs—an attacker can craft colliding keys that degrade lookups from O(1) to O(n) (a **HashDoS** attack). For any map or set keyed by untrusted data, use **`std.SecureMap<K, V>`** (keyed SipHash-1-3; use `std.SecureMap<T, ()>` for an untrusted set). Because `SecureMap.new()` draws a fresh random key from the OS, it declares `needs { std.sys.Random } fails { std.sys.IoError }`—making security visible right in the function signature.
```

```blood title="src/maps_and_sets.blood"
namespace lookup

pub fn count_words(words: Vec<str>) -> Map<str, u64> {
    let counts: Map<str, u64> = Map.new()
    for w in words {
        let next = (counts.lookup(w) ?? 0) + 1
        counts.insert(w.clone(), next)
    }
    counts
}

pub fn unique_count(tags: Vec<str>) -> u64 {
    let seen: Set<str> = Set.new()
    for t in tags {
        seen.insert(t.clone())
    }
    seen.len()
}

pub fn untrusted_headers() -> std.SecureMap<str, str>
    needs { std.sys.Random }
    fails { std.sys.IoError }
{
    let hdrs: std.SecureMap<str, str> = std.SecureMap.new()?
    hdrs.insert("x-request-id", "req-42")
    hdrs
}

test "Map lookups, Set deduplication, and OrderedMap order" {
    let counts = count_words(["ada", "grace", "ada"])
    assert counts.len() == 2
    assert (counts.lookup("ada") ?? 0) == 2
    assert counts.get_view("missing") is .None
    assert unique_count(["io", "net", "io"]) == 2

    let ord: std.OrderedMap<str, u64> = std.OrderedMap.new()
    ord.insert("first", 1)
    ord.insert("second", 2)
    ord.insert("third", 3)
    let _ = ord.remove("second")
    assert ord.len() == 2
    assert (ord.get_cloned("third") ?? 0) == 3
}
```

## Coming from Python and JavaScript {#compare-python-js}

If you are used to Python's `list`/`dict`/`str` or JavaScript's `Array`/`Map`/`string`, Blood's collections look familiar on the surface, with three major upgrades underneath: **no garbage collector**, **explicit missing-key types** (no silent `undefined` or runtime `KeyError`), and **explicit UTF-8 bytes vs. scalars**.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Collections & Text Across Languages",
  "tabs": [
    {
      "id": "python",
      "label": "Coming from Python",
      "summary": "Python lists and dicts are GC-managed reference objects; Blood's Vec and Map are single-owner zero-GC values with explicit views (.get_view) vs clones (.get_cloned).",
      "otherLangLabel": "Python (list, dict, str)",
      "otherCode": "scores = [10, 20, 30]\nfirst = scores[0] if scores else 0\n\ncounts = {\"ada\": 2}\nval = counts.get(\"missing\", 0)\n\n# len() counts code points; slicing allocates\nword = \"café\"\nassert len(word) == 4",
      "bloodCode": "let scores: Vec<u64> = [10, 20, 30]\nlet first = scores.get_cloned(0) ?? 0\n\nlet counts: Map<str, u64> = Map.new()\ncounts.insert(\"ada\", 2)\nlet val = counts.lookup(\"missing\") ?? 0\n\n// .len() is UTF-8 bytes; .chars() walks scalars\nlet word = \"café\"\nassert word.len() == 5"
    },
    {
      "id": "javascript",
      "label": "Coming from JavaScript",
      "summary": "JavaScript silently returns `undefined` on out-of-bounds array reads and measures strings in UTF-16 code units; Blood distinguishes trapping `[i]` from `Option` lookups and enforces valid UTF-8.",
      "otherLangLabel": "JavaScript (Array, Map, string)",
      "otherCode": "const scores = [10, 20, 30];\nconst first = scores[0] ?? 0; // silent undefined on miss\n\nconst counts = new Map([[\"ada\", 2]]);\nconst val = counts.get(\"missing\") ?? 0;\n\n// UTF-16 code units; substrings allocate\nconst word = \"café\";\nconsole.assert(word.length === 4);",
      "bloodCode": "let scores: Vec<u64> = [10, 20, 30]\nlet first = scores.get_cloned(0) ?? 0\n\nlet counts: Map<str, u64> = Map.new()\ncounts.insert(\"ada\", 2)\nlet val = counts.lookup(\"missing\") ?? 0\n\n// Valid UTF-8; view slices borrow in O(1)\nlet word = \"café\"\nlet head: view str = word[0..word.floor_char_boundary(4)]"
    }
  ]
}
```

## Looking Ahead: Pulling Back the Curtain on Ownership {#next-ownership}

Pause for a moment and look back at the signatures we just wrote across `Vec`, `str`, `Bytes`, and `Map`: `.push(move x)`, `.get_view(i)`, `for x in mut xs`, `let cut: view str = s[0..end]`, and `Bytes.into_str(move out)`. You have already been speaking Blood's ownership vocabulary—moving owners, mutating exclusively, and borrowing zero-copy views—without once writing a lifetime annotation.

Next, [count trail names](#ch/word-count) with a map. The ownership section explains which values you can borrow, edit or move.

```widget:quiz
{
  "type": "quiz",
  "title": "Check Your Understanding · Collections & Text",
  "subtitle": "Test your intuition on Vec access modes, UTF-8 boundaries, and HashDoS protection.",
  "questions": [
    {
      "id": "q-2-4-1",
      "kind": "compile",
      "prompt": "What happens when you compile this function?",
      "code": "pub fn first_tag(tags: Vec<str>) -> str {\n    let head = tags.get(0)\n    head\n}",
      "options": [
        { "id": "a", "label": "Compiles, returning \"\" when `tags` is empty" },
        { "id": "b", "label": "Fails with `unhandled_failure` because `Vec.get` returns `T fails { NotFound }`" },
        { "id": "c", "label": "Fails with `type_mismatch` because `Vec.get` returns `Option<str>`" },
        { "id": "d", "label": "Compiles, but traps with `bounds_check` at runtime" }
      ],
      "correctId": "b",
      "explanation": "In Blood, `Vec.get(i)` returns `T fails { NotFound }` (cloning on hit), not `Option<T>`. Because `first_tag` neither handles `NotFound` (e.g., `?? \"\"`) nor declares `fails { NotFound }`, the checker rejects it with `unhandled_failure`. Use `tags.get_cloned(0) ?? \"\"` or `tags.get_view(0)` when absence is normal."
    },
    {
      "id": "q-2-4-2",
      "kind": "trace",
      "prompt": "Given `let s = \"café\"` (where `'é'` is 2 UTF-8 bytes), what does `s.len()` return, and what happens if you evaluate `s[0..4]`?",
      "options": [
        { "id": "a", "label": "`s.len()` is `4`, and `s[0..4]` returns `\"café\"`" },
        { "id": "b", "label": "`s.len()` is `5`, and `s[0..4]` returns `\"caf\"`" },
        { "id": "c", "label": "`s.len()` is `5`, and `s[0..4]` traps with `utf8_boundary`" },
        { "id": "d", "label": "`s.len()` is `5`, and `s[0..4]` returns `.None`" }
      ],
      "correctId": "c",
      "explanation": "`str.len()` returns the byte length in UTF-8 (`c`=1, `a`=1, `f`=1, `é`=2 -> 5 bytes). Byte 4 lands in the middle of `'é'` (bytes 3..5), so `s[0..4]` traps with `utf8_boundary`. Use `s.floor_char_boundary(4)` (which returns `3`) before slicing."
    },
    {
      "id": "q-2-4-3",
      "kind": "concept",
      "prompt": "You are building an HTTP server that stores untrusted query parameter names from incoming requests in a lookup table. Which collection should you choose and why?",
      "options": [
        { "id": "a", "label": "`Map<str, str>` because it is in `@prelude` and automatically uses a random hash seed" },
        { "id": "b", "label": "`std.OrderedMap<str, str>` because preserving insertion order prevents hash collisions" },
        { "id": "c", "label": "`std.SecureMap<str, str>` because `Map`/`Set`/`OrderedMap` are unseeded and vulnerable to HashDoS" },
        { "id": "d", "label": "`Vec<(str, str)>` because Blood has no keyed hash map" }
      ],
      "correctId": "c",
      "explanation": "`Map`, `Set`, and `OrderedMap` use a fast deterministic unseeded hash, so adversarial keys can degrade lookups to O(n). `std.SecureMap` uses keyed SipHash-1-3 seeded from `std.sys.Random` to prevent HashDoS on untrusted keys."
    }
  ]
}
```

```challenge
{
  "id": "ch-2-4",
  "filename": "src/first_score.blood",
  "prompt": "`first_score` currently indexes `scores[0]`, which traps with `bounds_check` whenever `scores` is empty. Replace the trapping index with `scores.get_cloned(0) ?? 0` so an empty `Vec` safely returns `0`.",
  "starterCode": "namespace scoreboard\n\npub fn first_score(scores: Vec<u64>) -> u64 {\n    // BUG: traps with `bounds_check` when `scores` is empty!\n    scores[0]\n}\n\ntest \"empty scoreboard returns zero\" {\n    let empty: Vec<u64> = []\n    assert first_score(empty) == 0\n    assert first_score([42, 18]) == 42\n}",
  "solutionCode": "namespace scoreboard\n\npub fn first_score(scores: Vec<u64>) -> u64 {\n    scores.get_cloned(0) ?? 0\n}\n\ntest \"empty scoreboard returns zero\" {\n    let empty: Vec<u64> = []\n    assert first_score(empty) == 0\n    assert first_score([42, 18]) == 42\n}",
  "note": "Use `.get_cloned(0)` (which returns `Option<u64>`) combined with `?? 0` so both empty and non-empty vectors work without trapping.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_not_match",
      "pattern": "scores\\s*\\[\\s*0\\s*\\]",
      "message": "Remove the trapping `scores[0]` index access — it panics with `bounds_check` on an empty Vec."
    },
    {
      "kind": "must_match",
      "pattern": "\\.get_cloned\\(\\s*0\\s*\\)",
      "message": "Call `scores.get_cloned(0)` to safely fetch index 0 as an `Option<u64>`."
    },
    {
      "kind": "must_match",
      "pattern": "\\?\\?\\s*0",
      "message": "Provide a default fallback with `?? 0` so an empty Vec returns `0`."
    }
  ]
}
```
