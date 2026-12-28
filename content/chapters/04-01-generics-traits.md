---
title: Generics, Traits & Methods
subtitle: Parametric polymorphism, monomorphization without runtime overhead, trait contracts, companion methods, and `?Discard` for linear generics.
readTime: 14 MIN READ
---

## From Ownership to Reusable Abstractions {#bridge-from-ownership}

In the ownership section, you mastered Blood's ownership model without a single lifetime annotation: read borrows by default, explicit `mut` and `move` at call sites, `view` returns tied to their lender, linear handles that cannot be silently dropped, and scoped `defer` cleanup. With those tools, you can write fast, memory-safe code for any concrete type.

Real programs, however, rarely stop at one concrete type. Sooner or later you write a helper to pick the larger of two `u64` timestamps, then copy-paste it for `i64` deltas, then copy-paste it again for `str` labels. You build a `PairU64` struct, then need a `PairStr`, then a `PairPoint`. Duplicating identical logic for every type multiplies maintenance cost and hides bugs in the one copy you forgot to update.

This part shows how Blood scales your abstractions cleanly across both types and codebases. We begin here with **generics**, **traits**, and **methods**—a design that pairs the approachable contract style of Kotlin interfaces with Rust's zero-cost compile-time specialization.

## The Problem Generics Solve {#problem-generics-solve}

Consider a function that returns the larger of two values. Without generics, you have to spell out a separate version for every type you want to compare, even though the decision logic is identical every time.

```blood title="src/duplicate_max.blood" status="Verbose: Duplicated Logic" tone="info"
namespace stats

pub fn max_u64(a: u64, b: u64) -> u64 {
    if a < b { b } else { a }
}

pub fn max_i64(a: i64, b: i64) -> i64 {
    if a < b { b } else { a }
}

pub fn max_str(move a: str, move b: str) -> str {
    match a.cmp(b) {
        .Less => b,
        _ => a,
    }
}
```

Generics let you factor out the concrete type into a **type parameter** written in angle brackets, such as `<T>`. Instead of promising "this works on `u64`", you declare "this works on any type `T` that satisfies these capabilities."

```blood title="src/generics.blood"
namespace tour

pub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {
    match a.cmp(b) {
        .Less => b,
        _ => a,
    }
}

/// `@derive` on a generic struct or enum writes one impl that each use instantiates.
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

test "generic functions, structs, and enums" {
    assert biggest<u64>(3, 9) == 9
    assert biggest(-4i64, 2i64) == 2

    let d = Duo<u64> { a: 1, b: 2 }
    assert d == d && d != Duo<u64> { a: 2, b: 1 }
    assert !std.text.show(d).is_empty()

    let m: Maybe<str> = .Yes("ready")
    assert m == .Yes("ready") && m != .No
}
```

Look closely at three details in that example. First, `biggest<T: std.Ord + std.Copy>` declares a type parameter `T` constrained by two trait bounds separated by `+`. Because `T` is `std.Ord`, the body can call `a.cmp(b)` and match on the resulting `Ordering` (`.Less`, `.Equal`, `.Greater`). Because `T` is `std.Copy`, returning `a` or `b` after comparing them is effortless.

Second, **type inference** fills in type arguments from the function arguments or expected slot whenever they are unambiguous. Writing `biggest(-4i64, 2i64)` infers `T = i64` automatically; you only need to write explicit type arguments like `biggest<u64>(3, 9)` or `Vec.with_capacity<Line>(8)` when literals or empty constructors leave the type unconstrained.

Third, generic data types like `Duo<T>` and `Maybe<T>` work seamlessly with `@derive(std.Eq, std.Show)`. Blood generates one parametric implementation that automatically activates for any concrete `T` implementing `std.Eq` or `std.Show`—so `Duo<u64>` and `Maybe<str>` both gain `==`, `!=`, and `"$d"` formatting for free.

