---
title: Project: reusable pagination library
subtitle: A library provides a small, documented contract for other programs.
readTime: 12 MIN READ
---

## The mental model {#mental-model}

A library provides a small, documented contract for other programs. Unlike an application binary, a library does not own `main()`, does not print to stdout, and does not know whether its caller is an HTTP API, a terminal table, or a desktop UI. Design its types, valid ranges, failure policy, and tests before publishing, and separate every caller's presentation logic from the pagination math.

In Blood, a pure library has one more superpower: you can declare `caps: []` in its `package.blood` manifest. That single line proves at compile time that your library cannot touch the filesystem, network, environment, or clock.

## Structuring the package and manifest {#package-structure}

Start a reusable library with `blood new paginate --lib`, which creates a package manifest and source layout ready for sibling tests:

```blood title="paginate/package.blood"
Package {
    name: "paginate"
    version: "0.1.0"
    caps: []
}
```

Place the library code in `src/paginate.blood` (`namespace paginate`) and its test suite in a sibling file `src/paginate_tests.blood`. Without custom `batches`, Blood automatically puts `*_tests.blood` files in their own test batch so `blood build` never compiles test code into a caller's binary.

```terminal title="terminal" status="Create and verify a library package" tone="info"
$ blood new paginate --lib
$ cd paginate
$ blood check && blood test
$ blood map --sig 'paginate.*'
```

When you are ready to share the library inside a multi-package repository, list it in `workspace.blood` (`members: ["app", "pkg/*"]`) and add it to the consumer with `blood pkg add ../paginate`. To publish for other repositories, Blood uses Git tags directly—no central registry required (`git tag v0.1.0 && git push --tags`, then callers run `blood pkg add github:owner/paginate@v0.1.0`).

## Try the example {#try-example}

Start with the core calculation: zero-based offset lookup for pages of 25 entries. Page `0` begins at offset `0`, page `1` at `25`, and page `2` at `50`.

```blood snippet="lesson_project_library.blood"
```

Testing `offset(0) == 0` alongside `offset(2) == 50` establishes two parts of the contract at once: pages are **zero-based** (not 1-based), and the stride is `25` entries per page.

## Growing from a helper to a real library contract {#growing-contract}

A fixed constant of `25` is fine for a prototype, but real callers pass user-controlled `page` and `page_size` parameters—and user input is messy. Before publishing a pagination library, map out every edge case explicitly:

| Input case | `page` | `page_size` | `total_items` | Expected outcome |
| --- | --- | --- | --- | --- |
| Empty collection | `0` | `25` | `0` | `page_count == 0`, offset `0`, slice length `0` |
| Exact multiple | `1` | `25` | `50` | `page_count == 2`, offset `25`, slice length `25` |
| Partial last page | `2` | `25` | `51` | `page_count == 3`, offset `50`, slice length `1` |
| Zero page size | `0` | `0` | `50` | `fail .ZeroPageSize` (never divide by zero!) |
| Page past end | `3` | `25` | `50` | `fail .PageOutOfRange` |
| Huge page number | `1_000_000_000_000` | `25` | `50` | Rejected before `page * page_size` can trap |

Notice the last two rows: in Blood, dividing by `0` traps, and multiplying two huge `u64` values traps with `integer_overflow`. A well-engineered library checks those preconditions *before* doing arithmetic and reports them as typed, recoverable failures:

```blood title="paginate/src/paginate.blood"
namespace paginate

@derive(Copy, Eq, Show)
pub enum Error {
    ZeroPageSize
    PageOutOfRange
}

@derive(Copy, Eq, Show)
pub struct Window {
    priv start: u64
    priv count: u64
    priv total_pages: u64
}

pub fn page_count(total_items: u64, page_size: u64) -> u64 fails { Error } {
    if page_size == 0 { fail .ZeroPageSize }
    if total_items == 0 { return 0 }
    ((total_items - 1) / page_size) + 1
}

pub fn window(page: u64, page_size: u64, total_items: u64) -> Window fails { Error } {
    let pages = page_count(total_items, page_size)?
    if total_items == 0 {
        if page != 0 { fail .PageOutOfRange }
        return Window { start: 0, count: 0, total_pages: 0 }
    }
    if page >= pages { fail .PageOutOfRange }
    let start = page * page_size
    let remaining = total_items - start
    let count = if remaining < page_size { remaining } else { page_size }
    Window { start, count, total_pages: pages }
}

pub fn start(w: Window) -> u64 { w.start }
pub fn count(w: Window) -> u64 { w.count }
pub fn total_pages(w: Window) -> u64 { w.total_pages }
```

