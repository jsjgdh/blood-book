import manifest from '../../content/book.json';
import glossary from '../../content/glossary.json';
import type { GlossaryTerm } from '../types/book';
import { loadBook } from './curriculum';

function byName(files: Record<string,string>) {
  return Object.fromEntries(Object.entries(files).map(([path,text])=>[path.split('/').pop()!,text]));
}
const files = byName(import.meta.glob<string>('/content/chapters/*.md', { query:'?raw', import:'default', eager:true }));
export const snippetMap = byName(import.meta.glob<string>('/content/snippets/*.blood', { query:'?raw', import:'default', eager:true }));
export const glossaryTerms = glossary as GlossaryTerm[];
export const bookMeta = manifest;
export const { chapters, partGroups, exercises, pages } = loadBook(manifest, files, snippetMap, glossaryTerms);
