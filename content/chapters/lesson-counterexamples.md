---
title: Shrinking and replay
subtitle: Collapse noisy random failures into minimal counterexamples, replay them deterministically, and lock them in as regressions.
readTime: 9 MIN READ
---

## Why Shrinking Matters {#the-mental-model}

When a property test fails on a random input, the first failing value is almost always ugly: a 400-element vector, a 97-character string, or an arbitrary integer like `n = 837`. Debugging `837` wastes time because you do not know whether the bug requires `n > 500`, an odd number, or simply any number not divisible by `25`.

**Shrinking** solves this automatically. Once the VM sees a failed assertion, it repeatedly proposes simpler choices on `std.Tape`—smaller integers, shorter vectors, earlier enum variants—and re-runs the test. Whenever a simpler tape *still* fails, the shrinker adopts it and keeps going until no simpler choice reproduces the failure. The result is a **minimal counterexample** plus a **`--replay bt1_...` token** that reproduces that exact failing run on demand.

## Watching a Counterexample Shrink {#work-through-the-example}

The property below asserts that for any row count `n` in `0..1000`, the calculated pages hold at least `n` rows:

```blood snippet="lesson_counterexamples.blood"
```

Now suppose someone breaks `page_count` by changing the `else` branch from `1` to `0`—reducing it to plain floor division (`n / 25`):

```widget:code
{
  "type": "code",
  "filename": "lesson_counterexamples.blood",
  "statusLabel": "Failing property",
  "statusTone": "error",
  "code": "namespace lesson_counterexamples\n\nfn page_count(n: u64) -> u64 { n / 25 + if n % 25 == 0 { 0 } else { 0 } }\n\ntest \"all rows fit\" (seed: u64, mut tape: std.Tape) {\n    let n = tape.pick(1000)\n    assert page_count(n) * 25 >= n\n}",
  "diagnostic": {
    "afterLine": 7,
    "code": "assert_failed",
    "title": "property `all rows fit` failed after shrinking: n = 1",
    "lines": [
      "page_count(1) * 25 == 0, which is not >= 1",
      "replay: blood test --engine vm --replay bt1_..."
    ]
  }
}
```

### Tracing the Shrinker Step by Step {#shrinking-trace-table}

Suppose the initial random draw on seed `3` was `n = 837`. Watch how a shrinker narrows `837` down to the absolute minimum `1`, skipping over values like `0` and `25` where the bug happens not to fire:

| Shrink Step | Candidate `n` | `page_count(n)` (buggy `n / 25`) | `page_count(n) * 25 >= n` | Shrinker Decision |
| --- | --- | --- | --- | --- |
| Initial fail | `837` | `33` (`825` slots) | `false` (`825 < 837`) | Baseline failure |
| Try zero | `0` | `0` (`0` slots) | `true` (`0 >= 0`) | Discard (bug disappeared) |
| Halve | `418` | `16` (`400` slots) | `false` (`400 < 418`) | **Keep** (`418 < 837`) |
| Halve | `209` | `8` (`200` slots) | `false` (`200 < 209`) | **Keep** |
| Halve | `104` | `4` (`100` slots) | `false` (`100 < 104`) | **Keep** |
| Halve | `52` | `2` (`50` slots) | `false` (`50 < 52`) | **Keep** |
| Halve | `26` | `1` (`25` slots) | `false` (`25 < 26`) | **Keep** |
| Try neighbor | `25` | `1` (`25` slots) | `true` (`25 >= 25`) | Discard (exact multiple passes!) |
| Halve | `13` | `0` (`0` slots) | `false` (`0 < 13`) | **Keep** |
| Halve | `6` -> `3` -> `1` | `0` (`0` slots) | `false` (`0 < 1`) | **Minimal counterexample: `n = 1`** |

Notice how informative `n = 1` is compared to `n = 837`: you immediately see that *even a single row* gets `0` pages, pointing straight at the missing `+ 1` for non-zero remainders.

## Replaying and Tracing in the VM {#replay-and-trace}

Blood gives you two surgical commands when investigating a shrunken failure:

```terminal title="Replaying and tracing a counterexample"
$ blood test --engine vm --replay bt1_...
FAIL lesson_counterexamples::all rows fit
  assertion failed: `page_count(n) * 25 >= n`

$ blood test --engine vm --trace "all rows fit" --seed 3
verdict: FAIL
frames:
  0: lesson_counterexamples.all rows fit
  1: lesson_counterexamples.page_count (n = 1)
events (last 256): ...
```

