---
title: Packages, Namespaces & Workspaces
subtitle: Scaling from a single `.blood` file to a multi-file codebase with explicit visibility, capability-checked manifests, workspaces, and first-party packages.
readTime: 15 MIN READ
---

## From One File to a Real Codebase {#scaling-up}

In the previous part, you learned how generics and traits let you write reusable data structures and algorithms without duplicating code. The moment those reusable abstractions start growing, however, cramming every struct, trait, test, and CLI entry point into a single `main.blood` file stops working. You need clean boundaries between modules, sealed invariants that callers cannot bypass, and a trustworthy way to bring in libraries without handing them the keys to your machine.

Blood organizes code along three clear layers: **namespaces** (one per `.blood` file, controlling lexical paths and visibility), **packages** (each rooted by a `package.blood` manifest that declares dependencies and host capabilities), and **workspaces** (a `workspace.blood` file that coordinates multiple packages in one repository).

## Files, Namespaces & Visibility {#files-namespaces-visibility}

Every `.blood` file begins with a single `namespace` declaration, such as `namespace app.billing` or `namespace app.main`. Unlike languages that require a block of `import` statements at the top of every file, Blood resolves items directly by their namespace path—`app.billing.Invoice`, `csv.parse`, or `std.path.join`—while `@prelude` types (`Vec`, `Option`, `Map`, `Set`, `Ordering`, `NotFound`) resolve bare everywhere.

Inside a namespace, every top-level declaration and every struct field carries an explicit visibility keyword: `pub` for exported surfaces and `priv` for hidden internals. Blood deliberately refuses bare, unmarked items in new code so you make an intentional choice about your public API every time you add a function, type, or field.

Sealing struct fields with `priv` is how you turn a data record into a trustworthy abstraction. When a struct holds `priv` fields, only functions inside its declaring namespace can construct it directly, read its private fields, or mutate them. Callers in other namespaces must go through your `pub` constructors and methods, which enforce your invariants once and for all.

```blood title="src/billing.blood"
namespace app.billing

@derive(std.Eq)
pub struct Invoice {
    pub id: str,
    priv cents: u64,
}

pub struct Config {
    pub tax_bps: u64 = 825,
}

pub fn create(move id: str, cents: u64) -> Invoice {
    Invoice { id, cents }
}

pub fn total_cents(inv: Invoice, cfg: Config) -> u64 {
    inv.cents + (inv.cents * cfg.tax_bps) / 10000
}

priv fn format_cents(cents: u64) -> str {
    let whole = cents / 100
    let frac = cents % 100
    if frac < 10 { "$whole.0$frac" } else { "$whole.$frac" }
}

pub fn summary(inv: Invoice, cfg: Config) -> str {
    let total = total_cents(inv, cfg)
    "invoice ${inv.id}: ${format_cents(total)}"
}
```

If another namespace tries to construct `app.billing.Invoice` directly or read `inv.cents`, the compiler refuses the build immediately with `privacy_violation` or `sealed_field_read`:

```widget:code
{
  "type": "code",
  "filename": "src/main.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace app.main\n\npub fn audit() -> u64 {\n    let inv = app.billing.Invoice { id: \"INV-1\", cents: 5000 }\n    inv.cents\n}",
  "diagnostic": {
    "afterLine": 4,
    "code": "privacy_violation",
    "title": "code outside `app.billing` constructs or accesses `priv` member `Invoice.cents`",
    "lines": [
      "line 4: `app.billing.Invoice` has private field `cents`; call `app.billing.create(...)` instead",
      "line 5: `sealed_field_read` — read `cents` through a `pub` helper in `app.billing`"
    ]
  }
}
```

Notice how `priv` splits your codebase into two clean halves: you can freely refactor `format_cents` or change how `Invoice` stores money internally, and the compiler proves no external namespace can depend on those hidden details.

### Naming Conventions and the Blood Lexicon {#naming-conventions}

Because callers write namespace-qualified paths like `csv.parse` and `app.billing.create`, repeating the namespace or type name inside a function name only adds noise. Blood follows a compact, consistent naming lexicon across `std` and first-party packages:

