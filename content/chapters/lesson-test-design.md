---
title: Testing a delivery policy
subtitle: A useful test encodes an observable promise, survives refactoring, and fails loudly on plausible bugs.
readTime: 10 MIN READ
---

## Why Tests Encode Promises, Not Steps {#the-mental-model}

Every function you write makes a promise to its callers. A delivery-fee calculator promises that orders at or above the threshold ship free, and orders below it do not. A parser promises that valid JSON returns a value and malformed JSON returns a typed failure. A **useful test** encodes that observable promise—inputs in, effects and outputs out—without pinning down the private steps used to compute it.

When tests inspect internal helper names, private counters, or exact intermediate allocations, every cleanup breaks the test suite even though the program's behavior never changed. Conversely, when a test only checks one happy-path example, a subtle bug—like typing `>` instead of `>=`—slips straight into production. Good tests sit in the sweet spot: **blind to internal refactoring, ruthless toward behavioral bugs.**

In Blood, tests are first-class declarations written with the `test` keyword right beside your code or in a sibling `*_tests.blood` file:

```blood
namespace shipping

test "exact threshold qualifies" {
    assert free_delivery(500)
}
```

When a `test` block runs, `assert` uses Blood's built-in test checker (`std.test.Asserts`). If an `==` assertion fails, Blood prints both the actual and expected values. You can also call `std.test.assert_eq("label", got, want)` when you want a custom label on the diff, or `std.test.fail_msg("reason")` to fail a branch explicitly.

## Testing a Delivery Policy {#try-the-example}

Consider a store policy: orders totaling **500 or more** qualify for free delivery. Notice that the policy says *at least 500*, not *strictly greater than 500*. That boundary requirement is part of the public contract, so our test suite must pin down both sides of the threshold:

```blood snippet="lesson_test_design.blood"
```

Look closely at the two assertions:

- `assert free_delivery(500)` checks the **exact threshold**—the smallest total that must qualify.
- `assert !free_delivery(499)` checks the **immediate neighbor below**—the largest total that must not qualify.

Neither assertion cares *how* `free_delivery` is implemented. You could rewrite the body to compute a shipping fee and check `fee == 0`, or read the threshold from a constant `FREE_DELIVERY_MIN`, and both assertions would still pass.

### Watching a Plausible Bug Fail {#failing-test-walkthrough}

How do you know a test actually protects you? **Break the code on purpose.** Suppose a teammate accidentally writes `total > 500` instead of `total >= 500`:

```widget:code
{
  "type": "code",
  "filename": "lesson_test_design.blood",
  "statusLabel": "Failing test",
  "statusTone": "error",
  "code": "namespace lesson_test_design\n\nfn free_delivery(total: u64) -> bool { total > 500 }\n\ntest \"delivery policy\" {\n    assert free_delivery(500)\n    assert !free_delivery(499)\n}",
  "diagnostic": {
    "afterLine": 6,
    "code": "assert_failed",
    "title": "test `delivery policy` failed: assertion `free_delivery(500)` evaluated to `false`",
    "lines": [
      "total = 500 satisfies `total >= 500` but fails `total > 500`",
      "hint: both sides of a threshold (499 and 500) must be tested to catch `>` vs `>=`"
    ]
  }
}
```

Compare what different test inputs catch against three common operator bugs (called **mutants**):

| Mutant Implementation | `free_delivery(600)` Only | `free_delivery(499)` + `free_delivery(600)` | `free_delivery(499)` + `free_delivery(500)` |
| --- | --- | --- | --- |
| `total >= 500` (correct) | Pass | Pass | Pass |
| `total > 500` (off-by-one) | Pass (missed!) | Pass (missed!) | **Caught** at `500` |
| `total <= 500` (inverted) | **Caught** at `600` | **Caught** at `499` | **Caught** at `499` |
| `true` (always free) | Pass (missed!) | **Caught** at `499` | **Caught** at `499` |

Notice how `600` and `499` look thorough at a glance, yet both pass silently on `total > 500`. Only testing **499 and 500 together** kills all three mutants.

## Controlling How `blood test` Runs {#controlling-blood-test}

As a test suite grows, you need fast ways to run one test, skip slow integration checks, or re-run only what failed. Blood's `blood test` runner gives you targeted filters and attributes out of the box:

```terminal title="Filtering and inspecting tests"
$ blood test --list
lesson_test_design::delivery policy

$ blood test -k "delivery" --show-output
running 1 test
ok   lesson_test_design::delivery policy (0.2ms)

$ blood test --failed
$ blood test --slowest 5
```

When you pass a regular source file (not a `*_tests.blood` file) to `blood test`, Blood runs its sibling `*_tests.blood` tests plus 1-hop callers; pass `--all-reaching` to widen that reach. If a filter matches zero tests, `blood test` exits with status code `2` so a typo in `-k` never masquerades as a green CI build.

You can also annotate individual tests with attributes:

| Attribute / Flag | Purpose |
| --- | --- |
| `@tag("slow")` / `--tag slow` / `--skip-tag slow` | Group tests by speed or subsystem; repeat `--tag` to require both tags |
| `@skip("waiting on parser fix")` | Temporarily skip a test with an explicit reason |
| `@timeout(ms: 500)` | Fail a test if it hangs longer than 500 milliseconds |
| `@target(os: "linux")` | Run only on `"macos"`, `"linux"`, `"windows"`, or `"wasm"` |
| `--dev` / `--release` | Run unoptimized (`-O0`, default) or optimized (`-O3`), optionally with `--asan`, `--tsan`, or `--guard` |

