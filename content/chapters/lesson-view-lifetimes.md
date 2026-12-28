---
title: Views and their origins
subtitle: A view borrows storage with zero lifetime annotations—Blood infers which places it points into.
readTime: 11 MIN READ
---

## The mental model {#view-lifetimes-mental-model}

A **view** (`view str`, `[T]`, `view T`) is a read-only window into storage owned by someone else. It never allocates, never frees, and never keeps a buffer alive behind the scenes.

Without a garbage collector, the compiler must prove two safety laws for every view:

1. **No dangling views:** a view may never outlive the owner(s) it borrows from.
2. **No mutation under a view:** while a view is still live (up to its **last use**), none of the owners it may point into can be mutated or moved.

In Rust, you prove these laws across function boundaries by threading `'a` lifetime annotations through signatures. In Blood, there is **no lifetime syntax**. Instead, the compiler tracks each view's **origin set**—the exact set of places it might point into—and infers returned origins directly from the function body.

## Work through the example {#view-lifetimes-example}

Look at `prefix`: it borrows `s: str`, slices the first two bytes `s[0..2]`, and returns `-> view str` with zero `'a` annotations.

```blood snippet="lesson_view_lifetimes.blood"
```

Trace how Blood infers the origin and checks permissions in `test "first bytes"`:

| Step | Expression | `text` permissions | Returned view `head` | Origin set |
| --- | --- | --- | --- | --- |
| 1 | `let text = "blood"` | `R`, `W`, `O` | — | — |
| 2 | `let head = prefix(text)` | `R` (locked against `W`/`O`) | `view str` (`"bl"`) | `{ text }` |
| 3 | `assert head == "bl"` | `R` → **`R`, `W`, `O` restored** | Last use reached | Loan ends |

### Byte indices and UTF-8 boundaries {#view-lifetimes-utf8-boundaries}

In Blood, string slicing `s[a..b]` operates on **byte offsets**, not Unicode scalar counts. Slicing past `s.len()` triggers a runtime `bounds_check` trap, and slicing through the middle of a multi-byte UTF-8 character triggers a runtime `utf8_boundary` trap.

In `prefix`, `"blood"` is pure ASCII so byte `2` is a safe boundary. For arbitrary untrusted input, guard both the length and the UTF-8 boundary (or check ASCII) before slicing, and remember that `s[a..b]` is always a **view**—if you need an owned `str` to store in a struct field or a `Vec<str>`, convert it explicitly with `s[a..b].clone()` or `.to_owned()`.

## Multiple inputs, origin ceilings, and structs holding views {#view-lifetimes-origins}

When a function can return a view derived from **more than one parameter**, Blood infers the union of their origins automatically:

```blood title="pick_origin.blood"
namespace lesson_view_lifetimes

fn pick(a: str, b: str, first: bool) -> view str {
    if first { a } else { b }
}

test "union origin locks both lenders until last use" {
    let left = "north".clone()
    let right = "south".clone()
    let chosen = pick(left, right, true) // origin: { left, right }
    assert chosen == "north"             // last use of `chosen`
    left.push("!")                       // OK: loan ended
    right.push("!")                      // OK: loan ended
}
```

Because `pick` might return either `a` or `b`, its inferred origin is `{ a, b }`. Holding `chosen` temporarily locks both `left` and `right` until `chosen`'s last use—and releases both immediately afterward.

Three additional origin rules scale this model to larger programs:

- **Origin ceilings (`from { a, b }`)**: If a public function takes extra parameters (like a config or logger) that should never be borrowed by its return value, you can pin an explicit ceiling on the return type (`-> view str from { a, b }`). The compiler then rejects any body edit that accidentally borrows from a third parameter.
- **View fields keep lenders live**: A struct containing a `view str` field is a **holder**. Even if you move or clone that struct, the lender remains locked until the holder's last use.
- **`Vec<view str>` vs. `Vec<str>`**: You can store borrowed slices in a `Vec<view str>` (for example, `std.text.split_views` splits a text buffer into zero-copy slices), which keeps the source text borrowed until the vector's last use. By contrast, `Vec<str>` always owns its elements—it never holds views.

## Three ways views fail to compile {#view-lifetimes-errors}

Every view refusal maps directly back to one of the two safety laws.

### This code does not compile: returning a view of a local {#view-lifetimes-bad-local}

Creating an owned `str` inside a function and returning a slice of it fails with `view_escapes`, because the local `str` is freed when the function returns:

```blood title="bad_local_view.blood" status="compile-error"
namespace lesson_view_lifetimes

fn bad_prefix() -> view str {
    let local = "blood".clone()
    local[0..2]             // ERROR [view_escapes]: `local` does not outlive the return
}
```

Fix it by either returning an owned `str` (`local[0..2].clone()`) or borrowing from a caller parameter (`fn prefix(s: str) -> view str`).

