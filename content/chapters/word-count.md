---
title: Project: Count trail names
subtitle: Turn messy lines into frequency counts with one pass and check the result independently.
readTime: 12 MIN READ
---

## Define what a word is {#define-word}

Every text-processing program begins with a specification, not a loop. Our input is a trail log containing one voted trail name per line, and our contract is:

- Keep multiword trail names like `"West Ridge"` intact as a single key (split on lines, not spaces).
- Trim leading and trailing whitespace from each line (`" Pine "` becomes `"Pine"`).
- Ignore blank or whitespace-only lines completely.
- Treat capitalization as significant (`"Pine"` and `"pine"` are distinct keys).

That contract immediately chooses the right data structure. A `Vec<str>` would keep every vote in order but force an O(n) scan to tally each trail. A `Set<str>` would tell us which trails appeared but throw away the vote counts. A `Map<str, u64>` pairs each distinct trail name with its running total in O(1) average time per line.

```blood snippet="word_count.blood"
```

## Trace an update {#trace-update}

Walk through `count(" Pine \n\nOak\nPine")` line by line to see how trimming, skipping, lookup, and insertion fit together:

| Incoming line | `name` (`line.trim()`) | `votes.lookup(name)` | `prior` (`?? 0`) | `votes` after step | `votes.len()` |
| --- | --- | --- | --- | --- | --- |
| `" Pine "` | `"Pine"` | `.None` | `0` | `{ "Pine": 1 }` | `1` |
| `""` | `""` | skipped (`continue`) | — | `{ "Pine": 1 }` | `1` |
| `"Oak"` | `"Oak"` | `.None` | `0` | `{ "Pine": 1, "Oak": 1 }` | `2` |
| `"Pine"` | `"Pine"` | `.Some(1)` | `1` | `{ "Pine": 2, "Oak": 1 }` | `2` |

Look closely at the two lines that perform the update:

```blood title="src/update_rule.blood"
let prior = votes.lookup(name) ?? 0
votes.insert(move name, prior + 1)
```

The order of those two lines matters for ownership. `votes.lookup(name)` only **borrows** `name`, leaving `name` alive and owned by the loop iteration. Next, `votes.insert(move name, prior + 1)` **moves** ownership of `name` into the map. Because `prior` defaults to `0` on `.None`, an unseen trail cleanly starts at `0 + 1 = 1` without a separate `if votes.contains(name)` branch.

### Why lookup must happen before move {#compile-error-move}

If you moved `name` into the map first and tried to use `name` again afterward, Blood's ownership checker rejects the program at compile time:

```blood title="bad.blood" status="compile-error"
namespace bad_trails

pub fn record_once(mut votes: Map<str, u64>, move name: str) -> u64 {
    votes.insert(move name, 1)
    // Error: `name` was already moved into `votes.insert`
    votes.lookup(name) ?? 0
}
```

Finish every borrowed read of a non-`Copy` local before moving it into a collection.

## Check the result from another angle {#check-result}

In `" Pine \n\nOak\nPine"`, three nonblank lines contributed one vote each. Checking the **conservation invariant**—that the sum of all counts in `result` equals `3`—catches lost or double-counted votes. Notice that we can compute the sum with `result.values_view()` so we never clone any keys or entries:

```blood title="src/trail_invariants.blood"
namespace trail_invariants

pub fn total_votes(counts: Map<str, u64>) -> u64 {
    let sum: u64 = 0
    for n in counts.values_view() {
        sum = sum + n
    }
    sum
}

test "edge cases and conservation invariant" {
    let mixed = trails.count("Pine\npine\n")
    assert mixed.len() == 2
    assert (mixed.lookup("Pine") ?? 0) == 1
    assert (mixed.lookup("pine") ?? 0) == 1
    assert total_votes(mixed) == 2

    let blank = trails.count("   \n\t\n  ")
    assert blank.len() == 0
    assert total_votes(blank) == 0
}
```

A sum check alone is not enough—a buggy counter that assigned all 3 votes to `"Pine"` would still sum to 3—so pair the conservation invariant with per-key assertions.

