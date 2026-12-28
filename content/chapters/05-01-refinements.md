---
title: Refinement Types & Zero-Cost Niches
subtitle: Encode domain invariants directly into types (`where self >= 1 && self <= 12`) for exhaustive matches and 1-byte `Option<Month>`.
readTime: 14 MIN READ
---

## Parse, Don't Validate {#what-are-refinements}

In most languages, a calendar month is stored as a raw `u8`. That single decision quietly leaks defensive boilerplate across your entire codebase: every helper function either trusts a comment (`// must be 1..=12`) or re-checks `if m < 1 || m > 12` and adds an `else => unreachable!()` arm to every `match`. You validate the same invariant at three different layers, and then throw away the proof every time you pass the `u8` to the next function.

Blood eliminates shotgun validation with **refinement types**. A refinement attaches a compile-time predicate directly to a base type using `where`:

```blood title="src/refinements.blood" snippet="refinements.blood"
```

Read `type Month = u8 where self >= 1 && self <= 12` as a contract carried by the type itself. This is **"parse, don't validate"** enforced by the compiler: you check raw untrusted integers **once** at the boundary of your system to produce a `Month`, and from that point on every function receiving `m: Month` holds a static proof that `1 <= m <= 12`.

Look at `quarter(m: Month)` above. There is no `_ => "invalid"` fallback arm, and the compiler accepts it without warning. Because Blood's exhaustiveness checker reads the refinement bounds `1..=12`, it proves that the four arms cover every value `Month` can ever hold. If you accidentally omit `12`, Blood rejects the match with `non_exhaustive_match`; if you add a redundant `_ =>` arm, it flags `unreachable_match_arm`.

## Boundary Narrowing: Guards and `Type.check` {#narrowing-guards}

Refined values have to come from somewhere. When your program reads a `u8` from JSON, a binary packet, or user input, that value starts out unrefined. Blood gives you two clean ways to cross the boundary from raw `u8` into `Month`.

The first is **flow-sensitive guard narrowing**. When you write `if n >= 1 && n <= 12`, Blood narrows `n` inside the `then` branch to satisfy `Month`'s predicate. You can pass `n` straight into `quarter(n)` with no cast, no wrapper allocation, and no redundant check inside `quarter`.

The second is the compiler-generated **`Type.check` constructor**. Every refinement type automatically provides `Type.check(raw) -> Option<Type>`. Calling `Month.check(n)` returns `.Some(m)` when `n` satisfies the predicate and `.None` otherwise. Use `.check` when you want to store a refined value in a struct, return `Option<Month>` across a module boundary, or unwrap early with `let .Some(m) = Month.check(n) else { return .None }`.

| Entry Point | Syntax | Best Used For | Runtime Cost |
| --- | --- | --- | --- |
| Compile-time literal | `quarter(6)` | Known constants in code and tests | Zero (verified statically) |
| Flow-sensitive guard | `if n >= 1 && n <= 12 { quarter(n) }` | Local boundary checks in control flow | Single range comparison |
| Built-in constructor | `Month.check(n)` | Returning `Option<Month>` or populating structs | Single range comparison |

### When You Forget the Boundary Guard {#compiler-refusal}

What happens if you try to hand an unnarrowed `u8` straight to `quarter`? The compiler refuses to guess and points straight at the missing proof:

```widget:code
{
  "type": "code",
  "filename": "src/bad_quarter.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace calendar\n\ntype Month = u8 where self >= 1 && self <= 12\n\nfn quarter(m: Month) -> str {\n    match m {\n        1 | 2 | 3 => \"Q1\"\n        4 | 5 | 6 => \"Q2\"\n        7 | 8 | 9 => \"Q3\"\n        10 | 11 | 12 => \"Q4\"\n    }\n}\n\npub fn unsafe_quarter(n: u8) -> str {\n    quarter(n)\n}",
  "diagnostic": {
    "afterLine": 15,
    "code": "type_mismatch",
    "title": "unrefined `u8` does not satisfy `Month` (`self >= 1 && self <= 12`)",
    "lines": [
      "expected `Month`, found `u8` in call to `quarter`",
      "help: narrow `n` with `if n >= 1 && n <= 12` or convert with `Month.check(n)`"
    ]
  }
}
```

