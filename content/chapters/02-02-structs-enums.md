---
title: Structs, Enums & Pattern Matching
subtitle: Product and sum types, explicit visibility, `@derive(Copy, std.Eq, std.Show)`, dot-shorthand variants, and exhaustive pattern matching.
readTime: 14 MIN READ
---

## Product Types: Structs, Visibility, and Value Semantics {#structs-derives}

Every nontrivial program shapes its domain out of two complementary building blocks: **product types** (structs, which combine fields with *and*) and **sum types** (enums, which choose between variants with *or*). Together, they form Blood's algebraic data types.

Structs in Blood are **plain value types**, not heap-allocated reference objects. When you bind a struct to a variable, its fields live inline in the value itself—there is no hidden pointer indirection and no invisible reference count. By default, passing a struct to a bare parameter (`fn f(p: Point)`) borrows it read-only, while transferring ownership (`move`) moves the value once.

Every top-level item and struct field has explicit visibility: `pub` for exported surfaces and `priv` for hidden internals. Use `pub` fields on plain data records like `Point` where every field combination is valid. Use `priv` fields whenever a struct carries an invariant—such as a non-negative balance or a validated port—so outside namespaces cannot forge invalid values (`privacy_violation`), read private internals (`sealed_field_read`), or mutate them behind your back (`sealed_field_write`).

Small structs whose fields are all plain bits can opt into implicit bitwise copying with `@derive(Copy)`. Blood does not have a `copy struct` keyword—writing that legacy form is rejected with `old_syntax`. If you attach `@derive(Copy)` to a struct containing a heap-owning field such as `str` or `Vec<T>`, the compiler refuses it with `invalid_copy`. You can combine multiple traits in a single attribute, such as `@derive(Copy, std.Eq, std.Show)`.

Derives work identically on **generic** structs and enums. Writing `@derive(std.Eq, std.Show)` on `Duo<T>` or `Maybe<T>` generates one parametric implementation that instantiates automatically for any concrete `T` satisfying those traits.

To create a slightly modified struct without mutating the original, use **struct update syntax** (`..p`): name only the fields you want to replace, and Blood fills the rest from `p`.

```blood title="src/structs.blood"
namespace shapes

@derive(Copy, std.Eq, std.Show)
pub struct Point {
    pub x: i64,
    pub y: i64,
}

/// Private fields seal invariants inside the declaring namespace.
@derive(std.Eq)
pub struct Account {
    pub owner: str,
    priv balance: u64,
}

pub fn open_account(move owner: str, initial: u64) -> Account {
    Account { owner, balance: initial }
}

pub fn balance_of(a: Account) -> u64 {
    a.balance
}

/// `@derive` on generic structs and enums instantiates per concrete type.
@derive(std.Eq, std.Show)
pub struct Duo<T> {
    pub a: T,
    pub b: T,
}

@derive(std.Eq, std.Show)
pub enum Maybe<T> {
    No,
    Yes { v: T },
}

pub fn shift_x(p: Point, dx: i64) -> Point {
    Point { x: p.x + dx, ..p }
}

test "value semantics, derives, and struct update" {
    let p = Point { x: 1, y: 2 }
    assert shift_x(p, 5) == Point { x: 6, y: 2 }
    assert p.x == 1

    let d = Duo<u64> { a: 1, b: 2 }
    assert d == d && d != Duo<u64> { a: 2, b: 1 }
    assert !std.text.show(d).is_empty()

    let m: Maybe<str> = .Yes("ready")
    assert m == .Yes("ready") && m != .No

    let acct = open_account("ada", 250)
    assert balance_of(acct) == 250
}
```

## Sum Types: Enums and Dot-Shorthand {#enums-dot}

When a value must be **exactly one** of several distinct shapes, model it as an `enum`. Unlike C enums that are merely named integers, each variant in a Blood enum can carry its own structured payload—named fields (`Rect { w: u64, h: u64 }`), a single field (`Circle { r: u64 }`), or no payload at all (`Empty`). Because the compiler tracks the tag alongside the payload, illegal combinations of fields cannot be constructed.

Whenever Blood already knows an enum's expected type from context—a function parameter, a return type, a typed `let` binding, or a `match` scrutinee—you can write **dot-shorthand** (`.Circle(r)`, `.Rect { w, h }`, `.Some(v)`, `.None`) instead of repeating the enum name. Single-field variants like `Circle { r: u64 }` and `Yes { v: T }` also accept concise positional shorthand (`.Circle(5)`), keeping call sites and patterns crisp without losing static type safety.

