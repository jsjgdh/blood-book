import React, { useContext, useState } from 'react';
import { CodeExampleBlock } from '../types/book';
import { BookContext } from '../state/BookContext';
import { bookMeta, snippetMap } from '../lib/bookData';
import { readSaved, save } from '../lib/reader';
import { createTerminalWorkspace, executeTerminalCommand, type TerminalLine } from '../core/terminalSim';
import { analyzeBloodSource, formatDiagnosticsCli, hasErrors } from '../core/diagnostics';
import { runBloodWasm } from '../core/wasmRunner';
import { tokenizeBloodLine } from '../utils/bloodHighlight';
import { AlertTriangleIcon, ArrowRightIcon } from './Icons';
import { CodeEditor } from './CodeEditor';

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
  const storageKey = block.snippet ? `blood-play:${block.snippet}` : null;
  const [code, setCode] = useState<string>(() => (storageKey ? readSaved(storageKey) ?? block.code : block.code));
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<TerminalLine[] | null>(null);
  const [runEngine, setRunEngine] = useState<'wasm' | 'lint' | 'terminal' | null>(null);
  const book = useContext(BookContext);

  const isTerminal = block.language === 'terminal';
  const isCompileError = Boolean(block.compileError || block.statusTone === 'error');
  const isModified = code !== block.code;
  const lines = code.split('\n');

  const handleCodeChange = (next: string) => {
    setCode(next);
    if (storageKey) save(storageKey, next);
  };

  const handleReset = () => {
    setCode(block.code);
    if (storageKey) save(storageKey, block.code);
    setOutput(null);
    setRunEngine(null);
  };

  const handleCopy = async () => {
    const copyPayload = isTerminal
      ? lines
          .filter((l) => l.trim().startsWith('$ '))
          .map((l) => l.trim().slice(2))
          .join('\n') || code
      : code;
    try {
      await navigator.clipboard.writeText(copyPayload);
    } catch {
      window.prompt('Copy this code', copyPayload);
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleInlineRun = async () => {
    if (running) return;
    setRunning(true);
    setOutput(null);
    setRunEngine(null);

    try {
      if (isTerminal) {
        const ws = createTerminalWorkspace(snippetMap, bookMeta.specVersion);
        const firstCmd = lines
          .map((l) => l.trim())
          .find((l) => l.startsWith('$ ') || (l && !l.startsWith('#')));
        const cmd = firstCmd ? (firstCmd.startsWith('$ ') ? firstCmd.slice(2) : firstCmd) : 'blood --version';
        const res = executeTerminalCommand(cmd, ws);
        setRunEngine('terminal');
        setOutput(res.lines);
        return;
      }

      const res = await runBloodWasm(code);

      if (!res.supported) {
        // Honest fallback when the snippet uses host effects or external packages not in standalone Wasm.
        const out: TerminalLine[] = [
          {
            kind: 'warn',
            text: `wasm: ${res.unsupportedReason ?? 'requires host runtime'} — ran offline static check`,
          },
        ];
        const diags = analyzeBloodSource(code);
        if (hasErrors(diags)) {
          formatDiagnosticsCli(block.filename, diags)
            .split('\n')
            .forEach((text) => out.push({ kind: 'err', text }));
        } else {
          out.push({ kind: 'ok', text: `check ok · ${block.filename} (0 static errors)` });
        }
        setRunEngine('lint');
        setOutput(out);
        return;
      }

      if (!res.compiled) {
        setRunEngine('wasm');
        setOutput(
          formatDiagnosticsCli(block.filename, res.diagnostics)
            .split('\n')
            .map((text) => ({ kind: 'err', text }))
        );
        return;
      }

      const out: TerminalLine[] = [];
      for (const line of res.stdout) {
        out.push({ kind: 'stdout', text: line });
      }
      for (const line of res.stderr) {
        out.push({ kind: 'err', text: line });
      }
      for (const t of res.tests) {
        if (t.passed) {
          out.push({ kind: 'ok', text: `PASS  ${t.name}` });
        } else {
          out.push({ kind: 'err', text: `FAIL  ${t.name} — ${t.error}` });
        }
      }
      if (out.length === 0) {
        out.push({ kind: 'ok', text: `wasm ok · ${block.filename} (0 errors)` });
      }
      out.push({
        kind: 'dim',
        text: `wasm · ${res.wasmBytes} B · ${res.runMs} ms`,
      });
      setRunEngine('wasm');
      setOutput(out);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className={`bb-code-wrap${editing ? ' is-editing' : ''}`}>
      <div
        className={`bb-code-card${isTerminal ? ' is-terminal' : ''}${isCompileError ? ' is-compile-error' : ''}${
          editing ? ' is-editing' : ''
        }`}
      >
        <div className="bb-code-header">
          <div className="bb-code-meta">
            <span className="bb-code-file">{isTerminal ? block.filename : `Filename: ${block.filename}`}</span>
            {isCompileError && !isModified && (
              <span className="bb-status-pill error">DOES NOT COMPILE</span>
            )}
            {isModified && <span className="bb-status-pill">MODIFIED</span>}
          </div>
          <div className="bb-code-actions">
            {!isTerminal && isModified && (
              <button
                type="button"
                className="bb-code-icon-btn"
                title="Reset to original example"
                onClick={handleReset}
              >
                Reset
              </button>
            )}
            {!isTerminal && (
              <button
                type="button"
                className={`bb-code-icon-btn bb-playground-toggle${editing ? ' is-active' : ''}`}
                title={editing ? 'Close inline editor' : 'Edit and run inline with WebAssembly'}
                aria-expanded={editing}
                onClick={() => setEditing((v) => !v)}
              >
                {editing ? 'Done' : 'Playground'}
              </button>
            )}
            <button type="button" className="bb-code-icon-btn" title="Copy code" onClick={handleCopy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              className="bb-code-icon-btn is-run"
              title={isTerminal ? 'Run command' : 'Run in WebAssembly (Ctrl+Enter)'}
              aria-label={isTerminal ? 'Run command' : 'Run in WebAssembly'}
              disabled={running}
              onClick={() => void handleInlineRun()}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M4 2.5v11l9-5.5-9-5.5z" />
              </svg>
            </button>
          </div>
        </div>

        {editing && !isTerminal ? (
          <CodeEditor
            embedded
            ariaLabel={`Edit ${block.filename}`}
            filename={block.filename}
            value={code}
            onChange={handleCodeChange}
            onRun={() => void handleInlineRun()}
            minRows={Math.max(4, Math.min(20, lines.length + 1))}
            maxRows={28}
          />
        ) : (
          <div className="bb-code-body">
            {lines.map((line, idx) => {
              const lineNum = idx + 1;
              const isErrLine = !isModified && block.diagnostic?.afterLine === lineNum;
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
        )}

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
        <div
          className={`bb-inline-output${runEngine === 'wasm' ? ' is-wasm' : ''}`}
          role="status"
          aria-live="polite"
        >
          {running ? (
            <div className="bb-inline-output-line is-dim">Compiling &amp; running in WebAssembly…</div>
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