### This code does not compile: escaping an inner block {#view-lifetimes-bad-block}

A view cannot outlive its lender's block, even within the same function:

```blood title="bad_inner_block.blood" status="compile-error"
namespace lesson_view_lifetimes

test "view cannot outlive inner lender" {
    let outer: view str = ""
    {
        let inner = "temporary".clone()
        outer = inner[0..4] // ERROR [view_escapes]: `inner` dies at the closing `}`
    }
    assert outer == "temp"
}
```

### This code does not compile: mutating a lender while a view is live {#view-lifetimes-bad-mutate}

Mutating `text` before `head` reaches its last use fails with `live_view`:

```blood title="bad_mutate_under_view.blood" status="compile-error"
namespace lesson_view_lifetimes

fn prefix(s: str) -> view str { s[0..2] }

test "cannot mutate under live view" {
    let text = "blood".clone()
    let head = prefix(text) // origin: { text }
    text.push("!")          // ERROR [live_view]: `head` is still used on the next line
    assert head == "bl"
}
```

```deep-dive label="CONCEPT DEEP DIVE" title="From view origins to scoped arenas"
View origins and scoped arenas (`provide { std.mem.Arena } { ... }`) are two sides of the same static confinement mechanism. A view into a local variable cannot escape its owner's block (`view_escapes`); a slice allocated in an arena cannot escape its `provide { std.mem.Arena }` block (`region_escape_return`). In both cases, Blood proves at compile time that no pointer ever outlives its backing memory—with zero runtime overhead and zero `'a` lifetime annotations.
```

## Practice independently {#view-lifetimes-practice}

The `prefix` helper assumes at least two bytes and a valid UTF-8 character boundary at index `2`. Pick a one-byte input (like `"a"`) and a three-byte first character (like `"€"` — UTF-8 bytes `0xE2 0x82 0xAC`) and trace which runtime trap each triggers (`bounds_check` vs. `utf8_boundary`). Then sketch a safe wrapper that returns `Option<view str>`: returning `.None` when `s.len() < 2` or when byte `2` is not a valid UTF-8 boundary, and `.Some(s[0..2])` otherwise.

## Check your understanding {#view-lifetimes-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "view-lifetimes-concept",
      "kind": "concept",
      "prompt": "Could `prefix` safely return a `view str` into an owned local `str` created inside `prefix`?",
      "options": [
        {
          "id": "a",
          "label": "Yes, views own their storage."
        },
        {
          "id": "b",
          "label": "No — the local is freed on return, so Blood rejects it with `view_escapes`."
        }
      ],
      "correctId": "b",
      "explanation": "A view borrows storage without owning it. Because a local `str` does not outlive the function call, returning a view into it triggers `view_escapes`."
    },
    {
      "id": "view-lifetimes-multi-origin",
      "kind": "trace",
      "prompt": "Given `fn pick(a: str, b: str, first: bool) -> view str { if first { a } else { b } }`, what happens if you run `let v = pick(x, y, true)` and then `y.push(\"!\")` *before* reading `v`?",
      "options": [
        {
          "id": "a",
          "label": "It compiles because `first` is `true`, so `v` only points to `x`."
        },
        {
          "id": "b",
          "label": "Compile error `live_view`: Blood statically infers origin `{ x, y }`, so both `x` and `y` stay locked until `v`'s last use."
        }
      ],
      "correctId": "b",
      "explanation": "Origin inference is static across all branches of `pick`. Because `v` could come from either `a` or `b`, its origin set is `{ x, y }`, blocking mutation of either lender until `v`'s last use."
    },
    {
      "id": "view-lifetimes-utf8",
      "kind": "concept",
      "prompt": "What happens at runtime if you slice `s[0..2]` on a `str` whose first character is a 3-byte UTF-8 sequence?",
      "options": [
        {
          "id": "a",
          "label": "It returns the first two Unicode characters."
        },
        {
          "id": "b",
          "label": "It traps with `utf8_boundary` because byte offset `2` cuts a UTF-8 character in two."
        },
        {
          "id": "c",
          "label": "It silently replaces the cut bytes with `?`."
        }
      ],
      "correctId": "b",
      "explanation": "`s[a..b]` indexes UTF-8 bytes and enforces valid UTF-8 boundaries at runtime, trapping with `utf8_boundary` rather than producing invalid UTF-8."
    }
  ]
}
```

```challenge
{
  "id": "view-lifetimes-edit",
  "filename": "lesson_view_lifetimes.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_view_lifetimes\n\nfn prefix(s: str) -> view str { s[0..3] }\n\ntest \"prefix\" {\n    let text = \"blood\"\n    assert prefix(text) == \"bl\"\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A function may lend a slice of its caller's text. The caller retains the underlying text while using the result. Use ASCII here so the byte boundary is intentional.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_view_lifetimes.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_view_lifetimes.blood"
}
```
