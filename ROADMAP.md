# Release roadmap

The current edition targets Blood 0.0.25. A successful reader build establishes that the book loads and its learning interactions work. Compiler verification and learner outcomes need separate evidence.

## Where the book stands (28 December 2026)

| Item | Count |
| --- | --- |
| Lessons | 104 across 15 parts (48 core, 56 optional) |
| Words | About 166,000 |
| Standalone examples | 92, all passing `blood check` on 0.0.25 |
| Code blocks | 448 |
| Quiz questions | 312 |
| Repair exercises | 104 |
| Glossary entries | 103 |

The 92 standalone examples now pass the pinned compiler, including tests for the examples that use the file system, `sql`, `http`, `abi` and `ui`. The suite runs host-effect examples natively, because the VM refuses host effects.

What is still not verified:

- Inline fragments, challenge starters and deliberately broken listings are outside the compiler suite.
- Only the examples are checked, not the chapter instructions that tell a reader what to type.
- No reader has been observed following the core path alone.

The content is uneven. Part 9 has two lessons, part 14 has three, part 12 has four and part 7 has five. There are no appendices.

## Plan to reach Rust Book parity

### 1. Finish verification coverage

- Compile the inline `blood` fences that are complete programs, not fragments.
- Compile each challenge starter after applying its reference solution, and refuse starters that fail for an unrelated reason.
- Add a check that every command shown in a `terminal` fence exists in the pinned compiler.
- Run the suite on Linux and macOS in the release workflow. Record the platform, exact version and skipped files.

### 2. Close the teaching gaps

Add lessons so that every part teaches a complete skill:

| Part | Needs |
| --- | --- |
| 07 Failure | A full propagation project: a config loader that reports which key failed and where |
| 09 Generics and traits | Trait methods and default methods, bounds on structs and enums, operator traits, generic data structures |
| 12 Concurrency | Channels and message passing, cancellation deadlines, scope failure, parallel map with a bounded pool |
| 14 Data and Web | A complete request path: route, decode, validate, query, respond; migrations and transactions |
| 15 Applications | WebAssembly target in the browser reader, not only a native window |

Add one continuous project thread across the core path, the way the Rust Book builds the guessing game and then minigrep. The current capstone arrives at lesson 15.4. Start the search tool at part 5 and grow it in each part.

### 3. Add the reference appendices

- A: Keywords and reserved words.
- B: Operators, precedence and associativity.
- C: `@derive` list with the trait each one generates.
- D: Diagnostic codes, message and the usual fix.
- E: Package, workspace and toolchain layout.
- F: `std` and first-party package map.

Each appendix gets a generated table where the compiler can supply the data, so it cannot drift.

### 4. Run code in the browser with WebAssembly

The playground currently uses a static checker. It cannot prove behaviour.

- Build each std-only snippet with `blood build --target wasm` during the content build, cache the module, and run it in the reader.
- Keep the static checker as the fallback for snippets that need host effects or first-party packages.
- Show the real exit status and output. Do not label a static check as a run.
- Keep the portable HTML edition working: no network, no compiler download.

### 5. Verify the teaching

- Watch a first-time programmer use installation, the first failing assertion and the guessing game.
- Give a second reader the core path alone. Find accidental dependencies on optional lessons.
- Ask a reader to extend the counting project to ignore blank lines and write a failing test first.

### 6. Design polish

Small, after the content work:

- A breadcrumb in the header (`part / section / lesson`).
- A chapter filter in the sidebar with `/` as the shortcut.
- The current chapter's sections shown inside the sidebar.
- One code panel per listing with tabs for `main`, `test`, failing variant and output.
- Previous and next arrows at the page edges, not only below the lesson.

The reference screenshot shows these patterns. Keep the existing type, colour and spacing system; change the structure, not the identity.

## 1. Verify the examples against Blood

- ~~Run `npm run test:blood` with the pinned compiler and matching standard library.~~ Done for 92 files on 0.0.25: 92 passed. Repeat on Linux and macOS.
- Resolve any packaging differences for the native UI example. The `ui` dependency now declares `allow_ffi` and its callback, and the example passes `check`.
- Build and run the final search tool on a real fixture directory. Check empty files, no matches, multiple matches and unreadable paths against the chapter's stated behavior.
- Add a compiler job on a trusted runner with a reproducible toolchain. Keep the reader checks independent.

## 2. Test the teaching sequence

- Watch a first-time programmer work through installation, the first failing assertion and the guessing game. Record where they need an unexplained term or an extra command.
- Give a second reader the core path alone. Look for accidental dependencies on optional lessons, especially before ownership, effects and concurrency.
- Have readers transfer a skill to unfamiliar input. For example, ask them to extend the counting project to ignore blank lines and write a failing test first.

## 3. Improve feedback and accessibility

- Add behavior-based checks for open-ended project tasks once a constrained execution environment is available. Keep offline edit checks usable.
- Review focus order, diagram alternatives, keyboard use and screen reader announcements with assistive technology.
- Test large text and printing across browsers. Add regression coverage for any lost headings, code or navigation controls.
