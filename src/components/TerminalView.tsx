import React, { useEffect, useRef, useState } from 'react';
import { bookMeta, snippetMap } from '../lib/bookData';
import {
  createTerminalWorkspace,
  executeTerminalCommand,
  TERMINAL_COMPLETIONS,
  type TerminalLine,
  type TerminalWorkspace,
} from '../core/terminalSim';
import { TerminalOutput } from './TerminalOutput';

const QUICK_COMMANDS = [
  'blood --version',
  'blood guide',
  'blood guide ownership',
  'blood guide traps',
  'blood check welcome.blood',
  'blood test bytes_buffers.blood',
  'blood new trail_cli',
  'ls',
];

export const TerminalView: React.FC = () => {
  const [workspace, setWorkspace] = useState<TerminalWorkspace>(() =>
    createTerminalWorkspace(snippetMap, bookMeta.specVersion)
  );
  const [lines, setLines] = useState<TerminalLine[]>([
    { kind: 'ok', text: `Blood Book Interactive Terminal · v${bookMeta.specVersion}` },
    {
      kind: 'dim',
      text: 'All 88 book snippets are mounted in ~/blood-book. Type `help`, `blood guide`, or click a command below.',
    },
  ]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const runCommand = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const res = executeTerminalCommand(trimmed, workspace);
    setWorkspace(res.workspace);
    setHistory((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 50));
    setHistoryIdx(-1);
    setInput('');
    if (res.clear) {
      setLines([]);
      return;
    }
    setLines((prev) => [
      ...prev,
      { kind: 'prompt', text: `blood@book:${workspace.cwd}$ ${trimmed}` },
      ...res.lines,
    ]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(input);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const next = Math.min(historyIdx + 1, history.length - 1);
      setHistoryIdx(next);
      setInput(history[next]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setInput('');
      } else {
        const next = historyIdx - 1;
        setHistoryIdx(next);
        setInput(history[next]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const q = input.trimStart();
      if (!q) return;
      const fileList = Object.keys(workspace.files);
      const parts = q.split(/\s+/);
      if (parts.length >= 2 && ['cat', 'check', 'test', 'lint'].includes(parts[parts.length - 2])) {
        const prefix = parts[parts.length - 1];
        const match = fileList.find((f) => f.startsWith(prefix));
        if (match) {
          parts[parts.length - 1] = match;
          setInput(parts.join(' '));
          return;
        }
      }
      const match = TERMINAL_COMPLETIONS.find((c) => c.startsWith(q));
      if (match) setInput(match);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      setLines([]);
    }
  };

  const sampleFiles = Object.keys(workspace.files).sort().slice(0, 14);

  return (
    <main className="bb-wide-page bb-term-page">
      <div className="bb-chapter-eyebrow">CLI Sandbox · Blood v{bookMeta.specVersion}</div>
      <h1 className="bb-chapter-title">Interactive Blood Terminal</h1>
      <p className="bb-chapter-subtitle">
        Explore built-in <code>blood guide</code> cards, inspect all {Object.keys(workspace.files).length} workspace files, scaffold packages, and run static checks right in the terminal.
      </p>

      <div className="bb-term-chips" role="group" aria-label="Quick terminal commands">
        {QUICK_COMMANDS.map((cmd) => (
          <button
            key={cmd}
            type="button"
            className="bb-term-chip"
            onClick={() => {
              runCommand(cmd);
              inputRef.current?.focus();
            }}
          >
            <span className="bb-term-chip-dollar">$</span> {cmd}
          </button>
        ))}
      </div>

      <div className="bb-term-layout">
        <section
          className="bb-term-window"
          aria-label="Blood CLI terminal"
          onClick={() => inputRef.current?.focus()}
        >
          <div className="bb-term-bar">
            <div className="bb-term-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <span className="bb-term-title">blood-cli — {workspace.cwd}</span>
            <button
              type="button"
              className="bb-copy-btn"
              onClick={(e) => {
                e.stopPropagation();
                setLines([]);
                inputRef.current?.focus();
              }}
            >
              Clear
            </button>
          </div>

          <div ref={outputRef} className="bb-term-output" role="log" aria-live="polite">
            <TerminalOutput lines={lines} />
          </div>

          <div className="bb-term-input-row">
            <span className="bb-term-prompt">blood@book:{workspace.cwd}$</span>
            <input
              ref={inputRef}
              type="text"
              className="bb-term-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a command (Tab to complete, Up/Down for history)..."
              aria-label="Terminal command input"
              spellCheck={false}
              autoComplete="off"
              autoFocus
            />
          </div>
        </section>

        <aside className="bb-term-sidebar">
          <div className="bb-rail-label">Workspace files</div>
          <p className="bb-term-side-note">
            Click a file to inspect it with <code>cat</code>, or run <code>blood test</code>.
          </p>
          <ul className="bb-term-files">
            {sampleFiles.map((file) => (
              <li key={file}>
                <button
                  type="button"
                  className="bb-term-file-btn"
                  onClick={() => runCommand(`cat ${file}`)}
                >
                  {file}
                </button>
                {file.endsWith('.blood') && (
                  <button
                    type="button"
                    className="bb-term-test-btn"
                    title={`Run blood test ${file}`}
                    onClick={() => runCommand(`blood test ${file}`)}
                  >
                    test
                  </button>
                )}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </main>
  );
};
