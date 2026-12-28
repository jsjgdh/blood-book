---
title: Packaging and release readiness
subtitle: Turn a working project into a reproducible release with pinned toolchains, explicit manifest capabilities, and verifiable contracts.
readTime: 10 MIN READ
---

## The Mental Model: Releases Are Verifiable Contracts {#release-mental-model}

A release is not just a compiled binary or a Git tag—it is a **reproducible version of a program** that another person (or your future self on a fresh machine) can build, verify, and run with predictable results.

A version number by itself is never evidence that an artifact passed tests or preserved caller expectations. Real release readiness requires four explicit artifacts working together:

1. **Pinned inputs**: a `toolchain` pin in `package.blood` (or `workspace.blood`) and a committed `package.lock`.
2. **Least-privilege capabilities**: an explicit `caps` list declaring exactly which OS resources the package may touch.
3. **Contract tests**: lightweight smoke tests and integration tests that fail if a public API or CLI exit status regresses.
4. **Clean-checkout verification**: running `blood pkg fetch --frozen`, `blood check`, `blood test`, `blood lint`, and `blood build --release` from a clean tree.

## Manifest Readiness: `package.blood` and Capabilities {#release-manifest}

Before tagging a release, audit `package.blood` field by field. Blood checks capabilities across both your own package and downloaded dependencies during `blood check`:

| Manifest field | Release purpose | Blood v0.0.25 rule |
| --- | --- | --- |
| `name` & `version` | Identity and SemVer metadata | Required `name` (<= 128 ASCII chars); SemVer `version` populates Windows PE `VERSIONINFO` |
| `toolchain` | Pins exact compiler version | No leading `v` (e.g. `"0.0.25"`); lives in `workspace.blood` or standalone `package.blood` |
| `entry` | Default executable for `blood run` | Names a `pub fn main()` (e.g. `"bloodgrep.main"`); other `main`s cannot `provide { std.Unsafe }` |
| `caps` | Caps host access for the package | Subset of `.Fs .Net .Process .Env .Stdio .Tty .Clock .Random .Db .Scheduler`, or `[]` for pure libraries (omitted allows all) |
| `grants` | Grants capabilities to transitive deps | One `Grant { via: [...], caps: [...] }` per target; `via` must start at a direct dep |
| `windows` | Native Windows binary metadata | Optional `Windows { icon, product, description, company, copyright }`—no `ffi` or `rc.exe` needed |

Here is what a tightened, release-ready `package.blood` looks like for a file-searching CLI that never touches the network or spawns subprocesses:

```blood title="package.blood"
Package {
    name: "bloodgrep"
    version: "0.1.0"
    toolchain: "0.0.25"
    entry: "bloodgrep.main"
    caps: [.Fs, .Stdio, .Env]
}
```

## Step 1: Lock Down a Smoke-Test Contract {#release-smoke-test}

Every public library or CLI should include at least one fast smoke test that pins a stable public contract. If someone accidentally bumps a major version constant or breaks a public signature, `blood test` catches it before a tag is ever pushed:

```blood snippet="lesson_release_project.blood"
```

Because Blood is pre-alpha, be equally explicit in your README about which targets and dependencies are tested and supported—never let users guess whether Windows, Linux, or macOS was actually exercised.

## Step 2: Capability Violations Fail Before Packaging {#release-cap-check}

Setting `caps` in `package.blood` is not documentation—it is an active build-time security boundary. If your manifest declares `caps: [.Fs, .Stdio, .Env]` and a later change needs `std.sys.Net` in `main`, `blood check` rejects the build before a binary can ever be packaged:

```blood title="bad_release_cap.blood" status="compile-error" manifest="caps: [.Fs, .Stdio, .Env]"
namespace bloodgrep

// package.blood declares: caps: [.Fs, .Stdio, .Env]
pub fn main() -> u8 needs { std.sys.Net } {
    0
}
```

Blood reports `service_wiring`: cannot provide `std.sys.Net`, because the package does not declare the capability `.Net`. The hint names the fix: add the capability to `caps: [...]` in `package.blood`, or provide only the layers you really need.

Remember two subtle rules from `blood guide packages`:

- **Set `caps` in every workspace package you want to limit.** A workspace member that omits `caps` is allowed all capabilities even if its caller declares `caps: []`.
- **`caps` bounds `provide` and binary-entry `main`, not caller-passed `needs`.** A library function with `needs { std.sys.Env }` can still be called by a caller who provides `Env`, even if the library itself declares `caps: []`.

