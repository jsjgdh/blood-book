---
title: Project: one request path end to end
subtitle: Route, decode, validate and answer in one small API, and watch a domain failure become a status code on the wire.
readTime: 14 MIN READ
---

## The path a request takes

An HTTP request passes through five steps, always in the same order:

1. **Route**: which handler answers this method and path?
2. **Decode**: turn the JSON body or the path segment into a typed value.
3. **Validate**: is the value allowed?
4. **Answer**: build the body and the status code.
5. **Report a refusal**: turn a typed failure into a status code.

Blood writes all five in one file. `@derive(http.Api)` generates the route table and the client, `@derive(std.Json)` decodes the body, and `impl http.Status` maps each failure to a number.

## Try the example

```blood snippet="lesson_request_path.blood"
```

### The contract comes first

```blood title="src/lesson_request_path.blood"
@derive(http.Api)
pub service Shop {
    @http.post(path: "/items", status: 201)
    @http.body(draft)
    fn add(draft: NewItem) -> http.With<Item> fails { ShopError }

    @http.get(path: "/items/{id}")
    fn get(id: i64) -> Item fails { ShopError }
}
```

Read the two routes as a table:

| Route | Input | Output | Failure |
| --- | --- | --- | --- |
| `POST /items` | JSON body decoded into `NewItem` | `Item` with status `201` | `ShopError` |
| `GET /items/{id}` | `{id}` parsed into `i64` | `Item` | `ShopError` |

The service declares no `needs`. The layer that implements it decides where the data comes from. That is what lets a test replace the database with a fixed value.

### Validation lives in the layer

```blood title="src/lesson_request_path.blood"
fn add(draft: NewItem) -> http.With<Item> fails { ShopError } {
    if draft.name.is_empty() { fail ShopError.EmptyName }
    let item = Item { id: 1i64, name: draft.name.clone() }
    http.With.created(item)
}
```

`http.With.created(item)` builds a response with status `201`. The `http.With` value has three fields: `status`, `headers`, and `body`. The body is where your `Item` sits, so the test reads `created.body.id`.

### A typed failure carries its status

```blood title="src/lesson_request_path.blood"
impl http.Status for ShopError {
    fn status(e: Self) -> u16 {
        match e {
            ShopError.EmptyName { .. } => 422u16,
            ShopError.Missing { .. } => 404u16,
        }
    }
}
```

The layer fails with `ShopError.EmptyName`; the server turns it into `422`. Internal detail such as the SQL text never reaches the wire, because only the status and the error type are mapped.

### The test runs without a socket

```blood title="src/lesson_request_path.blood"
provide { Shop.Live, Shop.Http.App, http.Call.Loopback } {
```

`http.Call.Loopback` sends the request through the router without opening a port. The route table, the JSON decoding and the status mapping all run, so the test covers the real path.

### The client sees a client error, not your enum

```blood title="src/lesson_request_path.blood"
let refused = try {
    client.add(NewItem { name: "" })?
    false
} catch {
    _ => true
}
assert refused
```

The server failed with `ShopError.EmptyName`, but the caller receives an `http.ClientError`: the wire carries a status code, not a Blood value. The test only needs to know that the call was refused. A real caller reads the status code and decides what to show.

## When the response type is misunderstood

```blood title="bad_with_field.blood" status="compile-error" deps="http"
namespace lesson_request_path

@derive(std.Json, Eq, Show)
pub struct Item {
    pub id: i64
    pub name: str
}

@derive(std.Json)
pub struct NewItem {
    pub name: str
}

pub enum ShopError { EmptyName, Missing { id: i64 } }

impl http.Status for ShopError {
    fn status(e: Self) -> u16 {
        match e {
            ShopError.EmptyName { .. } => 422u16,
            ShopError.Missing { .. } => 404u16,
        }
    }
}

@derive(http.Api)
pub service Shop {
    @http.post(path: "/items", status: 201)
    @http.body(draft)
    fn add(draft: NewItem) -> http.With<Item> fails { ShopError }

    @http.get(path: "/items/{id}")
    fn get(id: i64) -> Item fails { ShopError }
}

pub layer Shop.Live: Shop {
    fn add(draft: NewItem) -> http.With<Item> fails { ShopError } {
        if draft.name.is_empty() { fail ShopError.EmptyName }
        let item = Item { id: 1i64, name: draft.name.clone() }
        http.With.created(item)
    }

    fn get(id: i64) -> Item fails { ShopError } {
        if id == 1i64 { Item { id: 1i64, name: "hammer" } }
        else { fail ShopError.Missing { id } }
    }
}

test "treats the response as the body" {
    provide { Shop.Live, Shop.Http.App, http.Call.Loopback } {
        let client = Shop.Http.Client { base: "http://local" }
        let created = client.add(NewItem { name: "hammer" })?
        assert created.id == 1i64
    }
}
```