You cannot smuggle an unchecked `0` or `255` into `quarter`. Adding a single boundary check—either a guard or `Month.check(n)`—establishes the proof once and makes the entire downstream call chain compile cleanly:

```widget:code
{
  "type": "code",
  "filename": "src/boundary_ok.blood",
  "statusLabel": "Example",
  "statusTone": "ok",
  "code": "pub fn quarter_label(n: u8) -> Option<str> {\n    let .Some(m) = Month.check(n) else {\n        return .None\n    }\n    .Some(quarter(m))\n}",
  "timelineTitle": "Boundary Proof Flow",
  "timeline": [
    {
      "label": "n: u8 (0..=255)",
      "edge": "Month.check(n)",
      "status": "active",
      "caption": "Untrusted input checked once at the system boundary."
    },
    {
      "label": "m: Month (1..=12)",
      "edge": "quarter(m)",
      "status": "ok",
      "altBranch": {
        "edge": "else",
        "label": "return .None"
      },
      "caption": "Proof travels in the type; downstream callees skip checks."
    },
    {
      "label": ".Some(\"Q1\"..\"Q4\")",
      "status": "ok",
      "caption": "Exhaustive 4-arm match with no dead fallback branch."
    }
  ]
}
```

## Defensive Checks vs. Refinement Types {#compare-languages}

