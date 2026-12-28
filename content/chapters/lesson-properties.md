---
title: Properties and generated inputs
subtitle: Design algebraic laws strong enough that no trivial or buggy implementation can slip past them.
readTime: 9 MIN READ
---

## What Makes a Property Strong? {#the-mental-model}

A **property** states a relationship between inputs and outputs that must hold across an entire domain, not just for one hand-picked number. Generated tests explore far more cases than you would ever type by hand, but they come with two strict limits:

1. **A property only checks what you wrote.** If your assertion is too weak, a laughably wrong function can pass 10,000 trials.
2. **A property only searches the domain you draw from.** If your tape only draws numbers in `0..1000`, it will never discover a bug that starts at `10000`.

The craft of property-based testing is writing laws that are **easy to state without re-implementing the algorithm**, yet **tight enough to reject broken implementations**.

## Sandwiched Bounds: Halving an Integer {#work-through-the-example}

Suppose we want to specify integer halving rounded down (`half(n) = n / 2`) without repeating `n / 2` in the test. What uniquely characterizes floor-halving for any non-negative integer `n`?

1. **Upper bound**: doubling the result must never exceed `n` (`half(n) * 2 <= n`).
2. **Tightness (remainder bound)**: the leftover `n - half(n) * 2` must be at most `1` (`n - half(n) * 2 <= 1`).

```blood snippet="lesson_properties.blood"
```

Notice the order of the two assertions! Because the first assertion guarantees `half(n) * 2 <= n`, the subtraction `n - half(n) * 2` in the second assertion can never underflow `u64`.

### Testing Your Property Against Mutants {#mutant-trace-table}

What happens if we drop the second assertion (`n - half(n) * 2 <= 1`)? Imagine three buggy implementations of `half(n)`:

| Implementation | `n = 0` | `n = 1` | `n = 2` | `n = 3` | First Assert Only (`half(n) * 2 <= n`) | Both Assertions Together |
| --- | --- | --- | --- | --- | --- | --- |
| `0` (always zero) | `0` | `0` | `0` | `0` | Passes every `n` (fooled!) | **Fails** at `n = 2` (`2 - 0 = 2 > 1`) |
| `n / 3` (wrong divisor) | `0` | `0` | `0` | `1` | Passes every `n` (fooled!) | **Fails** at `n = 2` (`2 - 0 = 2 > 1`) |
| `(n + 1) / 2` (rounds up) | `0` | `1` | `1` | `2` | **Fails** at `n = 1` (`2 <= 1` false) | **Fails** at `n = 1` |
| `n / 2` (correct) | `0` | `0` | `1` | `1` | Passes | **Passes** |

Look closely at the first two rows: **both `0` and `n / 3` satisfy `half(n) * 2 <= n` for every single unsigned integer!** Without the second assertion, even a million generated trials would report green. With both assertions, `n = 2` refutes both broken implementations immediately.

## Five Classic Property Patterns {#property-patterns}

When you sit down to write a property test for a real module, you rarely have to invent a law from scratch. Most strong properties fall into five reusable patterns:

1. **Bounds / sandwich invariants**: trap the output between a lower and upper bound (`half(n) * 2 <= n` and `n - half(n) * 2 <= 1`).
2. **Round-trip (invertibility)**: encoding then decoding returns the original value (`zigzag_decode(zigzag_encode(bits)) == bits`).
3. **Idempotence**: applying an operation twice gives the same result as applying it once (`normalize(normalize(path)) == normalize(path)`).
4. **Conservation & monotonicity**: totals do not vanish across a shuffle or split, and larger inputs never produce smaller outputs (`a <= b` implies `pages(a) <= pages(b)`).
5. **Differential oracle (`verify.compare`)**: compare a fast, tricky implementation against a slow, obviously correct reference function over the same `std.Tape` inputs.

```blood
test "fast sort matches reference" {
    verify.compare(seed: 17, trials: 200) { mut t =>
        let xs = t.vec(32) { mut t2 => t2.pick(100) }
        (fast_sort(xs.clone()), simple_insertion_sort(xs))
    }
}
```

