---
title: Native UI & Terminal UI (`pkg/ui` & `pkg/tui`)
subtitle: Building GPU-rendered desktop, iOS, and Wasm interfaces with `ui.run` and zero-C terminal apps with `pkg/tui`.
readTime: 14 MIN READ
---

## The `draw` / `on` Architecture {#ui-architecture}

Most systems languages leave user interfaces to third-party C bindings or web views. Blood ships two first-class, retained-frame UI packages in the standard ecosystem: **`pkg/ui`** for GPU-rendered desktop, iOS, and WebAssembly windows, and **`pkg/tui`** for whole-cell terminal applications. Both packages share the same design-token vocabulary in `pkg/ui/tokens`, and both follow Blood's ownership and capability rules all the way down to the pixel or terminal cell.

Instead of mutating a tree of retained widgets by hand or reconciling a heap-heavy virtual DOM, every `pkg/ui` application splits cleanly into two functions. First, `draw(s: State, mut v: ui.View<Msg>)` borrows your application state **read-only** and declares the current frame's layout using `defer`-scoped containers (`v.col`, `v.row`, `v.stack`, `v.scroll`, `v.list`, `v.grid`) and leaves (`v.text`, `v.button`, `v.field`, `v.editor`, `ui.kit.switch`).

Second, `on(mut s: State, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg>` takes an exclusive `mut` borrow of your state, owns the incoming `move msg`, mutates state and queues side-effect commands (`cmds.push`, `cmds.after`, `cmds.focus`, `cmds.animate`, `cmds.quit`, `cmds.fullscreen`), then returns the command queue.

On desktop, single-window apps launch with `ui.run(title, w, h, move state, draw, on) -> u8` (returning `0` on clean exit and `2` if window creation fails), while multi-window apps use `ui.app.Runner`. On iOS and WebAssembly, the same `draw` / `on` core plugs into `ui.App<Msg>` via `ui.ios.Surface<Msg>` or `ui.web.Surface<Msg>` and drives frames through `ui.dispatch(mut w, mut app, msg)` (calling `w.invalidate()` whenever external state changes outside `on`).

Because `draw` takes `s: State` as a read-only borrow, unidirectional data flow is not just a convention—the Blood compiler enforces it. If you try to mutate state directly during layout instead of emitting a `Msg`, the checker refuses the program before it ever links.

```widget:code
{
  "type": "code",
  "filename": "src/bad_draw.blood",
  "statusLabel": "Illustrative diagnostic",
  "statusTone": "error",
  "code": "namespace app\n\n@derive(Copy, Eq)\npub enum Msg { Flip }\n\n@derive(Copy)\npub struct Prefs { checked: bool = false }\n\nfn draw(s: Prefs, mut v: ui.View<Msg>) {\n    s.checked = !s.checked\n    v.col(\"root\", ui.Box { gap: 8.0 }) { mut v =>\n        ui.kit.switch(mut v, \"sw\", \"On\", s.checked, Msg.Flip, .Dark)\n    }\n}",
  "diagnostic": {
    "afterLine": 10,
    "code": "cannot_mutate_immutable_borrow",
    "title": "Cannot write through read-only borrow `s: Prefs`",
    "lines": [
      "error[cannot_mutate_immutable_borrow]: cannot assign to `s.checked` through a read borrow",
      "  --> src/bad_draw.blood:10:5",
      "help: `draw` borrows state read-only; emit `Msg.Flip` from a control and mutate `s` inside `on(mut s, move msg, mut cmds)`"
    ]
  }
}
```

One subtle rule from Blood's closure model also shows up in `ui.run`: callback parameter types cannot declare a `needs { ... }` row. You can pass a bare `fn` for `draw` or `on` when they are pure, or pass an inline closure `{ mut s, move msg, mut cmds => ... }` when your handler calls a function that requires a capability already provided in the enclosing scope.

## A Complete Native App in 20 Lines {#complete-ui-app}

Here is a complete, runnable desktop application. Notice how `main` provides `ui.WindowHost` at the capability boundary and hands `Prefs {}`, `draw`, and `on` to `ui.run`.

```blood title="src/prefs_app.blood" snippet="prefs_app.blood"
```

