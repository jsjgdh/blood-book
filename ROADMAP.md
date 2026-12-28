# Release roadmap

The current edition targets Blood 0.0.25. A successful reader build establishes that the book loads and its learning interactions work. Compiler verification and learner outcomes need separate evidence.

## Where the book stands (28 December 2026)

| Item | Count |
| --- | --- |
| Lessons | 112 across 15 parts (56 core, 56 optional) |
| Standalone examples | 100, all passing `blood check` on 0.0.25 |
| Broken listings | 124, all refused by 0.0.25 with the named code |
| Commands in terminal listings | 110, all present in 0.0.25 |
| Code blocks | 486 |
| Quiz questions | 336 |
| Repair exercises | 112 |
| Glossary entries | 103 |

The 92 standalone examples now pass the pinned compiler, including tests for the examples that use the file system, `sql`, `http`, `abi` and `ui`. The suite runs host-effect examples natively, because the VM refuses host effects.

Verification now covers three more shapes:

- `npm run test:commands` asks the compiler about every verb, subcommand and flag in a terminal listing.
- `npm run test:broken` compiles every listing marked `status="compile-error"` and fails if the compiler accepts it. It found four lessons that claimed a refusal the compiler does not make; all four are fixed.
- The validator refuses an inline listing with `func main` that is not a snippet, so a full program cannot escape the compiler suite.

What is still not verified:

- Inline fragments and challenge starters are outside the compiler suite. Challenge starters are fragments by design.
- Only the examples are checked, not the chapter instructions that tell a reader what to type.
- No reader has been observed following the core path alone.

The content is uneven. Part 14 has three lessons and part 15 has seven. There are no appendices. Parts 7, 9 and 12 were filled out in this edition.

## Plan to reach Rust Book parity

### 1. Finish verification coverage

- ~~Add a check that every command shown in a `terminal` fence exists in the pinned compiler.~~ Done (`npm run test:commands`).
- ~~Compile the deliberately broken listings and refuse one the compiler accepts.~~ Done (`npm run test:broken`).
- ~~Keep a full program out of an inline fence.~~ Done in the validator.
- The compiler suite already checks every challenge solution and refuses every starter (`scripts/validate-book.mjs`).
- Run the suite on Linux and macOS in the release workflow. Record the platform, exact version and skipped files. **Open.**

### 2. Close the teaching gaps

Add lessons so that every part teaches a complete skill:

| Part | Needs |
| --- | --- |
| ~~07 Failure~~ | ~~A full propagation project~~ Done: 7.6 config loader that names the failing key |
| ~~09 Generics and traits~~ | ~~Trait methods with default bodies, bounds on impl blocks, a generic data structure~~ Done: 9.3 to 9.5. No operator traits: 0.0.25 has no `std.Add` |
| ~~12 Concurrency~~ | ~~Channels, deadlines, scope failure, parallel map~~ Done: 12.5 to 12.8 |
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
