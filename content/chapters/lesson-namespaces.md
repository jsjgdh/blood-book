---
title: Splitting names into namespaces
subtitle: Namespaces group definitions under qualified names.
readTime: 10 MIN READ
---

## The mental model {#mental-model}

Namespaces group definitions under qualified names. They help avoid collisions and communicate a module's boundary. Files and namespaces are related, but the filename alone does not create a namespace—the `namespace` declaration at the top of a section or file does.

In a small scratch file, flat names like `unit`, `parse`, or `Error` feel convenient. The moment a program grows past a single concern—handling money alongside time, or HTTP routes alongside database queries—those short names collide. Rather than inventing long, repetitive prefixes like `currency_unit` and `duration_unit`, Blood lets you group related definitions under a `namespace` and call them through a direct dot path (`currency.unit()`, `duration.unit()`).

Unlike many languages, Blood has **no `import` block** at the top of every file. Any `pub` item in your package, `std`, or a declared dependency is immediately reachable by its dot-qualified path.

### How Blood resolves a name {#name-resolution}

When the compiler sees a name inside a function body, it resolves it using four predictable layers:

| Layer | How you write it | Example | Notes |
| --- | --- | --- | --- |
| Local binding | Bare name | `total`, `inv` | Function parameters and `let` bindings in scope |
| Same namespace | Bare name | `unit()`, `format_cents(n)` | Includes sibling files in the same package and namespace |
| Prelude (`@prelude`) | Bare name | `Vec`, `Option`, `Map`, `Set`, `Ordering`, `NotFound` | Built-in types available everywhere without a prefix |
| Other namespace or package | Full dot path | `currency.unit()`, `std.path.join(a, b)` | No `import` statement needed; only `pub` items are visible |

Because every external call carries its namespace prefix at the call site, readers can tell where a function lives without scrolling to the top of the file to decode aliases.

## Work through the example {#worked-example}

The example places two identically named `unit` functions in separate namespaces. Call through a qualified path when choosing which definition to use.

```blood snippet="lesson_namespaces.blood"
```

Notice two details in those six lines:

- `currency.unit()` returns `100` (cents per dollar) and `duration.unit()` returns `60` (seconds per minute). Neither name had to be mangled into `currency_unit` or `duration_unit`.
- Inside `test "separate names"`, calling `currency.unit()` and `duration.unit()` works immediately without any `use` or `import` line.

### Why unqualified collisions fail to compile {#unqualified-collision}

What happens if you declare two functions named `unit` inside the **same** namespace? The compiler refuses the duplicate definition immediately:

```blood title="bad_collision.blood" status="compile-error"
namespace units

pub fn unit() -> u64 { 100 }
pub fn unit() -> u64 { 60 }
```

This code does not compile! Both declarations claim the exact same qualified path (`units.unit`), so the compiler rejects the second definition as a duplicate symbol.

A second common mistake is trying to call a function from another namespace by its bare name:

```blood title="bad_unqualified.blood" status="compile-error"
namespace currency
pub fn unit() -> u64 { 100 }

namespace billing
pub fn two_dollars() -> u64 {
    unit() * 2
}
```

This code does not compile! Inside `namespace billing`, bare `unit()` is not in scope because it belongs to `currency`. Qualify the call as `currency.unit() * 2` so both the compiler and human readers know which `unit` you mean.

## Mapping folders, packages, and namespaces {#folder-mapping}

In a real codebase, you rarely put two namespaces in one file. Instead, each `.blood` file starts with one `namespace` line that mirrors its package and folder structure:

| Layout | `package.blood` name | Namespace declaration | Good practice? |
| --- | --- | --- | --- |
| `pkg/billing/src/invoice.blood` | `"billing"` | `namespace billing.invoice` | Yes — folder, package, and namespace align |
| `pkg/ui/desktop/src/window.blood` | `"ui.desktop"` | `namespace ui.desktop.window` | Yes — dot-chained package clarifies call sites |
| `pkg/app/src/util/helpers.blood` | `"app"` | `namespace app.util` | Avoid — `util`, `misc`, and `common` hide real domain boundaries |
| `pkg/app/src/parse_header.blood`, `parse_body.blood`, `parse_footer.blood` | `"app"` | Fold into `src/parse/` | Yes — fold three or more `x_*` files into an `x/` subfolder |