## Step 3: Clean-Checkout Verification and Publishing {#release-clean-checkout}

Always rehearse your release commands from a clean checkout (or CI runner) so cached local edits or missing lockfile entries cannot mask a broken build:

```terminal title="Clean-checkout release verification"
$ blood pkg fetch --frozen
$ blood check
$ blood test
$ blood lint
$ blood build --release
```

```deep-dive label="PUBLISHING LIBRARIES" title="Sharing Blood packages via Git tags (no central registry)"
Blood has no central package registry. To publish a reusable library, create it with `blood new mylib --lib`, verify it cleanly, push to Git, and tag a version (`git tag v0.1.0 && git push --tags`). Consumers add it with `blood pkg add github:owner/mylib@v0.1.0` (plus `--path` for a subfolder). Keep runnable example binaries in their own workspace member—a `main` inside a library package requires its host capabilities to be granted wherever the library is fetched.
```

## Practice Independently {#release-practice}

Write down three concrete changes that would count as an incompatible breaking change to `version_major()` or to a public CLI command (for example, changing a return type, changing an exit code, or renaming a flag). Add a test that encodes a real caller expectation—remembering that bumping a version string alone never proves a previous caller still works.

## Check Your Understanding {#release-project-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Before moving on",
  "subtitle": "Predict the outcome before choosing an answer.",
  "questions": [
    {
      "id": "release-project-concept",
      "kind": "concept",
      "prompt": "What makes a release reproducible?",
      "options": [
        {
          "id": "a",
          "label": "A screenshot of a successful run on one machine."
        },
        {
          "id": "b",
          "label": "Pinned inputs, documented steps and consistent verification."
        }
      ],
      "correctId": "b",
      "explanation": "Reproducible releases combine a pinned `toolchain`, a locked `package.lock`, explicit `caps`, and clean-checkout verification with `blood check`, `blood test`, and `blood build --release`."
    },
    {
      "id": "release-project-caps",
      "kind": "concept",
      "prompt": "In `package.blood`, what is the difference between omitting `caps` and writing `caps: []`?",
      "options": [
        {
          "id": "a",
          "label": "They are identical—both forbid all host capabilities."
        },
        {
          "id": "b",
          "label": "Omitting `caps` allows all capabilities, whereas `caps: []` forbids providing host capabilities."
        },
        {
          "id": "c",
          "label": "`caps: []` enables `.Fs` and `.Stdio` automatically."
        }
      ],
      "correctId": "b",
      "explanation": "Omitting `caps` allows all host access; `caps: []` explicitly locks a package down to zero host capabilities."
    },
    {
      "id": "release-project-publish",
      "kind": "concept",
      "prompt": "Why should example programs live in a separate workspace member instead of inside a published library package?",
      "options": [
        {
          "id": "a",
          "label": "Because Blood forbids having more than one `.blood` file in a library."
        },
        {
          "id": "b",
          "label": "Because a `main` inside a library package forces every downstream consumer to grant its host capabilities (and host layers like `PoolTasks` are refused when fetched)."
        },
        {
          "id": "c",
          "label": "Because Git tags do not include subdirectories."
        }
      ],
      "correctId": "b",
      "explanation": "Keeping examples in a sibling workspace member keeps the published library's capability footprint minimal and clean for downstream consumers."
    }
  ]
}
```

```challenge
{
  "id": "release-project-edit",
  "filename": "lesson_release_project.blood",
  "prompt": "Repair line 3 so the example satisfies its test. Leave the other lines unchanged.",
  "starterCode": "namespace lesson_release_project\n\npub fn version_major() -> u64 { 2 }\n\ntest \"release contract\" { assert version_major() == 1 }\n",
  "note": "This checks the requested edit. Run blood test locally to verify behaviour.",
  "hints": [
    "Write a lightweight smoke test of a stable public function, then run the project's full check and test commands from a clean checkout. Record the pinned toolchain. Blood is pre-alpha; be explicit about unsupported targets and dependencies.",
    "Compare the assertion with the expression that produces its input."
  ],
  "tests": "blood test lesson_release_project.blood",
  "passMessage": "The requested edit is present. Run the test with Blood to verify the program.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Check line 3 against the example. Keep the remaining instructions and test intact."
    }
  ],
  "solutionSnippet": "lesson_release_project.blood"
}
```
