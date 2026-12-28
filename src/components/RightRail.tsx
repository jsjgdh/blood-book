import React, { useContext, useEffect, useRef, useState } from 'react';
import { Chapter } from '../types/book';
import { BookContext } from '../state/BookContext';
import { CodeEditor } from './CodeEditor';
import { RichText } from './RichText';

interface ChallengeProps {
  chapter: Chapter;
  isSolved: boolean;
  onSolved: (chapterId: string) => void;
}

export const StudyChallengeCard: React.FC<ChallengeProps> = ({
  chapter,
  isSolved,
  onSolved,
}) => {
  const book = useContext(BookContext);
  const key = 'blood-attempt:' + chapter.id;
  const [code, setCode] = useState(() => { try { return localStorage.getItem(key) ?? chapter.challenge.starterCode } catch { return chapter.challenge.starterCode } });
  const [result, setResult] = useState<{ pass: boolean; message: string; details?: string[] } | null>(null);
  const [viewingSolution, setViewingSolution] = useState(false);
  const savedAttemptRef = useRef<string>(chapter.challenge.starterCode);

  useEffect(() => {
    let attempt = chapter.challenge.starterCode; try { attempt = localStorage.getItem(key) ?? attempt } catch {}
    setCode(attempt);
    savedAttemptRef.current = attempt;
    setResult(null);
    setViewingSolution(false);
  }, [chapter.id, chapter.challenge.starterCode, key]);

  const handleVerify = () => {
    if (viewingSolution) return;
    const verdict = chapter.challenge.verify(code);
    setResult(verdict);
    if (verdict.pass && !viewingSolution) {
      onSolved(chapter.id);
    }
  };

  const toggleSolution = () => {
    if (!viewingSolution) {
      setResult(null);
      savedAttemptRef.current = code;
      setCode(chapter.challenge.solutionCode);
      setViewingSolution(true);
    } else {
      setCode(savedAttemptRef.current);
      setViewingSolution(false);
      setResult(null);
    }
  };

  return (
    <div className="bb-challenge-box">
      <div
        className="bb-rail-label"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <span>ACTIVE STUDY CHALLENGE</span>
        {isSolved && (
          <span style={{ color: 'var(--ok)', fontSize: '10.5px' }}>PRACTICED</span>
        )}
      </div>

      <p className="bb-challenge-prompt">
        <RichText text={chapter.challenge.prompt} />
      </p>

      <div
        style={{
          fontFamily: 'var(--font-mono)',
          fontSize: '11px',
          color: 'var(--ink-muted)',
          marginBottom: '6px',
        }}
      >
        {chapter.challenge.filename}
      </div>

      <p className="bb-challenge-note">Live Blood syntax diagnostics + edit verification. Press <kbd>Ctrl</kbd>+<kbd>Enter</kbd> to check.</p>
      <CodeEditor
        value={code}
        filename={chapter.challenge.filename}
        onChange={(next) => {
          setCode(next);
          try { localStorage.setItem(key, next) } catch {}
          if (viewingSolution) setViewingSolution(false);
          setResult(null);
        }}
        onRun={handleVerify}
        readOnly={viewingSolution}
        ariaLabel="Active study challenge code editor"
        minRows={3}
        maxRows={17}
      />

      <div className="bb-challenge-actions">
        <button
          type="button"
          className="bb-btn bb-btn-primary"
          disabled={viewingSolution}
          onClick={handleVerify}
        >
          Check edit
        </button>
        <button type="button" className="bb-btn" onClick={()=>{setCode(chapter.challenge.starterCode);setViewingSolution(false);setResult(null);try{localStorage.removeItem(key)}catch{}}}>Reset</button>
        <button type="button" className="bb-btn" onClick={toggleSolution}>
          {viewingSolution ? 'Restore My Attempt' : 'Compare Solution'}
        </button>
        {book && chapter.challenge.filename.endsWith('.blood') && (
          <button
            type="button"
            className="bb-btn"
            onClick={() => book.runInTerminal(`blood test ${chapter.challenge.filename}`)}
          >
            $ Test in terminal
          </button>
        )}
      </div>

      {chapter.challenge.hints?.map((hint, i) => <details key={i} className="bb-challenge-note"><summary>Hint {i + 1}</summary><RichText text={hint} /></details>)}
      {chapter.challenge.tests && <details className="bb-challenge-note"><summary>Run these tests locally</summary><pre>{chapter.challenge.tests}</pre></details>}
      {result && (
        <div role="status" className={`bb-challenge-status ${result.pass ? 'pass' : 'fail'}`}>
          <strong>Result: {result.pass ? 'Edit matched' : 'Needs review'}</strong>
          <div><RichText text={result.message}/></div>
          {result.details?.map((detail, idx) => (
            <div key={idx} style={{ marginTop: 4, opacity: 0.88 }}><RichText text={detail} /></div>
          ))}
        </div>
      )}

      {!chapter.challenge.hints?.length && <details className="bb-challenge-note"><summary>Hint</summary><RichText text={chapter.challenge.note}/></details>}
    </div>
  );
};

interface Props {
  chapter: Chapter;
  isSolved: boolean;
  onSolved: (chapterId: string) => void;
}

export const RightRail: React.FC<Props> = ({ chapter, isSolved }) => {
  const [active, setActive] = useState('');
  useEffect(() => {
    const sections = [...chapter.toc.map(t=>t.id), 'exercise'].map(id=>document.getElementById(id));
    const update = () => setActive(sections.filter(el=>el && el.getBoundingClientRect().top<130).at(-1)?.id ?? '');
    update();
    window.addEventListener('scroll',update,{passive:true});
    return ()=>window.removeEventListener('scroll',update);
  },[chapter]);
  return <aside className="bb-rail" aria-label="On this page">
    <div>
      <div className="bb-rail-label">On this page</div>
      <nav className="bb-toc-list">
        {[...chapter.toc,{id:'exercise', label:isSolved?'Practice complete':'Try the exercise'}].map(item=>
          <a key={item.id} href={'#ch/'+chapter.id+'/'+item.id} className={'bb-toc-link'+(active===item.id?' is-active':'')}>
            <RichText text={item.label}/>
          </a>)}
      </nav>
    </div>
  </aside>;
};