## Practice Independently {#practice-independently}

On paper, delete the second assertion (`assert n - half(n) * 2 <= 1`) from `lesson_properties.blood` and substitute `fn half(_n: u64) -> u64 { 0 }`. Trace `n = 0, 1, 2, 3`:

- At `n = 0` and `n = 1`, `half(n) == 0` is actually the right answer, so even the missing second assertion holds!
- At `n = 2`, `2 - 0 * 2 == 2`, which exceeds `1`. That makes `n = 2` the **smallest counterexample** that refutes both `fn half(_n: u64) -> u64 { 0 }` and `fn half(n: u64) -> u64 { n / 3 }`.

```deep-dive label="VERIFICATION HONESTY" title="Sampling Is Not a Proof"
In `pkg/verify`, a passing `verify.property` returns verdict `.Sampled`—not `.Proved`. That naming is intentional:

- **`.Sampled`** means every generated trial in your chosen domain satisfied the property. It builds high confidence quickly, especially when combined with `--seeds` sweeps and `--fuzz`.
- **`.Proved`** is reserved for exhaustive verification (such as `verify.Model` visiting every reachable state in a finite state space).

Whenever you want to verify that your property suite is actually sharp, pair it with **mutation testing**: intentionally break the implementation (or use `verify.breaks(mutant, proof, .{}).assert_caught()`) and confirm your property fails.
```

## Check your understanding {#check-your-understanding}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "properties-concept",
      "kind": "concept",
      "prompt": "Does a successful property test prove all possible inputs correct?",
      "options": [
        {
          "id": "a",
          "label": "No, it tests generated cases in a chosen domain and yields a `.Sampled` verdict."
        },
        {
          "id": "b",
          "label": "Yes, random sampling is an exhaustive mathematical proof."
        },
        {
          "id": "c",
          "label": "Yes, as long as `trials` is at least 100."
        }
      ],
      "correctId": "a",
      "explanation": "Property tests sample generated inputs from the domain you specify. They find bugs far faster than manual examples, but only exhaustive exploration or static type proofs cover every value."
    },
    {
      "id": "properties-mutant",
      "kind": "trace",
      "prompt": "If `fn half(n: u64) -> u64 { n / 3 }` is tested against `lesson_properties.blood`, what is the smallest `n` that fails?",
      "options": [
        {
          "id": "a",
          "label": "`n = 0`"
        },
        {
          "id": "b",
          "label": "`n = 1`"
        },
        {
          "id": "c",
          "label": "`n = 2`"
        }
      ],
      "correctId": "c",
      "explanation": "For `n = 0` and `n = 1`, `n / 3 == 0 == n / 2`, so both assertions pass. At `n = 2`, `half(2) == 0`, so `2 - 0 * 2 == 2`, violating `<= 1`."
    },
    {
      "id": "properties-patterns",
      "kind": "concept",
      "prompt": "Which property pattern is best when you have a fast optimized algorithm and a slow, obviously correct reference implementation?",
      "options": [
        {
          "id": "a",
          "label": "Differential testing (`verify.compare`) comparing both outputs on the same generated inputs."
        },
        {
          "id": "b",
          "label": "Only checking that neither function traps."
        },
        {
          "id": "c",
          "label": "Testing both functions on a single constant input."
        }
      ],
      "correctId": "a",
      "explanation": "Differential testing (`verify.compare`) runs both implementations on identical tape-generated inputs and automatically shrinks any input where their outputs disagree."
    }
  ]
}
```

```challenge
{
  "id": "properties-edit",
  "filename": "lesson_properties.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_properties\n\nfn half(n: u64) -> u64 { n / 3 }\n\ntest \"half property\" (seed: u64, mut tape: std.Tape) {\n    let n = tape.pick(1000)\n    assert half(n) * 2 <= n\n    assert n - half(n) * 2 <= 1\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "For small unsigned numbers, half rounded down is at most the original. The tape picks a value below 1000. Pair properties with specific examples to avoid a trivial implementation that always returns zero.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_properties.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_properties.blood"
}
```
