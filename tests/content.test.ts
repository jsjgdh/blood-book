import { describe, expect, it } from 'vitest';
import { loadBook } from '../src/lib/curriculum';
import { parseChapterMarkdown } from '../src/lib/markdownLoader';
import { runStaticBloodCheck } from '../src/lib/compilerEngine';

const meta = {
  id: 'first', label: 'First', partNumber: '01', partTitle: 'Introduction',
  sectionNumber: '1.1', sourceFile: 'first.md',
};
const header = '---\ntitle: First\nsubtitle: Example\nreadTime: 2 MIN READ\n---\n## Check\n';
const snippets = { 'first.blood': 'let s = "hello  // world"\nassert s == s\n' };
const exercise = {
  id: 'fix-first', filename: 'first.blood', prompt: 'Repair the assertion',
  starterCode: 'assert false', solutionSnippet: 'first.blood', note: 'Try it',
  passMessage: 'Correct', rules: [{kind:'match_solution', message:'Check the repair'}],
};
const source = header + '```blood snippet="first.blood"\n```\n```challenge\n' + JSON.stringify(exercise) + '\n```\n';
const parse = (raw: string) => parseChapterMarkdown(raw, meta, snippets);

describe('lesson authoring', () => {
  it('shares the listing with the solution on Windows and Unix', () => {
    const chapter = parse(source.replaceAll('\n','\r\n'));
    expect(chapter.blocks.find(b => b.type === 'code')).toMatchObject({code: chapter.challenge.solutionCode});
    expect(chapter.challenge.solutionCode).toBe(snippets['first.blood'].trimEnd());
  });
  it.each([
    ['```widget:unknown\n{"type":"unknown"}\n```', /Invalid widget/],
    ['```terminal\nblood test', /unclosed fence/],
    ['```blood snippet="missing.blood"\n```', /missing snippet/],
    ['```blood snippet="first.blood"\nlet x = 1\n```', /ambiguous snippet/],
    ['## Check', /duplicate heading/],
  ] as const)('rejects malformed block %s', (block, error) => {
    expect(() => parse(header + block)).toThrow(error);
  });
  it('rejects missing solution files', () => {
    expect(() => parse(source.replace('"solutionSnippet":"first.blood"', '"solutionSnippet":"lost.blood"'))).toThrow(/solution/);
  });
  it('rejects prerequisites that appear too late and repeated IDs', () => {
    const first = { id:'first', label:'First', section:'1.1', file:'first.md' };
    const files = { 'first.md':source, 'next.md':source };
    const load = (chapters: (typeof first & {prerequisite?:string})[]) => loadBook({
      parts:[{number:'01', title:'Start', chapters}], practice:[],
    }, files, snippets, []);
    expect(() => load([{...first, prerequisite:'next'}])).toThrow(/Prerequisite/);
    expect(() => load([first, {...first, section:'1.2',file:'next.md'}])).toThrow(/duplicate chapter/);
  });
});

describe('short edit feedback', () => {
  const { verify, solutionCode } = parse(source).challenge;
  it('accepts indentation, blank lines and trailing comments', () => {
    expect(verify(' let s="hello  // world" // explanation\r\n\r\n assert s==s').pass).toBe(true);
  });
  it('preserves quoted whitespace, statement boundaries and compound operators', () => {
    for (const wrong of [solutionCode.replace('  ', ' '), solutionCode.replace('\n', ' '),
      solutionCode.replace('==', '= ='), solutionCode + '\nassert false']) {
      expect(verify(wrong).pass).toBe(false);
    }
  });
  it('refuses unsupported rule types', () => {
    expect(() => parse(source.replace('match_solution','invalid')).challenge.verify('test')).toThrow(/Invalid challenge rule/);
  });
  it('ignores comment markers and keywords inside quoted text', () => {
    const result = runStaticBloodCheck('let s = "// let mut /* */" // let mut\nlet mut x = 2');
    expect(result.filter(d => d.severity === 'error')).toMatchObject([{code:'unexpected_let_mut',line:2}]);
  });
});
