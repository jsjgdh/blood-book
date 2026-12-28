---
title: Project: reservation verification
subtitle: A reservation system is an example where invariants matter more than a particular implementation.
readTime: 5 MIN READ
---

## The mental model {#contract}

A reservation system is an example where invariants matter more than a particular implementation. You could write it with a loop, a map, or a database; the rules stay the same. This project asks you to write those rules down first, then prove them.

Define available capacity, which transitions are permitted and what a rejected operation does to the state.

| Rule | Plain statement | Where it is checked |
| --- | --- | --- |
| **Capacity** | `booked` never exceeds `capacity` | Invariant in the model |
| **Admission** | A request is accepted only if it fits in the remaining space | `permits` |
| **Rejection** | A refused request changes nothing | `step` returns `.None` |
| **Corruption guard** | A state with `booked > capacity` is rejected before any subtraction | First branch of `permits` |

## Work through the example {#permits}

Start with a capacity check that avoids unsigned addition overflow. Extend it to reserve and cancel transitions. Explore a small finite model with `pkg/verify` and assert that booked never exceeds capacity.

### Why subtraction, not addition

The obvious test is `booked + requested <= capacity`. With `u64` that addition can overflow, and Blood traps on overflow instead of wrapping. Rearranging to `requested <= capacity - booked` removes the addition, but now the subtraction is the dangerous step: it traps if `booked > capacity`. That is why the function rejects a corrupted starting state *first*.

```blood snippet="lesson_project_reservation.blood"
```

### Boundary table

With `capacity = 5`, work through these before running any test. Each row is a boundary where an off-by-one hides.

| `booked` | `requested` | Expected | Reason |
| --- | --- | --- | --- |
| 4 | 1 | accepted | Exactly fills the last seat |
| 4 | 2 | refused | One seat over |
| 5 | 0 | accepted | Asking for nothing always fits |
| 5 | 1 | refused | Already full |
| 6 | 0 | refused | Corrupted state, rejected before subtraction |

The starter code in the exercise uses `<` where the snippet uses `<=`. Check it against the first row of this table: a request that exactly fills the remaining space is refused, which silently loses the last seat.

## From a check to a model {#reserve-cancel}

A single check proves one decision. A reservation *system* is a sequence of decisions, so model the sequence. The state is just the count; the actions are reserve and cancel.

```blood title="src/reservations.blood"
namespace reservations

@derive(Copy, Eq, Ord, Hash)
struct State { booked: u64 }

@derive(Copy, Eq, Ord, Hash)
enum Action { Reserve, Cancel }

@derive(Copy)
struct Plan { capacity: u64, guard: bool }

priv fn next(m: Plan, s: State, a: Action) -> Option<State> {
    match a {
        Action.Reserve => {
            if m.guard && s.booked >= m.capacity { return .None }
            if s.booked >= m.capacity + 2 { return .None }
            .Some(State { booked: s.booked + 1 })
        },
        Action.Cancel => if s.booked == 0 { .None } else { .Some(State { booked: s.booked - 1 }) },
    }
}

impl verify.Model<State, Action> for Plan {
    fn init(_m: Self, mut out: Vec<State>) { out.push(State { booked: 0 }) }
    fn actions(m: Self, s: State, mut out: Vec<Action>) {
        if next(m, s, .Reserve) is .Some(_) { out.push(Action.Reserve) }
        if next(m, s, .Cancel) is .Some(_) { out.push(Action.Cancel) }
    }
    fn step(m: Self, s: State, a: Action) -> Option<State> { next(m, s, a) }
    fn check(m: Self, s: State, mut broken: Vec<verify.FailureId>) {
        if s.booked > m.capacity {
            broken.push(verify.FailureId.invariant("capacity", verify.FailureKind.Custom("overbooked")))
        }
    }
}

test "an unguarded reserve overbooks" {
    let model = verify.spec<Plan, State, Action>(Plan { capacity: 2, guard: false })
    let report = model.try_explore(.{ name: "capacity" })
    assert report.verdict is verify.Proof.Violated { .. }
}

test "the guard keeps booked within capacity" {
    let model = verify.spec<Plan, State, Action>(Plan { capacity: 2, guard: true })
    let report = model.try_explore(.{ name: "capacity" })
    assert report.verdict is verify.Proof.Proved { .. }
}
```

