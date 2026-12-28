---
title: Functions, Expressions & Closures
subtitle: Decomposing programs into small, testable functions, writing expression-first control flow, and using zero-cost trailing-brace closures.
readTime: 14 MIN READ
---

## From Single-Screen Code to Reusable Functions {#from-bindings-to-functions}

In [Variables and mutation](#ch/bindings-mutability) you saw how to change a number. Now put a name to a calculation so several callers can share it.

Good Blood code leans heavily on **small, pure, single-purpose functions**. When a function takes read borrows by default, declares its return type explicitly, and has no hidden global state, you can read its signature once, trust what it does, and put a `test "..."` block right underneath it. In this chapter, you will learn how Blood functions are structured, why almost every construct in the language is an expression, and how Blood's trailing-brace closures give you Kotlin-grade ergonomics with zero hidden heap allocation.

## Anatomy of a Function {#function-anatomy}

A Blood function declaration starts with its visibility (`pub fn` for exported functions, or `priv fn` for helpers visible only inside the same package/namespace), followed by its name, parameter list, optional return type `-> U`, and body block `{ ... }`. When a function returns nothing meaningful—the unit type `()`—omit `-> ()` entirely.

Parameters default to **read-only borrows** (`price: u64`, `currency: str`). Add `mut` when the function edits a caller's place in place, or `move` when it takes ownership of a buffer or resource. You can also give trailing parameters **default values** such as `currency: str = "USD"` so common calls stay concise while specialized calls can override the default positionally or by name (`format_price(250, currency: "EUR")`). Two simple rules keep default parameters predictable: defaults must appear at the end of the parameter list (only a final closure parameter may follow them), and a `mut` parameter cannot have a default value.

| Part | Example | Rule |
|---|---|---|
| Visibility | `pub fn` / `priv fn` | Mark exports `pub` and local helpers `priv`; never leave new helpers bare |
| Parameters | `amount: u64, currency: str = "USD"` | Read borrows by default; `mut` and `move` are explicit |
| Default values | `currency: str = "USD"` | Must be trailing (except a final closure); disallowed on `mut` params |
| Return type | `-> str` | Required for non-unit returns; omit when returning `()` |
| Effects & failures | `-> str needs { ... } fails { ... }` | Always written **after** `-> U`, never before |

```blood title="src/pricing.blood"
namespace shop.pricing

priv fn cents_to_whole(cents: u64) -> u64 {
    cents / 100
}

pub fn format_price(cents: u64, currency: str = "USD") -> str {
    let whole = cents_to_whole(cents)
    let rem = cents % 100
    let pad = if rem < 10 { "0" } else { "" }
    "$whole.$pad$rem $currency"
}

pub fn apply_discount(cents: u64, pct: u64 = 10) -> u64 {
    let off = (cents * pct) / 100
    cents - off
}

test "default parameters and small helpers compose cleanly" {
    assert format_price(1205) == "12.05 USD"
    assert format_price(1205, "EUR") == "12.05 EUR"
    assert format_price(500, currency: "JPY") == "5.00 JPY"
    assert apply_discount(2000) == 1800
    assert apply_discount(2000, pct: 25) == 1500
}
```

Notice how `cents_to_whole` is marked `priv fn`: it is an internal building block that tests in the same namespace can exercise through `format_price`, without cluttering the package's public API. And notice that there are **no semicolons** anywhere—Blood separates statements by newlines.

## Expressions vs. Statements {#expressions-vs-statements}

In C, Java, and Go, control flow like `if` and `switch` are **statements**: they perform actions, so to compute a value from a branch you have to declare a temporary variable first, assign it in every branch, and remember to `return` it at the end. Blood follows the expression-oriented tradition of Kotlin, Rust, and ML: **blocks, `if`, and `match` are expressions that evaluate to a value**.

The final expression in any block `{ ... }` is automatically the value of that block. That is why `apply_discount` above ends with `cents - off` instead of `return cents - off`. Because `if` is also an expression, Blood needs no separate ternary `cond ? a : b` operator—you assign `let pad = if rem < 10 { "0" } else { "" }` directly, and the compiler verifies that both branches produce the same type.

Use the `return` keyword only for **early exits**—for instance, a guard clause at the top of a function or breaking out of a loop as soon as you find a match. Inside a unit-returning function, write a bare `return` (not `return ()`).

```blood title="src/shipping.blood"
namespace shop.shipping

pub fn shipping_fee(subtotal_cents: u64, is_member: bool) -> u64 {
    if is_member { return 0 }

    let tier = if subtotal_cents >= 5000 {
        0
    } else if subtotal_cents >= 2000 {
        499
    } else {
        899
    }
    tier
}

pub fn tier_label(code: u64) -> str {
    let label = match code {
        0 => "free",
        1 => "standard",
        2 => "express",
        _ => "custom",
    }
    "shipping: $label"
}

test "if and match evaluate directly to values" {
    assert shipping_fee(1500, true) == 0
    assert shipping_fee(1500, false) == 899
    assert shipping_fee(2500, false) == 499
    assert tier_label(2) == "shipping: express"
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="Why expression-oriented blocks eliminate uninitialized-variable bugs"
When you bind `let tier = if ... { 0 } else { 899 }`, every branch must produce a `u64` or the program refuses to compile (`type_mismatch`). You can never forget to assign `tier` in one branch or accidentally leave it at a stale placeholder value like `0` or `-1`. Early `return` remains available whenever a guard clause makes the happy path flatter to read.
```

## Closures & Trailing-Brace Syntax {#closures-trailing-braces}

Once you start writing small functions, you quickly discover patterns that differ only in one piece of logic: filtering a `Vec` by a predicate, checking whether any element matches a condition, sorting by a custom key, or retrying an operation. Instead of writing a separate top-level function for every one-line predicate, Blood lets you pass an **inline anonymous function (a closure)** right at the call site.

Blood uses **brace-and-arrow syntax**—`{ x => x % 2 == 0 }`—inspired directly by Kotlin's lambdas and JavaScript's arrow functions. Whenever a closure is the final argument to a call, you can place it outside the parentheses on the same line, and drop empty `()` when the closure has a parameter header:

| Call Pattern | Blood Syntax | Notes |
|---|---|---|
| Single-argument trailing closure | `xs.filter { x => x % 2 == 0 }` | Parentheses omitted; `x` borrows each element |
| Multi-argument trailing closure | `xs.sort_by { a, b => b.cmp(a) }` | Separate parameters with commas before `=>` |
| In-place mutation closure | `xs.retain { x => x > 10 }` | Filters `xs` in place without cloning kept elements |
| Zero-argument trailing closure | `retry() { refresh() }` | Keep `()` so `{ ... }` is a closure, not an eager block |
| Zero-argument in argument slot | `schedule({ => refresh() })` | Explicit `=>` distinguishes a 0-arg closure from a block |
| Inside `if`/`while`/`for`/`match` | `if (xs.any { x => x > 10 }) { ... }` | Parenthesize the call or callback inside control headers |

```blood title="src/orders.blood"
namespace shop.orders

pub fn retry(attempts: u64, work: () -> bool) -> bool {
    for _ in 0..attempts {
        if work() { return true }
    }
    false
}

pub fn keep_large_evens(move xs: Vec<u64>, floor: u64) -> Vec<u64> {
    // Captures `floor` from the enclosing scope with zero heap allocation
    xs.retain { x => x >= floor && x % 2 == 0 }
    xs
}

pub fn has_rush_order(totals: Vec<u64>, limit: u64) -> bool {
    if (totals.any { x => x > limit }) {
        true
    } else {
        false
    }
}

test "closures filter, test, and retry cleanly" {
    let nums: Vec<u64> = [4, 11, 12, 15, 20]
    let kept = keep_large_evens(move nums, 10)
    assert kept.len() == 2 && kept[0] == 12 && kept[1] == 20
    assert has_rush_order(kept, 15)

    let tries: u64 = 0
    let ok = retry(3) {
        tries += 1
        tries == 2
    }
    assert ok && tries == 2
}
```

Two small syntax rules are worth memorizing right away. First, for a **zero-argument** trailing closure like `retry(3) { ... }` or `retry() { ... }`, keep the parentheses before `{` (or write `retry { => ... }`); bare `retry { ... }` is rejected so the parser never confuses a zero-argument closure with a struct literal or an ordinary eager block. Second, inside `if`, `while`, `for`, and `match` headers, wrap a trailing-closure call in parentheses—`if (totals.any { x => x > limit }) { ... }` or `if totals.any({ x => x > limit }) { ... }`—so the parser knows where the condition ends and the `if` body begins.

Notice also how `xs.retain { x => ... }` pairs naturally with Blood's zero-hidden-copy philosophy: `Vec.filter` allocates a new `Vec` and clones every kept item, whereas `Vec.retain` mutates the existing buffer in place with zero extra allocations.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Closure Syntax Across Kotlin, JavaScript, and Blood",
  "tabs": [
    {
      "id": "kotlin",
      "label": "Kotlin (trailing lambdas)",
      "summary": "Blood's trailing-brace call style feels immediately familiar to Kotlin developers. The key difference is that Blood always names the parameter (`x =>`) instead of an implicit `it`, and uses `=>` rather than `->` inside the braces.",
      "otherLangLabel": "Kotlin",
      "otherCode": "val positives = list.filter { it > 0 }\nval hasBig = list.any { x -> x > 10 }\nval sorted = list.sortedWith { a, b -> b.compareTo(a) }",
      "bloodCode": "let positives = xs.filter { x => x > 0 }\nlet has_big = xs.any { x => x > 10 }\nxs.sort_by { a, b => b.cmp(a) }"
    },
    {
      "id": "js",
      "label": "JavaScript (arrow functions)",
      "summary": "JavaScript uses `x => expr` inside parentheses and allocates a heap closure object whenever variables are captured. Blood keeps the clean `x => expr` arrow, moves the braces outside the call, and passes capturing closures on the stack with zero allocation.",
      "otherLangLabel": "JavaScript",
      "otherCode": "const positives = list.filter(x => x > 0);\nconst hasBig = list.some(x => x > 10);\nlist.sort((a, b) => b - a);",
      "bloodCode": "let positives = xs.filter { x => x > 0 }\nlet has_big = xs.any { x => x > 10 }\nxs.sort_by { a, b => b.cmp(a) }"
    }
  ]
}
```

## Callback Types (`A -> B`) vs. Stored Functions (`fn(A) -> B`) {#callback-vs-fn}

In many languages, a closure that captures local variables secretly allocates an environment object on the heap (or forces you to pick between `Fn`, `FnMut`, `FnOnce`, and `Box<dyn Fn>`). Blood splits function types cleanly into **two distinct tools**, each with an obvious cost model:

| Type | Syntax | Can Capture Locals? | Can Be Stored or Returned? | Runtime Cost |
|---|---|---|---|---|
| Callback (second-class closure) | `A -> B`, `(A, B) -> R`, `() -> R` | **Yes** (borrows outer locals directly) | **No** (call or forward only) | Zero heap allocation |
| Stored function pointer | `fn(A) -> B`, `fn(A, B) -> R` | **No** (no captures, `needs`, or `fails`) | **Yes** (structs, `Vec`, `let`, return) | Single 8-byte code pointer |

When you write a higher-order helper like `pub fn apply_all(xs: Vec<u64>, step: u64 -> u64) -> Vec<u64>`, the parameter type `u64 -> u64` is a **second-class callback**. Callers can pass a closure that freely reads or updates surrounding locals (like `floor` or `tries` in the example above), and the compiler guarantees the closure never escapes the call—so it never needs a heap allocation or reference count.

What happens if you try to stash a capturing closure inside a `let` variable, put it in a struct field, or return it from a function? The compiler stops you immediately with `second_class_closure` or `unsupported:closure` and tells you the exact rule.

```widget:code
{
  "type": "code",
  "filename": "src/pipeline.blood",
  "statusLabel": "Find the error",
  "statusTone": "error",
  "code": "pub struct Rule {\n    check: fn(u64) -> bool\n}\n\npub fn make_rule(min_val: u64) -> Rule {\n    // Captures `min_val` — cannot be stored in `fn(u64) -> bool`!\n    let pred: fn(u64) -> bool = { x => x >= min_val }\n    Rule { check: pred }\n}\n\npub fn save_callback(f: u64 -> bool) -> fn(u64) -> bool {\n    f // Cannot return a second-class callback `u64 -> bool`!\n}",
  "diagnostic": {
    "afterLine": 7,
    "code": "unsupported:closure / second_class_closure",
    "title": "Capturing closures cannot be stored or returned as `fn(u64) -> bool`",
    "lines": [
      "Line 7 (`unsupported:closure`): `{ x => x >= min_val }` captures `min_val`, so it cannot fit in a plain `fn(u64) -> bool` function pointer.",
      "Line 12 (`second_class_closure`): a callback parameter written `u64 -> bool` can only be called or forwarded to another callback slot.",
      "Fix: pass capturing closures straight to calls accepting `T -> R`, or store explicit data (`struct MinRule { min_val: u64 }`) alongside a non-capturing `fn`."
    ]
  },
  "timelineTitle": "ZERO-COST CLOSURE DISCIPLINE",
  "timeline": [
    { "label": "xs.retain { x => x >= floor }", "edge": "second-class `T -> bool`", "status": "ok", "caption": "Captures `floor` on the stack; never escapes the call; zero heap allocation." },
    { "label": "let inc: fn(u64) -> u64 = { x => x + 1 }", "edge": "non-capturing `fn`", "status": "active", "caption": "Captures nothing; compiles to a plain 8-byte function pointer you can store anywhere." },
    { "label": "let bad: fn(u64) -> bool = { x => x >= min }", "edge": "refused at compile time", "status": "error", "caption": "Rejected before codegen so hidden closure heap-boxing never sneaks into hot paths." }
  ]
}
```

If you need a stored object that carries configuration (like `min_val`) plus behavior, Blood's answer is crystal clear: **store the data in a plain `struct`**, and attach a companion method or a non-capturing `fn(u64) -> bool`. That way, every byte of state is visible in the struct's layout, and every closure call stays fast and allocation-free.

```blood title="src/non_capturing_fn.blood"
namespace shop.transforms