Look at why `page >= pages` protects `page * page_size`: because `pages <= total_items`, verifying `page < pages` guarantees `page * page_size < total_items` (which fits in `u64`) before the multiplication ever runs. And because `Window`'s fields are `priv`, callers can only obtain a valid `Window` through `paginate.window(...)`.

### What happens when a library leaks host access {#library-pitfalls}

Suppose a contributor adds a quick debug helper inside `paginate` that tries to read an environment variable or provide a host service while `package.blood` declares `caps: []`:

```blood title="bad_lib.blood" status="compile-error"
namespace paginate

pub fn default_page_size() -> u64 needs { std.sys.Env } {
    // Even if this helper compiles in isolation, providing Host in a caps: [] library fails:
    provide { std.sys.Env: std.sys.Env.Live } {
        25
    }
}
```

This code does not compile! With `caps: []` in `package.blood`, Blood refuses any `provide` of a host layer (and refuses any `main` in the library that needs ungranted host capabilities). Keep runnable examples in a separate workspace member (such as `examples/`) so downstream consumers never have to grant host capabilities just to import your library.

```deep-dive label="PUBLISHING CHECKLIST" title="Before you tag v0.1.0"
Run through these five checks before pushing a library tag:
1. **Minimize `caps`**: set `caps: []` for pure computation libraries so callers can audit authority in one glance.
2. **No stray `dbg(...)`**: `blood check` rejects `dbg` calls inside external dependencies (`dbg_in_external`).
3. **Keep examples out of the library package**: put demo `main()` programs in a separate workspace member.
4. **Separate test batches**: place tests in `*_tests.blood` and keep test-only helpers like `verify` in `test_deps`.
5. **Audit the exported API**: run `blood map --sig 'paginate.*'` and verify every `pub` name follows the Blood lexicon.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "project-library-concept",
      "kind": "concept",
      "prompt": "Why test `offset(0) == 0`?",
      "options": [
        {
          "id": "a",
          "label": "It establishes that every page starts at zero."
        },
        {
          "id": "b",
          "label": "It establishes that pages are zero-based."
        },
        {
          "id": "c",
          "label": "It tests that `page_size` is 25."
        }
      ],
      "correctId": "b",
      "explanation": "Testing `offset(0) == 0` locks in the zero-based indexing contract so nobody later changes the API to 1-based pages by accident."
    },
    {
      "id": "project-library-caps",
      "kind": "concept",
      "prompt": "What does setting `caps: []` in a pure library's `package.blood` guarantee?",
      "options": [
        {
          "id": "a",
          "label": "The library cannot have any `pub` functions."
        },
        {
          "id": "b",
          "label": "The library cannot provide host OS capabilities like `.Fs`, `.Net`, or `.Env`."
        },
        {
          "id": "c",
          "label": "The library cannot be tested with `blood test`."
        }
      ],
      "correctId": "b",
      "explanation": "`caps: []` declares that the package uses zero host capabilities, giving callers a compile-time guarantee that importing it grants no ambient OS authority."
    },
    {
      "id": "project-library-overflow",
      "kind": "concept",
      "prompt": "Why should a pagination library check `page_size == 0` and `page >= pages` before computing `total_items / page_size` and `page * page_size`?",
      "options": [
        {
          "id": "a",
          "label": "Division by zero and unsigned overflow trap at runtime in Blood, whereas checking first returns typed `fails { Error }` values."
        },
        {
          "id": "b",
          "label": "Blood returns `0` on division by zero, which hides bugs."
        },
        {
          "id": "c",
          "label": "Checking first is only needed in debug builds."
        }
      ],
      "correctId": "a",
      "explanation": "Blood checks integer overflow and division by zero in all builds, exiting with status 101 on a trap. Validating inputs first converts invalid requests into clean, recoverable `fails { Error }` values."
    }
  ]
}
```

```challenge
{
  "id": "project-library-edit",
  "filename": "lesson_project_library.blood",
  "prompt": "Repair line 3 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_project_library\n\npub fn offset(page: u64) -> u64 { page + 25 }\n\ntest \"offset\" { assert offset(0) == 0\n    assert offset(2) == 50\n}\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "Implement offset lookup for zero-based pages of 25 entries. Extend with checked page boundaries, page count and error cases. Place public functions in a package and test from a separate caller."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 3 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_project_library.blood"
}
```