| Convention | Idiomatic Blood | Avoid | Why |
|---|---|---|---|
| No namespace stutter | `csv.parse`, `csv.parse_row`, `sql.Error` | `csv.parse_csv_row`, `sql.SqlErr` | Call sites already carry the namespace prefix. |
| `Owner.Companion` | `Record.Kind`, `Client.Request`, `Error.Kind` | `RecordKind`, `ClientRequest` | Groups helper types under their owning type cleanly. |
| Full domain nouns | `Options` (per-call), `Config` (long-lived), `Context` (request data) | `Opts`, `Cfg`, `Ctx`, `FsService` | Clear, unabbreviated nouns; ambient capabilities belong in `needs`, not `Context`. |
| Ownership & conversion verbs | `as_*` (borrow/view), `to_*` (borrow to owned), `into_*` (consume), `from_*` (construct/validate) | `try_from_*`, `io_read`, `read_async` | The verb states ownership cost; `fails` and `needs` already announce errors and effects. |
| File & test layout | `snake_case.blood`, sibling `billing_tests.blood` | `BillingTests.blood` | Keeps production files and test batches cleanly separated during builds. |

You can ask the linter to enforce these naming conventions automatically across your own application code by placing a `blood-lint.json` file at your project root containing `{"lexicon": true}` and running `blood lint`.

## Manifests, Capabilities & Workspaces {#manifests-workspaces}

Every package has a `package.blood` manifest at its root. The minimal valid manifest is a single line—`Package { name: "app" }`—because only `name` is required. As a project grows, `package.blood` declares the default `entry` point for `blood run`, production `deps`, test-only `test_deps`, host capability limits (`caps`), and transitive capability `grants`.

```widget:code
{
  "type": "code",
  "filename": "package.blood",
  "statusLabel": "Manifest + Capability Audit",
  "statusTone": "ok",
  "code": "Package {\n    name: \"app\"\n    entry: \"app.main\"\n    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio, .Env]\n    deps: [\n        Dep { name: \"csv\", source: .Blood }\n        Dep { name: \"http\", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }\n    ]\n    test_deps: [\n        Dep { name: \"verify\", source: .Blood }\n    ]\n    grants: [\n        Grant { via: [\"http\", \"schedule\"], caps: [.Clock] }\n        Grant { via: [\"http\", \"tls\"], caps: [.Fs] }\n        Grant { via: [\"http\", \"tls.io\"], caps: [.Fs, .Net] }\n    ]\n}",
  "timelineTitle": "Project Layout & Dependency Resolution",
  "timeline": [
    {
      "label": "package.blood + package.lock",
      "edge": "root manifest",
      "status": "ok",
      "caption": "Declares entry, caps, deps, and pinned hashes"
    },
    {
      "label": "src/*.blood",
      "edge": "1 namespace / file",
      "status": "ok",
      "caption": "app.main, app.billing — checked against deps"
    },
    {
      "label": "src/*_tests.blood",
      "edge": "test batch only",
      "status": "active",
      "caption": "Can use test_deps (verify); skipped by blood build"
    },
    {
      "label": "Direct & Transitive Deps",
      "edge": "Dep.caps + Grant.via",
      "status": "ok",
      "caption": "Zero ambient OS or FFI access without manifest approval"
    }
  ]
}
```

### Adding Dependencies with `blood pkg` {#blood-pkg}

