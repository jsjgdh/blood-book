import React, { useState } from 'react';
import type { DeriveExplorerBlock } from '../types/book';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';

export const DeriveExplorerWidget: React.FC<{ block: DeriveExplorerBlock }> = ({ block }) => {
  const [tabIdx, setTabIdx] = useState(0);
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const tab = block.tabs[tabIdx] ?? block.tabs[0];
  const isToggled = Boolean(toggled[tab.id]);

  const activeCode = isToggled && tab.toggledBloodCode ? tab.toggledBloodCode : tab.bloodCode;
  const activeOutput = isToggled && tab.toggledOutput ? tab.toggledOutput : tab.generatedOutput;

  return (
    <section className="bb-widget bb-derive-widget" aria-label={block.title}>
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">METAPROGRAMMING · COMPILE-TIME @DERIVE</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>

        <div className="bb-strip-tabs" role="tablist" aria-label="Derive target">
          {block.tabs.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={idx === tabIdx}
              className={`bb-strip-tab ${idx === tabIdx ? 'is-active' : ''}`}
              onClick={() => setTabIdx(idx)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bb-derive-caption">
        <span>
          <RichText text={tab.caption} />
        </span>
        {tab.toggleLabel && (
          <button
            type="button"
            className={`bb-derive-toggle ${isToggled ? 'is-on' : ''}`}
            aria-pressed={isToggled}
            onClick={() => setToggled((prev) => ({ ...prev, [tab.id]: !prev[tab.id] }))}
          >
            <span className="bb-derive-dot" aria-hidden="true" />
            {tab.toggleLabel}
          </button>
        )}
      </div>

      <div className="bb-derive-grid">
        <div className="bb-derive-pane">
          <div className="bb-derive-pane-head">
            <span className="bb-hl-badge">{tab.attribute}</span>
            <span>Blood source</span>
          </div>
          <pre>
            {activeCode.split('\n').map((line, idx) => (
              <div key={idx} className="bb-code-line">
                <span className="bb-line-num">{idx + 1}</span>
                <span className="bb-line-text">
                  <HighlightedLine line={line} />
                </span>
              </div>
            ))}
          </pre>
        </div>

        <div className="bb-derive-pane is-output">
          <div className="bb-derive-pane-head">
            <span><RichText text={tab.generatedLabel} /></span>
            <span className="bb-derive-tag">compile-time</span>
          </div>
          <pre className="bb-derive-out">{activeOutput}</pre>
        </div>
      </div>
    </section>
  );
};
