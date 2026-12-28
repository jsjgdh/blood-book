---
title: Project: search engine
subtitle: Before building a command-line search tool, separate pure matching logic from file traversal and I/O effects.
readTime: 10 MIN READ
---

## The Mental Model: Pure Core, Imperative Shell {#search-mental-model}

When programmers write their first command-line search tool, they often open a file inside `main`, loop over lines, check for a match, and print directly to standard output—all inside a single 40-line function. That works for a five-minute script, but it turns every tiny bug into a slow manual test against files on disk.

Before writing `bloodgrep` in the next section, separate **matching** from **file traversal**. A pure matcher takes borrowed `str` inputs and returns a `bool` with zero effects and zero filesystem access. You can exercise dozens of tricky edge cases in microseconds using tiny in-memory strings before touching a single path on disk.

| Layer | Responsibility | Effects (`needs` / `fails`) | How you test it |
| --- | --- | --- | --- |
| **1. Pure matcher** | Decide whether one `line` matches `query` under a chosen policy | None (pure) | Direct `assert` calls on tiny string literals |
| **2. Line scanner** | Walk lines in order, track line numbers, apply query normalization once | None (pure) | Multi-line string fixtures |
| **3. Imperative shell** | Parse CLI flags, read files, write matches, map failures to exit codes | `needs { std.sys.Fs, std.sys.Stdio }`, `fails { std.sys.IoError, std.Malformed }` | `provide { std.sys.MemFs, std.sys.Stdio.Capture }` |

## Step 1: Start with an Exact Matcher {#search-exact}

Always begin with the simplest contract you can state in one sentence: *does `line` equal `query` byte-for-byte?* Notice how `exact` borrows both `str` arguments without allocating and comes paired with an inline `test` block that checks both a positive hit and a case mismatch.

```blood snippet="lesson_project_search.blood"
```

Run this tiny module with `blood test lesson_project_search.blood`. Because `exact` has no `needs` clause, Blood guarantees it cannot accidentally read the environment, touch the disk, or print to the console.

## Step 2: Make Policy Choices Explicit {#search-policies}

Exact equality is rarely what users expect from a `grep`-style tool, so the next step is making your matching policy explicit rather than hiding assumptions in helper calls.

Compare how four small inputs behave across three distinct policies when searching for `"blood"`:

| Input line | Exact (`line == query`) | Substring (`line.contains(query)`) | ASCII case-insensitive substring |
| --- | --- | --- | --- |
| `"blood"` | match | match | match |
| `"blood book"` | no match | match | match |
| `"Blood"` | no match | no match | match |
| `""` (empty line) | no match | no match | no match |

Representing those choices as an explicit enum makes callers self-documenting and ensures `match` checks every policy exhaustively:

```blood title="src/match_policy.blood"
namespace search_policy

@derive(Copy, Eq)
pub enum MatchPolicy {
    Exact
    Substring
    AsciiInsensitive
}

pub fn matches_with(line: str, query: str, policy: MatchPolicy) -> bool {
    match policy {
        .Exact => line == query
        .Substring => line.contains(query)
        .AsciiInsensitive => {
            std.text.ascii_lower_str(line).contains(std.text.ascii_lower_str(query))
        }
    }
}

test "policies distinguish exact, substring, and case folding" {
    assert matches_with("blood", "blood", .Exact)
    assert !matches_with("blood book", "blood", .Exact)
    assert matches_with("blood book", "blood", .Substring)
    assert !matches_with("Blood", "blood", .Substring)
    assert matches_with("Blood", "blood", .AsciiInsensitive)
}
```

```deep-dive label="UNICODE & CASE FOLDING" title="Why ASCII folding is an explicit engineering decision"
Full Unicode case folding can change string length—for example, German `"ß"` folds to `"ss"`—which complicates byte-offset highlighting and column alignment. Choosing `std.text.ascii_lower_str` keeps byte offsets 1-to-1 for ASCII letters while leaving non-ASCII characters untouched. Whatever you choose, document it in your tool's contract and test it explicitly.
```

## Step 3: Why Mixing I/O into the Matcher Fails at Compile Time {#search-no-io}

