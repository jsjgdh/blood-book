---
title: Boundary tests and regressions
subtitle: Inputs at equivalence-class edges expose off-by-one and overflow defects that ordinary examples miss.
readTime: 9 MIN READ
---

## Why Bugs Cluster at Boundaries {#the-mental-model}

Most real-world bugs do not hide in the middle of an input range. If a pagination helper works for 12 rows, it will almost certainly work for 13, 14, and 15 rows too. Defects cluster at **boundaries**—the exact points where behavior changes:

- **Zero and empty inputs**: `0` rows, empty slices, empty strings.
- **Exact multiples and thresholds**: `25` rows on a 25-row page, `50` rows on two pages.
- **One past a threshold**: `1` row (first non-empty page), `26` rows (spills onto page 2), `51` rows (spills onto page 3).
- **Numeric limits**: `u64` maximums where naive addition overflows.

A **regression test** pairs this discipline with history: whenever a bug escapes into review or production, you write a minimal test reproducing that exact failing input *before* fixing the code. Once the fix passes, the regression test stays in the suite permanently so the defect can never quietly return.

## Ceiling Division Without Overflow {#work-through-the-example}

Suppose a table displays 25 rows per page and you need to compute how many pages `n` rows require. Every partial page counts as a full page, except `0` rows require `0` pages.

A classic C-style shortcut is `(n + 24) / 25`. That works for small numbers, but for huge `u64` values near the unsigned maximum, `n + 24` **overflows and traps** in Blood (Blood checks integer arithmetic for overflow). Splitting the calculation into quotient and remainder avoids any intermediate overflow completely:

```blood snippet="lesson_test_boundaries.blood"
```

Read `n / 25 + if n % 25 == 0 { 0 } else { 1 }` carefully:

1. `n / 25` computes the number of **complete** 25-row pages.
2. `n % 25` computes the **leftover** rows (always in `0..=24`).
3. If there are no leftover rows (`n % 25 == 0`), we add `0`; otherwise we add `1` page for the partial remainder.

### Tracing Every Boundary {#boundary-trace-table}

Build a table across the first two page boundaries—`0, 1, 24, 25, 26, 49, 50, 51`—plus the upper limit, and compare three candidate formulas:

| Rows (`n`) | `n / 25` (floor bug) | `(n + 24) / 25` (overflow risk) | `n / 25 + if n % 25 == 0 { 0 } else { 1 }` | Expected Pages |
| --- | --- | --- | --- | --- |
| `0` | `0` | `0` | `0 + 0 = 0` | `0` |
| `1` | `0` (wrong!) | `1` | `0 + 1 = 1` | `1` |
| `24` | `0` (wrong!) | `1` | `0 + 1 = 1` | `1` |
| `25` | `1` | `1` | `1 + 0 = 1` | `1` |
| `26` | `1` (wrong!) | `2` | `1 + 1 = 2` | `2` |
| `49` | `1` (wrong!) | `2` | `1 + 1 = 2` | `2` |
| `50` | `2` | `2` | `2 + 0 = 2` | `2` |
| `51` | `2` (wrong!) | `3` | `2 + 1 = 3` | `3` |
| `18446744073709551615` (`u64` max) | `737869762948382064` (wrong!) | **Overflow trap!** | `737869762948382065` | `737869762948382065` |

Look at the `25` row: **floor division (`n / 25`) agrees with the right answer on every exact multiple (`0`, `25`, `50`)**. If your tests only checked `0` and `25`, floor division would pass! Adding `26` (and `1` and `51`) immediately breaks the floor-division bug and verifies that the rounding rule keeps working past the first page boundary.

### Comparing Naive vs. Overflow-Safe Implementations {#compare-ceiling}

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Ceiling Division: Naive Shortcut vs. Overflow-Safe",
  "tabs": [
    {
      "id": "overflow",
      "label": "Addition shortcut",
      "summary": "Adding `page_size - 1` before dividing is concise, but traps on unsigned overflow for the top 24 values of `u64`.",
      "otherLangLabel": "Risky shortcut (traps near u64 max)",
      "otherCode": "fn pages_risky(n: u64) -> u64 {\n    // Traps when n > 18446744073709551591\n    (n + 24) / 25\n}",
      "bloodCode": "fn pages(n: u64) -> u64 {\n    // Safe for every u64 including the maximum value\n    n / 25 + if n % 25 == 0 { 0 } else { 1 }\n}"
    },
    {
      "id": "inverted-rem",
      "label": "Wrong remainder check",
      "summary": "Checking `n % 25 == 1` instead of `== 0` silently breaks `0`, `1`, `25`, and `26` in opposite ways.",
      "otherLangLabel": "Buggy remainder condition",
      "otherCode": "fn pages_buggy(n: u64) -> u64 {\n    n / 25 + if n % 25 == 1 { 0 } else { 1 }\n}\n// pages_buggy(0) == 1 (expected 0)\n// pages_buggy(25) == 2 (expected 1)\n// pages_buggy(26) == 1 (expected 2)",
      "bloodCode": "fn pages(n: u64) -> u64 {\n    n / 25 + if n % 25 == 0 { 0 } else { 1 }\n}\n// pages(0) == 0\n// pages(25) == 1\n// pages(26) == 2"
    }
  ]
}
```

## The Red-Green-Regression Loop {#practice-independently}

When a user reports a bug—say, "a 51-row export dropped the last row"—follow a strict three-step workflow:

1. **Write the failing regression test first** (`assert pages(51) == 3`) and run `blood test` to confirm it actually fails for the reported reason.
2. **Fix the implementation** and re-run only the failed tests with `blood test --failed` (or inspect the saved report with `blood test --last`).
3. **Run the full test suite** to make sure your fix did not break any earlier boundary (`0`, `25`, `26`).

```terminal title="Fast regression loop"
$ blood test lesson_test_boundaries.blood
FAIL lesson_test_boundaries::page boundaries (assert pages(26) == 2, got 1)

