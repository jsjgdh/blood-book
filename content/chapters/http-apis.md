---
title: HTTP APIs & Loopback Testing (`pkg/http`)
subtitle: Define an HTTP contract once with `@derive(http.Api)`, generate both router and client, and test end-to-end without opening a socket.
readTime: 15 MIN READ
---

## One Service, Both Sides of the Wire {#http-contract}

Hand-maintaining a server router in one file and an HTTP client in another guarantees route drift: someone renames `/users/{id}` to `/v2/users/{id}`, updates the server, and forgets the client until integration tests fail. Blood's `pkg/http` eliminates that drift by treating an HTTP API as a typed `service` annotated with `@derive(http.Api)`.

From a single `service Users` declaration, the compiler generates two synchronized artifacts:
- **`Users.Http.App`**: A routing layer that matches methods and paths, parses typed path/query/header parameters, calls your `Users` layer, encodes JSON responses, and maps typed failures to HTTP status codes.
- **`Users.Http.Client`**: A typed HTTP client whose `.get(id)` method formats `/users/{id}`, sends the request over `http.Call`, and decodes `User`.

Add the `http` package to your project:

```terminal title="terminal"
$ blood pkg add http
$ blood pkg lock
```

Remember to paste the `Dep` and `Grant` capability lines printed by `blood pkg add http` into `package.blood` (or `workspace.blood`) before locking.

## Testing HTTP Without Network Flakiness {#http-loopback}

Because outbound HTTP transport is itself a service (`http.Call`), you can test your real router, path parameter parsing, JSON serialization, and typed client **in-process** by providing `http.Call.Loopback`. No ephemeral ports, no `EADDRINUSE` failures, and no sleeping while a test server boots.

```blood snippet="http_users.blood"
```

Trace what happens inside the test's `provide` block:
1. `Users.Live` supplies the domain logic (`get(42)` returns `User { id: 42, name: "Ada" }`).
2. `Users.Http.App` wires HTTP routing for `/users/{id}` on top of `Users.Live`.
3. `http.Call.Loopback` intercepts outbound client requests and routes them directly into `Users.Http.App` in memory.

```deep-dive label="ARCHITECTURE TIP" title="Same code in production and tests"
In `main()`, you simply swap `http.Call.Loopback` for the live TCP transport or bind `Users.Http.App` to an HTTP listener with `http.serve(8080)?`. Neither `Users.Live` nor your callers change a single line.
```

## Routing, Parameters, and Request Bindings {#http-routing}

Real APIs need more than `GET /users/{id}`. `@derive(http.Api)` supports HTTP method attributes (`@http.get`, `@http.post`, `@http.put`, `@http.patch`, `@http.delete`, `@http.query`) together with declarative parameter bindings for query structs, headers, cookies, and JSON or raw bodies:

```blood title="notes_api.blood"
namespace notes

@derive(http.Query)
pub struct PageQuery {
    pub limit: u64 = 20u64
    pub cursor: Option<str> = .None
}

@derive(std.Json, Eq, Show)
pub struct Note {
    pub id: u64
    pub text: str
}

@derive(std.Json)
pub struct NoteDraft {
    pub text: str
}

@derive(http.Api)
pub service Notes {
    @http.get(path: "/notes")
    @http.query_struct(page)
    fn list(page: PageQuery) -> Vec<Note>

    @http.get(path: "/notes/{id}")
    @http.headers(tenant: "X-Tenant")
    fn get(id: u64, tenant: str) -> Note fails { std.NotFound }

    @http.post(path: "/notes", status: 201)
    @http.body(draft)
    fn add(draft: NoteDraft) -> http.With<Note>
}
```

| Binding Attribute | Source in Request | Notes |
|---|---|---|
| `{id}` in `path` | URL path segment | Parsed into `u64`, `i64`, `str`, or `@derive(http.ParamValue)` enums |
| `@http.query_struct(page)` | Query string (`?limit=10`) | Target struct derives `@derive(http.Query)` and supports field defaults |
| `@http.headers(tenant: "X-Tenant")` | HTTP request header | Required unless parameter type is `Option<str>` |
| `@http.cookies(sid: "sid")` | `Cookie` header | Decodes named cookie safely |
| `@http.body(draft)` | Request body (JSON) | Decodes `@derive(std.Json)` payload; invalid JSON returns `422` |
| `@http.raw_body(data)` | Request body (`Vec<u8>`) | Raw bytes with optional `max_body` cap |

