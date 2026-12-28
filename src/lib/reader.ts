import type { Chapter, ViewMode } from '../types/book.ts';

export function routeFor(hash: string, chapters: Chapter[]) {
  const [view, id, anchor] = hash.replace(/^#/, '').split('/');
  const page = view === 'ch' ? chapters.find(c=>c.id === id) : undefined;
  const valid = ['terminal','glossary','errors','playground','index','roadmap'];
  const mode: ViewMode = page ? 'docs' : valid.includes(view) ? view as ViewMode : 'home';
  return {mode, page, anchor: page && (anchor === 'exercise' || page.toc.some(h=>h.id===anchor)) ? anchor : undefined};
}

export function readSaved(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function save(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* reader may have disabled storage */ }
}
export function practiced(raw: string|null, pages: Chapter[]) {
  try {
    const list: unknown = JSON.parse(raw || '[]');
    return pages.filter(c=>Array.isArray(list) && list.includes(c.id)).map(c=>c.id);
  } catch { return [] }
}

export function searchBook(pages: Chapter[], query: string) {
  const term = query.trim().toLowerCase();
  return pages.map(page=>{
    let score = -1;
    let section = '';
    let description = page.subtitle;
    const title = (page.title+' '+page.label).toLowerCase();
    if (title.includes(term)) score = title.startsWith(term) ? 5 : 4;
    else if (page.subtitle.toLowerCase().includes(term)) score = 2;
    let current = '';
    for (const b of page.blocks) {
      if (b.type==='heading' && b.level===2) current=b.id;
      const text = b.type==='heading' ? b.title : b.type==='prose' ? b.paragraphs.join(' ') : b.type==='code' ? b.code : '';
      const position = text.toLowerCase().indexOf(term);
      const rank = b.type==='heading' ? 3 : 1;
      if (position>=0 && rank>score) {
        description = text.slice(Math.max(0,position-40),position+85);
        score=rank;
        section=current;
      }
    }
    return {page, score, description, section};
  }).filter(r=>r.score>=0).sort((a,b)=>b.score-a.score);
}
