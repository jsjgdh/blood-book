---
title: Compile-Time Metaprogramming & `@derive`
subtitle: Let Blood generate JSON codecs, CLI parsers, SQL mappers, and HTTP clients at compile time without proc-macro boilerplate.
readTime: 12 MIN READ
---

## Why `@derive` Replaces Proc-Macro Ceremonies {#why-derive}

Real-world software spends an astonishing amount of code translating data between representations: turning structs into JSON payloads, mapping SQL columns into typed fields, parsing command-line flags, and wiring HTTP routes to handler functions. Most languages solve this with one of two compromises:

1. **Runtime reflection** (Go, Java, Python): flexible and concise, but type errors surface only when a request hits production, and every serialization call pays a runtime inspection tax.
2. **External procedural macro crates** (Rust): zero runtime overhead, but authoring or debugging a derive requires a separate `proc-macro` crate, token-stream parsers (`syn`/`quote`), slower incremental builds, and compiler errors that point into expanded macro soup.

Blood takes a third path. In Blood, `@derive(...)` invokes an ordinary compile-time Blood function that receives a typed description of your `struct`, `enum`, or `service`—including its fields, parameter types, attributes, and visibility—and emits checked Blood declarations directly into the same compilation unit.

One attribute on a `struct`, `enum`, or `service` unlocks an entire subsystem while keeping incremental `blood check` fast and compiler diagnostics anchored to the exact line in your source file.

| Attribute | Target | What Blood Generates |
|---|---|---|
| `@derive(Copy)` | `struct` / `enum` | Implicit bitwise copy semantics (no manual `impl std.Copy`) |
| `@derive(Eq, Ord, Hash, Show)` | `struct` / `enum` | Value equality, ordering, hashing, and formatting |
| `@derive(std.Json)` | `struct` / `enum` | Zero-reflection JSON encoder and decoder with field attributes |
| `@derive(cli.Args)` | `struct` | Command-line flag parser, positional args, and `--help` output |
| `@derive(sql.Row)` | `struct` | Typed row decoder for `pkg/sql` (`bsqlite` and PostgreSQL) |
| `@derive(sql.Table)` | `struct` | `sql.Row` plus `create_table_sql`, `insert`, `find`, `update`, and `delete` |
| `@derive(http.Api)` | `service` | Matching HTTP router (`App`) and typed client (`Client`) |
| `@derive(http.Query)` | `struct` | Typed URL query-string and form decoder with field defaults |

## Explore `@derive` Across Four Targets {#derive-explorer}

Switch between `JSON`, `SQL`, `HTTP`, and `CLI` below to see how one declarative Blood definition produces concrete runtime behavior at compile time.

