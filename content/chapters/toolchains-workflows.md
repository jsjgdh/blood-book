---
title: Toolchains, Upgrades & `blood rewrite`
subtitle: Pin compiler versions, update lockfiles reproducibly, and automate syntax migrations with `blood rewrite` and `blood lint --fix`.
readTime: 12 MIN READ
---

## Pre-Alpha Discipline: The Five-Step Upgrade Order {#upgrade-order}

Blood is pre-alpha and makes no backward-compatibility guarantees before 1.0. That pace of improvement is manageable only if every project pins its compiler version in `package.blood` (or `workspace.blood`) and follows a predictable five-step upgrade order:

| Step | Goal | Commands |
| --- | --- | --- |
| **1. Compiler & pin** | Check for a release, install it, and pin `toolchain: "0.0.25"` | `blood update --check`, `blood update`, `blood toolchain use 0.0.25` |
| **2. Notes & API diff** | Read breaking changes and signature diffs before touching code | Inspect `UPGRADE.md` and `api-diff.txt` in `share/migrations/` |
| **3. Packages & lockfile** | Re-lock `.Blood` packages to the new release tag and verify cache | `blood pkg update`, `blood pkg fetch --frozen` |
| **4. Automated rewrites** | Preview and apply AST-aware syntax/API migrations on a clean Git tree | `blood rewrite --to 0.0.25`, `blood rewrite --pass ... --apply` |
| **5. Autofixes & verify** | Apply safe mechanical lints, then run full checks and tests | `blood lint --fix --dry-run`, `blood lint --fix`, `blood test && blood check && blood lint` |

```terminal title="Standard Blood upgrade workflow"
$ blood update --check
$ blood update
$ blood toolchain use 0.0.25
$ blood pkg update
$ blood pkg fetch --frozen
```

Know the exit codes of `blood update --check` so you can wire it into CI or local scripts: `0` means current (or outside a rollout cohort), `1` means an update is available, and `2` means an error (including `--offline` or `BLOOD_OFFLINE=1`).

On Linux and macOS, `blood update` installs into `~/.blood/toolchains/` and never edits your project's `toolchain:` field automatically. On Windows, `blood update` prints the `install.ps1` steps because automatic toolchain downloads and `blood toolchain default` are not yet supported on Windows. In any environment, you can temporarily override the manifest pin with `BLOOD_TOOLCHAIN=0.0.25` or bypass it completely with `BLOOD_TOOLCHAIN=local`.

## Inspecting Release Notes, API Diffs, and Bundled Skills {#upgrade-notes}

Every Blood release archive bundles migration guides, machine-generated API diffs, and bundled reference docs directly inside the toolchain directory:

