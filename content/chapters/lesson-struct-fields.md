---
title: Structs and fields
subtitle: A struct groups related values and gives the group a name.
readTime: 10 MIN READ
---

## The mental model

A struct groups related values and gives the group a name. Its fields describe the data required to construct a value. A field name communicates meaning that an anonymous sequence of numbers cannot.

Consider a shopping cart calculation written with bare integers:

```blood title="src/bare_numbers.blood"
namespace bare_numbers

fn subtotal(qty: u64, price: u64) -> u64 {
    qty * price
}

test "easy to swap arguments" {
    // Both arguments are u64 — the compiler cannot catch a swapped call.
    assert subtotal(8, 3) == 24
}
```

Both `qty` and `price` have type `u64`. If a caller accidentally passes `subtotal(price, qty)`, the multiplication happens to produce the same number, so the bug hides until you add a tax rule, a volume discount, or a receipt printer that displays `"8 items at 3 cents"` instead of `"3 items at 8 cents"`. Once you also pass a SKU, a discount rate, and a tax code, the parameter list becomes a fragile positional convention.

A **struct** replaces that convention with a single named type whose fields carry their own labels everywhere the value travels.

## Defining and instantiating a struct

To define a struct, write the `struct` keyword, the type name in `PascalCase`, and a braced list of `name: Type` fields. To construct a value of that type, write the struct name followed by `field: value` pairs in any order.

### Field shorthand and default values

When a local variable already has the exact same name as a struct field, you can write the name once instead of repeating `qty: qty`. You can also give fields default values in the struct definition so callers only override the fields that differ from the common case:

```blood title="src/cart_defaults.blood"
namespace cart_defaults

struct Line {
    sku: str,
    qty: u64 = 1,
    price: u64,
}

fn make_line(sku: str, price: u64) -> Line {
    // Field shorthand for `sku` and `price`; `qty` uses its default of 1.
    Line { sku, price }
}

test "shorthand and defaults" {
    let single = make_line("pen", 150)
    assert single.qty == 1
    assert single.price == 150

    let pack = Line { sku: "pen", qty: 5, price: 150 }
    assert pack.qty == 5
}
```

### Struct update syntax (`..old`)

Often you want a new struct value that is almost identical to an existing one, with only one or two fields changed. Instead of copying every field by hand, use **struct update syntax** (`..old`) as the final entry in the literal:

```blood title="src/cart_update.blood"
namespace cart_update

@derive(Copy, std.Eq)
struct Line {
    qty: u64,
    price: u64,
}

fn with_qty(old: Line, qty: u64) -> Line {
    Line { qty, ..old }
}

test "update keeps untouched fields" {
    let original = Line { qty: 3, price: 8 }
    let updated = with_qty(original, 5)
    assert updated == Line { qty: 5, price: 8 }
    assert original.qty == 3
}
```

Because `Line` derives `Copy`, `..old` copies the remaining `price` field and leaves `original` usable afterward. If a struct holds non-`Copy` fields such as `str` or `Vec<T>`, `..old` moves any unmentioned non-`Copy` fields out of `old`.

## Work through the example

A cart line stores quantity and price in a single value. A function reads both fields to calculate the subtotal. Price is expressed in the smallest currency unit.

```blood snippet="lesson_struct_fields.blood"
```

Trace what happens when `test "line"` runs:

| Step | Expression | Value / Binding | Notes |
| --- | --- | --- | --- |
| 1 | `Line { qty: 3, price: 8 }` | `Line { qty: 3, price: 8 }` | Constructs a value with both fields initialized inline. |
| 2 | `subtotal(line)` | `line` borrows the `Line` | Bare parameters are read-only borrows by default. |
| 3 | `line.qty` | `3` | Dot notation reads the `qty` field. |
| 4 | `line.price` | `8` | Dot notation reads the `price` field. |
| 5 | `line.qty * line.price` | `24` | Checked multiplication returns `u64` (traps on overflow). |
| 6 | `assert ... == 24` | Passes | Confirms the computed subtotal matches `24`. |

Notice that `price` is stored as a `u64` in the smallest currency unit (cents, pence, yen) rather than a floating-point `f64`. Binary floating-point numbers cannot represent `0.10` or `0.20` exactly, so integer minor units keep totals exact across additions and multiplications.

## When the compiler rejects a struct

Blood checks struct literals and derives at compile time so partially initialized records and accidental shallow copies cannot slip into a build.

### Missing a required field

Every field without a default value must be provided when you construct the struct. Leaving one out is a compile error:

```blood title="bad.blood" status="compile-error"
namespace bad_missing_field

struct Line {
    qty: u64,
    price: u64,
}

fn broken() -> Line {
    // Error: missing field `price` in initializer of `Line`
    Line { qty: 3 }
}
```

### Deriving `Copy` on a struct with owned heap data