```deep-dive label="CONCEPT DEEP DIVE" title="Monomorphization: Zero Runtime Cost"
If you come from Java, Kotlin (JVM), or TypeScript, you might wonder whether generic types box primitives onto the heap or look up methods through a virtual table at runtime. In Blood, they do not.

Blood compiles generics via **monomorphization**. When your program calls `biggest<u64>(3, 9)` and `biggest<i64>(-4, 2)`, the compiler stamps out two concrete, specialized functions in the final binary—one operating directly on 64-bit unsigned registers, and one on 64-bit signed registers. `Duo<u64>` lays out two `u64` fields inline (16 bytes total) with zero boxing and zero indirection.

The trade-off is predictable: compile-time specialization yields hand-written speed at runtime, and it is also why Blood does not have `dyn Trait` trait objects (`unsupported_type`). When you need static polymorphism, use `<T: Trait>`. When you need a closed set of mixed concrete types in one collection, use an `enum`. When you need swappable runtime behavior across a boundary, use `service` and `layer` (coming up in the services chapter).
```

## Traits, Bounds & `impl` Blocks {#traits-and-impls}

If a generic parameter `<T>` is a blank placeholder, a **trait** is the contract that describes what `T` can do. If you have used Kotlin interfaces, you already know the mental model: a trait names a set of method signatures that any conforming type agrees to provide. Unlike a class hierarchy, traits never force inheritance—you can implement a trait for any struct or enum you own without coupling its memory layout to a base class.

### Companion Methods vs. Trait `impl` Blocks {#methods-and-impls}

Blood draws a clean line between **inherent methods** (behavior belonging to one specific type) and **trait implementations** (behavior fulfilling a shared contract).

**Companion methods** attach inherent operations and constructors directly to a type by prefixing the function name with `Type.`. Any companion function whose first parameter is the type itself can be called with dot syntax (`line.total()`), and Blood supplies `mut` automatically on dot calls (`cart.add_line(move line)`). Constructors are simply companion functions that return the type (`Line.new(...)`).

**`impl Trait for Type` blocks** satisfy a trait contract for a concrete or generic type. Inside a trait and its `impl`, `Self` stands for the implementing type, and every parameter's ownership convention (read borrow `x: Self`, mutable borrow `mut x: Self`, or consuming `move x: Self`) is written out explicitly—there is no hidden `this` or magical `&self`.

```blood title="src/summary.blood"
namespace news

/// A trait defines a shared behavior contract.
pub trait Summary {
    fn summarize(x: Self) -> str
}

pub struct Article {
    pub title: str,
    pub author: str,
    pub words: u64,
}

/// Companion constructor: called as `Article.new(...)`.
pub fn Article.new(move title: str, move author: str, words: u64) -> Article {
    Article { title, author, words }
}

/// Companion method: first parameter is `Article`, so call as `a.reading_minutes()`.
pub fn Article.reading_minutes(a: Article) -> u64 {
    (a.words + 199) / 200
}

pub struct Note {
    pub body: str,
}

impl Summary for Article {
    fn summarize(x: Self) -> str {
        "${x.title} by ${x.author}"
    }
}

impl Summary for Note {
    fn summarize(x: Self) -> str {
        x.body.clone()
    }
}

/// Any type implementing `Summary` can be passed to `headline`.
pub fn headline<T: Summary>(item: T) -> str {
    "HEADLINE: ${item.summarize()}"
}

test "traits and companion methods" {
    let a = Article.new("Zero-Cost Blood", "Ada", 650)
    assert a.reading_minutes() == 4
    assert headline(a) == "HEADLINE: Zero-Cost Blood by Ada"

    let n = Note { body: "Ship v0.0.25" }
    assert headline(n) == "HEADLINE: Ship v0.0.25"
}
```

