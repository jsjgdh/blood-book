---
title: Maps and sets in practice
subtitle: A map associates a key with a value.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

A `Map<K, V>` associates each distinct key `K` with one value `V`. A `Set<T>` records unique membership without attaching a value. Reach for a `Map` when you need a lookup table—counts per trail name, users by ID, settings by key—and reach for a `Set` when the only question is "have I seen this before?".

Both `Map<K, V>` and `Set<T>` live in `@prelude`, so you can write them bare without a prefix. Keys in a map and items in a set must implement `Eq` and `Hash`. Built-in integers, `bool`, and `str` already do; for your own structs or enums, add `@derive(Eq, Hash)`.

## Choosing the right hash collection {#choosing-collection}

Blood provides four focused hash collections so you never pay for ordering or cryptographic hashing you don't need—and never forget them when you do:

| Collection | Ordering | Hash seed | Best for |
| --- | --- | --- | --- |
| `Map<K, V>` | Insertion order until `.remove(k)` swap-removes (`shift_remove` preserves order) | Unseeded (fast, deterministic) | Internal lookup tables, compilers, trusted keys |
| `std.OrderedMap<K, V>` | Always preserves insertion order across removals | Unseeded (fast, deterministic) | Deterministic output order even with deletions |
| `Set<T>` | Insertion order until swap-remove | Unseeded (fast, deterministic) | Deduplicating trusted values, membership checks |
| `std.SecureMap<K, V>` | Unordered / keyed SipHash-1-3 | Seeded via `std.sys.Random` | Any map or set (`SecureMap<T, ()>`) keyed by untrusted input |

## Try the example {#try-the-example}

The example below starts with a plain slice frequency counter `frequency(xs, target)` and then cross-checks it against a single-pass `Map<u64, u64>` and `Set<u64>` over the same trail markers.

```blood snippet="lesson_maps_sets.blood"
```

Trace the second test as `for marker in markers` walks `[2, 3, 2, 4]`:

| Step | `marker` | `counts.lookup(marker)` | `old` (`?? 0`) | `counts` after `insert` | `distinct` after `insert` |
| --- | --- | --- | --- | --- | --- |
| 1 | `2` | `.None` | `0` | `{ 2: 1 }` | `{ 2 }` |
| 2 | `3` | `.None` | `0` | `{ 2: 1, 3: 1 }` | `{ 2, 3 }` |
| 3 | `2` | `.Some(1)` | `1` | `{ 2: 2, 3: 1 }` | `{ 2, 3 }` |
| 4 | `4` | `.None` | `0` | `{ 2: 2, 3: 1, 4: 1 }` | `{ 2, 3, 4 }` |

Notice the update rule: the first time a marker appears, `counts.lookup(marker)` returns `.None`, so `?? 0` supplies `0` and `insert` stores `1`. When `2` appears a second time, `lookup` returns `.Some(1)`, `old + 1` is `2`, and `insert` overwrites the existing entry for `2`. Meanwhile, `distinct.insert(2)` on step 3 returns `false` and leaves `distinct.len()` at `3`.

## Reading and iterating without accidental clones {#reading-and-iterating}

Just like `Vec`, `Map` separates zero-clone borrows from cloning reads:

| Method | Return type | Clones `V`? | Use when |
| --- | --- | --- | --- |
| `m.get_view(k)` | `Option<view V>` | No | You only need to read the value (preferred for structs and long `str`) |
| `m.lookup(k)` | `Option<V>` | Yes | You want an owned copy and a fallback via `??` |
| `m.get(k)` | `V fails { NotFound }` | Yes | Missing key is an error to propagate with `?` |

When iterating, Blood has no `.iter()` method. Choose the view method that avoids cloning unless you actually need owned copies:

- `for k in m.keys_view()` — borrows keys without cloning
- `for v in m.values_view()` — borrows values without cloning
- `for item in s.items_view()` — borrows set items without cloning
- `m.for_each { (k, v) => ... }` — borrows key-value pairs without cloning
- `for entry in m.entries()` — returns cloned `(K, V)` pairs (convenient for small `Copy` types, avoid for large values)
- `for entry in m.into_entries()` — consumes the map and moves entries out with zero cloning

```blood title="src/map_views.blood"
namespace map_views

pub fn total_value_bytes(notes: Map<str, str>) -> u64 {
    let total: u64 = 0
    for v in notes.values_view() {
        total = total + v.len()
    }
    total
}

pub fn has_long_note(notes: Map<str, str>, key: str) -> bool {
    if notes.get_view(key) is .Some(v) {
        v.len() > 10
    } else {
        false
    }
}

test "zero-clone views on Map" {
    let notes: Map<str, str> = Map.new()
    notes.insert("north", "steep switchbacks")
    notes.insert("south", "flat")
    assert has_long_note(notes, "north")
    assert !has_long_note(notes, "south")
    assert !has_long_note(notes, "missing")
    assert total_value_bytes(notes) == 21
}
```

## Ownership and compile-time checks {#map-ownership}

