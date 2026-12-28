import { parseChapterMarkdown } from './markdownLoader.ts';
import type { Chapter, GlossaryTerm } from '../types/book.ts';

interface Manifest {
  parts: { number: string; title: string; chapters: {id: string; label: string; section: string; file: string; prerequisite?: string}[] }[];
  practice: {id: string; chapter: string}[];
}

export function loadBook(manifest: Manifest, files: Record<string, string>, snippets: Record<string,string>, glossary: GlossaryTerm[]) {
  const ids = new Set<string>();
  const sources = new Set<string>();
  const read = (id: string, file: string, section: string, label: string, partNumber: string, partTitle: string) => {
    if (!files[file] || sources.has(file)) throw Error('Missing or repeated chapter file ' + file);
    if (!/^[a-z0-9-]+$/.test(id) || ids.has(id)) throw Error('Invalid or duplicate chapter ' + id);
    ids.add(id);
    sources.add(file);
    try {
      const chapter = parseChapterMarkdown(files[file], {
        id, label, partNumber, partTitle, sectionNumber: section, sourceFile: 'content/chapters/'+file
      }, snippets);
      if (!label) chapter.label = chapter.title;
      return chapter;
    } catch (e) { throw Error(file + ' — ' + e); }
  };
  const partGroups = manifest.parts.map((p,i) => ({
    partTitle: p.title, partNumber: p.number,
    chapters: p.chapters.map((c,j) => {
      if (c.section !== `${i+1}.${j+1}` || Number(p.number) !== i+1) throw Error('Check chapter order at ' + c.id);
      if(c.prerequisite && !ids.has(c.prerequisite)) throw Error('Prerequisite must precede '+c.id);
      return read(c.id,c.file,c.section,c.label,p.number,p.title);
    })
  }));
  const chapters = partGroups.flatMap(p=>p.chapters);
  for(const file of Object.keys(files)) if(!sources.has(file)) throw Error('Unregistered chapter '+file);
  const optional = new Set(manifest.practice.map(x => x.id));
  if (optional.size !== manifest.practice.length) throw Error('Repeated practice lesson');
  const exercises = manifest.practice.map(x => {
    if (optional.has(x.chapter)) throw Error('Practice must refer to a core chapter: ' + x.id);
    const parent = chapters.find(c=>c.id===x.chapter);
    if (!parent) throw Error('Missing exercise parent ' + x.chapter);
    const lesson = chapters.find(c=>c.id===x.id);
    if (!lesson) throw Error('Missing exercise '+x.id);
    return { ...lesson, parent };
  });
  const pages: Chapter[] = chapters;
  for (const term of glossary) if (!ids.has(term.chapterId)) throw Error('Bad glossary link for ' + term.term);
  return { chapters, partGroups, exercises, pages };
}
