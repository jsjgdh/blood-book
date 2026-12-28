---
title: Project: inventory records
subtitle: A project combines concepts into a program with a clear domain.
readTime: 12 MIN READ
---

## The mental model

A project combines every tool from this chapter—structs, methods, enums, exhaustive pattern matching, and `Option<T>`—into one cohesive domain model. The right order to build is always:

1. **Name the record** (`Stock`) and state its core invariant (*remaining stock never underflows*).
2. **Write the read query** (`can_reserve`) and verify its boundary cases (`0`, exact match, over-request).
3. **Promote the query into state transitions** (`reserve`, `restock`) that return explicit enum outcomes and leave the record untouched when a request is rejected.

Start with a small in-memory model before adding files, databases, or a user interface. Every bug you eliminate at the type level here stays eliminated as the program grows.

## Work through the example

Implement a stock query, then add reserve and restock operations. Test zero inventory, exact quantity, and too-large requests. The main invariant is that stock never underflows.

```blood snippet="lesson_project_inventory.blood"
```

Trace the boundary cases for `can_reserve(Stock { remaining }, qty)`:

| `s.remaining` | `qty` | `qty <= s.remaining` | Allowed? | Remaining after reservation |
| --- | --- | --- | --- | --- |
| `4` | `0` | `0 <= 4` (`true`) | Yes | `4` |
| `4` | `3` | `3 <= 4` (`true`) | Yes | `1` |
| `4` | `4` | `4 <= 4` (`true`) | Yes (exact depletion) | `0` |
| `4` | `5` | `5 <= 4` (`false`) | No | Unchanged (`4`) |
| `0` | `0` | `0 <= 0` (`true`) | Yes | `0` |
| `0` | `1` | `1 <= 0` (`false`) | No | Unchanged (`0`) |

Notice why `<=` matters: using `<` instead of `<=` would forbid reserving the last unit in stock, leaving one item permanently stuck on the shelf.

## Step 1: Turn the check into an atomic state transition

A boolean query `can_reserve` is useful for UI hints, but you should never rely on callers remembering to call `can_reserve` before subtracting `s.remaining = s.remaining - qty`. Because `u64` subtraction traps on underflow (`integer_overflow`), a forgotten check crashes the program.

Instead, seal `remaining` behind a `priv` field and expose `Stock.reserve` and `Stock.restock` methods that return a descriptive `ReserveOutcome` enum:

```blood title="src/inventory_transitions.blood"
namespace inventory

pub struct Stock {
    priv remaining: u64,
}

@derive(Copy, std.Eq)
pub enum ReserveOutcome {
    Reserved { left: u64 },
    OutOfStock { available: u64, requested: u64 },
}

pub fn Stock.new(initial: u64) -> Stock {
    Stock { remaining: initial }
}

pub fn Stock.available(s: Stock) -> u64 {
    s.remaining
}

pub fn Stock.reserve(mut s: Stock, qty: u64) -> ReserveOutcome {
    if qty <= s.remaining {
        s.remaining = s.remaining - qty
        .Reserved { left: s.remaining }
    } else {
        .OutOfStock { available: s.remaining, requested: qty }
    }
}

pub fn Stock.restock(mut s: Stock, qty: u64) -> u64 {
    s.remaining = s.remaining + qty
    s.remaining
}

test "sequential reservations preserve invariant" {
    let stock = Stock.new(4)

    assert stock.reserve(3) == .Reserved { left: 1 }
    assert stock.available() == 1

    assert stock.reserve(2) == .OutOfStock { available: 1, requested: 2 }
    assert stock.available() == 1

    assert stock.restock(5) == 6
    assert stock.reserve(6) == .Reserved { left: 0 }
    assert stock.available() == 0
}
```

Trace the test step by step:

| Step | Operation | Returned `ReserveOutcome` / `u64` | `stock.available()` after call |
| --- | --- | --- | --- |
| 1 | `Stock.new(4)` | `Stock { remaining: 4 }` | `4` |
| 2 | `stock.reserve(3)` | `.Reserved { left: 1 }` | `1` |
| 3 | `stock.reserve(2)` | `.OutOfStock { available: 1, requested: 2 }` | `1` (unchanged) |
| 4 | `stock.restock(5)` | `6` | `6` |
| 5 | `stock.reserve(6)` | `.Reserved { left: 0 }` | `0` |

## Step 2: Combine lookup absence with stock outcomes

In a real warehouse, a reservation request names a SKU—so two different things can happen before you even touch `Stock`: the SKU might not exist at all (`Option.None`), or the SKU exists but does not have enough units (`.OutOfStock`). Modeling those cleanly with `Option` and `match` keeps every failure mode distinct:

```blood title="src/warehouse.blood"
namespace inventory

pub struct Item {
    pub sku: str,
    pub stock: Stock,
}

pub fn find_available(items: Vec<Item>, target: str) -> Option<u64> {
    for item in items {
        if item.sku == target {
            return .Some(item.stock.available())
        }
    }
    .None
}

pub fn report_stock(items: Vec<Item>, target: str) -> str {
    let .Some(count) = find_available(items, target) else {
        return "unknown SKU: $target"
    }
    if count == 0 {
        "$target is out of stock"
    } else {
        "$target: $count available"
    }
}

test "missing sku vs zero stock" {
    let items: Vec<Item> = [
        Item { sku: "bolt", stock: Stock.new(0) },
        Item { sku: "nut", stock: Stock.new(12) },
    ]
    assert report_stock(items, "bolt") == "bolt is out of stock"
    assert report_stock(items, "nut") == "nut: 12 available"
    assert report_stock(items, "washer") == "unknown SKU: washer"
}
```