Lookup operations (`get_view`, `lookup`, `get`, `contains`, `remove`) only **borrow** the key. Insertion (`insert(move k, move v)`) **takes ownership** of both key and value. When updating a non-`Copy` key like `str`, always finish the lookup before moving the key into `insert`:

```blood title="src/map_move_key.blood"
namespace map_move_key

pub fn bump(mut counts: Map<str, u64>, move key: str) {
    let prior = counts.lookup(key) ?? 0
    counts.insert(move key, prior + 1)
}
```

### This code does not compile {#compile-error-map}

Calling `m.get(k)` without handling `NotFound` is a compile error, not a silent `null` or runtime crash:

```blood title="bad.blood" status="compile-error"
namespace bad_map

pub fn score_for(scores: Map<str, u64>, name: str) -> u64 {
    // Error[unhandled_failure]: `Map.get` returns `u64 fails { NotFound }`
    scores.get(name)
}
```

Fix it either by adding `?? 0` (or using `scores.lookup(name) ?? 0`), or by declaring `fails { NotFound }` on `score_for` and propagating with `scores.get(name)?`.

```deep-dive label="SECURITY" title="Never put untrusted keys in Map, Set, or OrderedMap"
`Map`, `Set`, and `std.OrderedMap` use a fast, deterministic unseeded hash. That is great for local data and reproducible tests, but if keys come from network requests, HTTP headers, query parameters, or user JSON, an attacker can craft colliding keys that turn O(1) lookups into O(n) scans (HashDoS).

For untrusted keys, use `std.SecureMap<K, V>` (or `std.SecureMap<T, ()>` as a set). Creating one calls `std.SecureMap.new()?`, which declares `needs { std.sys.Random } fails { std.sys.IoError }` so the cryptographic seeding requirement is explicit in the signature.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "maps-sets-concept",
      "kind": "concept",
      "prompt": "Why is a set insufficient for frequency counting?",
      "options": [
        {
          "id": "a",
          "label": "It records presence but not the number of occurrences."
        },
        {
          "id": "b",
          "label": "Sets cannot contain numbers."
        }
      ],
      "correctId": "a",
      "explanation": "It records presence but not the number of occurrences. A map associates a key with a value. A set records membership without a value. Use a map when you need a count for each distinct name; use a set when you need to know if a name was seen. This chapter uses a small fixed sequence to understand the frequency rule before choosing a map API."
    },
    {
      "id": "maps-sets-view-vs-get",
      "kind": "concept",
      "prompt": "You have a `Map<str, Vec<u64>>` and only want to check the `.len()` of the vector stored under `\"north\"`. Which lookup avoids cloning the entire `Vec<u64>`?",
      "options": [
        {
          "id": "a",
          "label": "`m.get(\"north\")`"
        },
        {
          "id": "b",
          "label": "`m.lookup(\"north\")`"
        },
        {
          "id": "c",
          "label": "`m.get_view(\"north\")`"
        }
      ],
      "correctId": "c",
      "explanation": "`m.get_view(k)` returns `Option<view Vec<u64>>` without cloning. Both `m.lookup(k)` and `m.get(k)` clone the value."
    },
    {
      "id": "maps-sets-security",
      "kind": "concept",
      "prompt": "An HTTP handler counts occurrences of incoming request header names from the public internet. Which map type should it use?",
      "options": [
        {
          "id": "a",
          "label": "`Map<str, u64>`"
        },
        {
          "id": "b",
          "label": "`std.OrderedMap<str, u64>`"
        },
        {
          "id": "c",
          "label": "`std.SecureMap<str, u64>`"
        }
      ],
      "correctId": "c",
      "explanation": "Untrusted external keys can trigger hash collisions in unseeded `Map` and `std.OrderedMap`. `std.SecureMap` uses keyed SipHash-1-3 seeded from `std.sys.Random` to prevent HashDoS."
    }
  ]
}
```

```challenge
{
  "id": "maps-sets-edit",
  "filename": "lesson_maps_sets.blood",
  "prompt": "Repair line 5 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_maps_sets\n\nfn frequency(xs: [u64], target: u64) -> u64 {\n    let count: u64 = 0\n    for x in xs { if x == target { count = count + 2 } }\n    count\n}\n\ntest \"duplicates\" { assert frequency([2, 3, 2, 4], 2) == 2 }\n\ntest \"count and remember distinct markers\" {\n    let counts: Map<u64, u64> = Map.new()\n    let distinct: Set<u64> = Set.new()\n    let markers: Vec<u64> = [2, 3, 2, 4]\n    for marker in markers {\n        let old = counts.lookup(marker) ?? 0\n        counts.insert(marker, old + 1)\n        let _ = distinct.insert(marker)\n    }\n    assert distinct.len() == 3\n    assert counts.get(2)? == frequency(markers, 2)\n}\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "Given a list of trail markers, count how often a target occurs. Then generalize this approach to the map example in the collections chapter. The first occurrence must initialize a count and later occurrences must increment it."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 5 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_maps_sets.blood"
}
```