```widget:memory-layout
{
  "type": "memory-layout",
  "title": "Product vs. Sum Types in Memory",
  "subtitle": "A struct lays out all fields side by side (sum of sizes); an enum stores a discriminant tag plus space for its single largest variant.",
  "items": [
    {
      "typeName": "Point { x: i64, y: i64 }",
      "sizeBytes": 16,
      "maxBytes": 24,
      "note": "Product type: stores both fields inline with zero heap allocation.",
      "segments": [
        { "label": "x: i64", "bytes": 8, "tone": "solid" },
        { "label": "y: i64", "bytes": 8, "tone": "solid" }
      ]
    },
    {
      "typeName": "Shape (Circle | Rect | Empty)",
      "sizeBytes": 24,
      "maxBytes": 24,
      "note": "Sum type: discriminant tag + payload sized to largest variant (Rect: w + h = 16B).",
      "segments": [
        { "label": "tag", "bytes": 8, "tone": "accent" },
        { "label": "payload union (w, h)", "bytes": 16, "tone": "solid" }
      ]
    },
    {
      "typeName": "Option<u64>",
      "sizeBytes": 16,
      "maxBytes": 24,
      "note": "Standard sum type for optional values: .None sets the tag; .Some(v) populates the payload.",
      "segments": [
        { "label": "tag", "bytes": 8, "tone": "accent" },
        { "label": "value: u64", "bytes": 8, "tone": "niche" }
      ]
    }
  ]
}
```

## Exhaustive `match` and Pattern Guards {#exhaustive-match}

`match` is an expression that inspects a value against an ordered list of patterns and evaluates the first matching arm. Because `match` is **exhaustive**, the compiler proves that every possible variant is handled. If you later add a `Triangle` variant to `Shape`, Blood immediately flags every `match` expression in your codebase that forgot to account for it.

```widget:code
{
  "type": "code",
  "filename": "src/shapes_err.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "pub fn area(s: Shape) -> u64 {\n    match s {\n        .Circle(r) => 3 * r * r,\n        .Rect { w, h } => w * h,\n    }\n}",
  "diagnostic": {
    "afterLine": 2,
    "code": "non_exhaustive_match",
    "title": "a `match` with no arm for a case",
    "lines": [
      "missing pattern: `Shape.Empty`",
      "help: add an arm for `.Empty => ...`, or a catch-all `_ => ...` arm"
    ]
  }
}
```

When a structural pattern alone is not specific enough, attach a **match guard** with `if`—for example, `.Rect { w, h } if w == h => "square"`. Blood evaluates arms top to bottom: if a guard evaluates to `false`, matching falls through to the next arm. Guards must stay pure and read-only; mutating state, moving values, failing, or calling a `needs` service inside a guard is refused with `invalid_pattern_guard`. Keep side effects inside the arm body.

In braced variant patterns, write `..` to skip fields you do not need (`.Rect { w, .. }`). In positional patterns, name every slot explicitly with `_` (`.Circle(_)`); Blood forbids `..` inside positional patterns so arity changes never slip past silently.

```blood title="src/shapes.blood"
namespace shapes

@derive(Copy, std.Eq)
pub enum Shape {
    Circle { r: u64 },
    Rect { w: u64, h: u64 },
    Empty,
}

pub fn area(s: Shape) -> u64 {
    match s {
        .Circle(r) => 3 * r * r,
        .Rect { w, h } => w * h,
        .Empty => 0,
    }
}

pub fn classify(s: Shape) -> str {
    match s {
        .Circle(r) if r == 0 => "point",
        .Circle(_) => "circle",
        .Rect { w, h } if w == h => "square",
        .Rect { w, .. } if w > 100 => "wide rect",
        .Rect { .. } => "rect",
        .Empty => "empty",
    }
}

test "exhaustive match and guards" {
    assert area(.Rect { w: 2, h: 3 }) == 6
    assert area(.Empty) == 0
    assert classify(.Rect { w: 4, h: 4 }) == "square"
    assert classify(.Rect { w: 120, h: 4 }) == "wide rect"
    assert classify(.Circle(0)) == "point"
}
```

```deep-dive label="SECURITY & MEMORY DEEP DIVE" title="Why match Copies Enum Payloads (and How to Protect Secrets)"
When you `match` an enum and bind its payload, Blood's lowering can copy the variant's payload bytes into a stack temporary. For ordinary domain data—shapes, AST nodes, parsed tokens—this flat copy is fast, cache-friendly, and completely invisible to program semantics.

For cryptographic keys, session tokens, or passwords that must be wiped with `volatile_zero` before release, an implicit stack copy is a hazard: wiping the original buffer will not clear stale copies left in a stack frame by a `match` arm. Never wrap zeroize-on-drop secrets inside an enum variant you destructure with `match`. Store sensitive material in a flat, non-`Copy` struct or use `std.crypto.Secret`, which keeps ownership pinned to a single wipeable buffer.
```