Keep two rules in mind when using these flags:

- **Engine requirement**: taped `--replay`, `--fuzz`, and `--trace` run on `--engine vm`.
- **Exact test root**: CLI `--replay` requires an exact test root taking `(seed: u64)` (or `(seed: u64, mut t: std.Tape)` on `--engine vm`). Inside `pkg/verify`, `verify.property(seed:, trials:, replay: ...)` also accepts replay tokens directly in code.

## Practice Independently {#practice-independently}

Try the full diagnostic cycle locally:

1. Temporarily replace `page_count(n)` with `n / 25`.
2. Run `blood test --engine vm lesson_counterexamples.blood --seeds 32` and verify that the counterexample shrinks to `n = 1`.
3. Copy the `--replay bt1_...` command and run it before editing the function.
4. Add a deterministic unit test right beneath the property:

```blood
test "one row needs one page" {
    assert page_count(1) == 1
}
```

5. Fix `page_count`, re-run the replay command, and then run `--seeds 64` to confirm both the regression and the property pass.

```deep-dive label="ENGINEERING HABIT" title="Replay Tokens Are Temporary; Regression Tests Are Permanent"
Treat a `bt1_...` replay token like a sticky note on your monitor while you fix a bug—not as a permanent test artifact.

A replay token stores the raw sequence of choices drawn from `std.Tape`. If you refactor the test next month to draw a second parameter first, or upgrade the generator, the same token will decode to a completely different input. A plain unit test (`assert page_count(1) == 1`) has zero coupling to tape layout and will guard that exact edge case for the lifetime of the codebase.
```

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "counterexamples-concept",
      "kind": "concept",
      "prompt": "Why save the minimal failing case as a deterministic unit test?",
      "options": [
        {
          "id": "a",
          "label": "It makes the failure permanently reproducible and easy to diagnose even if the generator changes."
        },
        {
          "id": "b",
          "label": "It removes the need to run property tests ever again."
        },
        {
          "id": "c",
          "label": "Because Blood deletes failing property tests after shrinking."
        }
      ],
      "correctId": "a",
      "explanation": "A minimal counterexample recorded as a plain unit test is immune to future generator or tape-order changes and documents the exact edge case that failed."
    },
    {
      "id": "counterexamples-shrink",
      "kind": "trace",
      "prompt": "While shrinking `n = 26` for buggy `page_count(n) = n / 25`, why does the shrinker reject candidate `n = 25`?",
      "options": [
        {
          "id": "a",
          "label": "Because `25` is an exact multiple where `page_count(25) * 25 >= 25` passes, so it no longer reproduces the bug."
        },
        {
          "id": "b",
          "label": "Because `std.Tape` cannot generate multiples of `25`."
        },
        {
          "id": "c",
          "label": "Because the shrinker only tests even numbers."
        }
      ],
      "correctId": "a",
      "explanation": "Shrinking only accepts a smaller candidate if it *still fails* the assertion. At `n = 25`, `25 / 25 * 25 == 25 >= 25` passes, so the shrinker discards `25` and keeps searching smaller failing values down to `1`."
    },
    {
      "id": "counterexamples-replay",
      "kind": "concept",
      "prompt": "Which test engine is required for taped `--replay`, `--fuzz`, and `--trace` in `blood test`?",
      "options": [
        {
          "id": "a",
          "label": "`--engine vm`"
        },
        {
          "id": "b",
          "label": "`--engine native` only"
        },
        {
          "id": "c",
          "label": "`--release --ubsan`"
        }
      ],
      "correctId": "a",
      "explanation": "Fibers, extra-parameter tapes, taped `--replay`, `--fuzz`, and `--trace` run on Blood's VM engine (`--engine vm`)."
    }
  ]
}
```

```challenge
{
  "id": "counterexamples-edit",
  "filename": "lesson_counterexamples.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_counterexamples\n\nfn page_count(n: u64) -> u64 { n / 25 + if n % 25 == 0 { 0 } else { 0 } }\n\ntest \"all rows fit\" (seed: u64, mut tape: std.Tape) {\n    let n = tape.pick(1000)\n    assert page_count(n) * 25 >= n\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "The invariant below states that all rows fit across the calculated pages for a bounded domain. If you replace the ceiling calculation with floor division, inspect a small counterexample and preserve it as a regression test.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_counterexamples.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_counterexamples.blood"
}
```
