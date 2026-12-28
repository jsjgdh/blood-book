import { useEffect, useRef, useState } from 'react';
import { chapters, exercises, partGroups } from '../lib/bookData';
import { readSaved, save } from '../lib/reader';
import { CheckIcon } from './Icons';
import { RichText } from './RichText';
import type { Chapter } from '../types/book';

const SIDEBAR_MIN = 220;
const SIDEBAR_MAX = 480;
const SIDEBAR_KEY = 'blood-sidebar-w';

function clampWidth(w: number) {
  return Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(w)));
}

export const core = chapters.filter(c=>!exercises.some(x=>x.id===c.id));
export function Sidebar({page,done,open,full,setFull,home,close}:{
  page?:Chapter;done:string[];open:boolean;full:boolean;setFull:(v:boolean)=>void;home:boolean;close:()=>void;
}) {
  const [folded,set]=useState<Record<string,boolean>>({});
  const [activeSec,setActiveSec]=useState('');
  const [dragging,setDragging]=useState(false);
  const [,setReadVersion]=useState(0);
  useEffect(()=>{
    const saved=Number(readSaved(SIDEBAR_KEY));
    if(saved>=SIDEBAR_MIN && saved<=SIDEBAR_MAX){
      document.documentElement.style.setProperty('--sidebar-w',`${saved}px`);
    }
  },[]);
  const startResize=(e:React.MouseEvent)=>{
    e.preventDefault();
    setDragging(true);
    document.body.style.userSelect='none';
    document.body.style.cursor='col-resize';
    const onMove=(ev:MouseEvent)=>{
      const next=clampWidth(ev.clientX);
      document.documentElement.style.setProperty('--sidebar-w',`${next}px`);
      save(SIDEBAR_KEY,String(next));
    };
    const onUp=()=>{
      setDragging(false);
      document.body.style.userSelect='';
      document.body.style.cursor='';
      window.removeEventListener('mousemove',onMove);
      window.removeEventListener('mouseup',onUp);
    };
    window.addEventListener('mousemove',onMove);
    window.addEventListener('mouseup',onUp);
  };
  const resetWidth=()=>{
    document.documentElement.style.removeProperty('--sidebar-w');
    try{localStorage.removeItem(SIDEBAR_KEY);}catch{}
  };
  const onHandleKey=(e:React.KeyboardEvent)=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();
    const cur=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-w'))||280;
    const next=clampWidth(cur+(e.key==='ArrowRight'?16:-16));
    document.documentElement.style.setProperty('--sidebar-w',`${next}px`);
    save(SIDEBAR_KEY,String(next));
  };
  useEffect(()=>{
    const refresh=()=>setReadVersion(n=>n+1);
    window.addEventListener('book-read',refresh);
    return ()=>window.removeEventListener('book-read',refresh);
  },[]);
  useEffect(()=>{
    if(!page){setActiveSec('');return;}
    const update=()=>{
      const els=page.toc.map(t=>document.getElementById(t.id));
      const cur=els.filter(el=>el && el.getBoundingClientRect().top<140).at(-1)?.id ?? page.toc[0]?.id ?? '';
      setActiveSec(cur);
    };
    update();
    window.addEventListener('scroll',update,{passive:true});
    return ()=>window.removeEventListener('scroll',update);
  },[page]);
  const scroller=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(page) set(prev=>({...prev,[page.partNumber]:false}));
  },[page]);
  useEffect(()=>{
    const area=scroller.current;
    const item=area?.querySelector<HTMLElement>('[aria-current]');
    if(area && item && (item.offsetTop<area.scrollTop || item.offsetTop+item.offsetHeight>area.scrollTop+area.clientHeight)){
      area.scrollTop=Math.max(0,item.offsetTop-100);
    }
  },[page,folded,open,home,full]);
  const sequence=full?chapters:core;
  const finished=sequence.filter(c=>done.includes(c.id)).length;
  return <>
    {open && <button type="button" className="shade" onClick={close} aria-label="Close menu"/>}
    <aside className={'contents'+(open?' open':'')} aria-label="Table of contents">
      <div className="mobile-tools"><a href="#home">Overview</a><a href="#playground">Playground</a><a href="#errors">Error Lab</a><a href="#glossary">Glossary</a></div>
      <div className="side-title">Contents<button type="button" onClick={()=>setFull(!full)} aria-pressed={full} title="Toggle practice lessons">{full?'All lessons':'Core path'} ⇄</button></div>
      <div ref={scroller} className="sidelist" onClick={e=>{if((e.target as HTMLElement).closest('a'))close()}}>
        <a className="overview" aria-current={home?'page':undefined} href="#home">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15"/></svg>Overview
        </a>
        {partGroups.map(group=>{
          const id=group.partNumber;
          const list=group.chapters.filter(c=>sequence.includes(c) || c===page);
          if(!list.length)return null;
          return <section key={id}>
            <button type="button" className="group" aria-expanded={!folded[id]} onClick={()=>set({...folded,[id]:!folded[id]})}>
              <span>{Number(id)}.</span>{group.partTitle}
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m4 6 4 4 4-4"/></svg>
            </button>
            {!folded[id] && <div className="bb-side-topics">{list.map(ch=>{
              const isCurrent = ch===page;
              return <div key={ch.id} className="bb-side-item">
                <a className="bb-side-topic" aria-current={isCurrent?'page':undefined} href={'#ch/'+ch.id}>
                  <span>{ch.sectionNumber}.</span><div><RichText text={ch.label}/></div>{done.includes(ch.id)?<CheckIcon/>:readSaved('blood-read:'+ch.id)==='1'?<small title='Read'>Read</small>:null}
                </a>
                {isCurrent && ch.toc.length > 0 && (
                  <div className="bb-side-subtoc" aria-label="Lesson sections">
                    {ch.toc.map(sec => (
                      <a
                        key={sec.id}
                        href={`#ch/${ch.id}/${sec.id}`}
                        className={`bb-side-sublink${activeSec === sec.id ? ' is-current-sec' : ''}`}
                      >
                        <RichText text={sec.label} />
                      </a>
                    ))}
                  </div>
                )}
              </div>;
            })}</div>}
          </section>;
        })}
        <section className="bb-side-appendix">
          <div className="bb-side-appendix-label">Tools &amp; Reference</div>
          <a className="bb-side-topic" href="#playground">
            <span>P.</span>
            <div>Playground</div>
          </a>
          <a className="bb-side-topic" href="#errors">
            <span>E.</span>
            <div>Error Lab</div>
          </a>
          <a className="bb-side-topic" href="#glossary">
            <span>G.</span>
            <div>Glossary</div>
          </a>
        </section>
      </div>
      <div className="progress"><div>Practice progress <span>{finished} / {sequence.length}</span></div><progress value={finished} max={sequence.length} aria-label="Completed edits"/></div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        tabIndex={0}
        title="Drag to resize sidebar (double-click to reset)"
        className={`bb-sidebar-resizer${dragging?' is-dragging':''}`}
        onMouseDown={startResize}
        onDoubleClick={resetWidth}
        onKeyDown={onHandleKey}
      />
    </aside>
  </>;
}
