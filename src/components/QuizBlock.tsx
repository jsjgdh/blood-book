import {readSaved,save} from '../lib/reader';
import React, { useState } from 'react';
import { QuizBlock as QuizBlockType } from '../types/book';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';

interface Props {
  block: QuizBlockType;
  onAllCorrect?: () => void;
}

export const QuizBlock: React.FC<Props> = ({ block, onAllCorrect }) => {
  const [answers, setAnswers] = useState<Record<string,string>>(()=>Object.fromEntries(
    block.questions.map(q=>[q.id,readSaved('blood-answer:'+q.id)??''])
  ));

  const handlePick = (qId: string, optId: string) => {
    const next = { ...answers, [qId]: optId };
    save('blood-answer:'+qId,optId);
    setAnswers(next);
    const allRight = block.questions.every((q) => next[q.id] === q.correctId);
    if (allRight) onAllCorrect?.();
  };

  return (
    <div className="bb-quiz">
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">CHECK YOUR UNDERSTANDING</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>
      </div>
      <div className="bb-quiz-body">
        {block.questions.map((q, idx) => {
          const picked = answers[q.id];
          const isAnswered = Boolean(picked);
          const isRight = picked === q.correctId;

          return (
            <div key={q.id} className="bb-quiz-q">
              <span className="bb-quiz-kind">
                Question {idx + 1} ·{' '}
                {q.kind === 'compile'
                  ? 'Does it compile?'
                  : q.kind === 'trace'
                  ? 'Trace the value'
                  : 'Mental model'}
              </span>
              <div className="bb-quiz-prompt">
                <RichText text={q.prompt} />
              </div>
              {q.code && (
                <pre className="bb-quiz-code">
                  {q.code.split('\n').map((line, lIdx) => (
                    <div key={lIdx}>
                      <HighlightedLine line={line} />
                    </div>
                  ))}
                </pre>
              )}
              <div className="bb-quiz-options">
                {q.options.map((opt) => {
                  const chosen = picked === opt.id;
                  let cls = 'bb-quiz-opt';
                  if (isAnswered) {
                    if (opt.id === q.correctId) cls += ' is-correct';
                    else if (chosen) cls += ' is-wrong';
                  }
                  return (
                    <button
                      key={opt.id}
                      aria-pressed={chosen}
                      type="button"
                      className={cls}
                      onClick={() => handlePick(q.id, opt.id)}
                    >
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '11.5px',
                          color: 'var(--ink-muted)',
                          marginTop: '2px',
                        }}
                      >
                        {opt.id.toUpperCase()}.
                      </span>
                      <span>
                        <RichText text={opt.label} />
                      </span>
                    </button>
                  );
                })}
              </div>
              {isAnswered && (
                <div
                  role="status" className="bb-quiz-explain"
                  style={{
                    borderLeftColor: isRight ? 'var(--ok)' : 'var(--accent)',
                  }}
                >
                  <strong style={{ color: isRight ? 'var(--ok)' : 'var(--accent-bright)' }}>
                    {isRight ? 'Correct. ' : 'Not quite. '}
                  </strong>
                  <RichText text={q.explanation} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
