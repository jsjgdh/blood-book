import React, { useState } from 'react';
import type { StateMachineBlock } from '../types/book';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';

export const StateMachineWidget: React.FC<{ block: StateMachineBlock }> = ({ block }) => {
  const [modeIdx, setModeIdx] = useState(0);
  const mode = block.modes[modeIdx] ?? block.modes[0];
  const [stepIdx, setStepIdx] = useState(mode.steps.length - 1);

  const safeStepIdx = Math.min(stepIdx, mode.steps.length - 1);
  const current = mode.steps[safeStepIdx];

  const switchMode = (idx: number) => {
    setModeIdx(idx);
    const target = block.modes[idx];
    setStepIdx(target ? target.steps.length - 1 : 0);
  };

  return (
    <section className="bb-widget bb-sm-widget" aria-label={block.title}>
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">MODEL CHECKING · INTERACTIVE TRACE</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>

        <div className="bb-strip-tabs" role="tablist" aria-label="Model version">
          {block.modes.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={idx === modeIdx}
              className={`bb-strip-tab ${idx === modeIdx ? 'is-active' : ''}`}
              onClick={() => switchMode(idx)}
            >
              {m.label}
            </button>
          ))}
          <button
            type="button"
            className="bb-strip-action"
            onClick={() => setStepIdx(0)}
          >
            replay
          </button>
        </div>
      </div>

      <div className="bb-sm-stage">
        {current.doors && current.doors.length > 0 && (
          <div className="bb-sm-doors" role="group" aria-label="System state">
            {current.doors.map((d) => (
              <div key={d.name} className={`bb-sm-door is-${d.status}`}>
                <span className="bb-sm-door-name">{d.name}:</span>
                <span className="bb-sm-door-val">{d.status}</span>
              </div>
            ))}
          </div>
        )}

        <div className="bb-sm-chamber" aria-live="polite">
          <div className="bb-sm-chamber-meta">
            <span className="bb-sm-step-tag">
              STEP {current.step} / {mode.steps.length}
            </span>
            <code className="bb-sm-action">{current.action}</code>
          </div>
          <div className="bb-sm-state-line">{current.stateSummary}</div>
          <p className="bb-sm-explain">
            <RichText text={current.explanation} />
          </p>
        </div>

        <div className="bb-sm-timeline" role="group" aria-label="Trace steps">
          <div className="bb-sm-track" aria-hidden="true">
            <div
              className={`bb-sm-track-fill is-${mode.verdictTone}`}
              style={{
                width:
                  mode.steps.length > 1
                    ? `${(safeStepIdx / (mode.steps.length - 1)) * 100}%`
                    : '100%',
              }}
            />
          </div>
          <div className="bb-sm-dots">
            {mode.steps.map((s, idx) => (
              <button
                key={s.step}
                type="button"
                className={`bb-sm-dot ${idx === safeStepIdx ? 'is-active' : ''} ${
                  s.violation ? 'is-violation' : ''
                }`}
                aria-label={`Step ${s.step}: ${s.action}`}
                aria-pressed={idx === safeStepIdx}
                onClick={() => setStepIdx(idx)}
              >
                <span>{s.step}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={`bb-sm-verdict is-${mode.verdictTone}`}>
          <span className={`bb-hl-badge ${mode.verdictTone === 'ok' ? 'is-ok' : ''}`}>
            {current.violation ?? mode.verdictBadge}
          </span>
          <span>{mode.verdictText}</span>
        </div>

        <div className="bb-step-controls">
          <button
            type="button"
            className="bb-btn"
            disabled={safeStepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          >
            Prev step
          </button>
          <span className="bb-sm-counter">
            {mode.label} · step {safeStepIdx + 1} of {mode.steps.length}
          </span>
          <button
            type="button"
            className="bb-btn bb-btn-primary"
            disabled={safeStepIdx === mode.steps.length - 1}
            onClick={() => setStepIdx((i) => Math.min(mode.steps.length - 1, i + 1))}
          >
            Next step
          </button>
        </div>
      </div>

      <div className="bb-sm-code">
        <pre>
          {mode.code.split('\n').map((line, idx) => (
            <div key={idx} className="bb-code-line">
              <span className="bb-line-num">{idx + 1}</span>
              <span className="bb-line-text">
                <HighlightedLine line={line} />
              </span>
            </div>
          ))}
        </pre>
      </div>
    </section>
  );
};
