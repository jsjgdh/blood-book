import { useState } from 'react';
import { playgroundPresets } from '../data/playgroundPresets';
import { chapters, snippetMap } from '../lib/bookData';
import { readSaved, save } from '../lib/reader';
import { compilerBackends, type CompilerEngineId, type CompilerResult } from '../lib/compilerEngine';
import { CodeEditor } from './CodeEditor';
import { RichText, stripInlineMarkdown } from './RichText';

const sources = chapters.flatMap(chapter => {
  const codeSnippets = chapter.blocks.filter(
    (b): b is Extract<typeof b, { type: 'code' }> => b.type === 'code' && Boolean(b.snippet)
  );
  const multi = codeSnippets.length > 1;
  return codeSnippets.map(b => ({
    id: b.snippet!,
    title: `${chapter.sectionNumber} ${stripInlineMarkdown(chapter.label)}${multi ? ` (${b.snippet})` : ''}`,
    code: snippetMap[b.snippet!],
    chapter: chapter.id,
  }));
});
const samples = [...sources, ...playgroundPresets.map(p => ({ ...p, chapter: '' }))];

const RUN_LABEL: Record<CompilerEngineId, string> = {
  wasm: 'Run in Wasm',
  'browser-static': 'Check syntax',
  'local-bridge': 'Run blood check',
};

export function PlaygroundView() {
  const sample=samples.find(s=>s.id===location.hash.split('/')[1]) ?? sources[0];
  const key='blood-play:'+sample.id;
  const [engine,setEngine]=useState<CompilerEngineId>('wasm');
  const [code,setCode]=useState(()=>readSaved(key)??sample.code);
  const [result,setResult]=useState<CompilerResult|null>(null);
  const [busy,setBusy]=useState(false);
  const edit=(text:string)=>{setCode(text);save(key,text);setResult(null)};
  const run=async()=>{
    if(busy)return;
    setBusy(true);setResult(null);
    try {setResult(await compilerBackends[engine].check(code))}
    finally {setBusy(false)}
  };
  return <main className="bb-wide-page playground">
    <div className="bb-chapter-eyebrow">Practice · Blood {engine==='wasm'?'WebAssembly':engine==='browser-static'?'syntax':'compiler'}</div>
    <h1 className="bb-chapter-title">Blood Playground</h1>
    <p className="bb-chapter-subtitle">
      {engine==='wasm'
        ? 'Edit an example and run it in WebAssembly. Each example keeps its own draft on this device.'
        : engine==='browser-static'
          ? 'Edit an example and check it with the offline syntax linter. Drafts stay on this device.'
          : 'Edit an example and check it against your local Blood compiler bridge.'}
    </p>
    <div className="play-tools">
      <label>Example<select value={sample.id} onChange={e=>location.hash='playground/'+e.target.value}>
        {samples.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}
      </select></label>
      <label>Runner<select disabled={busy} value={engine} onChange={e=>{setEngine(e.target.value as CompilerEngineId);setResult(null)}}>
        <option value="wasm">WebAssembly (in-browser)</option>
        <option value="browser-static">Browser lint</option>{location.protocol!=='file:' && <option value="local-bridge">Local compiler</option>}
      </select></label>
      {sample.chapter && <a href={'#ch/'+sample.chapter}>Read lesson →</a>}
    </div>
    <p>{engine==='wasm'?'Compiles Blood code directly to a WebAssembly module and executes tests and output in your browser.':engine==='browser-static'?'Browser lint checks common syntax mistakes. It cannot type-check or run tests.':
      <>Use only trusted code. Start <code>npm run bridge</code> on this computer to run <code>blood check</code>. Tests run separately.</>}</p>
    <div className="bb-playground-grid">
      <div className="bb-code-card" style={{margin:0}}>
        <div className="bb-code-header">
          <button type="button" className="bb-copy-btn" disabled={busy} onClick={()=>edit(sample.code)}>Reset example</button>
          <button type="button" className="bb-btn bb-btn-primary" onClick={run} disabled={busy}>{busy?'Running…':RUN_LABEL[engine]}</button>
        </div>
        <CodeEditor
          ariaLabel="Playground code"
          filename={sample.id}
          value={code}
          readOnly={busy}
          onChange={edit}
          onRun={() => void run()}
          minRows={12}
          maxRows={28}
        />
      </div>
      <div>
        <section className="bb-card" aria-live="polite">
          <div className="bb-rail-label">{result?.verification??'Feedback'}</div>
          {!result && (busy?'Checking…':'Press Ctrl + Enter in the editor to check this draft.')}
          {result?.diagnostics.map((d,i)=><div key={i} className={'bb-challenge-status '+(d.severity==='ok'?'pass':'fail')}>
            {d.line && <strong>Line {d.line} · </strong>}<RichText text={d.message}/>
          </div>)}
          {result?.stdout && <pre>{result.stdout}</pre>}
        </section>
      </div>
    </div>
  </main>;
}
