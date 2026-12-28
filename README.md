# The Blood Book

Learn Blood by tracing small programs, fixing mistakes and building a command-line search tool. The examples target Blood 0.0.25. The language is changing, so compare the output of `blood --version` with `specVersion` in `content/book.json`.

## Read the book

Open `dist/Blood-Book.html` directly in a browser after a build. The portable edition contains the lessons, code, artwork and exercises. Reading and the built-in edit checks work offline. External references and compiler downloads require a connection.

- **First time programming?** Choose the full path. Start with the hikers in `Reading your first program`, predict each result, then try the repair before revealing the answer. The first three lessons require no Blood installation.
- **Already write code?** Choose the core path. It covers 59 lessons across 16 chapters. Switch back to the full path for 56 additional lessons on individual skills.
- **Looking something up?** Open search with `/` or `Ctrl+K`. Use the glossary for definitions and the error lab to practice reading diagnostics.

Progress, quiz choices, drafts and notes use browser storage when available. Storage can differ across browsers, profiles, file locations and web addresses. Export important notes before moving the book or clearing site data.

## Work on the reader

Use Node.js 22.18 or newer and npm. From this folder run the following commands.

```sh
npm ci
npm run dev
```

Open [the development reader](http://127.0.0.1:5173). The book builds independently of the compiler source tree.

| Command | What it checks or builds |
| --- | --- |
| `npm run validate` | Curriculum order, links, widgets, quiz answers, exercises, source references and selected syntax rules |
| `npm test` | Parser, curriculum, reader state, search and exercise feedback |
| `npm run build` | Validation, unit tests, TypeScript, production site and standalone HTML |
| `npm run preview` | Serve the built web edition |
| `npm run test:browser` | Open the build in Chromium, check every lesson at desktop and phone widths and exercise reader interactions |
| `npm run test:blood -- hello.blood` | Check one trusted example with the pinned compiler |
| `npm run test:blood` | Check every standalone source file and run VM tests where present |
| `npm run check:full` | Build, browser checks and the separate compiler suite |

Browser tests need an installed Chrome, Edge or Chromium executable. Set `BROWSER_BIN` to its full path if detection fails. The GitHub workflow builds the book and runs browser tests. It does not install Blood.

## What a passing check means

A reader exercise checks a requested edit. The playground's static checker recognizes a limited set of common mistakes. Neither executes Blood or proves that a general solution is correct.

For compiler verification install the matching [Blood toolchain](https://github.com/anomalyco/blood) on your path or set `BLOOD_BIN` to the executable. The test runner creates a temporary package per source file, calls `blood check` and runs the file's named tests. Pure tests use the VM; examples that need the file system, `sql`, `http`, `abi` or `ui` get their manifest lines and run natively, because the VM refuses host effects. Inline fragments and deliberately broken exercises are outside this suite. Exit code 2 means the required compiler was unavailable.

For a live compiler check, start `npm run bridge` in a second terminal while using the development or preview site. It listens on `127.0.0.1:4099` and accepts the local reader on ports 5173 and 4173. It checks code without running the tests. This feature is unavailable from the standalone HTML file. Use only trusted code and stop the bridge when finished. Temporary directories do not sandbox the compiler.

See [Contributing](CONTRIBUTING.md) for the lesson format and [Roadmap](ROADMAP.md) for remaining verification and teaching work.

## License

This project is dual-licensed under the [MIT](https://opensource.org/licenses/MIT) and [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). See [LICENSE](LICENSE) for details.