$ blood test --failed
running 1 test
ok   lesson_test_boundaries::page boundaries (0.1ms)
```

```deep-dive label="TESTING TECHNIQUE" title="Equivalence Partitioning & Boundary Value Analysis"
Instead of guessing random test numbers, partition the input domain into **equivalence classes**—ranges where the specification requires the same qualitative behavior:

1. **Empty class**: `n == 0` (must return `0`, never `1`).
2. **First partial page**: `1..=24` (quotient is `0`, remainder is non-zero).
3. **Exact multiple**: `25, 50, 75, ...` (remainder is `0`, must not add an extra blank page).
4. **Spillover past a multiple**: `26, 51, 76, ...` (remainder is `1`, must advance to the next page).
5. **Extreme upper bound**: values near `u64` max (must not overflow intermediate arithmetic).

Testing one value at each edge (`0`, `1`, `24`, `25`, `26`, `50`, `51`, and a near-max `u64`) gives you dramatically higher defect detection than twenty arbitrary numbers in the middle of a single class.
```

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "test-boundaries-concept",
      "kind": "concept",
      "prompt": "Which input exposes a floor-division bug (`n / 25`) in `pages(n)`?",
      "options": [
        {
          "id": "a",
          "label": "26"
        },
        {
          "id": "b",
          "label": "25"
        },
        {
          "id": "c",
          "label": "0"
        }
      ],
      "correctId": "a",
      "explanation": "Floor division returns the right answer on exact multiples (`0` and `25`), but returns `1` instead of `2` for `26`. Testing one step past a boundary catches the defect immediately."
    },
    {
      "id": "test-boundaries-overflow",
      "kind": "concept",
      "prompt": "Why does `lesson_test_boundaries.blood` use `n / 25 + if n % 25 == 0 { 0 } else { 1 }` instead of `(n + 24) / 25`?",
      "options": [
        {
          "id": "a",
          "label": "`(n + 24)` can overflow `u64` for inputs near the unsigned maximum."
        },
        {
          "id": "b",
          "label": "`(n + 24) / 25` returns the wrong answer for `n = 25`."
        },
        {
          "id": "c",
          "label": "Blood does not allow parentheses around addition."
        }
      ],
      "correctId": "a",
      "explanation": "Blood checks integer arithmetic for overflow. For the largest 24 `u64` values, `n + 24` overflows and traps, whereas splitting quotient and remainder never overflows."
    },
    {
      "id": "test-boundaries-regression",
      "kind": "concept",
      "prompt": "When fixing a newly reported bug, why should you add the regression test *before* editing the implementation?",
      "options": [
        {
          "id": "a",
          "label": "To prove the test actually reproduces the failure and isn't accidentally passing on broken code."
        },
        {
          "id": "b",
          "label": "Because `blood test --failed` only works on newly created files."
        },
        {
          "id": "c",
          "label": "To replace all older unit tests with the new regression test."
        }
      ],
      "correctId": "a",
      "explanation": "Watching the regression test fail first confirms it catches the real bug; watching it turn green after the fix confirms the repair worked, and keeping it prevents the bug from returning."
    }
  ]
}
```

```challenge
{
  "id": "test-boundaries-edit",
  "filename": "lesson_test_boundaries.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_test_boundaries\n\nfn pages(n: u64) -> u64 {\n    n / 25 + if n % 25 == 1 { 0 } else { 1 }\n}\n\ntest \"page boundaries\" {\n    assert pages(0) == 0\n    assert pages(25) == 1\n    assert pages(26) == 2\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A pagination calculation must round upward. Avoid adding 24 to a potentially huge unsigned count; quotient and remainder express the rounding directly.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_test_boundaries.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_test_boundaries.blood"
}
```