Generic `impl` blocks follow the same pattern: write `impl<T: Summary> Summary for Duo<T>` to implement a trait for a generic wrapper whenever its inner type satisfies the bound. To keep trait resolution unambiguous across packages, Blood enforces three coherence rules: an `impl` must live in the package that defines either the trait or the type (`orphan_impl`), two impls of the same trait cannot overlap on the same `Self` type (`overlapping_impl`), and blanket `impl<T> Trait for T` blocks are refused (`blanket_impl`—write a generic helper function instead).

### Coherence & Structural Trait Refusals: This Code Does Not Compile! {#coherence-and-structural-refusals}

Coming from Rust, two common habits trigger immediate compile-time refusals in Blood. First, Blood rejects blanket `impl<T> Trait for T` blocks (`blanket_impl`) to keep trait resolution predictable without specialization rules:

```blood title="bad_blanket.blood" status="compile-error"
namespace news

// This code does not compile!
// Blood refuses blanket `impl<T> Trait for T` (`blanket_impl`).
impl<T: std.Show> Summary for T {
    fn summarize(x: Self) -> str {
        "$x"
    }
}
```

Instead of a blanket `impl`, write a generic helper function `pub fn show_summary<T: std.Show>(x: T) -> str { "$x" }`, or implement `Summary` directly for the concrete or generic types you own.

Second, **structural traits** (`std.Clone`, `std.Copy`, and `Discard`) are computed by the compiler from a type's fields. Writing a manual `impl` for any of them is refused (`unsupported_type`), and putting `Clone` inside `@derive(...)` is refused (`derive_attr`) because `.clone()` is already built in:

```blood title="bad_structural.blood" status="compile-error"
namespace news

// This code does not compile!
// `.clone()` is built in; manual `impl std.Clone` is refused (`unsupported_type`).
impl std.Clone for Article {
    fn clone(x: Self) -> Self {
        Article { title: x.title.clone(), author: x.author.clone(), words: x.words }
    }
}
```

Simply call `a.clone()` directly on any `Article`, and use `T: std.Clone` as a bound when a generic function needs to duplicate `T`.

### Compiler Refusal: Missing Trait Bounds {#missing-trait-bound}

One of the best things about Blood's generics is that the compiler checks a generic function **at its definition site**, not only when someone eventually calls it (unlike C++ templates). If you write a generic function `biggest<T>` and call `a.cmp(b)` without declaring `T: std.Ord`, Blood rejects the function immediately—even if no test calls it yet.

```widget:code
{
  "type": "code",
  "filename": "src/biggest_err.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace stats\n\npub fn biggest<T>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}",
  "diagnostic": {
    "afterLine": 4,
    "code": "trait_impl",
    "title": "no trait bound on `T` provides `cmp`",
    "lines": [
      "Unconstrained type parameter `T` does not promise ordering (`std.Ord`).",
      "Blood checks generic bodies once at definition time rather than waiting for call sites.",
      "Fix: declare the required bounds on `T`: `pub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T`."
    ]
  }
}
```

This single rule is what makes generic libraries trustworthy. Once `biggest<T: std.Ord + std.Copy>` compiles, you know with certainty that **every** future caller supplying a type with `std.Ord` and `std.Copy` will compile cleanly—never surprised by an obscure template error deep inside a library body.

## Standard Traits & `?Discard` for Linear Generics {#standard-traits}

Blood ships a compact set of standard traits that power operators, formatting, hashing, and ownership guarantees. Most of them can be generated automatically with `@derive(...)`, while structural ownership markers are computed by the compiler from a type's fields.

