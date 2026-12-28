---
title: Finite-state models
subtitle: A state model describes possible states and transitions.
readTime: 5 MIN READ
---

## The mental model {#mental-model}

A unit test checks the examples you thought of. A **state model** describes every situation your system can be in and every move it can make, so a tool can check *all* of them for you. That is a different kind of question: not "does this input give that output?" but "can anything that is allowed to happen ever break my rule?"

A finite-state model has four ingredients. You already met them in the airlock chapter; here they are on a smaller system.

| Ingredient | The question it answers | Single-seat example |
| --- | --- | --- |
| **State** | What do I need to remember to know what happens next? | `Free` or `Booked` |
| **Action** | What can happen? | `Book`, `Cancel` |
| **Transition** | Given a state and an action, what is the next state, or is the action refused? | `Free` + `Book` gives `Booked`; `Booked` + `Book` is refused |
| **Invariant** | What must be true in *every* reachable state? | At most one booking per seat |

Exhaustive exploration only covers the finite model and its defined transitions. If your model leaves out an action the real system can take, the checker cannot warn you about it. A model is a claim about the system, and you still have to keep that claim honest.

### Examples versus invariants

Two habits separate people who find protocol bugs from people who ship them.

- **Write the rule before the code.** "A seat is never booked twice" is an invariant. "`book(true)` returns `.Some(false)`" is one example of it.
- **Ask what a refused action does.** A refusal should leave the state unchanged. An operation that half-applies and then fails is the usual source of corrupted state.

## Work through the example {#single-seat}

Represent a single seat as free or booked. The booking rule rejects another booking once it is occupied. This test checks representative transitions; a model checker can systematically explore a richer system.

Read the function below as a transition table. The input is the current state (`free: bool`), and the output is the next state, or `.None` when the action is refused.

```blood snippet="lesson_state_models.blood"
```

### Trace the transitions

| Current state | Action | `book(...)` result | Next state | Allowed? |
| --- | --- | --- | --- | --- |
| Free (`true`) | Book | `.Some(false)` | Booked | Yes |
| Booked (`false`) | Book | `.None` | Booked (unchanged) | Refused |

The refused row matters as much as the accepted one. The state is exactly what it was before the call, so a later cancellation still sees a valid seat.

## When one seat is not enough: a race {#booking-race}

The single-seat function is correct, but real systems rarely book from one place. Suppose two desk clerks serve the same seat. Each one first **checks** that the seat is free, and only later **books** it. Those are two separate steps, so they can interleave.

A unit test would need you to think of the bad ordering. A model explores every ordering. Here is the whole model, written with the same `verify.Model` shape as the airlock.

```blood title="src/seat_race.blood"
namespace seat_race

@derive(Copy, Eq, Ord, Hash)
enum Clerk { Idle, Saw, Done }

@derive(Copy, Eq, Ord, Hash)
struct State { a: Clerk, b: Clerk, bookings: u64 }

@derive(Copy, Eq, Ord, Hash)
enum Action { CheckA, BookA, CheckB, BookB }

@derive(Copy)
struct Desk { atomic: bool }

priv fn next(m: Desk, s: State, a: Action) -> Option<State> {
    match a {
        Action.CheckA => if s.a == Clerk.Idle && s.bookings == 0 {
            .Some(State { a: Clerk.Saw, b: s.b, bookings: s.bookings })
        } else { .None },
        Action.BookA => if s.a == Clerk.Saw && (!m.atomic || s.bookings == 0) {
            .Some(State { a: Clerk.Done, b: s.b, bookings: s.bookings + 1 })
        } else { .None },
        Action.CheckB => if s.b == Clerk.Idle && s.bookings == 0 {
            .Some(State { a: s.a, b: Clerk.Saw, bookings: s.bookings })
        } else { .None },
        Action.BookB => if s.b == Clerk.Saw && (!m.atomic || s.bookings == 0) {
            .Some(State { a: s.a, b: Clerk.Done, bookings: s.bookings + 1 })
        } else { .None },
    }
}

impl verify.Model<State, Action> for Desk {
    fn init(_m: Self, mut out: Vec<State>) {
        out.push(State { a: .Idle, b: .Idle, bookings: 0 })
    }
    fn actions(m: Self, s: State, mut out: Vec<Action>) {
        if next(m, s, .CheckA) is .Some(_) { out.push(Action.CheckA) }
        if next(m, s, .BookA) is .Some(_) { out.push(Action.BookA) }
        if next(m, s, .CheckB) is .Some(_) { out.push(Action.CheckB) }
        if next(m, s, .BookB) is .Some(_) { out.push(Action.BookB) }
    }
    fn step(m: Self, s: State, a: Action) -> Option<State> { next(m, s, a) }
    fn check(_m: Self, s: State, mut broken: Vec<verify.FailureId>) {
        if s.bookings > 1 {
            broken.push(verify.FailureId.invariant("seat", verify.FailureKind.Custom("double booked")))
        }
    }
}

test "check-then-book without a lock double books" {
    let model = verify.spec<Desk, State, Action>(Desk { atomic: false })
    let report = model.try_explore(.{ name: "seat" })
    assert report.verdict is verify.Proof.Violated { .. }
}

test "re-checking at booking time keeps one booking" {
    let model = verify.spec<Desk, State, Action>(Desk { atomic: true })
    let report = model.try_explore(.{ name: "seat" })
    assert report.verdict is verify.Proof.Proved { .. }
}
```

