---
title: Typed Failures (`fails`, `?`, `??`, `catch`)
subtitle: Exhaustive checked error rows without boilerplate wrapper enums, plus ergonomic propagation and handling.
readTime: 14 MIN READ
---

## Why Separate the Happy Path from Failures? {#fails-clause}

Most languages force an awkward trade-off when a function can fail. Exception-based languages (Python, JavaScript, C++) keep the happy return type clean, but hide failure modes from the type system—any call can throw an unexpected exception at runtime. Value-based languages (Rust, Go) make failures visible in the signature, but force you to wrap every return value in `Result<T, E>` or `(T, error)`. As soon as a function calls two helpers with different error types, you either write boilerplate mega-enums and `From` conversions, or erase the error types behind `Box<dyn Error>` or `error`.

Blood splits the difference cleanly: **the happy return type stays `-> U`, and recoverable failures live in a separate typed row `fails { E1, E2 }`**. The compiler tracks the exact set of error types statically, just like checked `Result` types, without forcing you to wrap return values or invent wrapper enums when composing fallible functions. If `read_text` fails with `std.sys.IoError` and `parse_u64` fails with `std.Malformed` and `std.Overflow`, a function calling both simply declares `fails { std.sys.IoError, std.Malformed, std.Overflow }`.

Remember Blood's strict signature order: **return type first, then `needs`, then `fails`**. Every entry in `fails { ... }` must be a `struct` or `enum` that satisfies `Discard` (raw `str` or `linear` types are rejected with `invalid_error_type`). Inside the body, you raise an error with `fail Value`, or with dot-shorthand (`fail .NotFound`, `fail .Bad { code: 42 }`, `fail .Bad(42)`) whenever the variant is uniquely inferred from the `fails` row.

```blood title="src/checked.blood"
@derive(Copy, std.Show)
pub struct TooBig {
    pub n: u64
}

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 {
        fail TooBig { n }
    } else {
        n * 2
    }
}

pub fn clamped(x: u64) -> u64 {
    // 1. Handle explicitly with try / catch
    let a = try { checked(x)? } catch { TooBig { .. } => 200 }
    // 2. Or default concisely with ??
    let b = checked(x) ?? 200
    a + b
}
```

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Composing Multiple Failure Types: Other Languages vs Blood",
  "tabs": [
    {
      "id": "rust",
      "label": "vs Rust",
      "summary": "Rust requires either a custom wrapper enum + From impls or type erasure via Box<dyn Error>. Blood unions distinct error types directly in the fails row.",
      "otherLangLabel": "Rust (Box<dyn Error> erasure)",
      "otherCode": "fn load_port(path: &str) -> Result<u64, Box<dyn std::error::Error>> {\n    let text = std::fs::read_to_string(path)?;\n    let port = text.trim().parse::<u64>()?;\n    Ok(port)\n}",
      "bloodCode": "pub fn load_port(path: str) -> u64\n    needs { std.sys.Fs }\n    fails { std.sys.IoError, std.Malformed, std.Overflow }\n{\n    let text = std.sys.Fs.read_text(path)?\n    std.num.parse_u64(text.trim())?\n}"
    },
    {
      "id": "go",
      "label": "vs Go",
      "summary": "Go returns an untyped error interface and relies on repetitive if err != nil guards. Blood checks every error type statically and propagates with ?.",
      "otherLangLabel": "Go (if err != nil ladder)",
      "otherCode": "func loadPort(path string) (uint64, error) {\n    raw, err := os.ReadFile(path)\n    if err != nil {\n        return 0, err\n    }\n    port, err := strconv.ParseUint(strings.TrimSpace(string(raw)), 10, 64)\n    if err != nil {\n        return 0, err\n    }\n    return port, nil\n}",
      "bloodCode": "pub fn load_port(path: str) -> u64\n    needs { std.sys.Fs }\n    fails { std.sys.IoError, std.Malformed, std.Overflow }\n{\n    let text = std.sys.Fs.read_text(path)?\n    std.num.parse_u64(text.trim())?\n}"
    }
  ]
}
```

## Operators: `fail`, `?`, `??`, `try`, and `catch` {#operators}

Every call to a failing function must be accounted for at the call site. Blood gives you five orthogonal tools so you can propagate, default, convert to a value, or handle failures exhaustively depending on what the call site needs.

| Form | Works On | Behavior & Rules |
|---|---|---|
| `fail E` / `fail .Var` | Inside a `fails` fn, `try`, or `test` | Raises a typed failure. Dot-shorthand infers the enum type when unique in the `fails` row. |
| `expr?` (failing fn) | Call to a `fails { ... }` function | Propagates failures upward to the enclosing `fails` row, `try` block, or `test` (tests infer `fails`). |
| `expr?` (`Result<T, E>`) | `Result<T, E>` value | Returns `.Err(e)` if the enclosing fn returns `Result<U, E>` (same `E`); otherwise raises `e` into `fails { E }` (`E` must be an error type, not `str`). |
| `expr?` (`Option<T>`) | `Option<T>` value | Unwraps `.Some(v)` or returns `.None`. Valid **only** inside a function returning `Option<U>`. |
| `a ?? b` | Failing call or `Option<T>` | Right-associative fallback (`a ?? b ?? c` means `a ?? (b ?? c)`). Evaluates `b` only if `a` fails or is `.None`. |
| `try f()` / `try { ... }` | Single-error-type expression | Converts a failing expression with **one** error type into `Result<T, E>` (`.Ok(v)` or `.Err(e)`). |
| `try { ... } catch { ... }` | Any failing block | Exhaustively matches failures raised inside `try` and evaluates to a value of the same type as the `try` body. |

Notice how `??` and `try f()` compose cleanly when you want concise defaults or value-level inspection. Because `??` is right-associative, chaining fallbacks reads left-to-right from most-preferred source to final default without extra parentheses.

```blood title="src/operators.blood"
@derive(Copy, std.Show)
pub struct TooBig {
    pub n: u64
}

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n * 2 }
}

