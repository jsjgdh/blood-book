---
title: Reference: keywords, operators, derives and diagnostics
subtitle: The tables you will look up while writing Blood. Every diagnostic below was produced by a listing in this book.
readTime: 12 MIN READ
---

## How to use this reference

The tables answer the questions that come back most often: what a word means, what an operator does, which trait a `@derive` writes, and what a refusal wants from you.

Nothing here replaces the compiler. When a table and `blood check` disagree, the compiler is right.

## A. Keywords

These words carry meaning in Blood. You cannot use them as names for a binding, function, type or field.

| Keyword | Used for |
| --- | --- |
| `let` | Bind a name to a value |
| `mut` | Mark a write borrow, on a parameter or at a call |
| `move` | Transfer ownership, on a parameter or at a call |
| `fn` | Declare a function or a method |
| `pub`, `priv` | Mark an item public or private |
| `namespace` | Group the items of a file under one name |
| `test` | Declare a test with a name and a body |
| `struct`, `enum` | Declare a product type or a set of alternatives |
| `trait`, `impl` | Declare a contract and a type's fulfilment of it |
| `service`, `layer` | Declare an effect contract and a concrete implementation |
| `needs`, `provide` | Ask for an effect, and supply one |
| `fails`, `fail` | Declare a failure set, and raise one |
| `try`, `catch` | Turn a failure into a value |
| `defer`, `errdefer` | Register cleanup that runs on exit |
| `if`, `else`, `match` | Choose a path |
| `for`, `while`, `loop` | Repeat work |
| `break`, `continue`, `return` | Leave a loop, a step, or a function |
| `scope`, `fork` | Start a region with tasks, and start one task |
| `extern` | Declare a foreign service or function |
| `linear`, `view` | Mark a handle that must be consumed, or a borrow that must not escape |
| `assert` | Check an expectation |

The compiler also refuses two names on purpose: a method called `copy` or `clone`, because those are built in (`reserved_copy`).

## B. Operators

| Operator | Meaning | Note |
| --- | --- | --- |
| `+ - * / %` | Arithmetic | A result that does not fit traps with `integer_overflow` |
| `== !=` | Equality | Needs `std.Eq` on the type |
| `< <= > >=` | Ordering | Needs `std.Ord` on the type |
| `&& \|\| !` | Boolean and, or, not | Both sides must be `bool` |
| `=` | Assign to an existing binding | There is no `let mut`; locals are already mutable |
| `.` | Field access or method call | A dot call supplies `mut` for you |
| `?` | Propagate a failure | The enclosing function must declare it in `fails` |
| `??` | Supply a fallback for a failure | Works on `Option` and on failing calls |
| `..` | Exclusive range | `0..4` gives `0, 1, 2, 3` |
| `..=` | Inclusive range | `0..=4` gives `0` to `4` |
| `$name` | Bind a value in a `sql"..."` query | Never build SQL by joining strings |

Blood has no `as` cast. A conversion is a method call, as in `n.to_u32()` (`syntax_error`).

## C. Derives

Write `@derive(...)` above a `struct` or `enum`. The compiler writes the trait implementation for you.

| Derive | What it gives you |
| --- | --- |
| `Eq` | `==` and `!=` |
| `Ord` | `<`, `<=`, `>`, `>=` and `.cmp()` |
| `Hash` | A 64-bit hash, needed for `Map` keys and `Set` values |
| `Show` | `"$x"` interpolation |
| `Default` | `std.Default.default()` |
| `Copy` | Implicit bitwise copies; refused if a field owns heap memory (`invalid_copy`) |
| `std.Json` | `std.json.encode` and `std.json.decode` |
| `http.Api` | A router and a typed client for a `service` |
| `http.Query` | Query-string decoding for a parameter struct |
| `sql.Row` | Decoding of one result row |
| `sql.Table` | Row decoding plus generated CRUD helpers |
| `abi.C` | A C11 header for an exported `@repr(C)` type |
| `cli.Command` | Command-line parsing for a struct |
| `std.SoA` | A struct-of-arrays layout for a hot list |

`Clone` is not in the list. Every type is cloneable from its fields, so `@derive(Clone)` is refused with `derive_attr`.

## D. Diagnostics

Each row comes from a listing in this book, so the message is the one the compiler really prints. Read the first sentence: it names the fact. Read the hint: it names the fix.