## Isolating Side Effects with Test Layers {#test-layers}

Real programs touch files, clocks, environment variables, and standard I/O. In `*_tests.blood` files, Blood allows both `provide` and `?` directly inside `test` blocks so you can swap real OS services for deterministic in-memory layers:

```blood
namespace shipping_tests

test "receipt saves to memory filesystem" {
    provide { std.sys.MemFs } {
        write_receipt("order-42.txt", 500)?
        let text = read_receipt("order-42.txt")?
        assert text == "free delivery"
    }
}
```

Each `provide` block starts with fresh state—no shared temp directories, no flaky wall-clock sleeps, and no leftover environment variables leaking between tests:

- **`std.sys.MemFs`** replaces `std.sys.Fs` in memory; for real disk paths, `std.r#test.TempDir` is a linear handle (`new()`, `t.join(rel)`, `close(move t)` or `keep(move t) -> str`) that guarantees cleanup.
- **`std.sys.Clock.Test`**, **`Env.Test`**, and **`Stdio.Capture`** give you fresh deterministic fakes steered via `Clock.TestControl`, `Env.TestControl`, and `Stdio.CaptureControl`.
- Stateless layers like **`Clock.Fixed`**, **`Random.Fixed`**, **`Fs.Empty`**, and **`Stdio.BrokenPipe`** let you test error paths (like broken pipes or empty directories) in milliseconds.

```deep-dive label="DESIGN PRINCIPLE" title="A Test That Never Fails Is Not a Test"
Before you trust a new test, ask one question: *what concrete bug would make this assertion fail?*

If you cannot name a realistic mistake—a flipped comparison, a missing boundary case, a dropped error, a stale cache entry—that turns your test red, the test is only adding maintenance cost. Later in this chapter, you will see how `pkg/verify` automates this discipline with `verify.breaks(mutant, proof, .{}).assert_caught()`, verifying that intentional mutants are actually caught by your specification.
```

## Checkpoint {#checkpoint-test-design}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "test-design-concept",
      "kind": "concept",
      "prompt": "What makes the boundary tests (`499` and `500`) in `lesson_test_design.blood` valuable?",
      "options": [
        {
          "id": "a",
          "label": "They guarantee that all future business rules are correct."
        },
        {
          "id": "b",
          "label": "They detect a plausible change to the comparison operator without coupling to internal helpers."
        },
        {
          "id": "c",
          "label": "They verify that `free_delivery` is implemented with a single `>=` expression."
        }
      ],
      "correctId": "b",
      "explanation": "Testing both 499 and 500 encodes the observable policy boundary. It catches off-by-one bugs like `total > 500` while still allowing the implementation to be refactored freely."
    },
    {
      "id": "test-design-exit-code",
      "kind": "concept",
      "prompt": "What does `blood test -k \"nonexistent\"` do when zero tests match the filter?",
      "options": [
        {
          "id": "a",
          "label": "Exits with code `0` because zero tests failed."
        },
        {
          "id": "b",
          "label": "Exits with code `2` so a typo in a filter never silently passes."
        },
        {
          "id": "c",
          "label": "Falls back to running the entire test suite."
        }
      ],
      "correctId": "b",
      "explanation": "When no test matches the filter or target, `blood test` exits with status `2` so misspelled `-k` patterns or empty tag filters are caught immediately in local runs and CI."
    },
    {
      "id": "test-design-layers",
      "kind": "concept",
      "prompt": "Why prefer `provide { std.sys.MemFs }` inside a `*_tests.blood` test over writing directly to the host filesystem?",
      "options": [
        {
          "id": "a",
          "label": "Each `provide` block gets fresh isolated state with zero disk leftovers or cross-test interference."
        },
        {
          "id": "b",
          "label": "Blood forbids filesystem access inside all test files."
        },
        {
          "id": "c",
          "label": "`MemFs` automatically proves the function has no integer overflows."
        }
      ],
      "correctId": "a",
      "explanation": "`provide { std.sys.MemFs }` runs `std.sys.Fs` completely in memory with fresh state per `provide`, keeping tests fast, deterministic, and isolated from host files."
    }
  ]
}
```

```challenge
{
  "id": "test-design-edit",
  "filename": "lesson_test_design.blood",
  "prompt": "Repair line 3 to satisfy the test. Keep the rest of the example intact.",
  "starterCode": "namespace lesson_test_design\n\nfn free_delivery(total: u64) -> bool { total > 500 }\n\ntest \"delivery policy\" {\n    assert free_delivery(500)\n    assert !free_delivery(499)\n}\n",
  "note": "The browser checks this edit. Verify actual behavior with Blood.",
  "hints": [
    "Calculate whether a price is eligible for free delivery. The boundary requirement is part of the contract. Try changing the comparison operator to see whether the tests catch it."
  ],
  "passMessage": "The requested edit is present.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Look again at line 3 and the expected result."
    }
  ],
  "solutionSnippet": "lesson_test_design.blood"
}
```