pub fn fallback_chain(primary: u64, backup: u64) -> u64 {
    // Right-associative: checked(primary) ?? (checked(backup) ?? 100)
    checked(primary) ?? checked(backup) ?? 100
}

pub fn as_result(n: u64) -> Result<u64, TooBig> {
    // `try f()` turns a single-error failing call into Result<u64, TooBig>
    try checked(n)
}

pub fn lift_result(r: Result<u64, TooBig>) -> u64 fails { TooBig } {
    // `?` on Result raises TooBig into `fails { TooBig }`
    let v = r?
    v + 1
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="When to use fails { E } vs Result<T, E>"
Use `fails { E }` by default for control-flow errors: it composes multiple error types without wrapper enums, integrates with `defer` / `errdefer`, and keeps the happy return type unboxed. Reach for `try f()` to get a `Result<T, E>` when an outcome needs to be stored as data—for example, collecting per-row parse results into a `Vec<Result<Row, ParseError>>`, caching a negative result, or passing an outcome across a channel.
```

## Exhaustive Handling and `catch` Patterns {#catch-patterns}

Leaving a failure unhandled is a compile-time error (`unhandled_failure`). If you write `checked(x)?` inside a function whose signature does not declare `fails { TooBig }`, the checker refuses the build and tells you the exact failure type you missed.

```widget:code
{
  "type": "code",
  "filename": "src/unhandled.blood",
  "statusLabel": "Find the error",
  "statusTone": "error",
  "code": "pub fn double_safe(x: u64) -> u64 {\n    checked(x)?   // Missing `fails { TooBig }` on signature!\n}",
  "diagnostic": {
    "afterLine": 2,
    "code": "unhandled_failure",
    "title": "Unhandled failure `TooBig` propagated by `?`",
    "lines": [
      "`double_safe` does not declare `fails { TooBig }`.",
      "Fix: add `fails { TooBig }` after `-> u64`, or handle it with `catch` / `??`."
    ]
  }
}
```

When you handle errors with `try { ... } catch { ... }`, the compiler checks both **exhaustiveness** and **reachability**. Every error type the `try` body can raise must be covered (or forwarded), and any catch arm for an error type the body cannot raise is rejected with `unreachable_catch_arm`.

Blood's `catch` arms support four patterns that make real-world error handling concise without losing static safety.

**Multi-error `|` arms** let you join patterns in a single arm, even across completely different error types—for example, `std.Malformed { .. } | std.Overflow { .. } => 8080`. Every listed type must still be reachable from the `try` body.

**Partial handling with `_ => ?`** lets you recover from the errors you know how to fix and forward the rest to your function's `fails` row. The compiler subtracts the handled types from the `try` body's failure row and checks that only the remaining types appear in your signature.

**Pure catch guards** refine an arm with an `if` condition, such as `TooBig { n } if n < 1000 => 1000`. Guards must be pure and read-only: any assignment, mutation, move, `defer`, `fail`, or `needs` call inside a guard is rejected with `invalid_pattern_guard`.

**Final binder `e => ...`** catches whatever earlier arms leave uncovered. If only **one** error type remains, `e` has that concrete type and `"$e"` formats it (when it implements `std.Show`). If **multiple** error types remain, `e` can only be re-raised (`fail e`), so give each error type its own arm (`std.sys.IoError { path, kind } => ...`) when you need to inspect or print it.

```widget:code
{
  "type": "code",
  "filename": "src/load_port.blood",
  "statusLabel": "Example",
  "statusTone": "ok",
  "code": "pub fn load_port_or_default(path: str) -> u64\n    needs { std.sys.Fs }\n    fails { std.sys.IoError }\n{\n    try {\n        let text = std.sys.Fs.read_text(path)?\n        std.num.parse_u64(text.trim())?\n    } catch {\n        std.Malformed { .. } | std.Overflow { .. } => 8080\n        _ => ?\n    }\n}",
  "timelineTitle": "Failure Row Flow Through try / catch",
  "timeline": [
    {
      "label": "try body",
      "edge": "raises { IoError, Malformed, Overflow }",
      "status": "active",
      "caption": "read_text and parse_u64 union their failure rows inside the try block."
    },
    {
      "label": "Malformed | Overflow",
      "edge": "handled -> 8080",
      "status": "ok",
      "caption": "The | arm absorbs both parse errors and yields the fallback port 8080."
    },
    {
      "label": "_ => ?",
      "edge": "propagates { IoError }",
      "status": "ok",
      "caption": "Only std.sys.IoError remains; _ => ? forwards it to load_port_or_default's fails row."
    }
  ]
}
```

## Silent Catches and Reporting in `main()` {#silent-catch-and-main}

Swallowing errors silently—such as `catch { _ => () }` or `catch { _ => "" }`—is one of the fastest ways to hide production bugs. Even though the type checker considers the failure handled, `blood lint` flags dropping catch-alls and empty fallback arms with **`SilentCatch`** and **`EmptyCatchSwallow`**. Either log the failure, return a domain-meaningful default (like port `8080` above), or re-propagate with `_ => ?`.

At the top of a binary, `main()` may return `()` or a `u8` process exit status, and it may also declare `fails { ... }`. If an uncaught failure escapes `main()`, Blood's runtime prints `blood failure: <Type>` to stderr and exits with status `1`. That default is handy for quick scripts and prototypes, while user-facing CLI tools usually catch failures at the boundary in `main() -> u8 needs { std.sys.Stdio }`, write a clear diagnostic with `std.sys.Stdio.eprintln`, and return a non-zero exit code.

```blood title="src/main.blood"
@derive(Copy, std.Show)
pub struct TooBig {
    pub n: u64
}

pub fn checked(n: u64) -> u64 fails { TooBig } {
    if n > 100 { fail TooBig { n } } else { n * 2 }
}

pub fn main() -> u8 needs { std.sys.Stdio } {
    try {
        let _ = checked(200)?
        0
    } catch {
        e => {
            std.sys.Stdio.eprintln("app: $e")
            1
        }
    }
}
```

Notice why `e => { std.sys.Stdio.eprintln("app: $e"); ... }` works in `main()` above: only one error type (`TooBig`) can escape the `try` body, and `TooBig` derives `std.Show`. If the `try` body could fail with both `std.sys.IoError` and `TooBig`, you would give each error type its own arm so each one can be formatted with full type information.

## Check Your Understanding {#checkpoint-4-1}

```widget:quiz
{
  "type": "quiz",
  "title": "Typed Failures Checkpoint",
  "subtitle": "Check Blood's signature order, operator semantics, and catch rules.",
  "questions": [
    {
      "id": "q4-1-1",
      "kind": "compile",
      "prompt": "Which function signature is valid in Blood?",
      "options": [
        { "id": "a", "label": "`fn load(p: str) needs { std.sys.Fs } fails { std.sys.IoError } -> str`" },
        { "id": "b", "label": "`fn load(p: str) -> str needs { std.sys.Fs } fails { std.sys.IoError }`" },
        { "id": "c", "label": "`fn load(p: str) throws IoError -> str`" }
      ],
      "correctId": "b",
      "explanation": "In Blood, the return type (`-> str`) always comes *before* `needs { ... }` and `fails { ... }`."
    },
    {
      "id": "q4-1-2",
      "kind": "trace",
      "prompt": "Given `checked(n)` fails `TooBig` when `n > 100` and returns `n * 2` otherwise, what does `checked(150) ?? checked(30) ?? 10` evaluate to?",
      "options": [
        { "id": "a", "label": "`10` — `??` is left-associative so the final fallback always wins" },
        { "id": "b", "label": "`60` — `checked(150)` fails, `checked(30)` succeeds with `60`, and `10` is never evaluated" },
        { "id": "c", "label": "Compile error — `??` cannot be chained without parentheses" }
      ],
      "correctId": "b",
      "explanation": "`??` is right-associative (`checked(150) ?? (checked(30) ?? 10)`) and short-circuits on the first succeeding expression, yielding `60`."
    },
    {
      "id": "q4-1-3",
      "kind": "concept",
      "prompt": "A `try` block can fail with both `std.sys.IoError` and `std.Malformed`, and you write a single catch-all arm `e => { ... }`. What is allowed with `e`?",
      "options": [
        { "id": "a", "label": "You can interpolate `\"$e\"` directly because both types implement `std.Show`" },
        { "id": "b", "label": "You can only re-raise it with `fail e`; to format or inspect each error, give each type its own arm" },
        { "id": "c", "label": "You can access `e.message` because all Blood errors inherit from a base `Error` struct" }
      ],
      "correctId": "b",
      "explanation": "Blood has no error inheritance hierarchy. A catch-all binder `e` spanning multiple uncovered error types can only be re-raised (`fail e`); write separate arms (`std.sys.IoError { .. } => ...`) to inspect or print each type."
    }
  ]
}
```

```challenge
{
  "id": "ch-4-1",
  "filename": "src/checked.blood",
  "prompt": "Fix `double_safe` so it declares `fails { TooBig }` in the right position (after `-> u64`).",
  "starterCode": "pub fn double_safe(x: u64) -> u64 {\n    checked(x)?\n}",
  "solutionCode": "pub fn double_safe(x: u64) -> u64 fails { TooBig } {\n    checked(x)?\n}",
  "note": "Effect clauses always follow the return type: `fn f(x: T) -> U needs { S } fails { E }`.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "->\\s*u64\\s+fails\\s*\\{\\s*TooBig\\s*\\}",
      "message": "Add `fails { TooBig }` immediately after `-> u64`."
    }
  ]
}
```
