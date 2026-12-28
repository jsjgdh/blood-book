---
title: Idiomatic Blood: Style, Naming & Traps
subtitle: Write Blood that reads like Blood — not translated Rust, Go, or Python — and dodge the sharpest compiler and runtime traps.
readTime: 11 MIN READ
---

## Think in Blood, not in another language

Every systems programmer brings muscle memory from another language. Most early Blood compiler refusals happen when habits from Rust or Go collide with Blood's deliberate simplifications: dot paths instead of `::`, mutable `let` without `let mut`, explicit conversion methods instead of `as`, and leading-dot enum variants like `.Some(v)`.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Translating everyday habits into idiomatic Blood",
  "tabs": [
    {
      "id": "rust",
      "label": "From Rust",
      "summary": "No `let mut`, no `::`, no `as`, no `;`, and no bare `Some(x)`. Pass `mut` at the call site so mutations are visible to the reader.",
      "otherLangLabel": "Rust",
      "otherCode": "let mut total: u64 = 0;\nfor x in items.iter() {\n    total += *x as u64;\n}\nOption::Some(total)",
      "bloodCode": "let total: u64 = 0\nfor x in items {\n    total += x.to_u64()\n}\n.Some(total)"
    },
    {
      "id": "go",
      "label": "From Go",
      "summary": "Replace `(val, err)` tuples and `nil` checks with typed `fails { E }` clauses, `?` propagation, and exhaustive `Option<T>` matching.",
      "otherLangLabel": "Go",
      "otherCode": "v, ok := cache[key]\nif !ok {\n    return fallback\n}\nreturn v",
      "bloodCode": "cache.get_view(key) ?? fallback"
    },
    {
      "id": "python",
      "label": "From Python",
      "summary": "Blood keeps readable list comprehensions and string interpolation, while making clones and types explicit.",
      "otherLangLabel": "Python",
      "otherCode": "names = [e.name for e in entries if e.ok]\nmsg = f\"ready: {len(names)}\"",
      "bloodCode": "let names = [e.name.clone() for e in entries if e.ok]\nlet msg = \"ready: ${names.len()}\""
    }
  ]
}
```

## Make impossible states unrepresentable

Compare two ways to model a door:

- A struct with two booleans (`open: bool, locked: bool`) allows a door to be **both open and locked at the same time**. Every function must defensively check for that impossible combination.
- A three-variant enum (`enum Door { Open, Closed, Locked }`) makes the impossible state unrepresentable in the type system.

```blood snippet="idiomatic_blood.blood"
```

Notice two more idioms in that listing:
- `door is .Open` is cleaner than a 3-arm `match` when checking a single variant.
- `names[i].clone()` stays visible on purpose: every heap copy in Blood is explicit so you can audit allocation hotspots at a glance.

## The Clone Trap Table

One of the most common performance surprises in Blood is calling a convenience method that clones when a zero-copy view method exists. Memorize this table:

| Clones (allocates) | Prefer (zero-copy view or move) | Why |
| --- | --- | --- |
| `Vec.get(i)` | `v.get_view(i)` or `v[i]` | `get` clones the element; `get_view` borrows it |
| `Map.get(k)` / `get_str(k)` | `m.get_view(k)` / `m.get_view_str(k)` | `get(k) ?? d` still clones on a hit |
| `Map.keys()` / `entries()` | `m.keys_view()` / `m.into_entries()` | Avoids allocating a full copy of keys/pairs |
| `Vec.append_cloned(mut v, more)` | `Vec.append_move(mut v, move more)` | Moves elements instead of cloning each one |
| `Vec.slice(v, a, b)` | `v.view_of()[a..b]` | Borrows a subslice with zero allocation |

## Runtime traps to know before shipping

Blood chooses safety over silent corruption. Built binaries exit with status `101` on runtime traps and `1` on uncaught failures:

1. **Checked arithmetic**: `+`, `-`, `*`, and unary `-` trap with `integer_overflow` in all builds. Opt into modular wraparound explicitly with `@overflow(wrap)` on a function or block — though `/ 0` and signed `MIN / -1` still trap.
2. **Wrapping integer conversions**: `.to_u64()` and `.to_u8()` never trap; out-of-range values wrap (`(-4).to_u64()` becomes `18446744073709551612`). Clamp first with `std.num.clamp(n, 0, 255).to_u8()`.
3. **Hash-flooding DoS**: Unseeded `Map` and `Set` are fast for trusted keys, but hostile network input can collide buckets. Use `std.SecureMap<K, V>` whenever keys come from untrusted callers.
4. **No guaranteed tail calls**: Deep recursion can overflow the stack. Rewrite unbounded loops using `loop (state = init) { ... continue(next) }`.

```deep-dive label="CANONICAL NAMING" title="How Blood standard library APIs are named"
Constructors use `T.new`, `T.from_*`, and `T.open`. Borrowing lookups end in `_view` (`get_view`, `keys_view`); ownership transfers use `into_*` (`into_vec`, `into_str`). Visibility is explicit: mark exported items and fields `pub`, and hidden ones `priv`.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Spot the Blood idiom",
  "subtitle": "Choose the answer that avoids hidden clones and runtime surprises.",
  "questions": [
    {
      "id": "idiom-0",
      "kind": "concept",
      "prompt": "You only need to read a `str` value stored inside a `Map<str, str>` without taking ownership. Which call avoids cloning on a cache hit?",
      "options": [
        { "id": "a", "label": "`map.get(key)`" },
        { "id": "b", "label": "`map.get_view(key)`" },
        { "id": "c", "label": "`map.get_cloned(key)`" }
      ],
      "correctId": "b",
      "explanation": "`map.get(key)` clones on a hit. `map.get_view(key)` returns a borrowed view with zero heap allocation."
    },
    {
      "id": "idiom-1",
      "kind": "concept",
      "prompt": "Your HTTP server indexes request headers coming from untrusted internet clients. Which map type should you choose?",
      "options": [
        { "id": "a", "label": "`std.SecureMap<str, str>`" },
        { "id": "b", "label": "Unseeded `Map<str, str>`" },
        { "id": "c", "label": "`Vec<(str, str)>` with `.iter()`" }
      ],
      "correctId": "a",
      "explanation": "`std.SecureMap` protects against algorithmic complexity / hash-collision attacks on untrusted keys."
    },
    {
      "id": "idiom-2",
      "kind": "concept",
      "prompt": "What does `(-1i64).to_u64()` do in Blood?",
      "options": [
        { "id": "a", "label": "Traps with `integer_overflow`." },
        { "id": "b", "label": "Returns `0`." },
        { "id": "c", "label": "Wraps without trapping — clamp with `std.num.max(n, 0).to_u64()` if you want saturation." }
      ],
      "correctId": "c",
      "explanation": "Integer conversions in Blood wrap rather than trap. Clamp or validate the range first when negative values are invalid."
    }
  ]
}
```

```challenge
{
  "id": "edit-idiomatic-blood",
  "filename": "idiomatic_blood.blood",
  "prompt": "Replace the verbose `match` in `can_enter` with the idiomatic single-variant pattern `door is .Open`.",
  "starterCode": "namespace idiomatic_blood\n\n@derive(Copy, Eq, Show)\npub enum Door {\n    Open\n    Closed\n    Locked\n}\n\npub fn can_enter(door: Door) -> bool {\n    match door { .Open => true, _ => false }\n}\n\npub fn active_names(names: [str], enabled: [bool]) -> Vec<str> {\n    let out: Vec<str> = []\n    for i in 0..names.len() {\n        if enabled[i] {\n            out.push(names[i].clone())\n        }\n    }\n    out\n}\n\ntest \"door enum prevents impossible states\" {\n    assert can_enter(.Open)\n    assert !can_enter(.Locked)\n    let picked = active_names([\"alpha\", \"beta\"], [true, false])\n    assert picked.len() == 1\n}",
  "solutionSnippet": "idiomatic_blood.blood",
  "note": "Blood's `is` operator tests a single variant cleanly: `door is .Open`.",
  "hints": [
    "In `can_enter`, replace `match door { .Open => true, _ => false }` with `door is .Open`."
  ],
  "tests": "blood test idiomatic_blood.blood",
  "passMessage": "Clean and idiomatic — single-variant checks read best with `is`.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Simplify `can_enter` to `door is .Open` while keeping the rest of the file unchanged."
    }
  ]
}
```