Internal subfolders keep the parent namespace (or extend it with a dot segment) without needing their own `package.blood`. Create a new leaf `package.blood` only when you hit a real boundary: host capabilities (`caps`), C FFI, an optional dependency, or a distinct format/driver.

### Visibility across namespace boundaries {#namespace-visibility}

Namespaces do more than organize names—they enforce encapsulation. Mark exported items and struct fields `pub`, and mark internal helpers and fields `priv`:

```blood title="src/currency.blood"
namespace app.currency

priv fn cents_per_unit() -> u64 { 100 }

pub fn to_cents(dollars: u64) -> u64 {
    dollars * cents_per_unit()
}
```

Sibling files in the same package and namespace can call `cents_per_unit()` by its short name, which makes it easy to split a large namespace across multiple files without exposing internals. Any code outside `app.currency`, however, can only call `app.currency.to_cents(...)`.

```deep-dive label="DESIGN CHOICE" title="Why Blood has no import statements"
In languages with `import` or `use` blocks, refactoring often means updating dozens of import headers, resolving shadowed aliases, and guessing where a bare `parse()` call came from. Blood keeps call sites explicit (`csv.parse_row`, `std.path.join`) and eliminates namespace stutter from function names. Name your function `parse_row` inside `namespace csv`—never `parse_csv_row`—because callers already write `csv.parse_row`.
```

## Practice independently {#practice}

Both definitions in the worked example are named `unit`. Try these experiments locally:

1. Swap the order of the calls (`duration.unit() + currency.unit()`), then try calling one of them twice. The total of `160` distinguishes the intended combination from `120` or `200`.
2. Add a third namespace `namespace distance` with `pub fn unit() -> u64 { 1000 }` (meters per kilometer) and assert `currency.unit() + duration.unit() + distance.unit() == 1160`.
3. Add a `priv fn scale() -> u64` inside `currency` and verify that `duration` cannot call `currency.scale()`.

## Check your understanding {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "namespaces-concept",
      "kind": "concept",
      "prompt": "What distinguishes `currency.unit` from `duration.unit`?",
      "options": [
        {
          "id": "a",
          "label": "Their namespace-qualified names."
        },
        {
          "id": "b",
          "label": "Their return types."
        },
        {
          "id": "c",
          "label": "The order they appear in the file."
        }
      ],
      "correctId": "a",
      "explanation": "Their namespace-qualified names distinguish them. Namespaces group definitions under qualified paths so identical short names never collide."
    },
    {
      "id": "namespaces-resolution",
      "kind": "compile",
      "prompt": "File `src/main.blood` declares `namespace app.main` and wants to call `pub fn parse_row(line: str)` defined in `namespace csv`. What is required in `src/main.blood`?",
      "options": [
        {
          "id": "a",
          "label": "Add `import csv` at the top, then call `parse_row(line)`."
        },
        {
          "id": "b",
          "label": "Call `csv.parse_row(line)` directly (with `csv` listed in `package.blood` `deps`)."
        },
        {
          "id": "c",
          "label": "Rename the file to `csv.blood`."
        }
      ],
      "correctId": "b",
      "explanation": "Blood has no `import` statements. Once `csv` is declared in `package.blood`, call `csv.parse_row(line)` directly by its dot path."
    },
    {
      "id": "namespaces-layout",
      "kind": "concept",
      "prompt": "You are writing a CSV parser in `namespace csv`. Following the Blood naming lexicon, what should you name the row-parsing function?",
      "options": [
        {
          "id": "a",
          "label": "`parse_csv_row`"
        },
        {
          "id": "b",
          "label": "`csv_parse_row`"
        },
        {
          "id": "c",
          "label": "`parse_row`"
        }
      ],
      "correctId": "c",
      "explanation": "Avoid namespace stutter. Because callers always qualify the call as `csv.parse_row`, repeating `csv` inside the function name only adds noise."
    }
  ]
}
```

```challenge
{
  "id": "namespaces-edit",
  "filename": "lesson_namespaces.blood",
  "prompt": "Repair line 6 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace currency\npub fn unit() -> u64 { 100 }\nnamespace duration\npub fn unit() -> u64 { 60 }\n\ntest \"separate names\" { assert currency.unit() + duration.unit() == 161 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The example places similar names in separate namespaces. Call through a qualified path when choosing which definition to use.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_namespaces.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 6 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_namespaces.blood"
}
```
