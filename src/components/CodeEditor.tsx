import React, { useMemo, useRef, useState } from 'react';
import { analyzeBloodSource, type BloodDiagnostic } from '../core/diagnostics';
import { HighlightedLine } from './CodeBlock';

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  ariaLabel: string;
  filename?: string;
  minRows?: number;
  maxRows?: number;
  showLiveLint?: boolean;
  embedded?: boolean;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  value,
  onChange,
  onRun,
  readOnly = false,
  ariaLabel,
  filename,
  minRows = 4,
  maxRows = 18,
  showLiveLint = true,
  embedded = false,
}) => {
  const lines = value.split('\n');
  const rows = Math.min(maxRows, Math.max(minRows, lines.length + 1));
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const liveDiags = useMemo<BloodDiagnostic[]>(() => {
    if (!showLiveLint || !value.trim()) return [];
    return analyzeBloodSource(value).filter((d) => d.severity === 'error' || d.severity === 'warning');
  }, [value, showLiveLint]);

  const errorCount = liveDiags.filter((d) => d.severity === 'error').length;
  const warnCount = liveDiags.filter((d) => d.severity === 'warning').length;

  const errorLines = useMemo(() => {
    const map = new Map<number, 'error' | 'warning'>();
    for (const d of liveDiags) {
      if (d.line && (d.severity === 'error' || d.severity === 'warning')) {
        if (!map.has(d.line) || d.severity === 'error') {
          map.set(d.line, d.severity);
        }
      }
    }
    return map;
  }, [liveDiags]);

  const syncCursor = (el: HTMLTextAreaElement) => {
    const pos = el.selectionStart ?? 0;
    const before = el.value.slice(0, pos);
    const parts = before.split('\n');
    setCursor({ line: parts.length, col: parts[parts.length - 1].length + 1 });
  };

  const syncScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onRun) {
      e.preventDefault();
      onRun();
      return;
    }
    if (e.key === 'Tab' && !readOnly) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (e.shiftKey) {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        if (value.slice(lineStart, lineStart + 4) === '    ') {
          const next = value.slice(0, lineStart) + value.slice(lineStart + 4);
          onChange(next);
          requestAnimationFrame(() => {
            el.selectionStart = el.selectionEnd = Math.max(lineStart, start - 4);
            syncCursor(el);
          });
        }
        return;
      }
      const next = value.slice(0, start) + '    ' + value.slice(end);
      onChange(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 4;
        syncCursor(el);
      });
    }
  };

  const displayLineCount = Math.max(lines.length, minRows);

  return (
    <div className={`bb-editor-shell ${readOnly ? 'is-readonly' : ''}${embedded ? ' is-embedded' : ''}`}>
      {!embedded && (
        <div className="bb-editor-chrome">
          <div className="bb-editor-chrome-left">
            <span className="bb-editor-file-dot" aria-hidden="true" />
            <span className="bb-editor-filename">{filename ?? 'draft.blood'}</span>
            {readOnly && <span className="bb-editor-ro-pill">read-only</span>}
          </div>
          <div className="bb-editor-chrome-right">
            {showLiveLint && (
              <span
                className={`bb-editor-status ${
                  errorCount > 0 ? 'is-error' : warnCount > 0 ? 'is-warn' : 'is-ok'
                }`}
              >
                <i aria-hidden="true" />
                {errorCount > 0
                  ? `${errorCount} error${errorCount === 1 ? '' : 's'}`
                  : warnCount > 0
                    ? `${warnCount} warn`
                    : 'lint ok'}
              </span>
            )}
            <span className="bb-editor-cursor">
              Ln {cursor.line}, Col {cursor.col}
            </span>
          </div>
        </div>
      )}

      <div className="bb-editor-frame">
        <div ref={gutterRef} className="bb-editor-gutter" aria-hidden="true">
          {Array.from({ length: displayLineCount }, (_, idx) => {
            const num = idx + 1;
            const sev = errorLines.get(num);
            const isActive = num === cursor.line && !readOnly;
            return (
              <div
                key={num}
                className={`bb-editor-ln ${sev ? `is-${sev}` : ''} ${isActive ? 'is-active' : ''}`}
              >
                {num}
              </div>
            );
          })}
        </div>

        <div className="bb-editor-surface">
          <pre ref={preRef} className="bb-editor-highlight" aria-hidden="true">
            {lines.map((line, idx) => {
              const num = idx + 1;
              const sev = errorLines.get(num);
              const isActive = num === cursor.line && !readOnly;
              return (
                <div
                  key={idx}
                  className={`bb-editor-hl-line ${sev ? `is-${sev}` : ''} ${isActive ? 'is-active' : ''}`}
                >
                  {line.length > 0 ? <HighlightedLine line={line} /> : ' '}
                </div>
              );
            })}
          </pre>
          <textarea
            className="bb-editor-input"
            rows={rows}
            value={value}
            onChange={(e) => {
              onChange(e.target.value);
              syncCursor(e.target);
            }}
            onClick={(e) => syncCursor(e.currentTarget)}
            onKeyUp={(e) => syncCursor(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onScroll={syncScroll}
            readOnly={readOnly}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label={ariaLabel}
          />
        </div>
      </div>

      {showLiveLint && liveDiags.length > 0 && (
        <div className="bb-editor-lint" role="note" aria-label="Live Blood syntax diagnostics">
          {liveDiags.slice(0, 3).map((d, idx) => (
            <div key={idx} className={`bb-editor-lint-row is-${d.severity}`}>
              <span className="bb-editor-lint-code">
                {d.line ? `L${d.line}` : 'lint'} · {d.code}
              </span>
              <span className="bb-editor-lint-msg">
                {d.message}
                {d.hint ? <em className="bb-editor-lint-hint"> — {d.hint}</em> : null}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
