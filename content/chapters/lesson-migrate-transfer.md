---
title: Project: migrate the schema, then move a balance
subtitle: Create the tables with checked migrations, move a value inside one transaction, and prove that a refused transfer changes nothing.
readTime: 15 MIN READ
---

## Two guarantees a database program needs

A stored program makes two promises that are hard to test by hand:

1. **The schema is the one the code expects.** Every version of the schema came from a recorded step.
2. **A refused change leaves no trace.** When a rule stops a change halfway, the data stays as it was.

Blood gives you a tool for each promise. `sql.migrate` records each step with a checksum. `sql.tx_write` runs a change inside one transaction, and a failure rolls it back.

## Try the example

```blood snippet="lesson_migrate_transfer.blood"
```

### The schema is a list of steps

```blood title="src/lesson_migrate_transfer.blood"
let migrations: Vec<sql.Migration> = [
    sql.Migration {
        version: 1,
        name: "create_accounts",
        up: "CREATE TABLE accounts(id INTEGER PRIMARY KEY, owner TEXT NOT NULL, balance INTEGER NOT NULL)",
    },
    sql.Migration {
        version: 2,
        name: "index_accounts_owner",
        up: "CREATE INDEX idx_accounts_owner ON accounts(owner)",
    },
]
sql.migrate(migrations)?
```

| Detail | Rule |
| --- | --- |
| `version` | Positive and ascending. `sql.migrate` applies the missing ones in order |
| `name` | A short label for the step |
| `up` | One SQL script. It must not contain `BEGIN` or `COMMIT` |
| Return value | The number of steps applied, as `u64` |

`setup_schema` returns `u64`, not `i64`, because that is what `sql.migrate` returns. The first test asserts `2`, then calls it again and asserts `0`: a second run changes nothing.

### A transaction is one promise

```blood title="src/lesson_migrate_transfer.blood"
let from_balance = balance_of(from_id)?
if from_balance < amount { fail BankError.InsufficientFunds { id: from_id } }
sql.tx_write(|mut tx: sql.Tx| -> i64 {
    let _ = tx.exec(sql"UPDATE accounts SET balance = balance - $amount WHERE id = $from_id")?
    let _ = tx.exec(sql"UPDATE accounts SET balance = balance + $amount WHERE id = $to_id")?
    tx.scalar<i64>(sql"SELECT balance FROM accounts WHERE id = $from_id")?
})?
```

Three details matter here:

- The rule check happens **before** any write. A refused transfer never starts a transaction.
- The two `UPDATE` statements and the `SELECT` share one `tx`. Either all three take effect, or none do.
- The `?` after `})` is required. `sql.tx_write` itself fails with `sql.Error`, and a function that declares `fails { sql.Error, BankError }` must propagate it.

Inside the closure, `tx.scalar<i64>(...)` takes the `sql"..."` form, while the plain `sql.scalar<i64>(query, params)` used by `balance_of` takes a query string and a parameter list. That difference is easy to miss.

### The second test proves the rollback

```blood title="src/lesson_migrate_transfer.blood"
let refused = try {
    transfer(1, 2, 99)?
    0i64
} catch {
    BankError.InsufficientFunds { .. } => 1i64
    _ => 2i64
}
assert refused == 1
assert balance_of(1)? == 10
assert balance_of(2)? == 0
```

The account holds `10` and the transfer asks for `99`. The test checks the failure, then reads both balances again. The last two assertions are the ones that matter: they would fail if a write had leaked out of a refused transfer.

## When the transaction result is ignored

```blood title="bad_tx_result.blood" status="compile-error" deps="sql"
namespace lesson_migrate_transfer

pub enum BankError { InsufficientFunds { id: i64 } }

pub fn transfer(from_id: i64, to_id: i64, amount: i64) -> i64
    needs { sql.Db }
    fails { sql.Error, BankError }
{
    sql.tx_write(|mut tx: sql.Tx| -> i64 {
        let _ = tx.exec(sql"UPDATE accounts SET balance = balance - $amount WHERE id = $from_id")?
        let _ = tx.exec(sql"UPDATE accounts SET balance = balance + $amount WHERE id = $to_id")?
        tx.scalar<i64>(sql"SELECT balance FROM accounts WHERE id = $from_id")?
    })
}
```

