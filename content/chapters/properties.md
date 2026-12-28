---
title: Property tests and replay
subtitle: Turn a rounding bug into a minimal, repeatable counterexample—and learn what a weak property can miss.
readTime: 11 MIN READ
---

## A Bug Hiding Between Examples {#a-bug-hiding-between-examples}

Hand-picked unit tests are great at pinning down boundaries you already thought of, but they share a blind spot: they only check the exact numbers you typed. Suppose a shuttle carries **8 passengers** per trip. The buggy formula `people / 8` gives the right answer for `0`, `8`, and `16`—and silently leaves passengers stranded at `1`, `9`, and `17`.

Instead of guessing more individual numbers, state the **universal laws** that every correct answer `n = trips(people)` must obey:

1. **Coverage**: the total seats across `n` trips must hold everyone (`n * 8 >= people`).
2. **Minimality**: if at least one trip is scheduled (`n > 0`), one fewer trip would *not* be enough (`(n - 1) * 8 < people`).

In Blood, you can write a property test directly as a `test` taking `(seed: u64, mut t: std.Tape)`. On each trial, the test runner supplies a deterministic stream of choices through `t: std.Tape`, and `t.pick(1000)` draws an unsigned integer in `0..1000`:

```blood snippet="properties.blood"
```

By default, a seeded or taped `test` runs seeds `0..8` on the VM engine (`--engine vm`), which unlocks automatic shrinking and `--replay` tokens. (You can also run taped tests with `--engine native` or `--release` for speed, though shrinking, `--fuzz`, `--trace`, and taped `--replay` require `--engine vm`.)

## Shrink, Reproduce, Repair {#shrink-reproduce-repair}

To see property testing in action, temporarily replace the body of `trips` with the buggy floor division `people / 8` and run a 32-seed sweep on the VM:

```terminal title="From the practice library"
$ blood test --engine vm -k "enough seats" --seeds 32
FAIL shuttle::enough seats with no wasted trip (seed 0)
  shrunk counterexample: people = 1, n = 0
  assertion failed: `n * 8 >= people` (0 >= 1)
  replay: blood test --engine vm --replay bt1_...
```

Look at what just happened in a fraction of a second:

1. **Discovery**: The runner drew a random passenger count (say `people = 643`) where `trips(643) = 80` and `80 * 8 = 640 < 643`.
2. **Shrinking**: Instead of dumping `643` in your lap, the VM automatically searched for smaller tape choices that still fail the assertion, collapsing `643` all the way down to `people = 1`.
3. **Replay token**: Blood printed a self-contained `--replay bt1_...` command so you can reproduce the exact failing tape on demand before touching the code.

Copy and run the printed `--replay bt1_...` command to confirm the failure reproduces deterministically. Then promote the shrunken input into a **plain unit regression test** (`test "one passenger" { assert trips(1) == 1 }`)—we already included it in `properties.blood`! Recording a plain regression test matters because a replay token encodes *tape choices*; if you later add another `t.pick(...)` call, the same token will feed different values.

Now restore the quotient-and-remainder implementation (`let full = people / 8; if people % 8 == 0 { full } else { full + 1 }`), re-run the replay command, and finish with a wider seed sweep or timed fuzz run:

```terminal title="Verifying the fix with sweeps and fuzzing"
$ blood test --engine vm -k "enough seats" --seeds 0:256
$ blood test --engine vm -k "enough seats" --fuzz 500
$ blood test --engine vm -k "enough seats" --fuzz 5s
```

## Break Your Own Test {#break-your-own-test}

A passing property test is only as strong as the law it checks. Suppose a malicious (or buggy) implementation simply returns `1000` trips for every input:

```blood
pub fn trips_wasteful(_people: u64) -> u64 { 1000 }
```

Look at what happens if you only assert **coverage** (`n * 8 >= people`) versus asserting **both coverage and minimality**:

| Implementation | `people = 0` | `people = 1` | `people = 8` | `n * 8 >= people` (Coverage Only) | `(n - 1) * 8 < people` (Minimality) |
| --- | --- | --- | --- | --- | --- |
| `people / 8` (under-books) | `0` | `0` | `1` | **Fails** at `people = 1` (`0 < 1`) | Passes |
| `1000` (over-books) | `1000` | `1000` | `1000` | Passes every input (missed!) | **Fails** at `people = 0` (`7992 < 0` is false) |
| `full + (if rem == 0 { 0 } else { 1 })` | `0` | `1` | `1` | **Passes** | **Passes** |

The single-property test is completely fooled by `1000`! Pairing coverage with minimality seals the gap: together they uniquely determine the exact answer for every non-negative integer.

### Why Guard `n - 1` and Bound `t.pick(1000)`? {#guard-and-bounds}

Two subtle details in `properties.blood` deserve close attention:

