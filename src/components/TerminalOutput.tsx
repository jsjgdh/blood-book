import React from 'react';
import type { TerminalLine } from '../core/terminalSim';

interface CommandBlock {
  prompt?: string;
  cwd?: string;
  command?: string;
  lines: TerminalLine[];
  hasError: boolean;
  hasOk: boolean;
}

function groupIntoBlocks(lines: TerminalLine[]): CommandBlock[] {
  const blocks: CommandBlock[] = [];
  let current: CommandBlock | null = null;

  for (const line of lines) {
    if (line.kind === 'prompt') {
      const m = /^blood@book:([^$]+)\$\s*(.*)$/.exec(line.text);
      current = {
        prompt: line.text,
        cwd: m ? m[1] : '~/blood-book',
        command: m ? m[2] : line.text,
        lines: [],
        hasError: false,
        hasOk: false,
      };
      blocks.push(current);
    } else {
      if (!current) {
        current = { lines: [], hasError: false, hasOk: false };
        blocks.push(current);
      }
      current.lines.push(line);
      if (line.kind === 'err') current.hasError = true;
      if (line.kind === 'ok') current.hasOk = true;
    }
  }
  return blocks;
}

function renderFormattedLine(line: TerminalLine) {
  const text = line.text;

  // Test PASS line
  const passMatch = /^\s*(?:PASS\s+|test\s+"([^"]+)"\s+\.\.\.\s+lint ok)(.*)$/.exec(text);
  if (passMatch && line.kind === 'ok') {
    const label = passMatch[1] ?? passMatch[2]?.trim() ?? text.trim();
    return (
      <span className="bb-to-row">
        <span className="bb-to-badge is-ok">PASS</span>
        <span className="bb-to-text">{label}</span>
      </span>
    );
  }

  // Diagnostic error[code]: msg
  const errMatch = /^\s*error\[([^\]]+)\]:\s*(.*)$/i.exec(text);
  if (errMatch) {
    return (
      <span className="bb-to-row">
        <span className="bb-to-badge is-err">ERR</span>
        <code className="bb-to-code">{errMatch[1]}</code>
        <span className="bb-to-text">{errMatch[2]}</span>
      </span>
    );
  }

  // Hint line
  const hintMatch = /^\s*hint:\s*(.*)$/i.exec(text);
  if (hintMatch) {
    return (
      <span className="bb-to-row is-hint">
        <span className="bb-to-badge is-info">HINT</span>
        <span className="bb-to-text">{hintMatch[1]}</span>
      </span>
    );
  }

  // Guide card heading
  if (text.startsWith('# ')) {
    return <span className="bb-to-heading">{text.slice(2)}</span>;
  }

  return text;
}

export const TerminalOutput: React.FC<{ lines: TerminalLine[] }> = ({ lines }) => {
  const blocks = groupIntoBlocks(lines);

  return (
    <div className="bb-to-blocks">
      {blocks.map((blk, bIdx) =>
        blk.command ? (
          <div key={bIdx} className={`bb-to-block ${blk.hasError ? 'is-err' : blk.hasOk ? 'is-ok' : ''}`}>
            <div className="bb-to-block-head">
              <span className="bb-to-cwd">{blk.cwd}</span>
              <span className="bb-to-cmd">
                <span className="bb-term-cmd-prompt">$</span> {blk.command}
              </span>
              <span className={`bb-to-exit ${blk.hasError ? 'is-err' : 'is-ok'}`}>
                {blk.hasError ? 'exit 1' : 'exit 0'}
              </span>
            </div>
            <div className="bb-to-block-body">
              {blk.lines.map((line, lIdx) => (
                <div key={lIdx} className={`bb-term-line is-${line.kind}`}>
                  {renderFormattedLine(line)}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div key={bIdx} className="bb-to-banner">
            {blk.lines.map((line, lIdx) => (
              <div key={lIdx} className={`bb-term-line is-${line.kind}`}>
                {renderFormattedLine(line)}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
};