```widget:derive-explorer
{
  "type": "derive-explorer",
  "title": "Compile-time code generation in Blood",
  "subtitle": "Inspect how `@derive` transforms structs and services across Blood's standard packages.",
  "tabs": [
    {
      "id": "json",
      "label": "JSON",
      "caption": "Field attributes customize wire keys and skip `.None` optionals.",
      "attribute": "@derive(std.Json)",
      "bloodCode": "@derive(std.Json, Eq, Show)\npub struct Observation {\n    @std.Json(rename: \"target\")\n    pub name: str\n    @std.Json(omit_empty: true)\n    pub crater: Option<str>\n}",
      "generatedLabel": "JSON wire output",
      "generatedOutput": "// crater = .Some(\"Herschel\")\n{\n  \"target\": \"Mimas\",\n  \"crater\": \"Herschel\"\n}",
      "toggleLabel": "Set crater = .None",
      "toggledBloodCode": "@derive(std.Json, Eq, Show)\npub struct Observation {\n    @std.Json(rename: \"target\")\n    pub name: str\n    @std.Json(omit_empty: true)\n    pub crater: Option<str> // omitted when .None\n}",
      "toggledOutput": "// crater = .None\n{\n  \"target\": \"Mimas\"\n}"
    },
    {
      "id": "sql",
      "label": "SQL",
      "caption": "`@derive(sql.Row)` validates column mapping into typed Blood fields.",
      "attribute": "@derive(sql.Row)",
      "bloodCode": "@derive(sql.Row, Eq, Show)\npub struct Order {\n    pub customer: str\n    pub total: i64\n}",
      "generatedLabel": "Query result",
      "generatedOutput": "let rows = sql.query_as<Order>(query, [sql.int(100)])?\n// => [Order { customer: \"Beacon\", total: 180 }]"
    },
    {
      "id": "http",
      "label": "HTTP",
      "caption": "Derive both server routing and client calls from a single `service`.",
      "attribute": "@derive(http.Api)",
      "bloodCode": "@derive(http.Api)\npub service Users {\n    @http.get(path: \"/users/{id}\")\n    fn get(id: i64) -> User\n}",
      "generatedLabel": "Generated modules",
      "generatedOutput": "Users.Http.App    // Router layer for server & loopback\nUsers.Http.Client // Typed client with .get(id) -> User"
    },
    {
      "id": "cli",
      "label": "CLI",
      "caption": "Generate flag parsing, short options, and usage text directly from a struct.",
      "attribute": "@derive(cli.Args)",
      "bloodCode": "@derive(cli.Args)\nstruct GrepArgs {\n    @cli.flag(short: 'i')\n    ignore_case: bool\n    query: str\n    path: str\n}",
      "generatedLabel": "Parsed arguments",
      "generatedOutput": "bloodgrep -i pine notes.txt\n-> GrepArgs { ignore_case: true, query: \"pine\", path: \"notes.txt\" }"
    }
  ]
}
```

## Field Attributes in Practice {#field-attributes}

Here is a complete, testable example using `@derive(std.Json, Eq, Show)` with `@std.Json(rename: ...)` and `@std.Json(omit_empty: true)`. Notice that `.clone()` is built into Blood automatically—never write `@derive(Clone)`.

```blood snippet="derive_meta.blood"
```

### Customizing Wire Formats With Helper Attributes {#custom-attributes}

Every package that provides a `@derive(...)` generator can also define **scoped helper attributes** on types, fields, or service operations. Because helper attributes are namespaced by the package that owns them, multiple derives compose cleanly on the same struct without colliding:

```blood title="shared_model.blood"
namespace telemetry

@derive(std.Json, sql.Table, Eq, Show)
@sql.Table(name: "observations")
pub struct StoredObservation {
    pub id: i64
    @std.Json(rename: "target")
    @sql.Table(unique: true)
    pub name: str
    @std.Json(omit_empty: true)
    @sql.Row(column: "crater_name")
    pub crater: Option<str>
    pub confirmed: bool = false
}
```

Look closely at what is happening on `StoredObservation`:
- **`@sql.Table(name: "observations")`** attaches table-level metadata to the struct itself. Because `@derive(sql.Table)` implies `sql.Row`, you do not have to list both.
- **`@std.Json(rename: "target")`** changes only the JSON key while leaving the Blood field name (`name`) and SQL column name (`name`) untouched.
- **`@sql.Row(column: "crater_name")`** maps a snake-case database column into the shorter Blood field `crater`, while **`@std.Json(omit_empty: true)`** keeps `.None` values out of JSON payloads.
- **Field defaults (`confirmed: bool = false`)** work seamlessly with struct literals and derived decoders such as `@derive(http.Query)`.

| Helper Attribute | Scope | Purpose |
|---|---|---|
| `@std.Json(rename: "key")` | Field | Use a different JSON property name on the wire |
| `@std.Json(omit_empty: true)` | Field | Skip `.None` or empty collections during JSON encoding |
| `@sql.Row(column: "col")` | Field | Map a SQL column with a different name into the field |
| `@sql.Table(name: "tbl")` | Struct | Required table name for `@derive(sql.Table)` |
| `@sql.Table(pk: true, unique: true)` | Field | Mark a custom primary key or unique column constraint |
| `@http.get(path: "/items/{id}")` | Service op | Bind HTTP method, route template, and optional status code |
| `@cli.flag(short: 'v')` | Field | Expose a boolean or value field as a short CLI option |