| Platform | Default toolchain root | Migrations directory | Bundled skill & signatures |
| --- | --- | --- | --- |
| **Linux / macOS** | `~/.blood/toolchains/v<X.Y.Z>/` | `share/migrations/{UPGRADE.md,api-diff.txt,to-*.blood}` | `share/skill/` |
| **Windows** | `%LOCALAPPDATA%\Programs\Blood\` | `share/blood/migrations/{UPGRADE.md,api-diff.txt,to-*.blood}` | `share/blood/skill/` |

Read `UPGRADE.md` and `api-diff.txt` **before** running rewrites so you understand any manual bridge steps or removed symbols.

## Updating Dependencies and Lockfiles Safely {#upgrade-packages}

First-party packages declared with `source: .Blood` lock automatically to your compiler's `refs/tags/v<X.Y.Z>` tag (you never write `@ref`, `--tag`, `--branch`, or `--rev` for `.Blood` packages). Whenever you bump `toolchain:` to a new version:

1. Run `blood pkg update` to rewrite `package.lock` for the new release tag. If your manifest is still on an older pin while testing a newer compiler, prefix the command with `BLOOD_TOOLCHAIN=0.0.25`.
2. Run `blood pkg fetch --frozen` in CI or release scripts to verify that every locked package already exists in `BLOOD_PKG_CACHE` read-only and offline, without silently touching the network.

## Automated Migrations with `blood rewrite` {#upgrade-rewrite}

Instead of hand-editing hundreds of files when a syntax rule evolves, Blood ships an AST-aware rewriter with idempotent built-in passes. By default, `blood rewrite` previews changes without modifying disk; pass `--apply` on a clean Git working tree to commit edits.

| Pass name | What it rewrites |
| --- | --- |
| `namespace-semicolon` | Strips legacy trailing `;` on `namespace` declarations |
| `explicit-visibility` | Adds `pub` to bare top-level items (not `test` or `impl`) and non-`priv` struct fields |
| `bare-match-variant` | Drops empty `{}` / `{ .. }` on leading-dot variants in `match`, `is`, and `let ... else` |
| `leading-dot` | Shortens `Enum.Variant` to `.Variant` where type-checking stays clean (committed as a batch) |
| `callable-type` | Converts older pipe closure types to `A -> R` and drops extra single-param parens |
| `attribute-syntax` | Converts `=`-keyed attribute arguments to `:` and drops empty `@attr()` parens |

Note that `flip-visibility` is intentionally disabled and omitted from `--list` (reserved for a future non-idempotent private-by-default cutover).

### Previewing vs. Applying Rewrites {#upgrade-rewrite-modes}

```terminal title="List, preview, and apply rewrite passes"
$ blood rewrite --list
$ blood rewrite --to 0.0.25 --from 0.0.24
$ blood rewrite --pass leading-dot
$ blood rewrite --pass leading-dot --apply
```

Two safety rules protect your repository during automated migrations:

- **Clean Git tree required**: `--apply` refuses to run if you have uncommitted or untracked files (unless you explicitly pass `--allow-dirty`; one untracked `RULES.blood` file is allowed).
- **Atomic batching for typed passes**: planned runs (including `leading-dot` and `--to`) type-check and commit as one batch, and `--to` bumps `toolchain:` automatically unless you scope it with `--in DIR`. (Live filesystem rewrites currently run on Linux and macOS; Windows exits with status `2`.)

### Writing Custom `Migration` Rules {#upgrade-migration-rules}

When upgrading internal libraries across a workspace, you can also pass a `RULES.blood` file (`blood rewrite RULES.blood --apply`) describing typed renames, pattern replacements, deprecation notes, and built-in passes:

```blood title="RULES.blood"
Migration {
    rules: [
        .Rename { from: "cache.Old", to: "cache.New", origin: .Blood }
        .Replace { pattern: r#"cache.old($x)"#, to: r#"cache.new($x)"# }
        .Note { symbol: "cache.gone", message: "use cache.New", origin: .Blood }
        .Pass { name: "namespace-semicolon" }
    ]
}
```

Blood executes migration rules in a deterministic order: `.Rename` and `.Note` first, then typed `.Replace` against exact live `pub` paths before bumping, then `leading-dot`, and finally syntax `.Pass` rules.

## Mechanical Cleanups with `blood lint --fix` {#upgrade-lint-fix}

After syntax rewrites succeed, run `blood lint --fix --dry-run` to preview safe mechanical cleanups, then `blood lint --fix` to apply them. Before touching disk, `blood lint --fix` re-checks the modified files in memory and aborts if the overlay check fails. Note that `--frozen` rejects `--fix` unless `--dry-run` is also passed.

`blood lint --fix` automatically fixes four high-confidence, semantics-preserving lints:

- `redundant_self_copy`
- `needless_clone` (read-borrow advice is gated out)
- `dead_provide_arena`
- `needless_get_cloned`

It deliberately skips `unmarked_copy` because adding `@derive(Copy)` changes ownership semantics and public API commitments—that decision always requires human review.

## Encoding Upgrade Safety in Your Own Tooling {#upgrade-guard-code}

The exact same guardrails belong in your own release scripts and internal migration tools: refuse destructive upgrades when the working tree has uncommitted edits.

```blood snippet="toolchains_workflows.blood"
```

Because `MigrationStatus` is a closed enum, Blood also protects your upgrade tooling when a new workflow state is added later. Forgetting to handle `.Blocked` in a `match` expression fails immediately at compile time:

```blood title="bad_migration_match.blood" status="compile-error"
namespace bad_migration_match

@derive(Copy, Eq)
pub enum MigrationStatus {
    Current
    UpgradeReady
    Blocked
}

pub fn describe(status: MigrationStatus) -> str {
    // Error: non-exhaustive `match` — `.Blocked` is not covered!
    match status {
        .Current => "up to date"
        .UpgradeReady => "ready to upgrade"
    }
}
```

```deep-dive label="OFFLINE REFERENCE CARDS" title="Use `blood guide` anywhere, even without internet"
Every Blood installation bundles short reference cards that work outside any project directory. Run `blood guide` for a one-screen cheatsheet, `blood guide std` for everyday signatures, `blood guide packages` for manifest and lockfile rules, or `blood guide traps` when a compiler refusal surprises you. You can try `blood guide` right now in this book's interactive Terminal tab.
```

## Checkpoint {#upgrade-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Verify the upgrade workflow",
  "subtitle": "Check your understanding of Blood's toolchain and migration tools.",
  "questions": [
    {
      "id": "toolchain-0",
      "kind": "concept",
      "prompt": "Why does `blood rewrite --apply` require a clean Git working tree by default?",
      "options": [
        { "id": "a", "label": "So you can easily inspect or revert the automated diff without losing uncommitted work." },
        { "id": "b", "label": "Because Blood cannot compile files unless they are pushed to GitHub." },
        { "id": "c", "label": "Because `blood rewrite` deletes the `.git` folder." }
      ],
      "correctId": "a",
      "explanation": "Requiring a clean tree (unless `--allow-dirty` is passed) guarantees your own edits never get tangled with automated rewrites."
    },
    {
      "id": "toolchain-1",
      "kind": "concept",
      "prompt": "Why does `blood lint --fix` NOT automatically add `@derive(Copy)` for `unmarked_copy`?",
      "options": [
        { "id": "a", "label": "Because `@derive(Copy)` is deprecated." },
        { "id": "b", "label": "Because adding `Copy` changes ownership semantics and public API contracts." },
        { "id": "c", "label": "Because `blood lint` cannot edit structs." }
      ],
      "correctId": "b",
      "explanation": "Making a type `Copy` is an ownership and API commitment that a human must approve, whereas removing a needless clone is semantics-preserving."
    },
    {
      "id": "toolchain-2",
      "kind": "concept",
      "prompt": "After bumping `toolchain: \"0.0.25\"` in your manifest, what should you run to update `package.lock` for `source: .Blood` dependencies and verify them offline in CI?",
      "options": [
        { "id": "a", "label": "`blood pkg update` followed by `blood pkg fetch --frozen`" },
        { "id": "b", "label": "`blood rewrite --list` followed by `blood run`" },
        { "id": "c", "label": "Manually edit `source: .Blood` to `source: .Blood@v0.0.25`" }
      ],
      "correctId": "a",
      "explanation": "`.Blood` dependencies automatically follow your compiler's `vX.Y.Z` tag (explicit `@ref` is refused). Run `blood pkg update` to rewrite `package.lock` and `blood pkg fetch --frozen` to verify the cache offline."
    }
  ]
}
```

```challenge
{
  "id": "edit-toolchains-workflows",
  "filename": "toolchains_workflows.blood",
  "prompt": "Fix `classify_version` so a dirty Git tree returns `.Blocked` instead of `.UpgradeReady` when an upgrade is available.",
  "starterCode": "namespace toolchains_workflows\n\n@derive(Copy, Eq)\npub enum MigrationStatus {\n    Current\n    UpgradeReady\n    Blocked\n}\n\npub fn classify_version(current_minor: u64, latest_minor: u64, dirty_tree: bool) -> MigrationStatus {\n    if current_minor >= latest_minor {\n        .Current\n    } else if dirty_tree {\n        .UpgradeReady\n    } else {\n        .UpgradeReady\n    }\n}\n\ntest \"dirty git tree blocks automatic rewrite\" {\n    assert classify_version(25, 25, true) == .Current\n    assert classify_version(24, 25, true) == .Blocked\n    assert classify_version(24, 25, false) == .UpgradeReady\n}",
  "solutionSnippet": "toolchains_workflows.blood",
  "note": "Return `.Blocked` inside the `else if dirty_tree` branch.",
  "hints": [
    "Check the `else if dirty_tree` branch in `classify_version`.",
    "Change `.UpgradeReady` to `.Blocked` so uncommitted changes block automatic rewrites."
  ],
  "tests": "blood test toolchains_workflows.blood",
  "passMessage": "Dirty working trees are now safely blocked before running automated rewrites.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Return `.Blocked` in the `else if dirty_tree` branch and keep the rest unchanged."
    }
  ]
}
```
