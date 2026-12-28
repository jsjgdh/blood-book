# Contributing to The Blood Book

## Add a lesson

1. Start with one observable outcome, such as “predict which test fails when a line is empty.” Copy a small chapter such as `content/chapters/lesson-terminal-files.md`. Keep the `title`, `subtitle` and `readTime` fields. Use a unique `##` heading for each section.
2. Register the Markdown file in `content/book.json` under its part. Use a stable lowercase `id` with hyphens, a short `label` and the next `section` in reading order. Numbering begins at `1.1`. Renumber subsequent sections when inserting a lesson. A `prerequisite` must reference an earlier lesson.
3. For an optional lesson, add a `practice` entry with the lesson ID as `id` and a core lesson ID as `chapter`. Core readers can skip the optional lesson, so define essential vocabulary on the core path.
4. Give readers a prediction to make. Trace the example one step at a time, demonstrate one likely mistake and explain the recovery. End with an independent variation they can try without copying the answer.
5. Add a quiz and one repair challenge. Give every question and challenge its own stable ID. Check the new lesson on both paths and at phone width.

Use `[a descriptive label](#ch/first-test)` for a chapter link. To link to a section, append its heading ID after a slash. You can set a permanent target with `## Your heading {#your-id}`. Add unfamiliar terms to `content/glossary.json` with a valid `chapterId`.

## Keep examples in sync

Store a complete source file under `content/snippets/`. Reference it in the chapter using an empty fence.

````md
```blood snippet="hello.blood"
```
````

A `blood` fence with an inline body is for a fragment. A `terminal` fence shows shell commands or output. Keep deliberately incorrect code out of the standalone source directory. Prefer a named test that checks both the ordinary case and a boundary. Use `npm run test:blood -- hello.blood` to check just that file.

A `widget:quiz` fence contains JSON with `type` set to `quiz` and a `questions` array. Include at least two distinct answer IDs per question, exactly one matching `correctId`, and an explanation of how to reach the answer.

A `challenge` fence contains JSON. Keep the intentionally broken version in `starterCode`. Reference a complete solution with `solutionSnippet` or provide an inline `solutionCode`, never both. Use `match_solution` only for a tightly specified repair. It compares tokens by line, ignoring indentation, blank lines and line comments. Quoted spaces matter. For broader exercises, use targeted `must_match`, `must_not_match` or `order_before` rules and explain what they inspect. A matching pattern cannot establish program behavior.

## Where to make changes

| Area | Files |
| --- | --- |
| Reading order, optional practice and glossary | `content/book.json`, `content/glossary.json` |
| Shared content parsing and consistency | `src/lib/markdownLoader.ts`, `src/lib/curriculum.ts` |
| Vite content imports | `src/lib/bookData.ts` |
| Navigation, search and persistence | `src/lib/reader.ts`, `src/App.tsx` |
| Presentation and interactive blocks | `src/components/`, `src/styles/` |
| Static feedback and compiler adapter | `src/lib/compilerEngine.ts`, `scripts/blood-runner.mjs` |
| Release checks and portable edition | `scripts/validate-book.mjs`, `scripts/browser.mjs`, `scripts/offline.mjs` |
| Regression tests | `tests/` |

## Before review

Run `npm run build` and `npm run test:browser`. Run the compiler suite for trusted examples with a matching toolchain. Report skipped checks and any platform limits, especially native UI dependencies. Review the rendered instructions from a clean browser profile. Confirm the reader can complete each step using only the tools and concepts already introduced.
