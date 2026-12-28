import fs from 'node:fs';
import path from 'node:path';
import manifest from '../content/book.json' with { type: 'json' };
import glossary from '../content/glossary.json' with { type: 'json' };
import { loadBook } from '../src/lib/curriculum.ts';
import { runStaticBloodCheck } from '../src/lib/compilerEngine.ts';

function readSources(directory, extension) {
  const root = path.resolve(import.meta.dirname, '../content', directory);
  return Object.fromEntries(fs.readdirSync(root)
    .filter(file => file.endsWith(extension))
    .map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
}

const snippets = readSources('snippets', '.blood');
const files = readSources('chapters', '.md');
const { chapters, exercises } = loadBook(manifest, files, snippets, glossary);
const byId = new Map(chapters.map(chapter => [chapter.id, chapter]));
const problems = [];
const quizIds = new Set();
const challengeIds = new Set();
const used = new Set();
const widgetFields = {
  'memory-layout': 'items', 'memory-diagram': 'snapshots', 'compare-tabs': 'tabs',
  'effect-stack': 'modes', bloodscope: 'steps', quiz: 'questions',
  'state-machine': 'modes', 'derive-explorer': 'tabs',
};
let examples = 0;

function validateChapter(chapter, raw) {
  const check = (valid, message) => {
    if (!valid) problems.push(chapter.id + ': ' + message);
  };
  check(chapter.toc.length > 0, 'needs sections');
  check(chapter.blocks.some(b => b.type === 'quiz'), 'needs a quiz');
  for (const [, target, anchor] of raw.matchAll(/\]\(#ch\/([\w-]+)(?:\/([\w-]+))?\)/g)) {
    const dest = byId.get(target);
    check(dest && (!anchor || anchor === 'exercise' || dest.toc.some(h => h.id === anchor)),
      'broken link to ' + target + (anchor ? '/' + anchor : ''));
  }

  const edit = chapter.challenge;
  check(edit.id && !challengeIds.has(edit.id), 'missing or duplicate challenge ID ' + edit.id);
  challengeIds.add(edit.id);
  const commented = edit.solutionCode.split('\n').map(line => '// ' + line).join('\n');
  check(!edit.verify('').pass, 'accepts an empty edit');
  check(!edit.verify(commented).pass, 'accepts a commented solution');
  check(!edit.verify(edit.starterCode).pass, 'accepts the starter');
  check(edit.verify(edit.solutionCode).pass, 'rejects the reference solution');
  if (edit.solutionSnippet) used.add(edit.solutionSnippet);

  for (const block of chapter.blocks) {
    const field = widgetFields[block.type];
    if (field) check(Array.isArray(block[field]) && block[field].length, 'empty ' + block.type);
    if (block.type === 'table') {
      check(block.rows.every(row => row.length === block.headers.length),
        'wrong column count in ' + block.headers.join(' / '));
    }
    if (block.type === 'code') {
      examples++;
      check(block.code?.trim() && !/live verification/i.test(block.statusLabel), 'invalid code listing');
      if (block.snippet) used.add(block.snippet);
      else check(!/^func main\(/m.test(block.code ?? '') || block.compileError,
        'inline listing with func main is neither compiled nor marked as broken; move it to a snippet');
    }
    if (block.type !== 'quiz') continue;
    for (const question of block.questions) {
      check(question.id && !quizIds.has(question.id), 'missing or duplicate question ID ' + question.id);
      quizIds.add(question.id);
      const options = new Set(question.options.map(option => option.id));
      check(question.prompt?.trim() && question.explanation?.trim()
        && options.size >= 2 && options.size === question.options.length
        && options.has(question.correctId) && question.options.every(o => o.id && o.label?.trim()),
        'invalid question ' + question.id);
    }
  }
}

for (const entry of manifest.parts.flatMap(part => part.chapters)) {
  try {
    validateChapter(byId.get(entry.id), files[entry.file]);
  } catch (error) {
    problems.push(entry.file + ': ' + error.message);
  }
}
for (const [name, code] of Object.entries(snippets)) {
  if (!used.has(name)) problems.push('Unreferenced source ' + name);
  for (const diagnostic of runStaticBloodCheck(code)) {
    if (diagnostic.severity === 'error') problems.push(name + ': ' + diagnostic.message);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
} else {
  console.log('Content OK:', chapters.length, 'lessons across', manifest.parts.length, 'parts,',
    chapters.length - exercises.length, 'core and', exercises.length, 'optional,',
    Object.keys(snippets).length, 'source files,', examples, 'code blocks,',
    quizIds.size, 'questions,', challengeIds.size, 'edit exercises,', glossary.length, 'glossary entries.');
  console.log('Blood compiler verification is separate (npm run test:blood, npm run test:commands).');
}
