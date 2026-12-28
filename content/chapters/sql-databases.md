---
title: Databases & Typed SQL (`pkg/sql`)
subtitle: Query SQLite and PostgreSQL with compile-time row mapping, parameterized bindings, and zero-setup in-memory tests.
readTime: 15 MIN READ
---

## Batteries-Included SQL Without an ORM {#sql-overview}

Blood ships its own `pkg/sql` interface alongside `bsqlite` (a SQLite engine written directly in Blood) and a PostgreSQL client (`pkg/sql/pg`). Rather than hiding SQL behind a heavy object-relational mapper, Blood lets you write real parameterized SQL and map result rows straight into typed structs using `@derive(sql.Row)` or `@derive(sql.Table)`.

Add the interface and your chosen backend adapter to your project's `package.blood`:

```terminal title="terminal"
$ blood pkg add sql
$ blood pkg add sql.sqlite
$ blood pkg lock
```

For PostgreSQL, add `sql.pg` instead of `sql.sqlite`. Because database drivers request host capabilities such as `.Clock`, `.Fs`, or `.Net`, `blood pkg add` prints the exact `Dep` and `Grant` entries to paste into `package.blood` (or `workspace.blood` in a multi-package repo) before you run `blood pkg lock`.

### One `sql.Db` Service, Any Backend {#sql-layers}

Because `sql.Db` is a Blood **service**, your data-access functions never depend on SQLite or PostgreSQL directly. They declare `needs { sql.Db } fails { sql.Error }`, and the caller chooses the concrete layer in `provide { ... }`:

| Layer | Purpose |
|---|---|
| `sql.sqlite.Memory` | Fresh, isolated in-memory SQLite database (ideal for unit tests) |
| `sql.sqlite.MemoryWith(opts)` | In-memory SQLite with custom options such as startup `migrations` |
| `sql.sqlite.Open(path, opts)` | File-backed SQLite database with WAL reader pooling and writer serialization |
| `sql.pg.Open(config)` / `sql.pg.Pooled(pool)` | PostgreSQL connection pool |
| `sql.Recorder(dialect)` | Test double that captures every executed SQL statement and binding |

## Separating Query Logic from Storage {#sql-example}

In the example below, `high_value_orders` asks only for `sql.Db`. Production code provides a file-backed SQLite or PostgreSQL layer; the unit test provides `sql.sqlite.Memory` so every test starts with a clean database in microseconds.

```blood snippet="sql_orders.blood"
```

Notice three safety properties working together in `high_value_orders`:
1. **Parameterized values**: `sql.int(min_total)` and `sql.text("Beacon")` bind parameters safely—never concatenate untrusted strings into SQL.
2. **Explicit effects & errors**: The signature `-> Vec<Order> needs { sql.Db } fails { sql.Error }` puts the return type first, then `needs`, then `fails`.
3. **Zero external fixtures**: `provide { std.sys.Clock.Live, sql.sqlite.Memory }` runs the full `bsqlite` engine inside `blood test` without touching the disk.

### Interpolated `sql"..."` Queries and Execution Methods {#sql-interpolation}

Alongside explicit `?` placeholders, Blood supports the `sql"..."` tagged query string. Every `$name` or `${expr}` inside `sql"..."` is sent to the database as a bound parameter—never pasted into the SQL text—and automatically adapts parameter syntax between SQLite (`?`) and PostgreSQL (`$1`, `$2`).

```blood title="sql_tagged.blood"
namespace inventory

@derive(sql.Row, Eq, Show)
pub struct Item {
    pub id: i64
    pub name: str
}

pub fn create_and_fetch(name: str) -> Item needs { sql.Db } fails { sql.Error } {
    let created = sql"INSERT INTO items(name) VALUES($name) RETURNING id, name".returning_one<Item>()?
    sql"SELECT id, name FROM items WHERE id = ${created.id}".query_one<Item>()?
}
```

Choose the execution method that matches the cardinality your query guarantees:

| Method | Return Type | Row Count Contract |
|---|---|---|
| `exec()` | `i64` | Number of rows modified by `INSERT`, `UPDATE`, or `DELETE` |
| `query_as<T>()` | `Vec<T>` | Zero or more rows decoded via `@derive(sql.Row)` |
| `query_one<T>()` | `T` | Exactly one row; fails `sql.Error.NotFound` on 0, `Decode` on >1 |
| `query_opt<T>()` | `Option<T>` | `.None` on 0 rows, `.Some(row)` on 1, `Decode` on >1 |
| `scalar<T>()` | `T` | Single column of a single row (`count(*)`, `max(id)`) |
| `scalar_opt<T>()` | `Option<T>` | `.None` on 0 rows or SQL `NULL` |
| `returning_one<T>()` | `T` | Single row from `INSERT`/`UPDATE`/`DELETE ... RETURNING` |

### Dynamic Filters and Guarded Updates {#sql-filters}

When building search queries with optional filters, `sql.where_all` and `sql.opt` drop `.None` clauses automatically while keeping every non-empty value parameterized:

```blood title="sql_filters.blood"
namespace inventory

pub fn find_items(name: Option<str>, min_id: Option<i64>) -> Vec<Item> needs { sql.Db } fails { sql.Error } {
    let filter = sql.where_all([
        sql.opt(name, |n| sql.eq(sql.ident("name"), n)),
        sql.opt(min_id, |n| sql.ge(sql.ident("id"), n)),
    ])
    sql"SELECT id, name FROM items $filter ORDER BY id".query_as<Item>()?
}
```

For mutations, `sql.Update` refuses to run without a `WHERE` clause unless you explicitly call `allow_unbounded()`, preventing accidental full-table overwrites. And for CRUD tables, `@derive(sql.Table)` builds on `sql.Row` to generate `create_table_sql`, `insert`, `find`, `update`, and `delete`.

## Schema Migrations With Checksums {#sql-migrations}

Production schemas evolve over time, and tests need the exact same schema as production. `pkg/sql` includes forward-only embedded migrations via `sql.Migration` and `sql.migrate`:

```blood title="sql_migrations.blood"
namespace billing

pub fn setup_schema() -> i64 needs { sql.Db } fails { sql.Error } {
    let migrations: Vec<sql.Migration> = [
        sql.Migration {
            version: 1,
            name: "create_accounts",
            up: "CREATE TABLE accounts(id INTEGER PRIMARY KEY, owner TEXT NOT NULL, balance INTEGER NOT NULL)",
        },
        sql.Migration {
            version: 2,
            name: "create_ledger_index",
            up: "CREATE INDEX idx_accounts_owner ON accounts(owner)",
        },
    ]
    sql.migrate(migrations)?
}
```

`sql.migrate` runs each pending migration inside its own transaction and records its version alongside a **SHA-256 checksum** in the `schema_migrations` table:
- Calling `sql.migrate` again when the database is already up to date applies `0` migrations and returns `0`.
- Editing the SQL of an already-applied migration fails with `sql.Error.MigrationMismatch { version }`, catching accidental history rewrites before they corrupt production state.
- Versions must be strictly positive and ascending, and migration scripts must not embed their own `BEGIN` or `COMMIT` statements (doing so fails with `sql.Error.Usage`).

## Transactions, Savepoints, and Retries {#sql-transactions}

In `pkg/sql`, a transaction handle `sql.Tx` is a **`linear struct`**. Blood's ownership system guarantees that `sql.tx` and `sql.tx_write` commit on normal return and roll back via `defer` on any failure—a transaction can never be silently leaked.

```blood title="sql_tx.blood"
namespace billing

pub fn transfer(from_id: i64, to_id: i64, amount: i64) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.tx_write(|mut tx: sql.Tx| -> i64 {
        let _ = tx.exec(sql"UPDATE accounts SET balance = balance - $amount WHERE id = $from_id")?
        let _ = tx.exec(sql"UPDATE accounts SET balance = balance + $amount WHERE id = $to_id")?
        tx.scalar<i64>(sql"SELECT balance FROM accounts WHERE id = $from_id")?
    })?
}
```