The second branch in `Reserve` is a deliberate bound. Without it the unguarded model has infinitely many states, and the explorer could only report `Bounded`. A finite model is what makes `Proved` possible.

### Reading the counterexample

With `capacity: 2` and no guard, the shortest violating trace is three `Reserve` actions: `0 -> 1 -> 2 -> 3`. The checker prints that trace, which tells you the missing check without you having to guess an input.

| Trace step | Action | `booked` | Invariant `booked <= 2` |
| --- | --- | --- | --- |
| 0 | start | 0 | holds |
| 1 | `Reserve` | 1 | holds |
| 2 | `Reserve` | 2 | holds |
| 3 | `Reserve` | 3 | **broken** |

## What does not compile {#compile-error}

A reservation count and a yes/no answer are different types. Mixing them is the kind of slip a quick refactor produces.

```blood title="bad_permits.blood" status="compile-error"
namespace bad_permits

fn count_if_fits(booked: u64, requested: u64, capacity: u64) -> u64 {
    permits(booked, requested, capacity)
}
```

Blood rejects the body because `permits` returns `bool`, not `u64`. Return `if permits(...) { requested } else { 0 }` if you want a count.

```deep-dive label="DESIGN NOTE" title="Pick the invariant before the data structure"
If you later store reservations in a map keyed by customer, the model above still applies: the invariant is about the *total*, not about how the total is represented. Keep the model as the specification and let tests confirm that the real code agrees.
```

## Practice independently

Test capacity five with booked counts four, five and six. Include a zero request. A corrupted initial state must be rejected before subtraction. Show that two accepted requests in succession cannot exceed capacity.

Then extend `Plan` with a `max_per_request: u64` and decide whether the model needs a new action or just a tighter guard. Predict the shortest counterexample before you remove the guard.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "project-reservation-concept",
      "kind": "concept",
      "prompt": "What should a rejected operation do?",
      "options": [
        {
          "id": "a",
          "label": "Increase the count and repair it later without tracking the operation."
        },
        {
          "id": "b",
          "label": "Keep the previous valid state unchanged."
        }
      ],
      "correctId": "b",
      "explanation": "Keep the previous valid state unchanged. A reservation system is an example where invariants matter more than a particular implementation. Define available capacity, which transitions are permitted and what a rejected operation does to the state."
    },
    {
      "id": "project-reservation-subtract",
      "kind": "concept",
      "prompt": "Why does `permits` compare `requested` with `capacity - booked` instead of testing `booked + requested <= capacity`?",
      "options": [
        { "id": "a", "label": "Subtraction is faster than addition." },
        { "id": "b", "label": "It avoids an unsigned addition that could overflow, provided corrupted state is rejected first." },
        { "id": "c", "label": "Blood does not allow `+` with `u64`." }
      ],
      "correctId": "b",
      "explanation": "Arithmetic traps on overflow by default. Moving to subtraction is only safe after `booked > capacity` has been ruled out."
    },
    {
      "id": "project-reservation-bound",
      "kind": "concept",
      "prompt": "Why does the unguarded model cap `booked` at `capacity + 2`?",
      "options": [
        { "id": "a", "label": "To keep the state space finite so the explorer can reach a definite verdict." },
        { "id": "b", "label": "Because the real system can never exceed `capacity + 2`." }
      ],
      "correctId": "a",
      "explanation": "An unbounded counter has infinitely many states. Bounding it lets exploration finish, so the checker can find the violation or prove the guarded version safe."
    }
  ]
}
```

```challenge
{
  "id": "project-reservation-edit",
  "filename": "lesson_project_reservation.blood",
  "prompt": "Repair line 4 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_project_reservation\n\nfn permits(booked: u64, requested: u64, capacity: u64) -> bool {\n    if booked > capacity { false } else { requested < capacity - booked }\n}\n\ntest \"no overbooking\" {\n    assert permits(3, 2, 5)\n    assert !permits(3, 3, 5)\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Start with a capacity check that avoids unsigned addition overflow. Extend it to reserve and cancel transitions. Explore a small finite model with `pkg/verify` and assert that booked never exceeds capacity.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_project_reservation.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 4 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_project_reservation.blood"
}
```