Blood reports `unknown_field`: no `id` field on `http.With`, which has `status`, `headers` and `body`. The fix is `created.body.id`. The compiler names the three fields, so the mistake is one line away from correct.

```deep-dive label="CONCEPT DEEP DIVE" title="Why the route table is a service"
A `service` is a contract with no body. The `http.Api` derive turns it into a router and a typed client, and the `layer` supplies the behaviour. One test provides `Shop.Live` with fixed values; production provides a layer that talks to `sql.Db`. The handler code does not change, because the layer is chosen at `provide`.
```

## Practice independently

1. Add `@http.delete(path: "/items/{id}", status: 204)` to `Shop` and implement it in the layer. Decide what a missing item does.
2. Add a `ShopError.TooLong` case and map it to `413`. Then validate `draft.name.len() > 40` in the layer.
3. Move `http.Call.Loopback` out of the test and try to run it. Read the message about the missing layer.
4. Write one sentence that explains why the client cannot catch `ShopError`.

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Predict before revealing the explanation.",
  "questions": [
    {
      "id": "request-path-status",
      "kind": "concept",
      "prompt": "What decides the number that the server sends for a failure?",
      "options": [
        {
          "id": "a",
          "label": "`impl http.Status for ShopError`, which maps each case to a `u16`."
        },
        {
          "id": "b",
          "label": "The order of the routes in the service."
        },
        {
          "id": "c",
          "label": "The JSON library."
        }
      ],
      "correctId": "a",
      "explanation": "The status method is the single place where a domain failure becomes an HTTP code."
    },
    {
      "id": "request-path-with",
      "kind": "compile",
      "prompt": "`client.add(...)` returns `http.With<Item>`. You write `created.id`. What does Blood report?",
      "options": [
        {
          "id": "a",
          "label": "`unknown_field`: `http.With` has `status`, `headers` and `body`."
        },
        {
          "id": "b",
          "label": "Nothing; the field is found inside the body."
        },
        {
          "id": "c",
          "label": "`type_mismatch` between `Item` and `u16`."
        }
      ],
      "correctId": "a",
      "explanation": "The response wrapper is a struct with three fields. The payload is `created.body`."
    },
    {
      "id": "request-path-client",
      "kind": "trace",
      "prompt": "The layer fails with `ShopError.EmptyName` over the loopback. What does the client catch?",
      "options": [
        {
          "id": "a",
          "label": "An `http.ClientError`, because the wire carries a status code, not a Blood enum."
        },
        {
          "id": "b",
          "label": "`ShopError.EmptyName`, unchanged."
        },
        {
          "id": "c",
          "label": "Nothing, because the request succeeds."
        }
      ],
      "correctId": "a",
      "explanation": "Values do not cross the wire. The client rebuilds a transport-level error from the status code."
    }
  ]
}
```

```challenge
{
  "id": "request-path-edit",
  "filename": "lesson_request_path.blood",
  "prompt": "The test reads the id from the response wrapper instead of its body. Fix the field access.",
  "starterCode": "let created = client.add(NewItem { name: \"hammer\" })?\nassert created.status == 201u16\nassert created.id == 1i64",
  "solutionCode": "let created = client.add(NewItem { name: \"hammer\" })?\nassert created.status == 201u16\nassert created.body.id == 1i64",
  "note": "The response wrapper keeps the payload in `body`.",
  "hints": [
    "The compiler names the three fields of `http.With`.",
    "The status stays where it is."
  ],
  "passMessage": "The payload is read from the body now. Run blood test locally to see the real call.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "created\\.body\\.id\\s*==\\s*1i64",
      "message": "Read the payload with `created.body.id`."
    },
    {
      "kind": "must_not_match",
      "pattern": "created\\.id\\b",
      "message": "`created.id` does not exist on the wrapper."
    }
  ]
}
```
