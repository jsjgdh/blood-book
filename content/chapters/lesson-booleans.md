---
title: Booleans and comparisons
subtitle: A boolean has two possible values: true and false.
readTime: 8 MIN READ
---

## The mental model {#booleans-mental-model}

A `bool` has exactly two possible values: `true` and `false`. Every decision a program makes ultimately boils down to a `bool`. A **comparison** asks a question about two values of the same type and returns a `bool` without modifying either value. A **predicate** is a function whose return type is `bool`—it gives a plain-English name to a rule.

### The six comparison operators {#comparison-operators}

Blood provides six comparison operators. Equality (`==`, `!=`) works on any type implementing `std.Eq`, and ordering (`<`, `<=`, `>`, `>=`) works on any type implementing `std.Ord`—including all integers, floats, booleans, and strings.

| Operator | Meaning | Example | Result |
| --- | --- | --- | --- |
| `==` | Equal to | `16 == 16` | `true` |
| `!=` | Not equal to | `15 != 16` | `true` |
| `<` | Strictly less than | `15 < 16` | `true` |
| `<=` | Less than or equal to | `16 <= 16` | `true` |
| `>` | Strictly greater than | `16 > 16` | `false` |
| `>=` | Greater than or equal to | `16 >= 16` | `true` |

Prefixing a boolean with `!` flips its value: `!true` is `false`, and `!false` is `true`.

### Assignment `=` vs equality `==` {#assign-vs-eq}

One equals sign (`=`) assigns a new value to a variable. Two equals signs (`==`) compare two values and return a `bool`. Mixing them up in a return expression or condition is caught immediately by the compiler:

```blood title="assign_in_condition.blood" status="compile-error"
namespace bad_eq

fn is_sixteen(age: u64) -> bool {
    age = 16
}
```

Assignment produces `()`, not `bool`, and a read-only parameter cannot be assigned anyway—so Blood refuses this before the code can ever run.

### No truthy or falsy numbers {#no-truthy}

In Python, JavaScript, or C, `0` is treated as "falsy" and non-zero numbers as "truthy". Blood rejects implicit truthiness completely. A `bool` must be a real `bool`:

```blood title="no_truthy.blood" status="compile-error"
namespace bad_truthy

fn has_guests(count: u64) -> bool {
    count
}
```

Blood refuses this with `type_mismatch`: expected `bool`, found `u64`. Write the explicit comparison `count > 0` or `count != 0` so the rule is unmistakable.

## Work through the example {#booleans-example}

A cinema admits a visitor without a parent only when their age is **at least 16**. Notice the phrase *at least*: 16 itself is admitted, while 15 is not.

```blood snippet="lesson_booleans.blood"
```

Compare the correct rule (`age >= 16`) against the common off-by-one mistake (`age > 16`) right around the boundary:

| `age` | `age >= 16` (at least 16) | `age > 16` (over 16) | Matches "at least 16"? |
| --- | --- | --- | --- |
| `15` | `false` | `false` | Both agree |
| `16` | `true` | `false` | Only `>=` is right |
| `17` | `true` | `true` | Both agree |

Testing `admitted(30)` would pass under *both* formulas and hide the bug. Testing `15` and `16`—the two values straddling the threshold—exposes `>` vs `>=` immediately.

```deep-dive label="TESTING HABIT" title="Always test limit - 1, limit, and limit + 1"
Whenever a rule mentions "at least", "at most", "under", or "over", write tests for the exact boundary value and one step on either side. Almost every comparison bug in production code is an off-by-one error between `<` and `<=` or between `>` and `>=`, and boundary tests catch it in milliseconds.
```

## Practice independently {#booleans-practice}

Write out a truth table for ages `15`, `16`, and `17`. Now imagine the cinema changes its policy from “at least sixteen” to “over sixteen”. Exactly one row in your table must flip from `true` to `false`. Name that row (`age = 16`) and update the test expectation before editing the function.

## Check your understanding {#booleans-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "booleans-concept",
      "kind": "concept",
      "prompt": "What does `admitted(10)` return?",
      "options": [
        {
          "id": "a",
          "label": "`false`"
        },
        {
          "id": "b",
          "label": "`10`"
        },
        {
          "id": "c",
          "label": "`true`"
        }
      ],
      "correctId": "a",
      "explanation": "`admitted` is a predicate returning `bool`. Since `10 >= 16` is false, it returns `false`."
    },
    {
      "id": "booleans-q2",
      "kind": "concept",
      "prompt": "Which single test input distinguishes `age >= 16` from `age > 16`?",
      "options": [
        {
          "id": "a",
          "label": "`15`"
        },
        {
          "id": "b",
          "label": "`16`"
        },
        {
          "id": "c",
          "label": "`17`"
        }
      ],
      "correctId": "b",
      "explanation": "Both formulas return `false` for `15` and `true` for `17`. Only `16` separates inclusive `>=` from strict `>`."
    },
    {
      "id": "booleans-q3",
      "kind": "concept",
      "prompt": "Why does Blood reject `fn nonzero(n: u64) -> bool { n }`?",
      "options": [
        {
          "id": "a",
          "label": "Blood has no implicit truthiness; you must write an explicit comparison such as `n != 0`."
        },
        {
          "id": "b",
          "label": "`u64` cannot be passed to functions returning `bool`."
        },
        {
          "id": "c",
          "label": "You need `return n`."
        }
      ],
      "correctId": "a",
      "explanation": "Blood never treats integers as booleans. Comparing `n != 0` or `n > 0` produces a real `bool`."
    }
  ]
}
```

```challenge
{
  "id": "booleans-edit",
  "filename": "lesson_booleans.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_booleans\n\nfn admitted(age: u64) -> bool { age > 16 }\n\ntest \"admission\" {\n    assert admitted(16)\n    assert !admitted(15)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "A cinema can admit someone without a parent only when the age is at least 16. A boundary test is more revealing than testing an age far above the limit.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_booleans.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_booleans.blood"
}
```