pub struct Step {
    run: fn(u64) -> u64
}

pub fn apply_step(s: Step, value: u64) -> u64 {
    let f = s.run
    f(value)
}

test "non-capturing closures fit in stored fn pointers" {
    let double = Step { run: { x => x * 2 } }
    let add_ten = Step { run: { x => x + 10 } }
    assert apply_step(double, 6) == 12
    assert apply_step(add_ten, 6) == 16
}
```

Notice one small detail on lines 8–9: to invoke a function pointer stored in a struct field, bind it to a local first (`let f = s.run`, then `f(value)`), which keeps field access and method calls syntactically unambiguous.

## Next Up: Modeling Your Own Data {#bridge-to-2-3}

You now know how to break logic into small, testable functions, write expression-first control flow, and pass zero-cost closures to collection helpers. Notice how our last example already reached for a `struct` (`Step`) to hold structured data cleanly. In **[Structs, enums and pattern matching](#ch/structs-enums)**, you will learn how to model whole domains with structs, tagged enums, leading-dot variants (`.Some(x)` / `.None`), and exhaustive `match` expressions that make invalid states unrepresentable.

## Check Your Understanding {#checkpoint-2-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Functions, Expressions & Closures Checkpoint",
  "subtitle": "Test your grasp of default parameters, expression blocks, and second-class closures.",
  "questions": [
    {
      "id": "functions-closures-q2-2-1",
      "kind": "compile",
      "prompt": "Why does this snippet fail to compile in Blood?",
      "code": "pub fn make_adder(k: u64) -> fn(u64) -> u64 {\n    { x => x + k }\n}",
      "options": [
        { "id": "a", "label": "Because Blood closures must use `|x| x + k` syntax." },
        { "id": "b", "label": "Because `{ x => x + k }` captures `k`, and stored/returned `fn(u64) -> u64` values cannot capture local variables (`unsupported:closure`)." },
        { "id": "c", "label": "Because the final expression is missing a `return` keyword." }
      ],
      "correctId": "b",
      "explanation": "In Blood, `fn(A) -> B` is a plain function pointer with no hidden environment allocation, so it accepts only functions and non-capturing closures. Capturing closures are second-class (`A -> B`) and must be passed directly to a call."
    },
    {
      "id": "functions-closures-q2-2-2",
      "kind": "trace",
      "prompt": "What value does `score_item(12)` return?",
      "code": "pub fn score_item(n: u64, bonus: u64 = 5) -> u64 {\n    let base = if n > 10 { n * 2 } else { n }\n    base + bonus\n}",
      "options": [
        { "id": "a", "label": "17" },
        { "id": "b", "label": "29" },
        { "id": "c", "label": "Compile error: missing argument `bonus`" }
      ],
      "correctId": "b",
      "explanation": "`bonus` has a default value of `5`, so `score_item(12)` is valid. Since `12 > 10`, the `if` expression evaluates to `24`, and the final expression `base + bonus` returns `29` automatically."
    },
    {
      "id": "functions-closures-q2-2-3",
      "kind": "concept",
      "prompt": "How should you write a trailing-closure call inside an `if` condition in Blood?",
      "options": [
        { "id": "a", "label": "`if xs.any { x => x > 10 } { ... }`" },
        { "id": "b", "label": "`if (xs.any { x => x > 10 }) { ... }` or `if xs.any({ x => x > 10 }) { ... }`" },
        { "id": "c", "label": "`if xs.any |x| x > 10 { ... }`" }
      ],
      "correctId": "b",
      "explanation": "Inside `if`, `while`, `for`, and `match` headers, an unparenthesized trailing brace closure is ambiguous with the header's opening `{`. Wrapping the call or callback in parentheses keeps the syntax unambiguous."
    }
  ]
}
```

```challenge
{
  "id": "ch-2-2-fn",
  "filename": "src/filter_evens.blood",
  "prompt": "Rewrite the legacy pipe closure in `keep_evens` into Blood's canonical trailing-brace closure syntax (`v.retain { x => ... }`), and remove the redundant `return` keyword on the final expression.",
  "starterCode": "pub fn keep_evens(move v: Vec<u64>) -> Vec<u64> {\n    v.retain(|x| x % 2 == 0)\n    return v\n}",
  "solutionCode": "pub fn keep_evens(move v: Vec<u64>) -> Vec<u64> {\n    v.retain { x => x % 2 == 0 }\n    v\n}",
  "note": "Blood's canonical closure syntax uses trailing braces and `=>` (`v.retain { x => x % 2 == 0 }`), and the last expression in a function block returns automatically without `return`.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_not_match",
      "pattern": "\\|[^|]+\\|",
      "message": "Replace the legacy pipe syntax `|x|` with Blood's brace closure `{ x => ... }`."
    },
    {
      "kind": "must_match",
      "pattern": "v\\.retain\\s*\\{\\s*x\\s*=>\\s*x\\s*%\\s*2\\s*==\\s*0\\s*\\}",
      "message": "Use trailing-brace closure syntax: `v.retain { x => x % 2 == 0 }`."
    },
    {
      "kind": "must_not_match",
      "pattern": "\\breturn\\s+v\\b",
      "message": "Remove the redundant `return` keyword — the final expression `v` returns automatically."
    },
    {
      "kind": "must_match",
      "pattern": "^\\s*v\\s*$",
      "message": "Keep `v` as the final expression of `keep_evens` so the filtered `Vec<u64>` is returned."
    }
  ]
}
```