In `package.blood`, a desktop app declares `Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] }` alongside `Dep { name: "ui.app", source: .Blood, allow_ffi: true }`. Passing `.Dark` directly to `ui.kit.switch` selects the dark appearance without even needing to import `ui.tokens`.

### Layout vs. Interned Style: `ui.Box` and `ui.Style` {#box-and-style}

A key design decision in `pkg/ui` is the strict separation between **layout** (`ui.Box`) and **visual presentation** (`ui.Style`).

`ui.Box` is layout-only. It holds `w`, `h`, `gap`, `align`, `justify`, `pad` (defaulting to `ui.Insets.unset()`), and an optional interned `style`. Its defaults are **`w: .Fill, h: .Hug`**—containers stretch horizontally to fill their parent and hug their children vertically unless you set `h: .Fill` or an explicit size. When `Box.pad` is set, it overrides `Style.pad`.

`ui.Style` (`@derive(Eq, Hash, Copy)`) owns everything visual: `pad`, `bg`, `hover_bg`, `pressed_bg`, `border`, `color`, `font`, `radius`, `corners`, `opacity`, `clip_children`, `transition`, and `overlay`. Inside `draw`, you intern a style with `v.style(ui.Style { ... })`. For a one-off container, passing `style: v.style(...)` inline is idiomatic; inside a loop over many items, hoist `let row_style = v.style(...)` outside the loop so you intern it once per frame. Never cache a `StyleId` across frames—styles belong to the current frame's scene interner.

When styling interactive surfaces, `pressed_bg` wins whenever the control is pressed or keyboard-focus-visible (falling back to `hover_bg`), and setting an explicit `bg: .Some(c)` disables automatic hover tinting. Because `ui.Color` stores linear RGBA, blend colors in encoded sRGB using `Color.over_srgb` or `Color.mix_srgb` rather than interpolating linear channels directly.

### Built-in Springs and Motion {#springs-and-motion}

Rather than bolting animation onto an external timer library, `pkg/ui` bakes spring physics and transitions directly into `View` and `Style`. Calling `v.spring(name, target, token)` returns the current animated value of a named spring right inside `draw`, automatically scheduling frames until the spring settles. `v.spring_size()` smoothly animates container dimension changes, while `Style.transition`, `fade_enter`, `fade_exit`, `slide_text`, and `shared(tag)` handle enter/exit and shared-element choreography. Every motion primitive automatically honors the window's motion preference (`w.prefer(.Full | .Reduced | .Instant)`), so reduced-motion users and instant unit tests work without extra branches in your views.

```blood title="src/styled_card.blood"
namespace app

@derive(Copy, Eq)
pub enum CardMsg { Toggle }

@derive(Copy)
pub struct CardState { expanded: bool = false }

fn draw_card(s: CardState, mut v: ui.View<CardMsg>) {
    let target_h = if s.expanded { 140.0 } else { 56.0 }
    let card_h = v.spring("card_h", target_h, ui.tokens.Spring.Snappy)
    let surface = v.style(ui.Style {
        bg: .Some(ui.Color.rgb8(24, 24, 27)),
        hover_bg: .Some(ui.Color.rgb8(34, 34, 38)),
        radius: 10.0,
        clip_children: true,
    })

    v.col("card", ui.Box { h: .Px(card_h), gap: 6.0, style: surface }.with_pad_all(14.0)) { mut v =>
        v.on_click(move CardMsg.Toggle)
        v.text("title", "Release Telemetry")
        if s.expanded {
            v.text("detail", "Zero steady-state allocations across 60fps frames.")
        }
    }
}
```

## Zero-C Terminal UIs with `pkg/tui` {#terminal-ui}

When you are building a CLI dashboard, log viewer, or interactive debugger, pulling in a GPU stack or C ncurses bindings is pure overhead. Blood's **`pkg/tui`** gives you the exact same retained-frame `draw` / `on` programming model over whole-cell integer coordinates, built on top of slab-free `pkg/terminal` with **zero C dependencies**.

Because terminal emulators interpret ANSI escape sequences embedded in text, `pkg/tui` draws a hard line between trusted static labels (`v.text`) and external strings (`v.text_untrusted`). Always pass user input, log lines, filenames, or network payloads through `v.text_untrusted` so control bytes and escape hazards are neutralized before reaching the terminal buffer.