## `Option<T>`, `is`, `let ... else`, and `??` {#option-guards}

Blood has no `null` and no `undefined`. When a value might be absent, its type says so explicitly with the prelude enum `Option<T>`, whose two variants are `.Some(v)` and `.None`. Writing a full 2-arm `match` for every optional check quickly becomes boilerplate, so Blood gives you three focused shorthand forms alongside `match`.

| Construct | When to use | Binds inner value? | Requirement / Pitfall |
|---|---|---|---|
| `match x { ... }` | Branching on 2+ variants, guards, or computing a result from every case | Yes, per arm | Must be exhaustive (`non_exhaustive_match`); guards must be pure (`invalid_pattern_guard`) |
| `if x is .Some(v)` | Running a branch only when a single pattern matches (or testing a condition) | Yes, inside the `if` block | Prefer over a 2-arm `match` that returns `bool` or `()` |
| `let .Some(v) = x else { ... }` | Early-exit guard clause keeping the happy path flat and unindented | Yes, in the enclosing scope | `else` block must diverge (`return`, `fail`, `break`, or `continue`); otherwise `let_else_falls_through` |
| `x ?? fallback` | Supplying an inline default for `.None` or a failing expression | No (yields unwrapped value) | Right-associative: `a ?? b ?? default` checks left to right |

Notice the crisp division of labor: use `??` when you just need a fallback value, `if x is .Some(v)` when you only act on a hit, `let .Some(v) = x else { return ... }` when a missing value ends the current function or loop iteration, and `match` when every variant carries real logic.