## Status Codes, Headers, and Typed Error Mapping {#http-status-errors}

By default, derived handlers return `200 OK` (or `204 No Content` for `()`). When you need a custom status code or response headers—such as `201 Created` with a `Location` header—set `status: 201` on the route attribute or return `http.With<T>`:

```blood title="with_response.blood"
namespace notes

pub fn created_note(note: Note) -> http.With<Note> {
    let location = "/notes/${note.id}"
    http.With.created(note).with_header("Location", location)
}
```

For error paths, Blood maps declared `fails { ... }` types directly to HTTP responses—without turning your handlers into manual `match` boilerplate:

| Failure Type | Default HTTP Status |
|---|---|
| `std.NotFound` | `404 Not Found` |
| `std.Malformed` / `std.Overflow` | `400 Bad Request` |
| Invalid JSON request body | `422 Unprocessable Entity` |
| `std.sys.IoError` | `500 Internal Server Error` |
| Custom error with `impl http.Status` | Whatever `u16` your `status` method returns |

Implement `http.Status` on your own domain error enum so internal details (like raw SQL queries) never leak onto the wire:

```blood title="todo_status.blood"
namespace todos

pub enum TodoError {
    Missing { internal_note: str },
    Conflict { id: u64 },
}

impl http.Status for TodoError {
    fn status(e: Self) -> u16 {
        match e {
            TodoError.Missing { .. } => 404u16,
            TodoError.Conflict { .. } => 409u16,
        }
    }
}
```

```deep-dive label="SAFETY NOTE" title="Recoverable failures vs. runtime traps"
Typed `fails` errors stay scoped to a single HTTP request and produce clean 4xx/5xx responses. A runtime **trap** (such as integer overflow from unchecked `+` or an out-of-bounds index `xs[i]`) exits the entire server process with status `101`, skipping `defer` and graceful drain. On untrusted request data, prefer `checked_add`, `v.get(i)?`, or `v.get_view(i)`.
```

## Middleware Layers and Escape Hatches {#http-middleware}

Because Blood services support **wrapping layers** (`layer S.Wrap: S needs { S }`), middleware does not need a special framework abstraction. Any layer that both implements and `needs` a service wraps the layer immediately to its left in `provide { ... }`:

```blood title="http_middleware.blood"
namespace notes

pub layer Notes.Audit: Notes needs { Notes, std.sys.Stdio } {
    fn list(page: PageQuery) -> Vec<Note> {
        std.sys.Stdio.eprintln("audit: Notes.list limit=${page.limit}")
        Notes.list(page)
    }

    fn get(id: u64, tenant: str) -> Note fails { std.NotFound } {
        std.sys.Stdio.eprintln("audit: Notes.get id=${id} tenant=${tenant}")
        Notes.get(id, tenant)?
    }

    fn add(draft: NoteDraft) -> http.With<Note> {
        std.sys.Stdio.eprintln("audit: Notes.add")
        Notes.add(draft)
    }
}
```

When you wire `provide { Notes.Memory, Notes.Audit, Notes.Http.App }`, Blood stacks `Notes.Audit` directly above `Notes.Memory` and below `Notes.Http.App`—with zero dynamic dispatch and zero heap allocations for middleware chains.

If you ever need low-level control over raw HTTP requests (custom streaming, trailers, or dynamic routing), you can implement `http.App` directly with `routes(mut b: http.RouterBuilder)` and `handle(mut req: http.Request) -> http.Response` and pass that layer to `http.serve(8080)?`.

## Serving in Production and Outbound Clients {#http-production}

Moving from loopback tests to a live server requires changing only the `provide` block in `main`. Use `http.serve(8080)?` for local development (`127.0.0.1`), or pair `http.listen` with `std.sys.Signals.open([.Int, .Term])` and `http.serve_on_signals` so in-flight requests drain cleanly when a container stops:

```blood title="notes_server.blood"
namespace notes

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Notes.Memory, Notes.Audit, Notes.Http.App } {
        let listener = http.listen(8080)?
        defer { std.sys.Net.close(move listener) ?? () }
        let signals = std.sys.Signals.open([.Int, .Term])?
        defer signals.close() ?? ()
        http.serve_on_signals(listener, signals, http.ServeOptions {}, { _ => .Continue })?
    }
}
```