If you come from Go, Python, or Rust, you have already written this invariant by hand. Compare how each language enforces a `1..=12` month against Blood's compiler-checked refinement:

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Enforcing a 1..=12 Month Invariant Across Languages",
  "tabs": [
    {
      "id": "go",
      "label": "Go",
      "summary": "Go type aliases carry no range proof, so every downstream function must either return an error or panic in a default branch.",
      "otherLangLabel": "Go (runtime switch + panic)",
      "otherCode": "type Month uint8\n\nfunc quarter(m Month) string {\n    switch m {\n    case 1, 2, 3:\n        return \"Q1\"\n    case 4, 5, 6:\n        return \"Q2\"\n    case 7, 8, 9:\n        return \"Q3\"\n    case 10, 11, 12:\n        return \"Q4\"\n    default:\n        panic(\"invalid month\") // caller forgot to validate\n    }\n}",
      "bloodCode": "type Month = u8 where self >= 1 && self <= 12\n\nfn quarter(m: Month) -> str {\n    match m {\n        1 | 2 | 3 => \"Q1\"\n        4 | 5 | 6 => \"Q2\"\n        7 | 8 | 9 => \"Q3\"\n        10 | 11 | 12 => \"Q4\"\n    }\n}"
    },
    {
      "id": "python",
      "label": "Python",
      "summary": "Python checks ranges dynamically at runtime; nothing stops a caller from passing 0 or 99 until execution hits the branch.",
      "otherLangLabel": "Python (runtime ValueError)",
      "otherCode": "def quarter(m: int) -> str:\n    if m in (1, 2, 3):\n        return \"Q1\"\n    if m in (4, 5, 6):\n        return \"Q2\"\n    if m in (7, 8, 9):\n        return \"Q3\"\n    if m in (10, 11, 12):\n        return \"Q4\"\n    raise ValueError(f\"invalid month: {m}\")",
      "bloodCode": "type Month = u8 where self >= 1 && self <= 12\n\npub fn quarter_of(n: u8) -> Option<str> {\n    if n >= 1 && n <= 12 {\n        .Some(quarter(n))\n    } else {\n        .None\n    }\n}"
    },
    {
      "id": "rust",
      "label": "Rust",
      "summary": "Rust can wrap u8 in a private newtype struct, but match on the inner u8 still requires an unreachable!() arm and custom niche work for ranges beyond NonZeroU8.",
      "otherLangLabel": "Rust (newtype + unreachable!)",
      "otherCode": "pub struct Month(u8);\n\nimpl Month {\n    pub fn new(n: u8) -> Option<Self> {\n        (1..=12).contains(&n).then_some(Self(n))\n    }\n}\n\nfn quarter(m: Month) -> &'static str {\n    match m.0 {\n        1..=3 => \"Q1\",\n        4..=6 => \"Q2\",\n        7..=9 => \"Q3\",\n        10..=12 => \"Q4\",\n        _ => unreachable!(), // compiler cannot see 1..=12\n    }\n}",
      "bloodCode": "type Month = u8 where self >= 1 && self <= 12\n\npub fn parse_month(n: u8) -> Option<Month> {\n    Month.check(n)\n}\n\n// Option<Month> is 1 byte; match m needs no `_ =>` arm"
    }
  ]
}
```

## Zero-Cost Niche Optimization {#niche-layout}

Refinements do not wrap values in heap allocations or runtime metadata. A `Month` occupies the exact same 1 byte in memory as a plain `u8`. Even better: narrowing the set of valid bit patterns lets Blood make optional values **smaller**.

An unrefined `u8` uses all 256 bit patterns (`0..=255`), so `Option<u8>` has nowhere inside that byte to record `.None`. The compiler must add a second byte as a discriminant tag, doubling `Option<u8>` to **2 bytes**.

A `Month`, however, proves that bit patterns `0` and `13..=255` can never represent a valid `.Some(Month)`. Blood's layout engine repurposes one of those impossible bit patterns—a **niche**—to encode `.None`. As a result, `Option<Month>` fits in **1 single byte**, cutting the size of `Vec<Option<Month>>` in half while giving you stronger compile-time safety.

```widget:memory-layout
{
  "type": "memory-layout",
  "title": "Niche Optimization: `Option<u8>` vs `Option<Month>`",
  "subtitle": "Verified by `std.mem.size_of` in Blood's official refinements test suite.",
  "items": [
    {
      "typeName": "u8",
      "sizeBytes": 1,
      "maxBytes": 2,
      "note": "All 256 bit patterns valid (0..=255)",
      "segments": [{ "label": "value (1B)", "bytes": 1, "tone": "solid" }]
    },
    {
      "typeName": "Month",
      "sizeBytes": 1,
      "maxBytes": 2,
      "note": "Zero wrapper overhead; only 1..=12 are valid",
      "segments": [{ "label": "1..=12 (1B)", "bytes": 1, "tone": "solid" }]
    },
    {
      "typeName": "Option<u8>",
      "sizeBytes": 2,
      "maxBytes": 2,
      "note": "No unused bit pattern — needs a separate 1-byte tag",
      "segments": [
        { "label": "tag (1B)", "bytes": 1, "tone": "accent" },
        { "label": "value (1B)", "bytes": 1, "tone": "solid" }
      ]
    },
    {
      "typeName": "Option<Month>",
      "sizeBytes": 1,
      "maxBytes": 2,
      "note": "Bit pattern 0 encodes .None — 50% smaller than Option<u8>",
      "segments": [{ "label": "1..=12 or niche 0 (.None) (1B)", "bytes": 1, "tone": "niche" }]
    }
  ]
}
```

## Designing Domain Refinements {#domain-refinements}

Whenever you catch yourself writing a comment about what numbers a field or parameter is allowed to hold, ask whether that invariant belongs in a refinement type instead.

```deep-dive label="CONCEPT DEEP DIVE" title="Put Invariants in Types, Not Comments"
Good refinement types model tight, ubiquitous domain boundaries:

`type Port = u16 where self >= 1` guarantees a non-zero TCP or UDP port (`Option<Port>` stays 2 bytes instead of growing to 4 bytes with tag + alignment padding).