```deep-dive label="DESIGN NOTE" title="One source of truth, zero drift"
Because Blood validates helper attributes at the moment `@derive(...)` runs, a typo such as `@std.Json(renmae: "target")` or an unbound `{id}` path capture in `@http.get(path: "/items/{id}")` fails immediately during `blood check`—never silently at runtime.
```

## Comparing Blood `@derive` With Rust Proc-Macros and Runtime Reflection {#derive-vs-rust}

If you are coming from Rust or Go, it helps to see how Blood's compile-time derivation differs in day-to-day ergonomics and build architecture.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Code Generation: Rust Proc-Macros & Go Reflection vs. Blood `@derive`",
  "tabs": [
    {
      "id": "rust",
      "label": "Rust (`serde` proc-macro)",
      "summary": "Rust requires a separate `proc-macro` crate (`serde_derive`) compiled to a host dynamic library, plus explicit `Clone`, `Debug`, and `PartialEq` derives. Blood builds `.clone()` into the language and runs `@derive` directly inside the compiler.",
      "otherLangLabel": "Rust",
      "otherCode": "use serde::{Deserialize, Serialize};\n\n#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]\npub struct Observation {\n    #[serde(rename = \"target\")]\n    pub name: String,\n    #[serde(skip_serializing_if = \"Option::is_none\")]\n    pub crater: Option<String>,\n}",
      "bloodCode": "@derive(std.Json, Eq, Show)\npub struct Observation {\n    @std.Json(rename: \"target\")\n    pub name: str\n    @std.Json(omit_empty: true)\n    pub crater: Option<str>\n}"
    },
    {
      "id": "go",
      "label": "Go (struct tags + reflection)",
      "summary": "Go encodes metadata in untyped string tags inspected at runtime via `reflect`. Typos in tag names silently fall back to defaults, whereas Blood checks attribute names, types, and exhaustiveness before producing a binary.",
      "otherLangLabel": "Go",
      "otherCode": "type Observation struct {\n    Name   string  `json:\"target\"`\n    Crater *string `json:\"crater,omitempty\"`\n}",
      "bloodCode": "@derive(std.Json, Eq, Show)\npub struct Observation {\n    @std.Json(rename: \"target\")\n    pub name: str\n    @std.Json(omit_empty: true)\n    pub crater: Option<str>\n}"
    }
  ]
}
```

### Structural Capabilities vs. Derivable Traits {#structural-vs-derivable}

Blood draws a sharp boundary between **structural capabilities** (properties the compiler computes automatically from a type's fields) and **derivable traits** (behaviors you opt into via `@derive`):

- **Cloning (`.clone()`) is structural.** Any type whose fields can be cloned gets `.clone()` automatically. You never write `@derive(Clone)` and never write `impl std.Clone for T`.
- **`Discard` is structural.** Every non-`linear` type can be dropped automatically when it goes out of scope. Linear types (`linear struct`) opt out of `Discard` so the compiler forces you to consume them explicitly.
- **`Copy` is opt-in via `@derive(Copy)`.** Even when all fields of a struct are small integers, Blood treats the struct as move-only unless you add `@derive(Copy)`. This prevents accidental implicit copies when a struct later grows a `str` or `Vec<T>` field.
- **`Eq`, `Ord`, `Hash`, and `Show` are opt-in.** Operators `==` and `!=` dispatch through `std.Eq`, and `<`, `<=`, `>`, `>=` dispatch through `std.Ord`. Derived `Show` formats enums with their type name (for example `Status.Open`) so debug output is unambiguous.

## What Does Not Compile {#compile-errors}

Coming from Rust, the most common mistake is writing `@derive(Clone)` or manually implementing `std.Copy`. Blood rejects both at compile time:

```blood title="bad_derive.blood" status="compile-error"
namespace bad_derive