| Trait | What It Enables | How to Get It | Notes |
|---|---|---|---|
| `std.Eq` | `==` and `!=` operators (`fn eq(a: Self, b: Self) -> bool`) | `@derive(std.Eq)` or `impl std.Eq for T` | Prelude name `Eq` resolves bare; derived enums compare tags first |
| `std.Ord` | `<`, `<=`, `>`, `>=` and `.cmp(b) -> Ordering` | `@derive(std.Ord)` or `impl std.Ord for T` | Total order; powers `v.sort()` and `std.num.min` / `max` |
| `std.Hash` | 64-bit FNV-1a hashing (`fn hash(v: Self) -> u64`) | `@derive(std.Hash)` or `impl std.Hash for T` | Required for `Map<K, V>` and `Set<T>` keys |
| `std.Show` | String interpolation (`"$x"`) and `std.text.show(x)` | `@derive(std.Show)` or `impl std.Show for T` | Appends into a `mut s: str` buffer with zero extra allocations |
| `std.Default` | Zero/empty starting value (`std.Default.default()`) | `@derive(std.Default)` or `impl std.Default for T` | Used by `std.mem.take(mut x)` and default builders |
| `std.Copy` | Implicit bitwise copying on assignment/pass | `@derive(Copy)` (structural marker) | Explicit `impl std.Copy` is refused (`unsupported_type`); fails `invalid_copy` if any field owns heap memory |
| `std.Clone` | Explicit deep duplication via `.clone()` | **Automatic** (structural from fields) | Never write `Clone` in `@derive` (`derive_attr`) or `impl std.Clone` (`unsupported_type`); use `T: std.Clone` as a bound in generic functions |
| `Discard` / `?Discard` | Allowing a generic `T` to be dropped vs. accepting `linear` types | Implicit on `fn`/`impl`/`trait`; relax with `T: ?Discard` | Data types (`struct`/`enum`) carry no implicit `Discard`, so `Option<std.os.Fd>` works directly |

### Writing Generics That Accept Linear Types with `?Discard` {#linear-generics}