`type Percent = u8 where self <= 100` restricts progress bars, discounts, and CPU weights to `0..=100` while keeping `Option<Percent>` at 1 byte.

`type SlotIndex = u8 where self < 64` or `type PositiveCount = u64 where self >= 1` ensures array slots and divisor counts can never be out of range or zero when passed deep into hot loops.

Blood also checks the predicate itself at compile time. A `where` clause must be pure and total: calling a recursive, mutating, or failing function inside `where` is rejected with `totality_violation`. An impossible unsigned range such as `u8 where self > 10 && self < 5` is rejected immediately with `contract_violation_static`.
```

## Check Your Understanding {#checkpoint-5-1}

```widget:quiz
{
  "type": "quiz",
  "title": "Refinement Types Checkpoint",
  "subtitle": "Test your mental model of boundary narrowing, exhaustiveness, and niche layouts.",
  "questions": [
    {
      "id": "q5-1-1",
      "kind": "compile",
      "prompt": "Given `type Month = u8 where self >= 1 && self <= 12` and `fn quarter(m: Month) -> str`, will this function compile?",
      "code": "pub fn label(raw: u8) -> str {\n    quarter(raw)\n}",
      "options": [
        { "id": "a", "label": "Yes — Blood inserts an automatic runtime panic if `raw` is out of range" },
        { "id": "b", "label": "No — `type_mismatch` because `raw: u8` has not been narrowed to `Month`" },
        { "id": "c", "label": "Yes — `Month` is just a documentation alias for `u8`" }
      ],
      "correctId": "b",
      "explanation": "Blood never silently coerces an unrefined `u8` into `Month`. You must establish the proof at the boundary using either `if raw >= 1 && raw <= 12` or `Month.check(raw)`."
    },
    {
      "id": "q5-1-2",
      "kind": "trace",
      "prompt": "Given `type Month = u8 where self >= 1 && self <= 12`, what is `std.mem.size_of<Option<Month>>()`?",
      "options": [
        { "id": "a", "label": "`2` bytes (same as `Option<u8>`)" },
        { "id": "b", "label": "`1` byte (Blood uses an excluded bit pattern as the `.None` niche)" },
        { "id": "c", "label": "`8` bytes (refinement types are heap-boxed)" }
      ],
      "correctId": "b",
      "explanation": "Refinement types have zero runtime wrapper overhead and enable niche optimization: `Option<Month>` is 1 byte, half the size of `Option<u8>`."
    },
    {
      "id": "q5-1-3",
      "kind": "concept",
      "prompt": "Why does `match m` over `1..=12` inside `fn quarter(m: Month) -> str` compile without a `_ =>` wildcard arm?",
      "options": [
        { "id": "a", "label": "Blood does not require `match` expressions to be exhaustive" },
        { "id": "b", "label": "The exhaustiveness checker reads `Month`'s `where` bounds (`1..=12`) and proves all valid values are handled" },
        { "id": "c", "label": "The compiler synthesizes an implicit `_ => \"\"` arm behind the scenes" }
      ],
      "correctId": "b",
      "explanation": "Blood's exhaustiveness checker is refinement-aware. Because `Month` statically rules out `0` and `13..=255`, covering `1..=12` is complete with no dead fallback arm."
    }
  ]
}
```

```challenge
{
  "id": "ch-5-1",
  "filename": "src/percent.blood",
  "prompt": "Define a refinement type `Percent` over `u8` restricted to `0..=100` (`self <= 100`).",
  "starterCode": "// Define refinement type Percent for 0..=100\ntype Percent = u8",
  "solutionCode": "type Percent = u8 where self <= 100",
  "note": "Because `u8` is already `>= 0`, `where self <= 100` leaves 155 unused bit patterns for `Option<Percent>` to fit in 1 byte.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "type\\s+Percent\\s*=\\s*u8\\s+where\\s+.*self\\s*<=\\s*100",
      "message": "Write `type Percent = u8 where self <= 100`."
    }
  ]
}
```