@derive(Clone, Copy)
struct Point { x: i64, y: i64 }
```

```deep-dive label="COMPILER DIAGNOSTIC" title="derive_clone_redundant"
`.clone()` is built into Blood for every cloneable type, so `@derive(Clone)` is redundant and refused. Write `@derive(Copy)` alone when you want implicit copies.
```

A second common mistake is applying `@derive(Copy)` to a struct that owns heap-allocated data such as `str` or `Vec<T>`, or applying a service-only derive like `@derive(http.Api)` to a `struct`:

```blood title="bad_copy_and_target.blood" status="compile-error"
namespace bad_copy_and_target

@derive(Copy)
struct Label {
    text: str
}

@derive(http.Api)
pub struct NotAService {
    x: u64
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="Structural and target checks"
`Label` cannot derive `Copy` because `str` is an owned, non-`Copy` value—use `.clone()` when you need an explicit copy. Likewise, `@derive(http.Api)` validates its target kind immediately and refuses anything other than a `service`.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Verify how Blood's compile-time `@derive` rules work.",
  "questions": [
    {
      "id": "derive-meta-0",
      "kind": "concept",
      "prompt": "Why does Blood reject `@derive(Clone)` on a struct?",
      "options": [
        { "id": "a", "label": "Blood types cannot be cloned." },
        { "id": "b", "label": "`.clone()` is built in automatically, so deriving `Clone` is redundant." },
        { "id": "c", "label": "Only enums can derive `Clone`." }
      ],
      "correctId": "b",
      "explanation": "Cloning is a structural capability in Blood. You only opt into `@derive(Copy)` when a type should copy implicitly."
    },
    {
      "id": "derive-meta-1",
      "kind": "concept",
      "prompt": "What does `@std.Json(omit_empty: true)` do when `crater` is `.None`?",
      "options": [
        { "id": "a", "label": "It serializes `\"crater\": null`." },
        { "id": "b", "label": "It omits the `crater` key from the JSON object." },
        { "id": "c", "label": "It fails serialization with a `Malformed` error." }
      ],
      "correctId": "b",
      "explanation": "`omit_empty: true` drops empty or `.None` fields from the serialized JSON payload."
    },
    {
      "id": "derive-meta-2",
      "kind": "concept",
      "prompt": "What happens if you place `@derive(http.Api)` on a `struct` instead of a `service`?",
      "options": [
        { "id": "a", "label": "Blood generates a GET endpoint for every field." },
        { "id": "b", "label": "It compiles, but fails at runtime when the server starts." },
        { "id": "c", "label": "The compiler rejects it during `blood check` because `@derive(http.Api)` only targets `service` definitions." }
      ],
      "correctId": "c",
      "explanation": "Blood's compile-time derives inspect the target declaration and emit targeted diagnostics immediately when an attribute is used on the wrong kind of item."
    }
  ]
}
```

```challenge
{
  "id": "edit-derive-meta",
  "filename": "derive_meta.blood",
  "prompt": "Remove the invalid `Clone` derive and keep `std.Json`, `Eq`, and `Show` on `Observation`.",
  "starterCode": "@derive(Clone, std.Json, Eq, Show)\npub struct Observation { pub name: str }",
  "solutionCode": "@derive(std.Json, Eq, Show)\npub struct Observation { pub name: str }",
  "note": "Blood builds `.clone()` in automatically—never list `Clone` inside `@derive(...)`.",
  "passMessage": "Clean `@derive` list! Blood will generate JSON, equality, and formatting at compile time.",
  "rules": [
    { "kind": "must_not_match", "pattern": "\\bClone\\b", "message": "Remove `Clone` from `@derive(...)`." },
    { "kind": "must_match", "pattern": "@derive\\(std\\.Json,\\s*Eq,\\s*Show\\)", "message": "Keep `@derive(std.Json, Eq, Show)`." }
  ]
}
```