For an extra challenge in your own workspace, write `fn first_to_two(log: str) -> Option<str>` that returns `.Some(name)` the moment any trail reaches 2 votes, without scanning the rest of the log.

## Know the cost {#know-the-cost}

Measure both time and memory:

- **Time**: `O(bytes)` to scan and trim lines, plus `O(lines)` average time for map updates.
- **Memory**: `log.lines()` allocates a `Vec<str>` of lines, and `votes` stores one entry per **distinct** trail name (`O(distinct_keys)`). A 100,000-line log with 10 trails needs only 10 map entries; a log with 100,000 unique trails needs 100,000 entries. Short trail names (up to 23 UTF-8 bytes) live inline inside `str` with zero extra heap allocation per key.
- **Zero-allocation line scanning**: if you later adapt this tool for multi-gigabyte files, replace `log.lines()` with `std.bytes.next_line(src, mut at)` over `[u8]` so you never materialize an intermediate `Vec<str>` of every line in memory at once.

```deep-dive label="PRODUCTION HARDENING" title="Accepting trail logs from untrusted users"
`count` uses `Map<str, u64>`, which is fast and deterministic for trusted local files. If this function ever accepts logs uploaded over HTTP or from untrusted users:

1. Switch `Map<str, u64>` to `std.SecureMap<str, u64>` (created with `std.SecureMap.new()?`, declaring `needs { std.sys.Random } fails { std.sys.IoError }`) so crafted trail names cannot trigger HashDoS collisions.
2. Bound the raw input size at the I/O boundary using `Stdio.read_all_bytes(cap)` so an unbounded upload cannot exhaust memory before `count` even runs.
```

## Checkpoint {#checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Choose an answer to see the reasoning.",
  "questions": [
    {
      "id": "word-count-0",
      "kind": "concept",
      "prompt": "What does `result.len()` count?",
      "options": [
        {
          "id": "a",
          "label": "Total votes"
        },
        {
          "id": "b",
          "label": "Distinct trail names"
        },
        {
          "id": "c",
          "label": "Input bytes"
        }
      ],
      "correctId": "b",
      "explanation": "A repeated key updates the same entry."
    },
    {
      "id": "word-count-1",
      "kind": "concept",
      "prompt": "What if the first prior count defaults to 1?",
      "options": [
        {
          "id": "a",
          "label": "Only the last trail changes."
        },
        {
          "id": "b",
          "label": "Nothing changes."
        },
        {
          "id": "c",
          "label": "Each distinct trail gets one extra vote."
        }
      ],
      "correctId": "c",
      "explanation": "The first insertion would store 1 + 1."
    },
    {
      "id": "word-count-2",
      "kind": "concept",
      "prompt": "Why does `count` call `votes.lookup(name)` before `votes.insert(move name, prior + 1)`?",
      "options": [
        {
          "id": "a",
          "label": "`lookup` borrows `name` without consuming it, whereas `insert(move name, ...)` transfers ownership of `name` into the map."
        },
        {
          "id": "b",
          "label": "`insert` cannot overwrite an existing key unless `lookup` was called first."
        },
        {
          "id": "c",
          "label": "`lookup` trims whitespace from `name` in place."
        }
      ],
      "correctId": "a",
      "explanation": "`lookup` only borrows `name`, so `name` remains valid to move into `votes.insert(move name, prior + 1)`. Moving `name` first would make any later read of `name` a compile-time use-after-move error."
    }
  ]
}
```

```challenge
{
  "id": "edit-word-count",
  "filename": "word_count.blood",
  "prompt": "Fix the initial count for an unseen name.",
  "starterCode": "let prior = votes.lookup(name) ?? 1",
  "solutionCode": "let prior = votes.lookup(name) ?? 0",
  "note": "Default the lookup to zero before adding the new vote.",
  "passMessage": "The edit matches this exercise. Try the next input in your own project.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Default the lookup to zero before adding the new vote."
    }
  ]
}
```
