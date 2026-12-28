---
title: Terminal UIs with `pkg/tui` & `pkg/terminal`
subtitle: Build fast, flicker-free, zero-C terminal applications with retained cell layouts, virtualized lists, and escape-sequence safety.
readTime: 14 MIN READ
---

## Why Programmers Love Terminal Interfaces {#tui-why}

A great terminal UI starts in milliseconds, runs over SSH without a GPU, responds to every keystroke immediately, and composes cleanly with the rest of your developer toolchain. In most systems languages, reaching that level of polish means wrapping `ncurses` over C FFI or manually writing raw ANSI escape codes into a byte buffer.

Blood ships first-class terminal UI packages right alongside its desktop UI kit—with **zero C dependencies**. Every package in the UI family shares `pkg/ui/tokens` for color tokens, terminal-aware display width (`s.str_width()`), middle or end truncation (`ui.tokens.fit(s, width, .Middle)`), and line wrapping (`ui.tokens.wrap_break(...)`).

| Package | Abstraction level | C / GPU deps | Best for |
| --- | --- | --- | --- |
| `pkg/terminal` | Low-level cell screen (`terminal.Screen`), raw key events, minimal diff flushing | Zero | Custom text editors, hex viewers, bespoke renderers |
| `pkg/tui` | Retained-frame cell layout (`tui.Box`, `View<Msg>`, focus, `tui.VList`, `TestApp`) | Zero | Dashboards, log viewers, interactive CLI tools |
| `pkg/ui` | Native GPU-accelerated desktop, iOS, and WebAssembly windows | Native GPU / FFI | Rich graphical desktop and mobile applications |

If you already know the `draw` / `on` architecture from `pkg/ui`, you already know 90% of `pkg/tui`. The difference is that coordinates are whole-cell integers (columns and rows) and the output channel is a stream of minimal terminal diffs rather than GPU draw calls.

## The Retained-Frame State Machine {#tui-architecture}

### Model, Update, and Draw {#tui-model-update-draw}

A `pkg/tui` application separates pure state transitions from cell layout:

- **Model**: a plain `struct` holding your active pane, filter query, selection index, or unread counters.
- **Update (`on`)**: receives an exclusive `mut` borrow of your model and an owned `move msg`, returning or applying the next state deterministically.
- **Draw (`draw`)**: borrows your model read-only and declares the frame's cell layout using `defer`-scoped trailing blocks (`v.col`, `v.row`, `v.box`, `v.scroll`, `v.overlay`, `v.rich`) and leaves (`v.text`, `v.text_untrusted`, `v.span`, `v.button`, `v.canvas`, `v.input_box`).

Because state transitions are pure functions over plain data, you can test navigation, unread-counter clearing, and pane switching directly with inline `test` blocks—no PTY, no terminal emulator, and no flaky sleeps required.

```blood snippet="terminal_ui.blood"
```

### Compile-Time Guardrails in `draw` {#tui-draw-guardrails}

Because `draw` receives your model as a read-only borrow, Blood enforces unidirectional data flow at compile time. Trying to mutate `model.unread` directly while building the layout fails before your program ever links:

```blood title="bad_tui_draw.blood" status="compile-error"
namespace bad_tui_draw

@derive(Copy, Eq)
pub enum Msg { SwitchPane }

@derive(Copy, Eq)
pub struct StatusModel {
    pub unread: u64
}

fn draw(model: StatusModel, mut v: tui.View<Msg>) {
    // Error: cannot mutate `model` through a read-only borrow!
    model.unread = 0
    v.col(tui.Box { width: .Fill, height: .Fill }) { v =>
        v.text("Unread: ${model.unread}")
    }
}
```

To change state in response to user input, attach an event handler such as `v.on_click(move Msg.SwitchPane)` or `v.on_hover(...)` inside or immediately after a block, and perform the mutation inside `on(mut model, move msg)`.

## Layout Defaults, Keying, and Focus {#tui-layout-keys}

### `tui.Box` vs. `ui.Box` {#tui-box-vs-ui-box}

Watch one important difference when moving between desktop `pkg/ui` and terminal `pkg/tui`:

| Property | `ui.Box` (`pkg/ui`) | `tui.Box` (`pkg/tui`) |
| --- | --- | --- |
| **Default width** | `w: .Fill` | `width: .Hug` |
| **Default height** | `h: .Hug` | `height: .Hug` |
| **Default cross-axis align** | `align: .Start` | `align: .Stretch` |
| **Empty defaults** | Pass `ui.Box {}` or field overrides | Flat `Copy` options; omit empty `tui.Box {}` when defaults fit |
| **Container keys** | Required on containers (`v.col("id", ...)`) | Optional on plain layout containers; required on stateful leaves |

In `pkg/tui`, containers also skip filling an unset background that already matches their parent. Keep an explicit `background:` only when a child can overlap an earlier sibling or an overflowing `Row`. Inside `v.rich`, `v.span` inherits foreground and background colors and ORs text attributes cleanly.