Remember from [linear types](#ch/linear-arenas-defer) that a `linear struct` like `std.os.Fd` cannot be silently dropped at scope exit. Because most generic functions assume they *are* allowed to drop a `T` (for example, discarding the loser in `biggest` or overwriting a slot), Blood adds an implicit `Discard` bound to every plain `<T>` on functions, traits, and `impl` blocks. If you pass a linear `std.os.Fd` to an ordinary `fn id<T>(move x: T) -> T`, Blood rejects the call with `type_argument`.

When your generic function promises to **consume or return** `T` on every exit path without ever dropping it, opt out of the implicit `Discard` bound by writing `<T: ?Discard>`:

```blood title="src/linear_generic.blood"
namespace handles

/// `?Discard` relaxes the implicit drop requirement so `pass` works on both
/// ordinary values (`u64`, `str`) and linear handles (`std.os.Fd`, `Task`).
pub fn pass<T: ?Discard>(move x: T) -> T {
    x
}

/// Struct and enum headers carry no implicit `Discard`, so `Tagged<T>` can
/// wrap a linear handle directly without writing `?Discard` on the struct.
pub struct Tagged<T> {
    pub id: u64,
    pub item: T,
}

pub fn unwrap_item<T: ?Discard>(move t: Tagged<T>) -> T {
    t.item
}

test "linear-safe generic helpers work on ordinary types too" {
    assert pass(42u64) == 42
    let box_str = Tagged { id: 1, item: "ok" }
    assert unwrap_item(move box_str) == "ok"
}
```

Notice the symmetry: inside `fn pass<T: ?Discard>(move x: T) -> T`, Blood enforces the exact same `linear_not_consumed` check it enforces on concrete linear structs. If you forget to return or move `x`, the compiler stops you at the generic definition itself.

Conversely, forgetting `?Discard` on a generic function means linear callers are rejected at the call site:

```blood title="bad_linear_call.blood" status="compile-error"
namespace handles

pub linear struct Ticket {
    pub id: u64,
}

// Plain `<T>` carries an implicit `Discard` bound.
pub fn drop_capable_id<T>(move x: T) -> T {
    x
}

test "passing a linear type without ?Discard does not compile" {
    let t = Ticket { id: 7 }
    // This code does not compile! (`type_argument`: `Ticket` does not satisfy `Discard`)
    let t2 = drop_capable_id(move t)
    let Ticket { id } = move t2
    assert id == 7
}
```

| Generic Declaration | Implicit `Discard`? | Accepts `linear` Types? | Body May Drop `T`? |
|---|---|---|---|
| `fn f<T>(...)` / `trait` / `impl` | Yes | No (`type_argument`) | Yes |
| `fn f<T: ?Discard>(...)` | Opted out | Yes (and ordinary types too) | No (`linear_not_consumed`) |
| `struct Boxed<T>` / `enum Maybe<T>` | No | Yes (e.g., `Option<std.os.Fd>`) | Container inherits linearity of `T` |
| `struct DropBox<T: Discard>` | Explicitly opted in | No | Yes |

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "How Blood Compares: Generics & Traits",
  "tabs": [
    {
      "id": "kotlin",
      "label": "vs. Kotlin",
      "summary": "Kotlin interfaces and `<T : Comparable<T>>` bounds feel immediately familiar, but JVM type erasure boxes primitives and dispatches through virtual tables. Blood monomorphizes `<T: std.Ord>` into flat machine code with zero boxing.",
      "otherLangLabel": "Kotlin",
      "otherCode": "interface Summary {\n    fun summarize(): String\n}\n\nfun <T : Comparable<T>> biggest(a: T, b: T): T {\n    return if (a < b) b else a\n}\n\n// On the JVM, biggest(3L, 9L) boxes Longs\n// into java.lang.Long objects.",
      "bloodCode": "pub trait Summary {\n    fn summarize(x: Self) -> str\n}\n\npub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}\n\n// Monomorphized: biggest<u64>(3, 9) compiles\n// to two register comparisons, zero heap boxing."
    },
    {
      "id": "ts",
      "label": "vs. TypeScript",
      "summary": "TypeScript generics exist only during type checking and are erased into plain JavaScript objects at runtime. Blood verifies bounds statically and emits specialized native code for each concrete type.",
      "otherLangLabel": "TypeScript",
      "otherCode": "interface Comparable<T> {\n  cmp(other: T): number;\n}\n\nfunction biggest<T extends Comparable<T>>(a: T, b: T): T {\n  return a.cmp(b) < 0 ? b : a;\n}\n\n// Primitives like number do not implement Comparable;\n// generics are erased completely in JS output.",
      "bloodCode": "pub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}\n\n// Works uniformly for scalars (u64, i64),\n// std types, and @derive(std.Ord) structs."
    },
    {
      "id": "rust",
      "label": "vs. Rust",
      "summary": "Blood shares Rust's monomorphized traits and coherence rules, but replaces inherent `impl Type` blocks with companion functions (`fn Type.method`) and uses `?Discard` to make generics linear-safe.",
      "otherLangLabel": "Rust",
      "otherCode": "impl Article {\n    pub fn reading_minutes(&self) -> u64 {\n        (self.words + 199) / 200\n    }\n}\n\npub fn biggest<T: Ord + Copy>(a: T, b: T) -> T {\n    if a < b { b } else { a }\n}",
      "bloodCode": "pub fn Article.reading_minutes(a: Article) -> u64 {\n    (a.words + 199) / 200\n}\n\npub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}"
    }
  ]
}
```

## Looking Ahead: Packages & Namespaces {#looking-ahead}

You now have the full toolkit for writing reusable, zero-cost abstractions: generic functions and data types, trait contracts with `impl Trait for Type`, companion methods for inherent behavior, and `?Discard` when generic code needs to handle linear resources safely.

As your program grows beyond a single file, the next question is organizational: where do those traits, structs, and companion methods live, how do sibling files share `priv` helpers without leaking internals, and how do packages declare their dependencies cleanly? In **[Packages and namespaces](#ch/packages-namespaces)**, we will step up from single-file types to Blood's import-free namespace architecture and `package.blood` manifests.

## Check Your Understanding {#checkpoint-4-1}

```widget:quiz
{
  "type": "quiz",
  "title": "Generics, Traits & Methods Checkpoint",
  "subtitle": "Verify your mental model of trait bounds, monomorphization, companion methods, and `?Discard`.",
  "questions": [
    {
      "id": "generics-traits-q4-1-1",
      "kind": "compile",
      "prompt": "Does this generic function compile in Blood?",
      "code": "pub fn same<T>(a: T, b: T) -> bool {\n    a == b\n}",
      "options": [
        { "id": "a", "label": "Yes — `==` works automatically on every type `T`." },
        { "id": "b", "label": "No — `==` dispatches through `std.Eq`, so `T` must declare `<T: std.Eq>`." },
        { "id": "c", "label": "Only if `same` is called with `u64` somewhere in the file." }
      ],
      "correctId": "b",
      "explanation": "Blood checks generic bodies at their definition site. Because `==` dispatches through `std.Eq`, an unconstrained `<T>` is rejected until you declare `pub fn same<T: std.Eq>(a: T, b: T) -> bool`."
    },
    {
      "id": "generics-traits-q4-1-2",
      "kind": "concept",
      "prompt": "Why does Blood require `<T: ?Discard>` on a generic function that accepts a `linear struct` like `std.os.Fd`?",
      "options": [
        { "id": "a", "label": "Plain `<T>` on functions carries an implicit `Discard` bound, which rejects linear types that cannot be silently dropped." },
        { "id": "b", "label": "`?Discard` tells the compiler to automatically close the file descriptor if the function forgets to." },
        { "id": "c", "label": "All generic structs and enums require `?Discard` on their type parameters." }
      ],
      "correctId": "a",
      "explanation": "Functions, traits, and `impl` blocks assume `<T>` is discardable by default so ordinary generic code can drop values freely. Writing `<T: ?Discard>` opts out of that assumption and requires the body to consume or return `T` on every exit path."
    },
    {
      "id": "generics-traits-q4-1-3",
      "kind": "trace",
      "prompt": "Which statement accurately describes how `biggest<u64>(3, 9)` runs after compilation?",
      "code": "pub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}",
      "options": [
        { "id": "a", "label": "It boxes `3` and `9` onto the heap and calls `cmp` through a runtime vtable." },
        { "id": "b", "label": "It calls a specialized `u64` version generated at compile time via monomorphization, with zero heap allocation." },
        { "id": "c", "label": "It fails at runtime unless `u64` has an explicit `impl std.Clone` block." }
      ],
      "correctId": "b",
      "explanation": "Blood monomorphizes generic functions per concrete type argument, emitting specialized machine code for `u64` with zero boxing or dynamic dispatch overhead."
    }
  ]
}
```

```challenge
{
  "id": "ch-4-1-gen",
  "filename": "src/biggest.blood",
  "prompt": "Fix `biggest` by adding the missing trait bounds `std.Ord` and `std.Copy` to its type parameter `T` so `a.cmp(b)` and returning `a` or `b` compile cleanly.",
  "starterCode": "namespace stats\n\npub fn biggest<T>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}",
  "solutionCode": "namespace stats\n\npub fn biggest<T: std.Ord + std.Copy>(move a: T, move b: T) -> T {\n    match a.cmp(b) {\n        .Less => b,\n        _ => a,\n    }\n}",
  "note": "Blood checks generic bodies at their definition site: calling `.cmp` requires `std.Ord`, and combining bounds uses `+`.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "fn\\s+biggest<\\s*T\\s*:[^>]*std\\.Ord[^>]*>",
      "message": "Add the `std.Ord` bound to `T` so `a.cmp(b)` is guaranteed."
    },
    {
      "kind": "must_match",
      "pattern": "fn\\s+biggest<\\s*T\\s*:[^>]*(std\\.Copy|\\bCopy\\b)[^>]*>",
      "message": "Also include `std.Copy` (or `Copy`) on `T` using `+`."
    },
    {
      "kind": "must_match",
      "pattern": "a\\.cmp\\(b\\)",
      "message": "Keep the `a.cmp(b)` comparison in the body of `biggest`."
    }
  ]
}
```