Choose the transaction helper that matches your concurrency pattern:
- **`sql.tx`**: Starts a `TxMode.Deferred` transaction (best for read-heavy transactions).
- **`sql.tx_write`**: Starts a `TxMode.Immediate` transaction, acquiring SQLite's write lock up front so concurrent writers do not deadlock mid-transaction.
- **`sql.InTx(tx.id())`**: Rebinds `sql.Db` inside a `provide` block so existing `needs { sql.Db }` helpers participate in the active transaction. Any nested `sql.tx` or `sql.savepoint` inside `InTx` automatically becomes a SQL `SAVEPOINT`.
- **`sql.tx_retry(attempts, ...)`** and **`sql.tx_retry_write(attempts, ...)`**: Automatically re-run idempotent transactions when the database reports `sql.Error.Busy` or `sql.Error.Timeout`. Wrap the retry block body in `try` so it returns `Result<T, sql.Error>`—a bare `?` exits immediately without retrying.

```deep-dive label="CONCURRENCY TIP" title="Why `sql.tx_write` matters on SQLite"
Under SQLite WAL mode, two deferred transactions that both start with a `SELECT` and later upgrade to an `UPDATE` cannot both acquire the write lock, forcing SQLite to fail one immediately with `Busy`. Using `sql.tx_write` for any transaction that intends to write avoids the upgrade conflict cleanly.
```

## Error Handling and Composable Middleware Layers {#sql-errors-middleware}

Every `pkg/sql` backend maps driver errors into a single uniform enum, `sql.Error`, so your domain logic handles database failures identically across SQLite and PostgreSQL:

| `sql.Error` Variant | Meaning & Typical Recovery |
|---|---|
| `NotFound` | `query_one` or `scalar` matched zero rows; map to a domain `NotFound` or HTTP 404 |
| `UniqueViolation` | Duplicate key on a `UNIQUE` index; map to HTTP 409 Conflict |
| `ForeignKeyViolation` | Referenced parent row missing or still referenced by children |
| `Busy` / `Timeout` | Lock contention or deadline exceeded; retry with `sql.tx_retry` |
| `Decode` | Column missing, wrong type, or unexpected row count |
| `MigrationMismatch { version }` | An applied migration's SQL checksum changed |
| `Usage` | Misused API (for example, calling `exec` under `sql.ReadOnly`) |

You can catch specific variants with `try` / `catch` and re-propagate everything else using `_ => ?`:

```blood title="sql_error_handling.blood"
namespace billing

@derive(Copy, Eq, Show)
pub enum AccountError {
    AlreadyExists,
    Missing,
}

pub fn create_account(owner: str) -> i64 needs { sql.Db } fails { AccountError, sql.Error } {
    try {
        sql"INSERT INTO accounts(owner, balance) VALUES($owner, 0) RETURNING id".returning_one<i64>()?
    } catch {
        sql.Error.UniqueViolation => fail AccountError.AlreadyExists,
        _ => ?,
    }
}
```

### Stacking Middleware Layers Over `sql.Db` {#sql-middleware}

Because `sql.Db` is a service, cross-cutting database policies are ordinary wrapping layers stacked inside `provide`:

- **`sql.ReadOnly`**: Permits read queries and `TxMode.ReadOnly` transactions; rejects `exec`, `returning_*`, and write transactions with `sql.Error.Usage`.
- **`sql.QueryBudget(max)`**: Caps the number of queries allowed inside a request or test, catching N+1 query regressions automatically.
- **`sql.SlowLog(threshold_ms)`**: Logs any query exceeding `threshold_ms` to `std.Log` under `sql.slow`.

```blood title="sql_middleware_stack.blood"
namespace billing

test "report endpoint stays read-only and within 3 queries" {
    provide { std.sys.Clock.Live, sql.sqlite.Memory, sql.ReadOnly, sql.QueryBudget(3) } {
        let count = sql"SELECT 1".scalar<i64>()?
        assert count == 1
    }
}
```

## Common Mistake: Wrong Signature Order {#sql-compile-error}

A frequent mistake when writing database helpers is placing `needs { sql.Db }` before the return type `-> Vec<Order>`. Blood enforces strict left-to-right clause ordering:

```blood title="bad_sql_sig.blood" status="compile-error"
namespace bad_sql_sig

pub fn count_orders() needs { sql.Db } -> i64 {
    0
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="effect_clause_order"
Always write the return type first: `fn count_orders() -> i64 needs { sql.Db } fails { sql.Error }`.
```

Another mistake is forgetting to declare `fails { sql.Error }` when using `?` on a SQL call inside a helper function (tests infer `fails`, but named functions must declare every failure they propagate):

```blood title="bad_sql_unhandled.blood" status="compile-error"
namespace bad_sql_unhandled

pub fn total_orders() -> i64 needs { sql.Db } {
    sql"SELECT count(*) FROM orders".scalar<i64>()?
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="unhandled_failure"
`scalar<i64>()` can fail with `sql.Error`. Either add `fails { sql.Error }` to the function signature or handle the failure locally with `try { ... } catch { ... }` or `??`.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Test your grasp of Blood's `pkg/sql` design.",
  "questions": [
    {
      "id": "sql-db-0",
      "kind": "concept",
      "prompt": "Why does `test \"find orders over 100 in memory\"` use `provide { std.sys.Clock.Live, sql.sqlite.Memory }`?",
      "options": [
        { "id": "a", "label": "To inject an isolated in-memory SQLite database without touching disk files." },
        { "id": "b", "label": "To bypass SQL syntax checking during tests." },
        { "id": "c", "label": "Because Blood cannot open SQLite files on disk." }
      ],
      "correctId": "a",
      "explanation": "Swapping the `sql.Db` service layer for `sql.sqlite.Memory` gives every test a fresh, deterministic database with zero filesystem cleanup."
    },
    {
      "id": "sql-db-1",
      "kind": "concept",
      "prompt": "Which attribute enables `sql.query_as<Order>(...)` to decode rows into `Order`?",
      "options": [
        { "id": "a", "label": "`@derive(std.Json)`" },
        { "id": "b", "label": "`@derive(sql.Row)`" },
        { "id": "c", "label": "`@repr(C)`" }
      ],
      "correctId": "b",
      "explanation": "`@derive(sql.Row)` generates the compile-time row decoder that maps SQL columns to struct fields."
    },
    {
      "id": "sql-db-2",
      "kind": "concept",
      "prompt": "What happens if you edit the SQL of a migration that `sql.migrate` already applied?",
      "options": [
        { "id": "a", "label": "Blood automatically rolls back the database and re-runs all migrations." },
        { "id": "b", "label": "`sql.migrate` detects the SHA-256 checksum difference and fails with `sql.Error.MigrationMismatch`." },
        { "id": "c", "label": "The edited SQL is silently ignored because the version number already exists." }
      ],
      "correctId": "b",
      "explanation": "`sql.migrate` stores each applied migration's SHA-256 checksum in `schema_migrations` and refuses to continue if an applied version was altered."
    }
  ]
}
```

```challenge
{
  "id": "edit-sql-orders",
  "filename": "sql_orders.blood",
  "prompt": "Fix the signature clause order so `-> Vec<Order>` comes before `needs { sql.Db }` and `fails { sql.Error }`.",
  "starterCode": "pub fn high_value_orders(min_total: i64) needs { sql.Db } fails { sql.Error } -> Vec<Order>",
  "solutionCode": "pub fn high_value_orders(min_total: i64) -> Vec<Order> needs { sql.Db } fails { sql.Error }",
  "note": "Blood signatures always place `-> ReturnType` before `needs { ... }` and `fails { ... }`.",
  "passMessage": "Signature order is valid Blood! Now `high_value_orders` can run against either SQLite in memory or PostgreSQL.",
  "rules": [
    { "kind": "order_before", "first": "-> Vec<Order>", "second": "needs { sql.Db }", "message": "Move `-> Vec<Order>` before `needs { sql.Db }`." },
    { "kind": "order_before", "first": "needs { sql.Db }", "second": "fails { sql.Error }", "message": "Keep `needs { sql.Db }` before `fails { sql.Error }`." }
  ]
}
```