### When Layout Containers Need Explicit Keys {#tui-keying}

Stateful leaves—`v.scroll`, `v.overlay`, `v.button`, and `v.canvas`—always require an explicit `key: str` so scroll offsets, press states, and keyboard focus survive across frames.

Plain layout containers (`v.col`, `v.row`, `v.box`) do not require a key. However, if a container sets `focusable: true` or `hover_background`, `pkg/tui` derives an automatic `Id` from its sibling position. Whenever sibling containers of that kind can appear or disappear dynamically before it, switch to `*_keyed` (or wrap dynamic sections in `v.keyed` / `v.indexed`) so focus and hover state stay attached to the logical item instead of shifting to its neighbor.

```deep-dive label="HOVER UNDER KEYED SCOPES" title="Checking hover state inside `v.keyed` and `v.indexed`"
Directly under `v.keyed` or `v.indexed`, `v.scope_hovered()` returns `false` because the keying wrapper introduces an intermediate scope. Query the child explicitly with `v.is_hovered(v.child_id(k))` or `v.is_hovered_exact(...)` instead. Also note that `to_scroll` and `to_overlay` drop `hover_background`, and `v.on_backdrop_click` is valid on overlays only.
```

## Terminal Security: Neutralizing Escape Hazards {#tui-security}

In a graphical desktop window, untrusted text is shaped into pixels—it cannot send commands back to the operating system. In a terminal, however, untrusted strings from log files, git commit messages, filenames, or HTTP headers can embed raw ANSI escape sequences:

- **OSC 52 (`\x1b]52;...`)**: silently overwrites the user's system clipboard.
- **OSC 0 / OSC 2**: spoofs the terminal window title.
- **CSI cursor movement (`\x1b[2J`, `\x1b[H`)**: corrupts or clears your UI layout and hides malicious output.

Blood makes terminal safety explicit at the API boundary:

- Call `v.text(...)` **only** for static labels and formatted numbers you control.
- Always call `v.text_untrusted(line)` for external data—files, environment variables, usernames, hostnames, or network payloads.
- When pre-processing strings outside `draw` (for example, in a log ingestion pipeline or search index), inspect or scrub them directly with `terminal.has_term_hazard(s)` and `terminal.sanitize(s)`.

```blood title="src/safe_log_row.blood"
namespace log_viewer

@derive(Copy, Eq)
pub enum Msg { SelectRow(u64) }

pub fn draw_log_row(index: u64, raw_line: str, mut v: tui.View<Msg>) {
    v.row(tui.Box { width: .Fill, gap: 1 }) { v =>
        // Static prefix we control: `v.text` is safe
        v.text("${index}:")
        // External log payload: ALWAYS neutralize escape sequences
        v.text_untrusted(raw_line)
    }
}
```

## Scaling to 100,000 Lines with `tui.VList` {#tui-vlist}

If you push 100,000 log lines directly into a `v.col`, every frame has to lay out 100,000 rows even though a terminal window rarely shows more than 40 to 80 rows at once.

Instead, store variable-height row metadata in `tui.VList.new(cap)` (`push`, `prepend`, `set_height`), ask `visible_range(viewport_h, overscan)` for the active slice `first..end` plus `offset_y`, and mount **only** those visible rows inside `v.scroll` shifted by `vr.offset_y - vr.first_y`.

```blood title="src/virtual_logs.blood"
namespace log_viewer

pub fn draw_virtual_logs(
    lines: [str],
    vlist: tui.VList,
    viewport_h: u32,
    mut v: tui.View<Msg>
) {
    let vr = vlist.visible_range(viewport_h, 4)
    v.scroll("log-scroll", tui.Box { width: .Fill, height: .Fill }) { v =>
        v.col(tui.Box { width: .Fill, pad_top: vr.offset_y - vr.first_y }) { v =>
            let idx = vr.first
            while idx < vr.end {
                v.text_untrusted(lines[idx])
                idx += 1
            }
        }
    }
}
```

```deep-dive label="VIRTUALIZED LOG VIEWERS" title="Constant frame time from 100 lines to 100,000"
Because `tui.VList` only mounts `vr.first..vr.end` plus a small `overscan` buffer, your layout and cell-diff cost scales with the terminal's viewport height rather than total log length. Paired with `pkg/terminal`'s minimal diff flusher (which writes `0` bytes when a frame is unchanged), scrolling a 100,000-line log feels instantaneous even over a slow SSH connection.
```

## Production Loop vs. Headless `tui.TestApp` {#tui-runtime-testing}

### Driving a Real Terminal {#tui-production-loop}

In production, construct a runtime with `tui.Runtime.new<Msg>(cols, rows, theme, caps, cfg)` and hand control to `tui.run(mut rt, mut state, config, wch, rx_ch, draw, on, on_event)`. If you are embedding `pkg/tui` inside a custom event loop, you can drive the four phases manually:

1. Read input bytes with `rt.poll_host` and `rt.step_bytes` (respecting `rt.keys.wait_deadline` for escape-sequence disambiguation).
2. Route key, mouse, and resize events via `rt.route_event`.
3. Render the next cell grid with `rt.render(now_ns, draw)` (keep `draw` pure and repeatable).
4. Emit only changed cells via `rt.flush(mut h)`.

If you drop down to `pkg/terminal` directly without `pkg/tui`, manage a `terminal.Screen.new(look, cols, rows)`: call `u.keys_from_start()` before each read, drain `u.read_event(input)` until `terminal.Event.None`, compute timeouts with `u.wait_deadline(app_deadline)`, and call `let bytes = u.present(rev)` followed by `h.show(mut u, bytes)` on every turn (`bytes` is `0` when nothing changed).

### Headless Testing in CI {#tui-headless-testing}

In tests, `tui.TestApp` renders your `draw` and `on` functions into an in-memory cell grid. You can inject synthetic keystrokes, assert exact rendered text on specific rows, verify focus traversal, and check that hostile ANSI sequences were neutralized—all inside `blood test` without opening a TTY.

```terminal title="Run TUI tests headlessly"
$ blood test --engine vm
  test "switching panes clears unread count" ... ok
  test "sanitizes ANSI escape hazards" ... ok
$ blood check
  ok (0 warnings)
```

## Checkpoint {#tui-checkpoint}

```widget:quiz
{
  "type": "quiz",
  "title": "Check your terminal UI instincts",
  "subtitle": "Verify layout, safety, and performance rules in `pkg/tui`.",
  "questions": [
    {
      "id": "tui-0",
      "kind": "concept",
      "prompt": "You are displaying lines read from an arbitrary user log file inside a `pkg/tui` pane. Which leaf should you call?",
      "options": [
        { "id": "a", "label": "`v.text_untrusted(line)`" },
        { "id": "b", "label": "`v.text(line)`" },
        { "id": "c", "label": "`Stdio.write_out(line)` inside `draw`" }
      ],
      "correctId": "a",
      "explanation": "`v.text_untrusted` neutralizes embedded terminal escape sequences so hostile log lines cannot hijack the user's terminal."
    },
    {
      "id": "tui-1",
      "kind": "concept",
      "prompt": "Why does `pkg/tui` work cleanly over SSH and in minimal Linux containers?",
      "options": [
        { "id": "a", "label": "It bundles an embedded web browser." },
        { "id": "b", "label": "It is pure Blood over `pkg/terminal` with zero C or GPU dependencies." },
        { "id": "c", "label": "It requires X11 forwarding." }
      ],
      "correctId": "b",
      "explanation": "`pkg/tui` builds on slab-free `pkg/terminal` with whole-cell integer layout and zero C/GPU dependencies."
    },
    {
      "id": "tui-2",
      "kind": "concept",
      "prompt": "Which data structure lets a `pkg/tui` log viewer scroll smoothly through tens of thousands of variable-height lines?",
      "options": [
        { "id": "a", "label": "`tui.VList` with `visible_range(viewport_h, overscan)`" },
        { "id": "b", "label": "Creating one `v.overlay` per line" },
        { "id": "c", "label": "Re-reading the file from disk on every keypress" }
      ],
      "correctId": "a",
      "explanation": "`tui.VList` computes only the visible slice (`first..end`) and offset so layout cost scales with viewport height, not total log size."
    }
  ]
}
```

```challenge
{
  "id": "edit-terminal-ui",
  "filename": "terminal_ui.blood",
  "prompt": "Fix `next_pane` so switching panes resets `unread` to `0` instead of preserving `model.unread`.",
  "starterCode": "namespace terminal_ui\n\n@derive(Copy, Eq)\npub enum Pane {\n    Logs\n    Metrics\n}\n\n@derive(Copy, Eq)\npub struct StatusModel {\n    pub active: Pane\n    pub unread: u64\n}\n\npub fn next_pane(model: StatusModel) -> StatusModel {\n    let pane = match model.active {\n        .Logs => Pane.Metrics\n        .Metrics => Pane.Logs\n    }\n    StatusModel { active: pane, unread: model.unread }\n}\n\ntest \"switching panes clears unread count\" {\n    let state = StatusModel { active: .Logs, unread: 4 }\n    let updated = next_pane(state)\n    assert updated.active == .Metrics\n    assert updated.unread == 0\n}",
  "solutionSnippet": "terminal_ui.blood",
  "note": "Change `unread: model.unread` to `unread: 0` in the returned `StatusModel`.",
  "hints": [
    "Look at the return expression of `next_pane`: `StatusModel { active: pane, unread: model.unread }`.",
    "Replace `model.unread` with `0` so the assertion `assert updated.unread == 0` passes."
  ],
  "tests": "blood test terminal_ui.blood",
  "passMessage": "Pane transitions now clear unread notifications cleanly.",
  "rules": [
    {
      "kind": "match_solution",
      "message": "Set `unread: 0` in `next_pane` and keep the rest of the listing intact."
    }
  ]
}
```