For calling external third-party HTTP APIs where you do not own a Blood `service`, `pkg/http` provides `http.Client`:
- Production `main` provides `http.Client.Host` (or `http.Client.Reactor(config)` with keep-alive pooling and per-phase timeouts).
- Unit tests provide `http.Client.Stub(.empty())` and script canned replies via `http.ClientStubCtrl.on_get(...)`, keeping external API tests 100% offline and deterministic.

## What Does Not Compile {#http-compile-errors}

`@derive(http.Api)` verifies every route template against your service method signatures at compile time. Forgetting a parameter for a `{id}` path capture—or declaring two operations that normalize to the same route—is caught immediately during `blood check`:

```blood title="bad_http_routes.blood" status="compile-error"
namespace bad_http_routes

@derive(http.Api)
pub service BrokenApi {
    @http.get(path: "/items/{id}")
    fn missing_param() -> str

    @http.get(path: "/orders/{a}")
    fn first(a: u64) -> str

    @http.get(path: "/orders/{b}")
    fn second(b: u64) -> str
}
```

```deep-dive label="COMPILER DIAGNOSTIC" title="derive_attr route validation"
Blood refuses both errors before a server is ever built: `/items/{id}` has an unbound path capture (`missing_param` takes no `id` argument), and `/orders/{a}` collides with `/orders/{b}` as a duplicate normalized route.
```

## Checkpoint

```widget:quiz
{
  "type": "quiz",
  "title": "Check your understanding",
  "subtitle": "Check how `@derive(http.Api)` and `http.Call.Loopback` compose.",
  "questions": [
    {
      "id": "http-api-0",
      "kind": "concept",
      "prompt": "What two components does `@derive(http.Api)` generate for `service Users`?",
      "options": [
        { "id": "a", "label": "A SQL schema and a migration script." },
        { "id": "b", "label": "A server router (`Users.Http.App`) and a typed client (`Users.Http.Client`)." },
        { "id": "c", "label": "A mock database and a TLS certificate." }
      ],
      "correctId": "b",
      "explanation": "Deriving `http.Api` keeps server routes and client calls synchronized from a single service declaration."
    },
    {
      "id": "http-api-1",
      "kind": "concept",
      "prompt": "Why does `http.Call.Loopback` make API tests faster and more reliable?",
      "options": [
        { "id": "a", "label": "It skips JSON serialization completely." },
        { "id": "b", "label": "It routes real client requests into the generated router in memory without opening OS sockets." },
        { "id": "c", "label": "It caches responses across separate test runs." }
      ],
      "correctId": "b",
      "explanation": "Loopback exercises the real router, URL parameter extraction, and JSON codecs while avoiding OS ports and network timing."
    },
    {
      "id": "http-api-2",
      "kind": "concept",
      "prompt": "How do you map a custom `TodoError` enum in a derived `http.Api` handler to specific HTTP status codes like 404 or 409?",
      "options": [
        { "id": "a", "label": "Implement `http.Status` for `TodoError` returning the `u16` status code for each variant." },
        { "id": "b", "label": "Return a raw `str` containing the status code from the handler." },
        { "id": "c", "label": "Trigger a runtime trap with the desired status number." }
      ],
      "correctId": "a",
      "explanation": "Derived handlers use `impl http.Status` to translate typed `fails` errors into HTTP status codes without leaking internal fields or crashing the server."
    }
  ]
}
```

```challenge
{
  "id": "edit-http-users",
  "filename": "http_users.blood",
  "prompt": "Complete the `provide` block so the loopback test supplies `Users.Live`, `Users.Http.App`, and `http.Call.Loopback`.",
  "starterCode": "provide { Users.Live } {",
  "solutionCode": "provide { Users.Live, Users.Http.App, http.Call.Loopback } {",
  "note": "List the domain layer, the generated HTTP app router, and the loopback transport inside `provide { ... }`.",
  "passMessage": "All three layers wired! Your test now exercises the full HTTP stack in memory.",
  "rules": [
    { "kind": "must_contain", "pattern": "Users.Live", "message": "Keep `Users.Live` in the `provide` block." },
    { "kind": "must_contain", "pattern": "Users.Http.App", "message": "Add `Users.Http.App` to route HTTP requests." },
    { "kind": "must_contain", "pattern": "http.Call.Loopback", "message": "Add `http.Call.Loopback` so client requests run in memory." }
  ]
}
```
