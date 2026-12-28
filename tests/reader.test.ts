import { describe, expect, it, vi } from 'vitest';
import { routeFor, practiced, searchBook } from '../src/lib/reader';
import { compilerBackends } from '../src/lib/compilerEngine';
import { parseChapterMarkdown } from '../src/lib/markdownLoader';
import type { Chapter } from '../src/types/book';
const chapter={id:'sample',title:'Borrowing values',label:'Borrowing values',subtitle:'Read access',toc:[{id:'borrow',label:'Borrow'}],blocks:[{type:'heading',id:'borrow',title:'Borrow',level:2},{type:'prose',paragraphs:['An owner can lend a view.']}]} as Chapter;
describe('reader state',()=>{
it('preserves nested chapter anchors',()=>expect(routeFor('#ch/sample/borrow',[chapter])).toMatchObject({mode:'docs',anchor:'borrow',page:chapter}));
it('rejects unknown chapter anchors',()=>expect(routeFor('#ch/sample/nope',[chapter]).anchor).toBeUndefined());
it('falls back for invalid routes',()=>expect(routeFor('#bad',[chapter]).mode).toBe('home'));
it('filters stale and duplicate progress',()=>expect(practiced('["sample","sample","old"]',[chapter])).toEqual(['sample']));
it('handles corrupt progress',()=>expect(practiced('{broken',[chapter])).toEqual([]));
it('finds concept in full text with section context',()=>expect(searchBook([chapter],'lend')[0]).toMatchObject({page:chapter,section:'borrow'}));
});
describe('checker truthfulness',()=>{
it('labels browser output as lint',async()=>expect(await compilerBackends['browser-static'].check('nonsense')).toMatchObject({verification:'lint'}));
it('does not turn an offline bridge into a pass',async()=>{vi.stubGlobal('fetch',vi.fn().mockRejectedValue(Error('offline')));try{expect(await compilerBackends['local-bridge'].check('nonsense')).toMatchObject({verification:'unavailable',passed:false})}finally{vi.unstubAllGlobals()}});
it('executes valid Blood code in WebAssembly and catches failing assertions',async()=>{
  expect(await compilerBackends.wasm.check('namespace t\ntest "ok" { assert 2 + 2 == 4 }')).toMatchObject({verification:'wasm',passed:true});
  expect(await compilerBackends.wasm.check('namespace t\ntest "bad" { assert 2 + 2 == 5 }')).toMatchObject({verification:'wasm',passed:false});
});
it('rejects malformed content',()=>expect(()=>parseChapterMarkdown('missing frontmatter',{id:'x',label:'x',partNumber:'1',partTitle:'p',sectionNumber:'1.1',sourceFile:'x'},{})).toThrow());
});