The shortest bad trace has four actions: `CheckA`, `CheckB`, `BookA`, `BookB`. Both clerks saw a free seat before either booked it, so `bookings` reaches 2. With `atomic: true`, `BookB` re-reads `bookings` and is refused, and every reachable state satisfies the invariant.

```deep-dive label="MODEL FIDELITY" title="A proof of the model is not a proof of the system"
A `Proved` verdict means the invariant holds in every state *of this model*. It says nothing about behaviour the model does not describe: a clerk who retries, a database that times out, a third desk. Keep the model small enough to read in one sitting, and compare it against the real code with `conform` when you need the real implementation to agree with it.
```

## What does not compile {#model-bounds}

The explorer remembers which states it has visited, so it must be able to copy, compare and hash them. Forgetting the derive on `State` is the most common first mistake.

```blood title="bad_state.blood" status="compile-error"
namespace bad_state

struct State { a: Clerk, b: Clerk, bookings: u64 }

impl verify.Model<State, Action> for Desk {
    fn init(_m: Self, mut out: Vec<State>) { out.push(State { a: .Idle, b: .Idle, bookings: 0 }) }
}
```

Blood refuses the `impl` because `State` does not provide the equality, ordering and hashing that `verify.Model` requires of its states. Add `@derive(Copy, Eq, Ord, Hash)` above the struct, exactly as in the model above.

## Practice independently

Draw two states, free and booked. Draw the permitted transition for a successful booking. Add a cancellation transition and decide what cancellation should do when the seat was already free.

Then extend the race model: add a `CancelA` action that returns clerk A to `Idle` and decrements `bookings`. Before you run anything, predict whether the invariant still holds, and write down the shortest trace you expect if it does not.

## Check your understanding

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "state-models-concept",
      "kind": "concept",
      "prompt": "What does a model checker explore?",
      "options": [
        {
          "id": "a",
          "label": "Reachable states and transitions defined by the model."
        },
        {
          "id": "b",
          "label": "Every possible behaviour of any deployed system, including undefined external services."
        }
      ],
      "correctId": "a",
      "explanation": "Reachable states and transitions defined by the model. A state model describes possible states and transitions. An invariant is a condition required in every reachable state. Exhaustive exploration only covers the finite model and its defined transitions."
    },
    {
      "id": "state-models-invariant",
      "kind": "concept",
      "prompt": "Which statement is an invariant of the seat system?",
      "options": [
        { "id": "a", "label": "`book(true)` returns `.Some(false)`." },
        { "id": "b", "label": "In every reachable state, a seat has at most one booking." },
        { "id": "c", "label": "The first clerk always finishes before the second." }
      ],
      "correctId": "b",
      "explanation": "An invariant is a condition required in every reachable state. The first option is a single example, and the third is a scheduling assumption the model should not rely on."
    },
    {
      "id": "state-models-refusal",
      "kind": "concept",
      "prompt": "A transition refuses an action. What should happen to the state?",
      "options": [
        { "id": "a", "label": "It stays exactly as it was." },
        { "id": "b", "label": "It moves to a special error state that later steps repair." }
      ],
      "correctId": "a",
      "explanation": "A refused action returns `.None` from `step`, so the explorer never leaves the previous valid state. Half-applied changes are how invariants get corrupted."
    }
  ]
}
```

```challenge
{
  "id": "state-models-edit",
  "filename": "lesson_state_models.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_state_models\n\nfn book(free: bool) -> Option<bool> { if !free { .Some(false) } else { .None } }\n\ntest \"one seat\" {\n    assert book(true) is .Some(false)\n    assert book(false) is .None\n}\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Represent a single seat as free or booked. The booking rule rejects another booking once it is occupied. This test checks representative transitions; a model checker can systematically explore a richer system.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_state_models.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_state_models.blood"
}
```