```widget:code
{
  "type": "code",
  "filename": "src/monitor_tui.blood",
  "statusLabel": "Zero-C Retained-Frame TUI",
  "statusTone": "ok",
  "code": "namespace monitor\n\n@derive(Copy, Eq)\npub enum Msg { Refresh, Quit }\n\npub struct Status {\n    pub peer_name: str,\n    pub active_jobs: u64,\n}\n\nfn draw(s: Status, mut v: tui.View<Msg>) {\n    v.col(tui.Box { width: .Fill, height: .Fill, gap: 1 }) { v =>\n        v.row(tui.Box { width: .Fill, gap: 2 }) { v =>\n            v.text(\"BLOOD MONITOR\")\n            v.text(\"jobs: ${s.active_jobs}\")\n        }\n        v.row(tui.Box { gap: 1 }) { v =>\n            v.text(\"peer:\")\n            v.text_untrusted(s.peer_name)\n        }\n        v.row(tui.Box { gap: 2 }) { v =>\n            v.button(\"refresh\", \"Refresh\")\n            v.on_click(move Msg.Refresh)\n            v.button(\"quit\", \"Quit\")\n            v.on_click(move Msg.Quit)\n        }\n    }\n}",
  "timelineTitle": "Retained-Frame Terminal Render Cycle",
  "timeline": [
    {
      "label": "rt.poll_host / step_bytes",
      "edge": "input",
      "status": "ok",
      "caption": "Reads terminal keys & resize events into typed Msg values"
    },
    {
      "label": "on(mut state, move msg)",
      "edge": "update",
      "status": "active",
      "caption": "Mutates state cleanly with exclusive ownership"
    },
    {
      "label": "rt.render(now_ns, draw)",
      "edge": "diff",
      "status": "ok",
      "caption": "Computes whole-cell layout and diffs against previous frame"
    },
    {
      "label": "rt.flush(mut h)",
      "edge": "present",
      "status": "ok",
      "caption": "Emits only changed cells (0 bytes written if frame is unchanged)"
    }
  ]
}
```

Although `pkg/ui` and `pkg/tui` share the same mental model and `pkg/ui/tokens`, their defaults reflect their physical mediums. Memorizing the differences below prevents the most common layout surprises when switching between desktop and terminal apps.

| Dimension | `pkg/ui` (Desktop / iOS / Wasm) | `pkg/tui` (Terminal) |
|---|---|---|
| **Targets** | macOS/Linux desktop, iOS (`ui.ios.Surface`), WebAssembly (`ui.web.Surface`) | Any ANSI terminal via `pkg/terminal` |
| **Entry point** | `ui.run` / `ui.app.Runner` / `ui.App<Msg>` | `tui.Runtime.new` + `tui.run` |
| **Layout units** | Floating-point logical points (`f32` / `f64`) | Whole-cell integer columns & rows |
| **Default `Box` sizing** | `w: .Fill, h: .Hug` | `width: .Hug, height: .Hug, align: .Stretch` |
| **Container keys** | Required string/composite key (`v.col("s", ...)`) | Optional on layout containers; required on stateful leaves (`scroll`, `overlay`, `button`, `canvas`) |
| **Untrusted text** | Rendered as shaped glyphs (no terminal escape channel) | Always use `v.text_untrusted(s)` for external strings |
| **Virtualized lists** | `v.list` / `v.scroll` | `tui.VList.new(cap)` + `visible_range` inside `v.scroll` |
| **C / FFI dependencies** | Native window & GPU surface (`allow_ffi: true`) | Zero C dependencies (pure Blood) |

```deep-dive label="TUI KEYING & ESCAPE SAFETY" title="When Layout Containers Need Keys in pkg/tui"
In `pkg/tui`, plain layout containers (`v.col`, `v.row`, `v.box`) do not require a key. However, if a container sets `focusable: true` or `hover_background`, `pkg/tui` assigns it an automatic `Id` derived from its sibling position. Whenever sibling containers of that kind can appear or disappear dynamically before it, switch to `*_keyed` (or `v.keyed` / `v.indexed`) so focus and hover state stay attached to the logical item rather than shifting to its neighbor. Likewise, never pass external text to `v.text`: `v.text_untrusted` strips or neutralizes terminal hazards (`terminal.has_term_hazard` / `terminal.sanitize`) automatically.
```