1. **The `if n > 0` guard**: `n` is a `u64`. When `people == 0`, `n == 0`. Computing `n - 1` on unsigned zero would **trap on underflow** for a reason unrelated to the shuttle logic. Guarding with `if n > 0` restricts the minimality check to cases where a previous trip actually exists.
2. **The `t.pick(1000)` domain bound**: Multiplying `n * 8` inside the test is safe when `people < 1000` (since `n <= 125` and `125 * 8 == 1000`). If you drew an unbounded `u64` near `u64` max, `n * 8` inside the *test assertion itself* could overflow even though `trips(people)` never overflows! Always check whether your test oracle has a smaller safe domain than the function under test.

## Using `verify.property` from `pkg/verify` {#using-pkg-verify}

For richer generators—structured vectors, arbitrary integer spans, and explicit regression seeds—add Blood's `verify` package (`blood pkg add verify --test`) and write `verify.property`:

```blood
test "shuttle via verify.property" {
    verify.property(seed: 494, trials: 200) { mut t =>
        let people = t.uint_span(0, 1000)
        let n = trips(people)
        let covers = n * 8 >= people
        let minimal = if n > 0 { (n - 1) * 8 < people } else { true }
        covers && minimal
    }
}
```

`verify.property` gives you `t.draw<T>()`, `t.pick(n)`, `t.uint_span(lo, hi)`, and `t.vec(max, elem)`, along with automatic shrinking and `replay:` / `regress:` options.

```deep-dive label="CLI REFERENCE" title="Essential `blood test` Flags for Property Testing"
- `--seeds START:COUNT` (or `--seeds COUNT` for `0:COUNT`) and `--seed S`: run deterministic seed sweeps. Cannot be combined with `--fuzz` or `--replay`.
- `--fuzz N` or `--fuzz Ns`: run the VM fuzzer for `N` candidates or `N` seconds (`--engine vm` required).
- `--replay bt1_...`: replay a recorded failure token. CLI `--replay` requires an exact test root taking `(seed: u64)` (and `--engine vm` for taped tests).
- `--trace TEST --seed S` (or `--trace TOKEN`): run one VM case and print the verdict, call frames, and the last 256 execution events.
```

## Transfer the Idea {#transfer-the-idea}

Think back to the word-count project from Chapter 5. Suppose you generate a list of repeated trail names with `t.pick(...)` and assert that the sum of all counts in the map equals the number of input lines. Now try to break your own test: invent a buggy counter that adds every vote to the key `"wrong"`. Your total-votes property still passes! What second property catches it? Checking that every distinct input name appears in the map with a count matching a simple linear scan over the input list.

## Checkpoint {#checkpoint-properties}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "properties-0",
      "kind": "concept",
      "prompt": "Which input exposes plain division (`people / 8`)?",
      "options": [
        {
          "id": "a",
          "label": "8"
        },
        {
          "id": "b",
          "label": "1"
        },
        {
          "id": "c",
          "label": "0"
        }
      ],
      "correctId": "b",
      "explanation": "One passenger needs a trip despite a zero quotient (`1 / 8 == 0`, leaving 1 passenger with 0 seats)."
    },
    {
      "id": "properties-1",
      "kind": "concept",
      "prompt": "Why guard `n - 1` with `if n > 0`?",
      "options": [
        {
          "id": "a",
          "label": "The generator cannot draw zero."
        },
        {
          "id": "b",
          "label": "To disable shrinking."
        },
        {
          "id": "c",
          "label": "Unsigned zero cannot be decremented without trapping on underflow."
        }
      ],
      "correctId": "c",
      "explanation": "Subtracting `1` from unsigned `0` traps on underflow for a reason unrelated to the shuttle property."
    },
    {
      "id": "properties-2",
      "kind": "concept",
      "prompt": "Why should you record a shrunken counterexample as a plain unit test in addition to using `--replay bt1_...`?",
      "options": [
        {
          "id": "a",
          "label": "Because changing how a test draws from `std.Tape` can change what a replay token produces, whereas a plain unit test locks in the exact input permanently."
        },
        {
          "id": "b",
          "label": "Because `--replay` only works once per machine."
        },
        {
          "id": "c",
          "label": "Because Blood cannot run plain unit tests and taped tests in the same file."
        }
      ],
      "correctId": "a",
      "explanation": "Replay tokens record raw tape choices. Adding or reordering `t.pick` calls shifts how those bytes are consumed, while a plain regression test like `assert trips(1) == 1` stays valid forever."
    }
  ]
}
```

```challenge
{
  "id": "edit-properties",
  "filename": "properties.blood",
  "prompt": "Express coverage, including a bus filled exactly.",
  "starterCode": "assert n * 8 > people",
  "solutionCode": "assert n * 8 >= people",
  "note": "Use greater than or equal to.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Use greater than or equal to."
    }
  ]
}
```
