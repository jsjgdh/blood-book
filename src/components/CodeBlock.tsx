import React, { useContext, useState } from 'react';
import { CodeExampleBlock } from '../types/book';
import { BookContext } from '../state/BookContext';
import { bookMeta, snippetMap } from '../lib/bookData';
import { createTerminalWorkspace, executeTerminalCommand, type TerminalLine } from '../core/terminalSim';
import { analyzeBloodSource, formatDiagnosticsCli, hasErrors } from '../core/diagnostics';
import { tokenizeBloodLine } from '../utils/bloodHighlight';
import { AlertTriangleIcon, ArrowRightIcon } from './Icons';

export const HighlightedLine: React.FC<{ line: string }> = ({ line }) => {
  const tokens = tokenizeBloodLine(line);
  return (
    <>
      {tokens.map((tok, i) =>
        tok.type === 'plain' ? (
          <React.Fragment key={i}>{tok.text}</React.Fragment>
        ) : (
          <span key={i} className={`tok-${tok.type}`}>
            {tok.text}
          </span>
        )
      )}
    </>
  );
};

export const CodeBlock: React.FC<{ block: CodeExampleBlock }> = ({ block }) => {
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<TerminalLine[] | null>(null);
  const book = useContext(BookContext);
  const lines = block.code.split('\n');
  const isTerminal = block.language === 'terminal';
  const isCompileError = Boolean(block.compileError || block.statusTone === 'error');

  const handleCopy = async () => {
    const copyPayload = isTerminal
      ? lines
          .filter((l) => l.trim().startsWith('$ '))
          .map((l) => l.trim().slice(2))
          .join('\n') || block.code
      : block.code;
    try { await navigator.clipboard.writeText(copyPayload); } catch { window.prompt('Copy this code', copyPayload); return; }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleInlineRun = () => {
    setRunning(true);
    setOutput(null);

    window.setTimeout(() => {
      if (isTerminal) {
        const ws = createTerminalWorkspace(snippetMap, bookMeta.specVersion);
        const firstCmd = lines
          .map((l) => l.trim())
          .find((l) => l.startsWith('$ ') || (l && !l.startsWith('#')));
        const cmd = firstCmd ? (firstCmd.startsWith('$ ') ? firstCmd.slice(2) : firstCmd) : 'blood --version';
        const res = executeTerminalCommand(cmd, ws);
        setOutput(res.lines);
      } else if (block.snippet) {
        const ws = createTerminalWorkspace(snippetMap, bookMeta.specVersion);
        const res = executeTerminalCommand(`blood run ${block.snippet}`, ws);
        setOutput(res.lines);
      } else {
        const diags = analyzeBloodSource(block.code);
        if (hasErrors(diags)) {
          setOutput(
            formatDiagnosticsCli(block.filename, diags)
              .split('\n')
              .map((text) => ({ kind: 'err', text }))
          );
        } else {
          const tests = [...block.code.matchAll(/^\s*test\s+"([^"]+)"/gm)].map((m) => m[1]);
          const prints = [...block.code.matchAll(/println\(\s*"([^"]*)"\s*\)/g)].map((m) => m[1]);
          const out: TerminalLine[] = [];
          if (prints.length > 0) {
            prints.forEach((p) => out.push({ kind: 'stdout', text: p }));
          } else if (tests.length > 0) {
            tests.forEach((t) => out.push({ kind: 'ok', text: `PASS  ${t}` }));
          } else {
            out.push({ kind: 'ok', text: `check ok · ${block.filename} (0 errors)` });
          }
          setOutput(out);
        }
      }
      setRunning(false);
    }, 120);
  };

  return (
    <div className="bb-code-wrap">
      <div className={`bb-code-card${isTerminal ? ' is-terminal' : ''}${isCompileError ? ' is-compile-error' : ''}`}>
        <div className="bb-code-header">
          <div className="bb-code-meta">
            <span className="bb-code-file">{isTerminal ? block.filename : `Filename: ${block.filename}`}</span>
            {isCompileError && (
              <span className="bb-status-pill error">DOES NOT COMPILE</span>
            )}
          </div>
          <div className="bb-code-actions">
            {block.snippet && <a href={'#playground/' + block.snippet}>Playground</a>}
            <button type="button" className="bb-code-icon-btn" title="Copy code" onClick={handleCopy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="bb-code-icon-btn is-run"
              title="Run example"
              aria-label="Run example"
              onClick={handleInlineRun}
            >
              ▶
            </button>
          </div>
        </div>

      <div className="bb-code-body">
        {lines.map((line, idx) => {
          const lineNum = idx + 1;
          const isErrLine = block.diagnostic?.afterLine === lineNum;
          const trimmed = line.trimStart();
          const isCmd = isTerminal && trimmed.startsWith('$ ');
          return (
            <React.Fragment key={idx}>
              <div className={`bb-code-line ${isErrLine ? 'is-error-line' : ''}`}>
                {!isTerminal && <span className="bb-line-num">{lineNum}</span>}
                <span className="bb-line-text">
                  {isTerminal ? (
                    isCmd ? (
                      <>
                        <span className="bb-term-cmd-prompt">$</span>
                        <span className="bb-term-cmd-text">{trimmed.slice(2)}</span>
                      </>
                    ) : (
                      <span className="bb-term-out-text">{line}</span>
                    )
                  ) : (
                    <HighlightedLine line={line} />
                  )}
                </span>
              </div>
              {isErrLine && block.diagnostic && (
                <div
                  className={`bb-diagnostic ${
                    block.diagnostic.severity === 'warning' ? 'is-warning' : ''
                  }`}
                >
                  <div className="bb-diag-head">
                    <AlertTriangleIcon size={13} />
                    <span>
                      {block.diagnostic.severity === 'warning' ? 'WARNING' : 'ERROR'} [
                      {block.diagnostic.code}]: {block.diagnostic.title}
                    </span>
                  </div>
                  {block.diagnostic.lines.map((dLine, dIdx) => (
                    <div key={dIdx} className="bb-diag-line">
                      {dLine}
                    </div>
                  ))}
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      {block.timeline && block.timeline.length > 0 && (
        <div className="bb-timeline-pane">
          <div className="bb-timeline-title">
            {block.timelineTitle ?? 'STATE TIMELINE'}
          </div>
          <div className="bb-timeline-row">
            {block.timeline.map((node, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && (
                  <span className="bb-tl-edge">
                    <span>{node.edge}</span>
                    <ArrowRightIcon size={12} />
                  </span>
                )}
                <span className={`bb-tl-node ${node.status ?? 'muted'}`}>
                  {node.label}
                </span>
              </React.Fragment>
            ))}
          </div>
          {block.timeline.some((n) => n.caption) && (
            <div className="bb-tl-caption">
              {block.timeline.find((n) => n.caption)?.caption}
            </div>
          )}
        </div>
      )}
      </div>

      {(running || output) && (
        <div className="bb-inline-output" role="status" aria-live="polite">
          {running ? (
            <div className="bb-inline-output-line is-dim">Running...</div>
          ) : (
            <>
              <div className="bb-inline-output-lines">
                {output?.map((line, i) => (
                  <div key={i} className={`bb-inline-output-line is-${line.kind}`}>
                    {line.text}
                  </div>
                ))}
              </div>
              <div className="bb-inline-output-actions">
                {book && block.snippet && (
                  <button
                    type="button"
                    className="bb-inline-out-btn"
                    onClick={() => book.runInTerminal(`blood run ${block.snippet}`)}
                  >
                    Terminal
                  </button>
                )}
                <button
                  type="button"
                  className="bb-inline-out-btn"
                  aria-label="Hide output"
                  onClick={() => setOutput(null)}
                >
                  ×
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