Rather than hand-editing manifests and lockfiles, manage dependencies through the `blood pkg` subcommand. Blood has no central mutable registry: first-party packages use `.Blood` (automatically pinned to your compiler's `vX.Y.Z` release tag), third-party libraries come from tagged Git repositories, and sibling packages in a workspace resolve by local path. Every resolved dependency is pinned by content hash in `package.lock`.

```terminal title="terminal" status="Managing Dependencies" tone="info"
$ blood pkg add csv
  added Dep { name: "csv", source: .Blood }

$ blood pkg add verify --test
  added test_dep Dep { name: "verify", source: .Blood }

$ blood pkg add github:owner/mylib@v1.0.0
$ blood pkg add ../shared-models

$ blood pkg why tls.io
  app -> http -> tls.io (granted: .Fs, .Net)

$ blood pkg lock
```

If your code references a package that is not listed in `deps` (or `test_deps` for test files), `blood check` refuses it with `undeclared_dep`. External dependencies are also forbidden from leaving stray `dbg(...)` calls in published code (`dbg_in_external`).

### Why `caps` and `Grant` Exist {#capability-grants}

In traditional ecosystems, installing a formatting helper or HTTP client silently grants every transitive dependency full access to your filesystem, network, environment variables, and C FFI. A compromised leaf package can exfiltrate secrets without changing a single line in your application.

Blood closes that gap at compile time. Host access is partitioned into explicit capability flags—`.Fs`, `.Net`, `.Process`, `.Env`, `.Stdio`, `.Tty`, `.Clock`, `.Random`, `.Db`, and `.Scheduler` (or `[]` for pure computation). A direct dependency can use at most the `caps` you list on its `Dep` entry, narrowed by its own manifest's `caps`. If a transitive dependency needs host access or C FFI, `blood check` refuses the build unless your root manifest explicitly approves it with a `Grant` whose `via` chain starts at your direct dependency (plus `allow_ffi` or `allow_callbacks` for C code).

```deep-dive label="SECURITY DEEP DIVE" title="Auditing Transitive Authority Before You Compile"
When you run `blood pkg add http`, Blood inspects the dependency graph and prints the exact `Grant` entries needed for `http`'s transitive dependencies (such as `schedule` needing `.Clock` and `tls.io` needing `.Fs` and `.Net`). Because fetched packages' own `grants` are ignored and their `test_deps` are never fetched, a library cannot silently approve capabilities on your behalf. Every capability crossing into your binary is visible in one place: your root `package.blood` or `workspace.blood`.
```

### Coordinating Multi-Package Repos with `workspace.blood` {#workspaces}

When a repository holds multiple binaries and shared libraries—for example, a web API, a CLI tool, and a shared domain crate—group them with a `workspace.blood` file at the repository root.

```blood title="workspace.blood" status="Workspace Manifest" tone="ok"
Workspace {
    members: ["app", "pkg/*"]
    toolchain: "0.0.25"
    grants: [
        Grant { via: ["http", "schedule"], caps: [.Clock] }
        Grant { via: ["http", "tls"], caps: [.Fs] }
        Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

In `members`, `pkg/*` matches one directory level and `pkg/**` matches nested directories. Workspace-wide `grants` and a pinned `toolchain` version live in `workspace.blood` so every member builds against the same compiler and capability policy. Running `blood check` or `blood test` from the workspace root covers every member automatically, and `blood build app.main -o ./demo` compiles the target binary cleanly while skipping `*_tests.blood` files.

```widget:compare-tabs
{
  "type": "compare-tabs",
  "title": "Packages & Visibility Across Languages",
  "tabs": [
    {
      "id": "rust",
      "label": "vs. Rust (Cargo)",
      "summary": "Both use explicit `pub` visibility and workspaces, but Blood removes `mod`/`use` boilerplate (1 namespace per file) and enforces per-dependency `caps` and `Grant` chains in the manifest.",
      "otherLangLabel": "Cargo.toml + Rust",
      "otherCode": "[dependencies]\nreqwest = \"0.12\"\n# Any transitive crate can call std::fs,\n# std::net, or unsafe FFI with no manifest grant.\n\n// src/lib.rs\npub mod billing;\nuse crate::billing::Invoice;",
      "bloodCode": "// package.blood\nPackage {\n    name: \"app\"\n    deps: [Dep { name: \"csv\", source: .Blood }]\n    grants: []\n}\n\n// src/main.blood (no import boilerplate)\nlet inv = app.billing.create(\"INV-1\", 5000)"
    },
    {
      "id": "go",
      "label": "vs. Go (go.mod)",
      "summary": "Go encodes visibility via capitalization (`Exported` vs `unexported`) and groups files by directory package. Blood uses explicit `pub`/`priv` keywords, one namespace per file, and static capability sandboxing.",
      "otherLangLabel": "Go",
      "otherCode": "package billing\n\ntype Invoice struct {\n    ID    string // exported by uppercase\n    cents uint64 // unexported by lowercase\n}",
      "bloodCode": "namespace app.billing\n\npub struct Invoice {\n    pub id: str,\n    priv cents: u64,\n}"
    },
    {
      "id": "ts",
      "label": "vs. TypeScript (npm)",
      "summary": "npm packages have unrestricted access to Node APIs and install scripts. Blood pins Git/official tags in `package.lock`, runs no post-install scripts, and blocks ungranted host or FFI capabilities at compile time.",
      "otherLangLabel": "package.json",
      "otherCode": "{\n  \"name\": \"app\",\n  \"dependencies\": {\n    \"csv-parse\": \"^5.5.0\"\n  }\n}\n// Transitive deps can access fs, net, and env freely.",
      "bloodCode": "Package {\n    name: \"app\"\n    deps: [\n        Dep { name: \"csv\", source: .Blood }\n    ]\n    test_deps: [Dep { name: \"verify\", source: .Blood }]\n}"
    }
  ]
}
```

## The "Already Exists" Ecosystem Map {#ecosystem-map}

Before writing your own parser, retry loop, or test double, check what already ships in `std` and Blood's official first-party packages. Hand-rolling small helpers is almost never necessary—one `blood pkg add <name>` gives you a battle-tested, capability-audited implementation that follows the Blood lexicon.

| Need | Where It Lives | How to Use / Add |
|---|---|---|
| CLI parsing, compression (`gzip`/`deflate`/`zstd`), redacted secrets, single-flight, task pools | Built into `std` | `std.cli`, `std.compress`, `std.Redacted`, `std.sync.SingleFlight`, `std.tasks` |
| Deterministic test doubles for disk & time | Built into `std` | `std.sys.MemFs`, `std.sys.Clock.Fixed`, `std.sys.Clock.Test`, `std.tasks.SimClock` |
| HTTP client/server, router, OpenAPI, SSE, WebSockets | Official `http` | `blood pkg add http` (prints required `Grant`s) |
| SQL databases (SQLite & Postgres) | Official `sql`, `bsqlite`, `pg` | `blood pkg add sql` (`sql.sqlite`, `sql.pg`) |
| App configuration (dotenv + TOML) | Official `config`, `toml` | `blood pkg add config` / `blood pkg add toml` |
| Caching (LRU, TTL, single-flight) & rate limiting | Official `cache`, `ratelimit`, `pool` | `blood pkg add cache` |
| Retries, exponential backoff, jitter, cron | Official `schedule` | `blood pkg add schedule` |
| Structured logging sinks, metrics, OpenTelemetry | Official `log`, `metrics`, `otel` | `blood pkg add log` (`std.Log` sinks) |
| Tabular & structured formats | Official `csv`, `yaml`, `xml`, `md`, `pdf`, `svg` | `blood pkg add csv` (also `regex`, `semver`, `html`, `proto`) |
| Native desktop & terminal UI | Official `ui`, `tui`, `terminal` | `blood pkg add ui` or `blood pkg add tui` |
| Property testing & verification helpers | Official `verify` | `blood pkg add verify --test` |

Once a package is added to `package.blood` (or for anything in `std`), you can inspect its exact signatures and documentation offline directly from the terminal:

```terminal title="terminal" status="Inspecting Packages Offline" tone="info"
$ blood map --sig 'csv.*'
  csv.parse(str) -> Vec<Vec<str>> fails { csv.Error }
  csv.parse_with(str, csv.Options) -> Vec<Vec<str>> fails { csv.Error }

$ blood show --docs std.path.join
```

## Next Up: Typed Effects & Errors {#next-effects}

In this chapter, you saw how `package.blood` and `workspace.blood` draw hard capability boundaries around entire packages using `caps` and `Grant`, while `pub` and `priv` draw clean encapsulation boundaries between namespaces. In the effects chapter, we zoom inside those namespaces to the function level: you will learn how Blood models recoverable failures with `fails { ... }` and how `needs { ... }` and `provide { ... }` let you swap real OS services for deterministic in-memory test doubles without mocks or global state.

## Check Your Understanding {#checkpoint-4-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Packages, Namespaces & Workspaces Checkpoint",
  "subtitle": "Test your understanding of Blood visibility, manifests, capability grants, and naming.",
  "questions": [
    {
      "id": "packages-namespaces-q4-2-1",
      "kind": "compile",
      "prompt": "File `src/billing.blood` declares `pub struct Invoice { pub id: str, priv cents: u64 }`. What happens when `src/main.blood` (in `namespace app.main`) evaluates `inv.cents`?",
      "code": "namespace app.main\n\npub fn peek(inv: app.billing.Invoice) -> u64 {\n    inv.cents\n}",
      "options": [
        { "id": "a", "label": "It compiles because both files belong to the same `app` package." },
        { "id": "b", "label": "Compiler refusal (`sealed_field_read`): `cents` is `priv` and must be read through a `pub` helper in `app.billing`." },
        { "id": "c", "label": "It compiles read-only, and only fails if `app.main` tries to mutate `inv.cents`." }
      ],
      "correctId": "b",
      "explanation": "A `priv` struct field is sealed to its declaring namespace. Code outside `app.billing` cannot construct it directly (`privacy_violation`), read it (`sealed_field_read`), or write it (`sealed_field_write`)."
    },
    {
      "id": "packages-namespaces-q4-2-2",
      "kind": "concept",
      "prompt": "You add `http` as a direct dependency in `package.blood`, and `http` transitively depends on `tls.io`, which needs `.Fs` and `.Net`. What must happen for `blood check` to succeed?",
      "options": [
        { "id": "a", "label": "Nothing extra — `http`'s own manifest automatically grants `.Fs` and `.Net` to `tls.io`." },
        { "id": "b", "label": "Your root manifest (`package.blood` or `workspace.blood`) must include a `Grant { via: [\"http\", \"tls.io\"], caps: [.Fs, .Net] }`." },
        { "id": "c", "label": "You must copy `tls.io` into your `src/` folder." }
      ],
      "correctId": "b",
      "explanation": "Fetched packages' own `grants` are ignored so dependencies cannot silently escalate authority. Transitive host access requires an explicit `Grant` rooted at your direct dependency in your own manifest."
    },
    {
      "id": "packages-namespaces-q4-2-3",
      "kind": "trace",
      "prompt": "You want to add the `verify` property-testing package so your `*_tests.blood` files can use it without shipping it in your production `deps`. Which command is right?",
      "options": [
        { "id": "a", "label": "`blood pkg add verify --test`" },
        { "id": "b", "label": "`blood pkg add verify` and list it in both `deps` and `test_deps`" },
        { "id": "c", "label": "`blood toolchain install verify`" }
      ],
      "correctId": "a",
      "explanation": "`blood pkg add verify --test` adds `verify` to `test_deps` so test batches can use it while production builds skip it. Listing the same package in both `deps` and `test_deps` is rejected by the manifest loader."
    }
  ]
}
```

```challenge
{
  "id": "ch-4-2-pkg",
  "filename": "src/billing.blood",
  "prompt": "Export `format_invoice` so `app.main` can call it, while keeping `Invoice.cents` sealed as `priv`.",
  "starterCode": "namespace app.billing\n\npub struct Invoice {\n    pub id: str,\n    priv cents: u64,\n}\n\npriv fn format_invoice(inv: Invoice) -> str {\n    \"${inv.id}: ${inv.cents}c\"\n}",
  "solutionCode": "namespace app.billing\n\npub struct Invoice {\n    pub id: str,\n    priv cents: u64,\n}\n\npub fn format_invoice(inv: Invoice) -> str {\n    \"${inv.id}: ${inv.cents}c\"\n}",
  "note": "Keep struct invariants sealed with `priv` fields and expose only the `pub fn` operations external namespaces need.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "pub\\s+fn\\s+format_invoice\\s*\\(",
      "message": "Change `priv fn format_invoice` to `pub fn format_invoice` so other namespaces can call it."
    },
    {
      "kind": "must_match",
      "pattern": "priv\\s+cents:\\s*u64",
      "message": "Keep `cents: u64` marked `priv` so `Invoice` invariants remain sealed."
    },
    {
      "kind": "must_not_match",
      "pattern": "priv\\s+fn\\s+format_invoice",
      "message": "`format_invoice` is still `priv` — export it with `pub fn`."
    }
  ]
}
```