Small structs made of plain numeric or boolean fields can opt into `@derive(Copy)` for implicit bitwise copying. If a struct owns heap memory—such as a `str` or `Vec<T>`—Blood refuses `@derive(Copy)` with `invalid_copy`, because copying the raw pointer bytes would create two owners of the same allocation:

```blood title="bad.blood" status="compile-error"
namespace bad_copy

@derive(Copy)
struct LabelledLine {
    sku: str,
    qty: u64,
    price: u64,
}
```

Remove `@derive(Copy)` when a struct owns a `str`, and either borrow it in functions (the default) or call `.clone()` explicitly when you truly need an independent duplicate.

## Sealing invariants with `priv` fields

For a plain data record like `Line`, public fields let any caller construct and inspect the value directly. When a struct must uphold an invariant—for example, a discount rate that never exceeds 100%, or a stock count that only changes through validated operations—mark the protected field `priv`:

```blood title="src/sealed_line.blood"
namespace billing

pub struct Discount {
    priv percent: u64,
}

pub fn make_discount(percent: u64) -> Option<Discount> {
    if percent <= 100 {
        .Some(Discount { percent })
    } else {
        .None
    }
}

pub fn rate(d: Discount) -> u64 {
    d.percent
}
```

Outside the `billing` namespace, callers cannot construct `Discount { percent: 250 }` directly or mutate `d.percent`. Every `Discount` value in the program is guaranteed to have passed through `make_discount`.

```deep-dive label="MEMORY & PERFORMANCE" title="Structs are flat inline values, not heap objects"
In languages like Java, Python, or JavaScript, creating an object allocates a heap block and stores a reference to it. In Blood, a struct is a **flat value**: `Line { qty: 3, price: 8 }` occupies 16 contiguous bytes directly in the stack frame (8 bytes for `qty`, 8 bytes for `price`) with zero heap allocation and zero pointer chasing.

When you store a `Vec<Line>`, all `Line` values sit side by side in a single contiguous buffer. Iterating over a thousand lines to sum their subtotals streams straight through CPU cache instead of following a thousand pointers across the heap.
```

## Practice independently

Construct two lines with the same price and different quantities. Add a function that returns their combined subtotal. Check that reversing their order does not change the amount.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "struct-fields-concept",
      "kind": "concept",
      "prompt": "Why group quantity and price into a `Line` struct?",
      "options": [
        {
          "id": "a",
          "label": "A struct automatically calculates the subtotal."
        },
        {
          "id": "b",
          "label": "They describe one cart line and travel together through the program."
        },
        {
          "id": "c",
          "label": "Structs are the only way to store `u64` values on the heap."
        }
      ],
      "correctId": "b",
      "explanation": "They describe one cart line and travel together through the program. Naming each field prevents positional mix-ups and gives functions one clear domain value to accept."
    },
    {
      "id": "struct-fields-compile",
      "kind": "compile",
      "prompt": "Does this struct definition compile?",
      "code": "@derive(Copy)\nstruct Item {\n    sku: str,\n    price: u64,\n}",
      "options": [
        {
          "id": "a",
          "label": "Yes — Blood automatically deep-clones `str` fields for `Copy` structs."
        },
        {
          "id": "b",
          "label": "No — rejected with `invalid_copy` because `str` owns heap memory and is not `Copy`."
        },
        {
          "id": "c",
          "label": "No — `@derive(Copy)` requires at least three fields."
        }
      ],
      "correctId": "b",
      "explanation": "`@derive(Copy)` is only valid when every field is itself `Copy`. Because `str` owns heap bytes, the compiler refuses `@derive(Copy)` with `invalid_copy`."
    },
    {
      "id": "struct-fields-trace",
      "kind": "trace",
      "prompt": "Given `struct Line { sku: str, qty: u64 = 1, price: u64 }`, what is `line.qty * line.price` for `let line = Line { sku: \"cup\", price: 400 }`?",
      "options": [
        {
          "id": "a",
          "label": "Compile error: `qty` was not supplied in the struct literal."
        },
        {
          "id": "b",
          "label": "`0`, because omitted numeric fields default to zero."
        },
        {
          "id": "c",
          "label": "`400`, because `qty` uses its declared default value of `1`."
        }
      ],
      "correctId": "c",
      "explanation": "Because `qty` declares `= 1`, omitting it in the literal fills `qty` with `1`, so `1 * 400` evaluates to `400`."
    }
  ]
}
```

```challenge
{
  "id": "struct-fields-edit",
  "filename": "lesson_struct_fields.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_struct_fields\n\nstruct Line { qty: u64, price: u64 }\nfn subtotal(line: Line) -> u64 { line.qty + line.price }\n\ntest \"line\" { assert subtotal(Line { qty: 3, price: 8 }) == 24 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A cart line stores quantity and price in a single value. A function reads both fields to calculate the subtotal. Price is expressed in the smallest currency unit.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_struct_fields.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_struct_fields.blood"
}
```
