import {useState} from 'react';
import type {Chapter} from '../types/book';
import {readSaved,save} from '../lib/reader';
import {stripInlineMarkdown} from './RichText';

export function Notes({chapter}:{chapter:Chapter}) {
  const key='blood-note:'+chapter.id;
  const readKey='blood-read:'+chapter.id;
  const [note,setNote]=useState(()=>readSaved(key)??'');
  const [read,setRead]=useState(()=>readSaved(readKey)==='1');

  function exportNote(){
    if(!note.trim()) return;
    const file=new Blob(['# '+stripInlineMarkdown(chapter.title)+'\n\n'+note],{type:'text/markdown'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(file);
    link.download=chapter.id+'-notes.md';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }
  return <section className="bb-card bb-reader-notes">
    <h2 className="bb-h3">Your notes</h2>
    <label htmlFor="chapter-notes">What can you explain now? What would you try next?</label>
    <textarea id="chapter-notes" className="bb-challenge-editor" value={note}
      onChange={e=>{setNote(e.target.value);save(key,e.target.value)}}/>
    <div className="bb-challenge-actions">
      <button type="button" className="bb-btn" aria-pressed={read} onClick={()=>{
        save(readKey,read?'0':'1');
        setRead(!read);
        window.dispatchEvent(new Event('book-read'));
      }}>{read?'Marked as read':'Mark lesson as read'}</button>
      <button type="button" className="bb-btn" disabled={!note.trim()} onClick={exportNote}>Export notes</button>
    </div>
  </section>;
}