## Headless UI Testing & Zero-Alloc Frames {#tui-headless}

UI code is notoriously difficult to test in most ecosystems because rendering requires a live display server, synthetic clicks race with animations, and performance regressions slip into production unnoticed. Blood solves all three problems with the same capability discipline you learned in the ownership chapters.

Because `ui.run` talks to the operating system through `ui.WindowHost`, tests can swap in **`ui.Window.headless(.Dark)`**, **`ui.FakeShell {}`**, and **`ui.OutlineText {}`** to drive real layout, hit-testing, keyboard focus, and message dispatch inside ordinary `blood test` runs—no display server, no browser, and no flaky sleeps.

```widget:effect-stack
{
  "type": "effect-stack",
  "title": "Swapping Window Capabilities Without Changing App Code",
  "subtitle": "The same `draw` and `on` functions run on GPU hardware in production and headless in `blood test`.",
  "fnSignature": "fn draw(s: Prefs, mut v: ui.View<Msg>) / fn on(mut s: Prefs, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg>",
  "modes": [
    {
      "id": "desktop",
      "label": "Live Desktop",
      "provideCode": "provide { ui.WindowHost } { ui.run(\"Prefs\", 320.0, 200.0, Prefs {}, draw, on) }",
      "layers": [
        {
          "service": "ui.WindowHost",
          "provider": "Native GPU Surface",
          "behavior": "Opens OS window, presents frames at display refresh rate, forwards real pointer/key events",
          "tone": "live"
        }
      ],
      "outcome": "Interactive 60/120fps native desktop application."
    },
    {
      "id": "headless",
      "label": "Headless Unit Test",
      "provideCode": "let sh = ui.FakeShell {}\nlet w = ui.Window.headless(.Dark)",
      "layers": [
        {
          "service": "Window / Shell",
          "provider": "ui.Window.headless(.Dark) + ui.FakeShell",
          "behavior": "Runs full layout, style interning, hit-testing, and `ui.dispatch` in memory with no display server",
          "tone": "test"
        }
      ],
      "outcome": "Deterministic layout and state-transition tests inside `blood test`."
    },
    {
      "id": "perf-gate",
      "label": "Zero-Alloc Frame Gate",
      "provideCode": "w.invalidate()\nlet before = std.perf.heap_allocs()\n// render steady-state frame\nassert(std.perf.heap_allocs() == before)",
      "layers": [
        {
          "service": "Motion + Heap Counter",
          "provider": "w.prefer(.Instant) + std.perf.heap_allocs()",
          "behavior": "Warms two frames so arena/intern pools stabilize, then verifies the next frame performs 0 heap allocations",
          "tone": "test"
        }
      ],
      "outcome": "Catches accidental per-frame allocations in CI before they cause frame drops."
    }
  ]
}
```

To enforce zero steady-state frame allocations in a test, warm the headless window for **two frames** so initial scene buffers and glyph caches settle, call `w.invalidate()`, record `let before = std.perf.heap_allocs()`, render another frame, and assert `std.perf.heap_allocs() == before`. Remember that `std.perf.heap_allocs()` is a monotonic cumulative counter per thread—it never resets to zero—so always compare the delta across the measured frame window.

```blood title="src/prefs_app_tests.blood"
namespace app

test "prefs app steady-state frame allocates zero heap memory" {
    let sh = ui.FakeShell {}
    let w = ui.Window.headless(.Dark)
    w.prefer(.Instant)
    let state = Prefs {}

    // Warm two frames so retained scene buffers and text caches settle
    w.render_frame(state, draw)
    w.render_frame(state, draw)

    // Measure a fresh invalidated steady-state frame
    w.invalidate()
    let before = std.perf.heap_allocs()
    w.render_frame(state, draw)
    assert(std.perf.heap_allocs() == before)
}
```

Next, measure a small function and use what you learn to review a complete search tool.

## Check Your Understanding {#checkpoint-6-2}