```blood title="src/options.blood"
namespace options

pub fn first_or_zero(v: Vec<u64>) -> u64 {
    v.get_cloned(0) ?? 0
}

pub fn pick_port(primary: Option<u64>, backup: Option<u64>) -> u64 {
    primary ?? backup ?? 8080
}

pub fn greet_optional(maybe_name: Option<str>) -> str {
    let .Some(name) = maybe_name else { return "guest" }
    "hi, $name"
}

pub fn is_non_empty(maybe_name: Option<str>) -> bool {
    if maybe_name is .Some(name) {
        !name.is_empty()
    } else {
        false
    }
}

test "option shorthands" {
    let nums: Vec<u64> = [42, 7]
    assert first_or_zero(nums) == 42
    assert first_or_zero([]) == 0
    assert pick_port(.None, .Some(9000)) == 9000
    assert pick_port(.None, .None) == 8080
    assert greet_optional(.Some("ada")) == "hi, ada"
    assert greet_optional(.None) == "guest"
    assert is_non_empty(.Some("ada"))
    assert !is_non_empty(.Some(""))
}
```

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "How Blood Compares: Algebraic Data Types",
  "tabs": [
    {
      "id": "ts",
      "label": "vs. TypeScript",
      "summary": "TypeScript simulates sum types with tagged object unions and manual `switch` checks. Blood builds tags, dot-shorthand, and exhaustiveness directly into value types.",
      "otherLangLabel": "TypeScript",
      "otherCode": "type Shape =\n  | { kind: 'circle'; r: number }\n  | { kind: 'rect'; w: number; h: number }\n  | { kind: 'empty' };\n\nfunction area(s: Shape): number {\n  switch (s.kind) {\n    case 'circle': return 3 * s.r * s.r;\n    case 'rect': return s.w * s.h;\n    case 'empty': return 0;\n  }\n}",
      "bloodCode": "@derive(Copy)\npub enum Shape {\n    Circle { r: u64 },\n    Rect { w: u64, h: u64 },\n    Empty,\n}\n\npub fn area(s: Shape) -> u64 {\n    match s {\n        .Circle(r) => 3 * r * r,\n        .Rect { w, h } => w * h,\n        .Empty => 0,\n    }\n}"
    },
    {
      "id": "py",
      "label": "vs. Python",
      "summary": "Python's `match` checks class patterns at runtime and allows unhandled cases to fall through silently as `None`. Blood verifies every variant at compile time with zero heap allocation.",
      "otherLangLabel": "Python",
      "otherCode": "@dataclass\nclass Circle: r: int\n@dataclass\nclass Rect: w: int; h: int\n\ndef area(s: Circle | Rect | None) -> int:\n    match s:\n        case Circle(r): return 3 * r * r\n        case Rect(w, h): return w * h\n        case None: return 0",
      "bloodCode": "pub fn area(s: Shape) -> u64 {\n    match s {\n        .Circle(r) => 3 * r * r,\n        .Rect { w, h } => w * h,\n        .Empty => 0,\n    }\n}"
    },
    {
      "id": "rust",
      "label": "vs. Rust",
      "summary": "Blood shares Rust's value semantics and exhaustive `match`, but removes repetitive `Enum::Variant` prefixes via dot-shorthand and adds `??` for concise Option/failure defaults.",
      "otherLangLabel": "Rust",
      "otherCode": "fn greet(maybe: Option<&str>) -> String {\n    let Some(name) = maybe else {\n        return \"guest\".to_string();\n    };\n    format!(\"hi, {name}\")\n}\n\nfn port_or(p: Option<u64>) -> u64 {\n    p.unwrap_or(8080)\n}",
      "bloodCode": "pub fn greet(maybe: Option<str>) -> str {\n    let .Some(name) = maybe else { return \"guest\" }\n    \"hi, $name\"\n}\n\npub fn port_or(p: Option<u64>) -> u64 {\n    p ?? 8080\n}"
    }
  ]
}
```

## Check Your Understanding {#checkpoint-2-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Structs, Enums & Pattern Matching Checkpoint",
  "subtitle": "Test your mental model of Blood's derives, exhaustiveness, guards, and Option shorthands.",
  "questions": [
    {
      "id": "q2-2-1",
      "kind": "concept",
      "prompt": "How do you make a small struct `Pair` bitwise-copyable in Blood?",
      "options": [
        { "id": "a", "label": "`copy struct Pair { pub a: u64, pub b: u64 }`" },
        { "id": "b", "label": "`@derive(Copy) pub struct Pair { pub a: u64, pub b: u64 }`" },
        { "id": "c", "label": "All structs in Blood are `Copy` automatically." }
      ],
      "correctId": "b",
      "explanation": "Blood replaced the legacy `copy struct` form with `@derive(Copy)` (writing `copy struct` fails with `old_syntax`). Non-Copy structs move by default so ownership transfers stay explicit."
    },
    {
      "id": "q2-2-2",
      "kind": "compile",
      "prompt": "Does this function compile? Look closely at the `else` block.",
      "code": "pub fn resolve_port(maybe_port: Option<u64>) -> u64 {\n    let .Some(port) = maybe_port else { 8080 }\n    port\n}",
      "options": [
        { "id": "a", "label": "Yes — `port` receives `8080` when `maybe_port` is `.None`." },
        { "id": "b", "label": "No — rejected with `let_else_falls_through` because the `else` block does not diverge." },
        { "id": "c", "label": "No — `Option` must be matched with a full `match` block." }
      ],
      "correctId": "b",
      "explanation": "A `let ... else` block must diverge with `return`, `fail`, `break`, or `continue` (`let .Some(port) = maybe_port else { return 8080 }`). To provide an inline fallback value without returning, write `maybe_port ?? 8080`."
    },
    {
      "id": "q2-2-3",
      "kind": "trace",
      "prompt": "What does `classify(.Rect { w: 4, h: 4 })` return?",
      "code": "pub fn classify(s: Shape) -> str {\n    match s {\n        .Rect { w, h } if w == h => \"square\",\n        .Rect { .. } => \"rect\",\n        .Circle(_) => \"circle\",\n        .Empty => \"empty\",\n    }\n}",
      "options": [
        { "id": "a", "label": "`\"square\"`, because arms are tested top to bottom and the guard succeeds." },
        { "id": "b", "label": "`\"rect\"`, because `.Rect { .. }` is more general and takes precedence." },
        { "id": "c", "label": "Compile error (`unreachable_match_arm`) because `.Rect` appears twice." }
      ],
      "correctId": "a",
      "explanation": "Blood evaluates `match` arms in order. Because the first arm has a guard (`if w == h`), it does not make `.Rect { .. }` unreachable; when `w == h` is true, it matches and returns `\"square\"`."
    }
  ]
}
```

```challenge
{
  "id": "ch-2-2",
  "filename": "src/options.blood",
  "prompt": "Rewrite `unwrap_port` to use Blood's null-coalescing `??` operator so it defaults to `8080`.",
  "starterCode": "pub fn unwrap_port(port: Option<u64>) -> u64 {\n    // Return port if .Some, otherwise 8080\n    0\n}",
  "solutionCode": "pub fn unwrap_port(port: Option<u64>) -> u64 {\n    port ?? 8080\n}",
  "note": "The `??` operator defaults both `Option.None` and a failing expression in one concise, right-associative operator.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "port\\s*\\?\\?\\s*8080",
      "message": "Use the `??` operator: `port ?? 8080`."
    },
    {
      "kind": "must_not_match",
      "pattern": "\\bmatch\\b",
      "message": "Avoid a verbose `match` here—use `port ?? 8080` directly."
    }
  ]
}
```