| Code | Usual meaning |
| --- | --- |
| `aliased_call_arguments` | argument 2 uses the same place argument 1 lends mut — pass two disjoint places, or .clone() the read side before the call; two arguments of this ca... |
| `aliased_loop_source` | cannot mutate xs while iterating over it (borrowed at expr 0) — collect edits or iterate over a .clone() |
| `argument_arity_mismatch` | expected 2 arguments, got 1: match the signature — a parameter's default (= value) counts only if blood check accepts it (lesson_debugging.missing... |
| `cannot_mutate_immutable_borrow` | this parameter is a read borrow, so it cannot be written through: declare it mut in the signature (mut x: T) and pass mut x at every call site, or... |
| `closure` | a closure or function can be stored or returned only as a fn(T) -> R, and only if it captures nothing: let f: fn(u64) -> u64 = { x => x + 1 }. A cl... |
| `convention_mismatch` | missing_mut.add_one takes argument 1 by mut, but this argument is view; the callee writes it: write mut at the call (missing_mut.forgot mut at call... |
| `derive_attr` | remove Clone; non-linear types implement Clone automatically by their fields (listing.blood) |
| `dot_call` | no method .square on bad_dot_call.Rect (bad_dot_call.broken) |
| `duplicate_definition` | units.unit (first declared |
| `extern_signature` | @export("copy_header"): return type does not cross to C: a C result is (), a scalar, a handle or Option of one (std.ffi.CStr / Option<CStr> for NUL... |
| `infinite_loop_without_type` | a loop with no break or return has no value type, and no annotation gives it one: add an exit, as loop { if done { break } .. } (break v makes v th... |
| `invalid_copy` | field tags holds a type not declared @derive(Copy), which never copies: drop Copy from the type's @derive(...), or change the field (BadRecord) |
| `invalid_operator` | found str; str has no +: interpolate, "${a}${b}" or "${a}y", or append to an owned copy, let s = a.clone(); s.push(b) (bad_concat.welcome) |
| `invalid_pattern_guard` | a match guard must be a pure read-only expression: it cannot assign, mutate (mut), move, fail, defer, or call functions with needs — move the effec... |
| `invalid_place` | only a local, a mut or move parameter, and a field (x.f) or an element (v[i]) of one can be changed in place here. Put a const or a call's result i... |
| `invalid_repr` | @repr(transparent) needs exactly one field that is not (), found 2 (listing.blood) |
| `let_else_falls_through` | a let .. else block must diverge: end it in fail, return, break or continue (bad_let_else.first_or_zero) |
| `linear_not_consumed` | linear value sink must be consumed before scope exit; a linear value must be consumed exactly once: pass it on to the function that consumes it (cl... |
| `live_view` | cannot mutate or move items while view `first` borrows it (borrowed at expr 5) — finish using `first` first or `.clone()` it |
| `loop_arity_mismatch` | continue passes a different number of values than the loop holds: pass every loop value in order, as in loop (n: u64 = 0) { .. continue(n + 1) } (l... |
| `missing_struct_field` | price (bad_missing_field.broken) |
| `move_from_index` | an element, or a part of one, can't be moved out of a list. Copy it (v[i].clone()). In a list you can change, std.mem.replace(mut v[i], other) take... |
| `non_exhaustive_match` | this catch does not cover every case of std.tasks.Cancelled — handle the remaining cases, or add _ => ? to pass them on (lesson_deadlines.catches o... |
| `old_syntax` | let mut was removed; write let instead (locals are mutable until borrowed) (listing.blood) |
| `reserved_copy` | the language reserves copy and clone as method names, and to_owned in a trait or impl: give this method another name (to_copy, duplicate) (listing.... |
| `service_wiring` | this call needs std.sys.Stdio, which the enclosing definition does not hold — write needs { std.sys.Stdio } on it, or provide it at the root (hut.m... |
| `syntax_error` | Blood has no as cast operator; use .to_u32() instead (listing.blood) |
| `trait_impl` | no impl of std.Eq for T (bad_eq.same) |
| `type_argument` | handles.drop_capable_id requires Discard on type argument 1, but found a linear type (handles.passing a linear type without ?Discard does not compile) |
| `type_mismatch` | expected another type, found u64 (bad_option_math.next_visitor_count) |
| `unbound_name` | extra (listing.blood) |
| `unhandled_failure` | lesson_api_contracts.shipping raises lesson_api_contracts.ShippingError, which is not handled here — write try ..., or handle them with catch (less... |
| `unknown_field` | no id field on http.With: it has status, headers, body (lesson_request_path.treats the response as the body) |
| `unreachable_catch_arm` | EmptyInput is not known to reach this catch (known failure types: std.Overflow, std.Malformed) (parse_size_bad) |
| `untyped_literal` | the literal has no type from its slot: annotate the binding, field, or parameter with a type that fits every operand (hut.missing type) |
| `use_after_move` | use of moved value a (moved at expr 5) — .clone() a before moving it |
| `view_escapes` | borrowed view (borrowed at expr 5) |

## E. Package and workspace layout

A package is the folder that holds `package.blood`. The fields below are the ones this book uses.

| Field | What it holds | Example |
| --- | --- | --- |
| `name` | The package name | `name: "bloodgrep"` |
| `deps` | First-party packages | `Dep { name: "sql", source: .Blood, caps: [.Clock] }` |
| `caps` | Host capabilities the package may use | `caps: [.Fs, .Stdio, .Env]` |
| `grants` | Capabilities passed to a dependency tree | `Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }` |
| `ffi` | C symbols the package names | `ffi: Ffi { symbols: ["c_get_status"] }` |
| `allow_ffi` | Permission for a dependency to call foreign code | `allow_ffi: true` |
| `allow_callbacks` | Named foreign callbacks a dependency may call | `allow_callbacks: ["blood_ui_live_relayout_cb"]` |

A dependency that names a package needs a lock file. Run `blood pkg lock` after you edit `deps` or `grants`.

| File | Purpose |
| --- | --- |
| `package.blood` | The manifest: name, dependencies, capabilities |
| `package.lock` | The resolved dependency set |
| `*.blood` | Source files, one `namespace` per file |

## F. The standard library at a glance

Ask the compiler for the exact list at any time with `blood guide std`. The groups below are the ones used most in this book.

| Group | Main items |
| --- | --- |
| Text | `str` methods: `.len()`, `.trim()`, `.split()`, `.lines()`, `.find()`, `.replace()`; `std.text.show`, `std.text.join` |
| Numbers | `std.num.parse_u64`, `parse_i64`, `parse_f64`, `min`, `max`, `.to_u64()` |
| Lists | `Vec<T>`: `.push(move x)`, `.pop()` (fails `std.NotFound`), `.get()`, `.get_cloned()`, `.get_view()`, `.sort()` |
| Maps and sets | `Map<K, V>`, `Set<T>`, `std.OrderedMap<K, V>` |
| Errors | `Option<T>`, `Result<T, E>`, `std.NotFound`, `std.Malformed`, `std.Overflow` |
| Files and terminal | `std.sys.Fs`, `std.sys.Stdio`, `std.sys.Env`, `std.sys.Process`, `std.sys.MemFs` |
| Tasks | `std.tasks.Tasks`, `Tasks.Deterministic`, `Tasks.PoolTasks`; `std.tasks.sleep`, `par_map`, `with_timeout`, `race`; `std.tasks.Task.join` |
| Time | `std.time.seconds`, `std.time.millis`, `std.time.nanos`; `std.sys.Clock` |
| Synchronisation | `std.sync.Channel`, `std.sync.Sink`, `std.sync.Mutex`, `std.sync.Atomic`, `std.sync.Shared` |
| Data | `std.json.encode`, `std.json.decode`, `std.bytes.Bytes`, `std.bytes.Reader` |

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Reading the tables",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "reference-clone",
      "kind": "concept",
      "prompt": "You want a copy of a struct value. Which is right?",
      "options": [
        {
          "id": "a",
          "label": "Call `.clone()`. `Clone` is built in and must not appear in `@derive`."
        },
        {
          "id": "b",
          "label": "Write `@derive(Clone)` above the struct."
        },
        {
          "id": "c",
          "label": "Write `impl std.Clone for` the struct."
        }
      ],
      "correctId": "a",
      "explanation": "Both `@derive(Clone)` and a manual `impl std.Clone` are refused. The compiler builds cloning from the fields."
    },
    {
      "id": "reference-diagnostic",
      "kind": "concept",
      "prompt": "Blood reports `unhandled_failure` on a call that ends with `?`. What is missing?",
      "options": [
        {
          "id": "a",
          "label": "The enclosing function does not list that failure in its `fails` row."
        },
        {
          "id": "b",
          "label": "The `?` is written in the wrong place."
        },
        {
          "id": "c",
          "label": "The failure type needs `@derive(Show)`."
        }
      ],
      "correctId": "a",
      "explanation": "Every `?` delivers its failure to the enclosing `fails` row, a `try` block, or a `test`."
    },
    {
      "id": "reference-time",
      "kind": "trace",
      "prompt": "Which call makes a value of type `std.time.Duration` for five seconds?",
      "options": [
        {
          "id": "a",
          "label": "`std.time.seconds(5)`"
        },
        {
          "id": "b",
          "label": "`std.time.Duration.from_secs(5)`"
        },
        {
          "id": "c",
          "label": "`std.time.Duration(5)`"
        }
      ],
      "correctId": "a",
      "explanation": "The 0.0.25 helpers are `std.time.seconds`, `std.time.millis` and `std.time.nanos`."
    }
  ]
}
```

```challenge
{
  "id": "reference-cast",
  "filename": "reference.blood",
  "prompt": "Blood has no `as` cast. Rewrite the line so it calls the conversion method instead.",
  "starterCode": "let small = big as u32",
  "solutionCode": "let small = big.to_u32()",
  "note": "A conversion to `u32` is a method on the value.",
  "hints": [
    "Replace `as u32` with a method call.",
    "The method is named `to_u32`."
  ],
  "passMessage": "The line now calls the conversion method. Run blood check locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "big\\.to_u32\\(\\)",
      "message": "Write `big.to_u32()`."
    },
    {
      "kind": "must_not_match",
      "pattern": "\\bas\\s+u32\\b",
      "message": "Remove the `as` cast."
    }
  ]
}
```
