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

interface TerminalDrawerProps {
  open: boolean;
  queuedCommand: { id: number; command: string } | null;
  onClose: () => void;
  onCommandConsumed: () => void;
}

const DRAWER_SHORTCUTS = [
  'blood --version',
  'blood guide',
  'blood test welcome.blood',
  'ls',
];

export const TerminalDrawer: React.FC<TerminalDrawerProps> = ({
  open,
  queuedCommand,
  onClose,
  onCommandConsumed,
}) => {
  const [workspace, setWorkspace] = useState<TerminalWorkspace>(() =>
    createTerminalWorkspace(snippetMap, bookMeta.specVersion)
  );
  const [lines, setLines] = useState<TerminalLine[]>([
    { kind: 'ok', text: `blood-book terminal · v${bookMeta.specVersion} (Ctrl+\` to toggle)` },
    { kind: 'dim', text: 'Type `help`, `blood guide sql`, `blood run welcome.blood`, or `tree`.' },
  ]);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const runCommand = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const currentWs = workspaceRef.current;
    const res = executeTerminalCommand(trimmed, currentWs);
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
      { kind: 'prompt', text: `blood@book:${currentWs.cwd}$ ${trimmed}` },
      ...res.lines,
    ]);
  };

  useEffect(() => {
    if (queuedCommand && open) {
      runCommand(queuedCommand.command);
      onCommandConsumed();
      inputRef.current?.focus();
    }
  }, [queuedCommand, open, onCommandConsumed]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    const el = outputRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  if (!open) return null;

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
      if (parts.length >= 2 && ['cat', 'check', 'test', 'run', 'lint'].includes(parts[parts.length - 2])) {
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

  return (
    <section
      className="bb-term-drawer"
      aria-label="Interactive terminal drawer"
      onClick={() => inputRef.current?.focus()}
    >
      <div className="bb-term-drawer-bar">
        <div className="bb-term-drawer-left">
          <span className="bb-term-live-dot" aria-hidden="true" />
          <span className="bb-term-drawer-title">TERMINAL · {workspace.cwd}</span>
          <div className="bb-term-drawer-quick">
            {DRAWER_SHORTCUTS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                className="bb-term-mini-chip"
                onClick={(e) => {
                  e.stopPropagation();
                  runCommand(cmd);
                }}
              >
                $ {cmd}
              </button>
            ))}
          </div>
        </div>
        <div className="bb-term-drawer-actions">
          <a href="#terminal" className="bb-term-mini-link" onClick={(e) => e.stopPropagation()}>
            Full screen
          </a>
          <button
            type="button"
            className="bb-copy-btn"
            onClick={(e) => {
              e.stopPropagation();
              setLines([]);
            }}
          >
            Clear
          </button>
          <button
            type="button"
            className="bb-copy-btn"
            aria-label="Close terminal drawer"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            Close
          </button>
        </div>
      </div>

      <div ref={outputRef} className="bb-term-drawer-output" role="log" aria-live="polite">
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
          placeholder="blood run welcome.blood | blood guide sql | help"
          aria-label="Drawer terminal command input"
          spellCheck={false}
          autoComplete="off"
        />
      </div>
    </section>
  );
};