In many languages, keeping your core logic pure is a matter of willpower—nothing stops a teammate from sneaking a file read or a `println` into `exact`. In Blood, the capability system enforces the boundary for you. If a pure matcher tries to read a file without declaring `needs { std.sys.Fs }`, the compiler rejects it immediately:

```blood title="bad_matcher.blood" status="compile-error"
namespace bad_matcher

pub fn match_from_file(path: str, query: str) -> bool {
    // Error: `std.sys.Fs.read_text` requires `needs { std.sys.Fs }` and `fails { ... }`
    let content = std.sys.Fs.read_text(path)?
    content.contains(query)
}
```

That refusal is a gift: whenever a function signature has no `needs` clause, you know—without reading its body—that it is pure, deterministic, and safe to test with plain strings.

## Step 4: Build a Test Plan Before Writing Traversal {#search-test-plan}

Before you wire up `std.sys.Fs` and CLI parsing in `bloodgrep`, write down the edge cases your test suite must cover:

1. **Empty query (`""`)**: decide whether a blank query matches every line (standard `grep` behavior) or is rejected as a usage error.
2. **Absent word**: a readable file with zero matches is a valid search, not an I/O error.
3. **Repeated occurrences on one line**: `"pine and pine"` should print the line once, not twice.
4. **Original spelling preserved**: case-insensitive matching must print `"Pine"`, never `"pine"`.
5. **Unreadable or non-UTF-8 files**: must surface as distinct failures rather than masquerading as "0 matches."

```terminal title="Verify your pure matcher before adding file I/O"
$ blood test lesson_project_search.blood
  test "exact match" ... ok
$ blood check
  ok (0 warnings)
```

## Practice Independently {#search-practice}

Compare exact equality with substring matching on `"blood"`, `"blood book"`, and `"Blood"`. Add case folding as a separate choice, and write one test case for each pair of policies that passes under one policy and fails under the other. Once your matcher tests are green, you are ready to build the full `bloodgrep` CLI in the next section.

## Check Your Understanding {#search-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "project-search-concept",
      "kind": "concept",
      "prompt": "Why separate matching from file traversal?",
      "options": [
        {
          "id": "a",
          "label": "It makes every match a filesystem operation."
        },
        {
          "id": "b",
          "label": "You can test matching without filesystem access."
        }
      ],
      "correctId": "b",
      "explanation": "You can test matching without filesystem access. Separating the pure matcher from file traversal lets you verify edge cases with tiny strings while Blood's `needs` clauses enforce the boundary."
    },
    {
      "id": "project-search-input",
      "kind": "trace",
      "prompt": "Which input line distinguishes `Substring` matching from `AsciiInsensitive` matching when searching for `\"blood\"`?",
      "options": [
        {
          "id": "a",
          "label": "`\"blood book\"`"
        },
        {
          "id": "b",
          "label": "`\"Blood\"`"
        },
        {
          "id": "c",
          "label": "`\"blood\"`"
        }
      ],
      "correctId": "b",
      "explanation": "`\"Blood\"` fails case-sensitive `Substring` matching but succeeds under `AsciiInsensitive`, whereas `\"blood\"` and `\"blood book\"` match under both."
    },
    {
      "id": "project-search-effect",
      "kind": "compile",
      "prompt": "What happens if a pure function with no `needs` clause calls `std.sys.Fs.read_text(path)?`?",
      "options": [
        {
          "id": "a",
          "label": "Blood rejects it at compile time because the required capability and failure set are undeclared."
        },
        {
          "id": "b",
          "label": "It compiles and falls back to an empty string at runtime."
        },
        {
          "id": "c",
          "label": "It compiles only when run with `blood test`."
        }
      ],
      "correctId": "a",
      "explanation": "Blood's capability and error-effect rules require every function that performs I/O to declare `needs { std.sys.Fs }` and its `fails` types in its signature."
    }
  ]
}
```

```challenge
{
  "id": "project-search-edit",
  "filename": "lesson_project_search.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_project_search\n\nfn exact(line: str, query: str) -> bool { line != query }\n\ntest \"exact match\" {\n    assert exact(\"blood\", \"blood\")\n    assert !exact(\"Blood\", \"blood\")\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Implement exact word matching first. Extend it to line search, then file traversal and effects. Include empty query, absent word, repeated lines and unreadable files in your test plan.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_project_search.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_project_search.blood"
}
```