Blood reports `unhandled_failure`: `sql.tx_write` raises `sql.Error`, and the function does not pass it on. The fix is the single `?` after `})`.

```deep-dive label="CONCEPT DEEP DIVE" title="Why the migration checksum matters"
`sql.migrate` stores each version with a SHA-256 checksum of its `up` script. Edit a step that already ran somewhere, and the next run fails with `sql.Error.MigrationMismatch`. That failure protects production data: the rows were written under the old script, so the new text describes a schema that never existed. Add a new version instead.
```

## Practice independently

1. Add migration `3` that creates a `ledger(account_id INTEGER, amount INTEGER)` table. Assert that `setup_schema` first returns `3`, then `0`.
2. Change the `from_balance < amount` rule to `< amount + 1`. Predict which assertion in the first test fails.
3. Remove the `?` after `})` and read the error. Which line does the compiler name?
4. Write a test that transfers `10` from an account that holds `10`. Explain why the boundary value matters.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "migrate-transfer-second-run",
      "kind": "trace",
      "prompt": "`setup_schema` ran once on a fresh database. What does the next call return?",
      "options": [
        {
          "id": "a",
          "label": "`0`, because every version is already recorded as applied."
        },
        {
          "id": "b",
          "label": "`2`, because each call applies both steps again."
        },
        {
          "id": "c",
          "label": "It fails with `sql.Error.MigrationMismatch`."
        }
      ],
      "correctId": "a",
      "explanation": "Applied versions are stored in `schema_migrations`, so a second run applies nothing."
    },
    {
      "id": "migrate-transfer-rollback",
      "kind": "concept",
      "prompt": "The balance rule fails before any write inside the transaction block. What is true afterwards?",
      "options": [
        {
          "id": "a",
          "label": "No row changed: the rule runs before the first `UPDATE`, and a failure rolls the transaction back."
        },
        {
          "id": "b",
          "label": "The first `UPDATE` stays, because it already ran."
        },
        {
          "id": "c",
          "label": "Both balances become `0`."
        }
      ],
      "correctId": "a",
      "explanation": "All work in one transaction either commits together or rolls back together."
    },
    {
      "id": "migrate-transfer-question",
      "kind": "compile",
      "prompt": "The function ends with `sql.tx_write(...)` and no `?`. What does Blood report?",
      "options": [
        {
          "id": "a",
          "label": "`unhandled_failure`: `sql.tx_write` raises `sql.Error`, which the function never handles."
        },
        {
          "id": "b",
          "label": "Nothing; the result is discarded."
        },
        {
          "id": "c",
          "label": "`linear_not_consumed` on the transaction handle."
        }
      ],
      "correctId": "a",
      "explanation": "A call that fails must be propagated or handled. The `?` after `})` is what passes the failure to the caller."
    }
  ]
}
```

```challenge
{
  "id": "migrate-transfer-edit",
  "filename": "lesson_migrate_transfer.blood",
  "prompt": "The rule stops a transfer when the balance is too low. Change the comparison so an account may not be emptied: keep at least one unit.",
  "starterCode": "if from_balance < amount { fail BankError.InsufficientFunds { id: from_id } }",
  "solutionCode": "if from_balance < amount + 1 { fail BankError.InsufficientFunds { id: from_id } }",
  "note": "One unit must stay in the account after the transfer.",
  "hints": [
    "Compare the balance with the sum of the amount and one unit.",
    "Keep the failure and its id unchanged."
  ],
  "passMessage": "The rule now keeps one unit. Run the tests to see the boundary case.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "from_balance\\s*<\\s*amount\\s*\\+\\s*1",
      "message": "Write `from_balance < amount + 1`."
    }
  ]
}
```