```widget:quiz
{
  "type": "quiz",
  "title": "Native UI & TUI Checkpoint",
  "subtitle": "Verify your mental model of `pkg/ui`, `pkg/tui`, and headless frame testing.",
  "questions": [
    {
      "id": "q6-2-1",
      "kind": "concept",
      "prompt": "In `pkg/ui`, what is the difference between `ui.Box` and `ui.Style`?",
      "options": [
        { "id": "a", "label": "`ui.Box` controls layout (`w`, `h`, `gap`, `align`, `pad`); `ui.Style` owns interned visual presentation (`bg`, `hover_bg`, `pressed_bg`, `border`, `color`, `radius`, `transition`)." },
        { "id": "b", "label": "`ui.Box` is only for terminal UIs and `ui.Style` is only for desktop." },
        { "id": "c", "label": "`ui.Style` is cached permanently across frames while `ui.Box` is allocated on the heap every frame." }
      ],
      "correctId": "a",
      "explanation": "Separating layout (`ui.Box`) from interned visual styling (`ui.Style`) lets `pkg/ui` reuse styles cleanly via `v.style(...)` within a frame without mixing geometry and appearance. You should never cache a `StyleId` across frames."
    },
    {
      "id": "q6-2-2",
      "kind": "compile",
      "prompt": "What happens if you write `s.checked = !s.checked` inside `fn draw(s: Prefs, mut v: ui.View<Msg>)`?",
      "code": "fn draw(s: Prefs, mut v: ui.View<Msg>) {\n    s.checked = !s.checked\n    v.col(\"s\", ui.Box { gap: 8.0 }) { mut v =>\n        ui.kit.switch(mut v, \"s\", \"On\", s.checked, Msg.Flip, .Dark)\n    }\n}",
      "options": [
        { "id": "a", "label": "It compiles and toggles `s.checked` on every rendered frame." },
        { "id": "b", "label": "The compiler rejects it with `cannot_mutate_immutable_borrow` because `draw` takes `s` as a read-only borrow." },
        { "id": "c", "label": "It compiles, but traps at runtime during `ui.run`." }
      ],
      "correctId": "b",
      "explanation": "`draw` borrows state read-only (`s: Prefs`), enforcing unidirectional data flow at compile time. State mutations belong in `on(mut s: Prefs, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg>`."
    },
    {
      "id": "q6-2-3",
      "kind": "trace",
      "prompt": "You port a layout container from `pkg/ui` to `pkg/tui` and display an untrusted remote hostname inside it. Which two facts must you remember?",
      "options": [
        { "id": "a", "label": "`tui.Box` defaults to `width: .Hug, height: .Hug` (unlike `ui.Box`'s `w: .Fill, h: .Hug`), and external strings must be rendered with `v.text_untrusted`." },
        { "id": "b", "label": "`tui.Box` defaults to `width: .Fill, height: .Fill`, and `v.text` automatically strips ANSI escape codes." },
        { "id": "c", "label": "`pkg/tui` requires `allow_ffi: true` for ncurses, and `v.text_untrusted` is only for `pkg/ui`." }
      ],
      "correctId": "a",
      "explanation": "`pkg/tui` has zero C dependencies, defaults `tui.Box` to `width: .Hug, height: .Hug, align: .Stretch`, and requires `v.text_untrusted` for external strings to neutralize terminal escape hazards."
    }
  ]
}
```

```challenge
{
  "id": "ch-6-2",
  "filename": "src/prefs_app.blood",
  "prompt": "Complete the `on` handler so `Msg.Flip` toggles `s.checked`.",
  "starterCode": "fn on(mut s: Prefs, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg> {\n    match move msg {\n        Msg.Flip => s.checked = false,\n    }\n    move cmds\n}",
  "solutionCode": "fn on(mut s: Prefs, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg> {\n    match move msg {\n        Msg.Flip => s.checked = !s.checked,\n    }\n    move cmds\n}",
  "note": "Because `s` is passed as `mut s: Prefs`, `on` can mutate fields directly before the next retained-frame `draw`.",
  "passMessage": "The requested pattern matches. Test the full example locally.",
  "rules": [
    {
      "kind": "must_match",
      "pattern": "s\\.checked\\s*=\\s*!\\s*s\\.checked",
      "message": "Update the arm to `Msg.Flip => s.checked = !s.checked`."
    }
  ]
}
```
