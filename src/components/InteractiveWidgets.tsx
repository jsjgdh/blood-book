import React, { useState } from 'react';
import {
  BloodScopeBlock,
  CompareTabsBlock,
  EffectStackBlock,
  MemoryLayoutBlock,
} from '../types/book';
import { HighlightedLine } from './CodeBlock';
import { RichText } from './RichText';
import { AlertTriangleIcon } from './Icons';

export const BloodScopeWidget: React.FC<{ block: BloodScopeBlock }> = ({ block }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const current = block.steps[stepIdx];

  return (
    <div className="bb-widget">
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">INTERACTIVE PERMISSION STEPPER</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>
        <span className="bb-version-tag">
          Step {stepIdx + 1} / {block.steps.length}
        </span>
      </div>

      <div className="bb-scope-grid">
        <div className="bb-scope-lines">
          {block.steps.map((s, idx) => (
            <button
              key={s.line}
              type="button"
              className={`bb-scope-line-btn ${idx === stepIdx ? 'is-active' : ''}`}
              onClick={() => setStepIdx(idx)}
            >
              <span className="bb-line-num">{s.line}</span>
              <span className="bb-line-text">
                <HighlightedLine line={s.code} />
              </span>
            </button>
          ))}
        </div>

        <div className="bb-scope-panel">
          <table className="bb-perm-table">
            <thead>
              <tr>
                <th>Place</th>
                <th>R</th>
                <th>W</th>
                <th>O</th>
                <th>Origin / State</th>
              </tr>
            </thead>
            <tbody>
              {current.places.map((p) => (
                <tr key={p.name}>
                  <td style={{ color: 'var(--ink-primary)', fontWeight: 500 }}>{p.name}</td>
                  <td>
                    <span className={`bb-perm-badge ${p.r}`}>R</span>
                  </td>
                  <td>
                    <span className={`bb-perm-badge ${p.w}`}>W</span>
                  </td>
                  <td>
                    <span className={`bb-perm-badge ${p.o}`}>O</span>
                  </td>
                  <td style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>
                    {p.note ?? ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {current.error && (
            <div className="bb-diagnostic" style={{ margin: 0, borderRadius: '4px' }}>
              <div className="bb-diag-head">
                <AlertTriangleIcon size={13} />
                <span>Checker Refusal</span>
              </div>
              <div className="bb-diag-line">{current.error}</div>
            </div>
          )}

          <div style={{ fontSize: '13px', lineHeight: 1.6, color: 'var(--ink-secondary)' }}>
            <RichText text={current.explanation} />
          </div>
        </div>
      </div>

      <div className="bb-step-controls">
        <button
          type="button"
          className="bb-btn"
          disabled={stepIdx === 0}
          onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
        >
          Previous Line
        </button>
        <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)', fontFamily: 'var(--font-mono)' }}>
          R = Read · W = Write · O = Own
        </span>
        <button
          type="button"
          className="bb-btn bb-btn-primary"
          disabled={stepIdx === block.steps.length - 1}
          onClick={() => setStepIdx((i) => Math.min(block.steps.length - 1, i + 1))}
        >
          Next Line
        </button>
      </div>
    </div>
  );
};

export const EffectStackWidget: React.FC<{ block: EffectStackBlock }> = ({ block }) => {
  const [modeId, setModeId] = useState(block.modes[0].id);
  const active = block.modes.find((m) => m.id === modeId) ?? block.modes[0];

  return (
    <div className="bb-widget">
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">INTERACTIVE EFFECT WIRING</div>
          <div className="bb-widget-title">
            <RichText text={block.title} />
          </div>
          <div className="bb-widget-sub">
            <RichText text={block.subtitle} />
          </div>
        </div>
      </div>

      <div className="bb-tab-bar">
        {block.modes.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`bb-tab ${m.id === active.id ? 'is-active' : ''}`}
            onClick={() => setModeId(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: '12px',
            padding: '8px 10px',
            borderRadius: '4px',
            background: 'var(--bg-code)',
            border: '1px solid var(--border-hairline)',
            overflowX: 'auto',
          }}
        >
          <HighlightedLine line={block.fnSignature} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
          {active.layers.map((layer) => (
            <div key={layer.service} className="bb-card" style={{ padding: '12px' }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--ink-muted)' }}>
                NEEDS {layer.service}
              </div>
              <div
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '13px',
                  fontWeight: 600,
                  margin: '4px 0',
                  color:
                    layer.tone === 'fault'
                      ? 'var(--accent-bright)'
                      : layer.tone === 'test'
                      ? 'var(--ok)'
                      : 'var(--ink-primary)',
                }}
              >
                {layer.provider}
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                {layer.behavior}
              </div>
            </div>
          ))}
        </div>

        <pre
          style={{
            margin: 0,
            padding: '12px 14px',
            borderRadius: '6px',
            background: 'var(--bg-code)',
            border: '1px solid var(--border-hairline)',
            fontSize: '12.5px',
            lineHeight: 1.6,
            overflowX: 'auto',
          }}
        >
          {active.provideCode.split('\n').map((l, i) => (
            <div key={i}>
              <HighlightedLine line={l} />
            </div>
          ))}
        </pre>

        <div style={{ fontSize: '13px', color: 'var(--ink-secondary)' }}>
          <strong style={{ color: 'var(--ink-primary)' }}>Runtime outcome: </strong>
          <RichText text={active.outcome} />
        </div>
      </div>
    </div>
  );
};

export const MemoryLayoutWidget: React.FC<{ block: MemoryLayoutBlock }> = ({ block }) => (
  <div className="bb-widget">
    <div className="bb-widget-head">
      <div>
        <div className="bb-widget-eyebrow">MEMORY REPRESENTATION</div>
        <div className="bb-widget-title">{block.title}</div>
        <div className="bb-widget-sub">{block.subtitle}</div>
      </div>
    </div>
    <div className="bb-mem-list">
      {block.items.map((item) => (
        <div key={item.typeName}>
          <div className="bb-mem-head">
            <span style={{ color: 'var(--ink-primary)', fontWeight: 600 }}>
              {item.typeName}{' '}
              <span style={{ color: 'var(--ink-muted)', fontWeight: 400 }}>
                ({item.sizeBytes} {item.sizeBytes === 1 ? 'byte' : 'bytes'})
              </span>
            </span>
            <span style={{ color: 'var(--ink-muted)', fontSize: '11.5px' }}>{item.note}</span>
          </div>
          <div
            className="bb-mem-bar"
            style={{ width: `${Math.max(35, (item.sizeBytes / item.maxBytes) * 100)}%` }}
          >
            {item.segments.map((seg, i) => (
              <div
                key={i}
                className={`bb-mem-seg ${seg.tone}`}
                style={{ flex: seg.bytes }}
              >
                {seg.label}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const CompareTabsWidget: React.FC<{ block: CompareTabsBlock }> = ({ block }) => {
  const [tabId, setTabId] = useState(block.tabs[0].id);
  const active = block.tabs.find((t) => t.id === tabId) ?? block.tabs[0];

  return (
    <div className="bb-widget">
      <div className="bb-widget-head">
        <div>
          <div className="bb-widget-eyebrow">MENTAL-MODEL BRIDGE</div>
          <div className="bb-widget-title">{block.title}</div>
          <div className="bb-widget-sub">
            <RichText text={active.summary} />
          </div>
        </div>
      </div>
      <div className="bb-tab-bar">
        {block.tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`bb-tab ${t.id === active.id ? 'is-active' : ''}`}
            onClick={() => setTabId(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="bb-compare-grid">
        <div className="bb-compare-col">
          <div className="bb-compare-label">{active.otherLangLabel}</div>
          <pre style={{ color: 'var(--ink-secondary)' }}>{active.otherCode}</pre>
        </div>
        <div className="bb-compare-col">
          <div className="bb-compare-label">Blood (v0.0.25)</div>
          <pre>
            {active.bloodCode.split('\n').map((l, i) => (
              <div key={i}>
                <HighlightedLine line={l} />
              </div>
            ))}
          </pre>
        </div>
      </div>
    </div>
  );
};
