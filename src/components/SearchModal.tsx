import { useEffect, useRef, useState } from 'react';
import { chapters, glossaryTerms } from '../lib/bookData';
import { searchBook } from '../lib/reader';
import { RichText } from './RichText';
import { SearchIcon } from './Icons';

export function SearchModal({close}:{close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [query,set]=useState('');
  useEffect(()=>{
    const modal=ref.current!;
    modal.showModal();
    return ()=>modal.close();
  },[]);
  const term=query.trim().toLowerCase();
  const results=searchBook(chapters,term).map(({page,section,description})=>({
    label:page.sectionNumber+'  '+page.title, href:'#ch/'+page.id+(section?'/'+section:''), description
  }));
  if(term) for(const g of glossaryTerms.filter(g=>g.term.toLowerCase().includes(term)).slice(0,3)){
    results.unshift({label:g.term,href:'#glossary/'+encodeURIComponent(g.term),description:g.short});
  }
  return <dialog ref={ref} className="bb-modal" aria-label="Search the book" onCancel={close}
    onClick={e=>{if(e.target===ref.current)close()}}>
    <div className="bb-search-input-row"><SearchIcon size={19}/>
      <input className="bb-search-input" aria-label="Search text" placeholder="Search lessons, code and glossary…" value={query}
        onChange={e=>set(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter' && results[0]){location.hash=results[0].href;close()}
          if(e.key==='ArrowDown')ref.current?.querySelector('a')?.focus();
        }}/>
      <button type="button" className="bb-btn" onClick={close}>Esc</button>
    </div>
    <div
      className="bb-search-results"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const links = Array.from(e.currentTarget.querySelectorAll<HTMLAnchorElement>('a.bb-search-item'));
        const idx = links.indexOf(document.activeElement as HTMLAnchorElement);
        if (idx === -1) return;
        e.preventDefault();
        if (e.key === 'ArrowDown') links[Math.min(links.length - 1, idx + 1)]?.focus();
        else if (idx === 0) ref.current?.querySelector<HTMLInputElement>('.bb-search-input')?.focus();
        else links[idx - 1]?.focus();
      }}
    >{!results.length&&<p>No matches. Try “borrow” or “MemFs”.</p>}
      {results.slice(0,25).map(r=><a className="bb-search-item" key={r.href+r.label} href={r.href} onClick={close}>
        <div><strong><RichText text={r.label}/></strong><small><RichText text={r.description}/></small></div>
      </a>)}
    </div>
  </dialog>;
}