Look how every concept from Chapter 04 carries its weight here:
- `Item` and `Stock` group related fields into structs.
- `Stock.new`, `Stock.available`, `Stock.reserve`, and `Stock.restock` attach behavior to `Stock` with read and `mut` receivers.
- `ReserveOutcome` makes success and shortfall explicit enum variants with structured payloads.
- `find_available` returns `Option<u64>` so an unknown SKU (`"washer"`) is never confused with a known SKU that has `0` units (`"bolt"`).

## Step 3: Let the compiler guard your invariants

Because `ReserveOutcome` is an enum, any caller that matches on `stock.reserve(qty)` must handle `.OutOfStock`. Leaving it out fails to compile:

```blood title="bad.blood" status="compile-error"
namespace bad_caller

fn reserve_message(outcome: inventory.ReserveOutcome) -> str {
    // Error: non_exhaustive_match — missing pattern `ReserveOutcome.OutOfStock`
    match outcome {
        .Reserved { left } => "reserved ($left left)"
    }
}
```

And because `remaining` is `priv` inside `namespace inventory`, code in another namespace cannot bypass `Stock.reserve` to subtract directly:

```blood title="bad.blood" status="compile-error"
namespace checkout

fn bypass_check(mut s: inventory.Stock) {
    // Error: sealed_field_write — `remaining` is `priv` to `namespace inventory`
    s.remaining = s.remaining - 10
}
```

```deep-dive label="ARCHITECTURE" title="Check-then-act vs. single-step transitions"
Pairing `if can_reserve(s, qty) { subtract(mut s, qty) }` splits one invariant across two call sites. Over time, someone calls `subtract` without checking, or passes `requested` to `can_reserve` and `adjusted_qty` to `subtract`.

Combining the check and the update inside one `Stock.reserve(mut s: Stock, qty: u64) -> ReserveOutcome` method makes the invariant structural: there is no code path that can decrement `remaining` without proving `qty <= s.remaining` first.
```

## Practice independently

Implement a reservation that actually subtracts stock on success. Start with four pieces. Request three, then two. Only one should remain. Check that the rejected second request leaves stock unchanged.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "project-inventory-concept",
      "kind": "concept",
      "prompt": "What should happen when the requested quantity equals the remaining stock?",
      "options": [
        {
          "id": "a",
          "label": "The reservation must always fail."
        },
        {
          "id": "b",
          "label": "The reservation is allowed and leaves zero stock."
        },
        {
          "id": "c",
          "label": "The reservation traps with `integer_overflow`."
        }
      ],
      "correctId": "b",
      "explanation": "Reserving the exact remaining stock is valid (`qty <= s.remaining`) and transitions `remaining` cleanly to `0`."
    },
    {
      "id": "project-inventory-transition",
      "kind": "trace",
      "prompt": "A `Stock` starts at `4`. You call `stock.reserve(3)`, then `stock.reserve(2)`. What is `stock.available()` afterward?",
      "options": [
        {
          "id": "a",
          "label": "`0`"
        },
        {
          "id": "b",
          "label": "`1`"
        },
        {
          "id": "c",
          "label": "`4`"
        }
      ],
      "correctId": "b",
      "explanation": "The first call succeeds and reduces stock from `4` to `1`. The second call requests `2` when only `1` is available, returns `.OutOfStock { available: 1, requested: 2 }`, and leaves `remaining` unchanged at `1`."
    },
    {
      "id": "project-inventory-invariant",
      "kind": "concept",
      "prompt": "Why mark `remaining: u64` as `priv` on `Stock`?",
      "options": [
        {
          "id": "a",
          "label": "So outside namespaces cannot mutate `remaining` directly and bypass the underflow check in `Stock.reserve`."
        },
        {
          "id": "b",
          "label": "Because `u64` fields cannot be `pub` in Blood."
        },
        {
          "id": "c",
          "label": "So `Stock` automatically derives `Copy`."
        }
      ],
      "correctId": "a",
      "explanation": "Making `remaining` private forces all external changes through `Stock.new`, `Stock.reserve`, and `Stock.restock`, guaranteeing the non-underflow invariant holds everywhere."
    }
  ]
}
```

```challenge
{
  "id": "project-inventory-edit",
  "filename": "lesson_project_inventory.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_project_inventory\n\nstruct Stock { remaining: u64 }\nfn can_reserve(s: Stock, qty: u64) -> bool { qty < s.remaining }\n\ntest \"reserve\" {\n    assert can_reserve(Stock { remaining: 4 }, 4)\n    assert !can_reserve(Stock { remaining: 4 }, 5)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Implement a stock query, then add reserve and restock operations. Test zero inventory, exact quantity and too-large requests. The main invariant is that stock never underflows.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_project_inventory.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_project_inventory.blood"
}
```
