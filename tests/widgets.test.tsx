import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StateMachineWidget } from '../src/components/StateMachineWidget';
import { DeriveExplorerWidget } from '../src/components/DeriveExplorerWidget';
import { MemoryDiagramWidget } from '../src/components/MemoryDiagramWidget';
import { CodeEditor } from '../src/components/CodeEditor';
import { TerminalOutput } from '../src/components/TerminalOutput';
import { StatusBar } from '../src/components/StatusBar';
import { TerminalDrawer } from '../src/components/TerminalDrawer';
import { RichText, stripInlineMarkdown } from '../src/components/RichText';
import type { DeriveExplorerBlock, MemoryDiagramBlock, StateMachineBlock } from '../src/types/book';

const sampleStateMachine: StateMachineBlock = {
  type: 'state-machine',
  title: 'Airlock Interlock',
  subtitle: 'Toggle BUG vs FIXED',
  modes: [
    {
      id: 'bug',
      label: 'BUG',
      verdictBadge: 'BOTH OPEN',
      verdictTone: 'error',
      verdictText: 'both doors open in 4 steps.',
      code: 'let lock = Airlock { interlock: false }',
      steps: [
        {
          step: 1,
          action: 'Init',
          stateSummary: '(Shut, Shut)',
          doors: [{ name: 'inner', status: 'closed' }],
          explanation: 'Initial state.',
        },
        {
          step: 2,
          action: 'OpenBoth',
          stateSummary: '(Open, Open)',
          doors: [{ name: 'inner', status: 'error' }],
          violation: 'BOTH OPEN',
          explanation: 'Invariant broken.',
        },
      ],
    },
  ],
};

const sampleDerive: DeriveExplorerBlock = {
  type: 'derive-explorer',
  title: 'Compile-time @derive',
  subtitle: 'Inspect JSON and SQL generation',
  tabs: [
    {
      id: 'json',
      label: 'JSON',
      caption: 'Serializes Observation.',
      attribute: '@derive(std.Json)',
      bloodCode: 'struct Observation { name: str }',
      generatedLabel: 'Wire output',
      generatedOutput: '{"name":"Mimas"}',
    },
  ],
};

describe('Interactive reader components', () => {
  it('renders StateMachineWidget with BUG/FIXED tabs and violation badge', () => {
    const html = renderToStaticMarkup(React.createElement(StateMachineWidget, { block: sampleStateMachine }));
    expect(html).toContain('Airlock Interlock');
    expect(html).toContain('BOTH OPEN');
    expect(html).toContain('replay');
  });

  it('renders DeriveExplorerWidget with compile-time attribute and output', () => {
    const html = renderToStaticMarkup(React.createElement(DeriveExplorerWidget, { block: sampleDerive }));
    expect(html).toContain('@derive(std.Json)');
    expect(html).toContain('Wire output');
    expect(html).toContain('Mimas');
  });

  it('renders CodeEditor with syntax highlighting overlay, IDE chrome, and live diagnostics', () => {
    const html = renderToStaticMarkup(
      React.createElement(CodeEditor, {
        value: 'namespace bad\nlet mut x = 1',
        filename: 'bad.blood',
        onChange: () => {},
        ariaLabel: 'Test editor',
      })
    );
    expect(html).toContain('bad.blood');
    expect(html).toContain('tok-kw');
    expect(html).toContain('1 error');
    expect(html).toContain('unexpected_let_mut');
    expect(html).toContain('L2');
  });

  it('renders TerminalOutput as structured command blocks with PASS/ERR badges', () => {
    const html = renderToStaticMarkup(
      React.createElement(TerminalOutput, {
        lines: [
          { kind: 'prompt', text: 'blood@book:~/blood-book$ blood run welcome.blood' },
          { kind: 'ok', text: '  PASS  counts beds' },
        ],
      })
    );
    expect(html).toContain('bb-to-block');
    expect(html).toContain('exit 0');
    expect(html).toContain('bb-to-badge is-ok');
    expect(html).toContain('counts beds');
  });

  it('renders StatusBar with version, progress, and terminal toggle', () => {
    const html = renderToStaticMarkup(
      React.createElement(StatusBar, {
        mode: 'home',
        focus: false,
        drawerOpen: true,
        solvedCount: 3,
        totalCount: 104,
        onToggleDrawer: () => {},
        onOpenSearch: () => {},
        onOpenShortcuts: () => {},
      })
    );
    expect(html).toContain('blood v0.0.25');
    expect(html).toContain('3/104 solved');
    expect(html).toContain('$ terminal');
  });

  it('renders TerminalDrawer only when open', () => {
    const closed = renderToStaticMarkup(
      React.createElement(TerminalDrawer, {
        open: false,
        queuedCommand: null,
        onClose: () => {},
        onCommandConsumed: () => {},
      })
    );
    expect(closed).toBe('');

    const opened = renderToStaticMarkup(
      React.createElement(TerminalDrawer, {
        open: true,
        queuedCommand: null,
        onClose: () => {},
        onCommandConsumed: () => {},
      })
    );
    expect(opened).toContain('TERMINAL · ~/blood-book');
    expect(opened).toContain('blood@book:~/blood-book$');
  });

  it('renders Aquascope MemoryDiagramWidget with side-by-side snapshots, SVG arrows, and error emblem', () => {
    const block: MemoryDiagramBlock = {
      type: 'memory-diagram',
      title: 'Move vs Borrow',
      subtitle: 'Compare L1 and L2',
      compileError: true,
      code: 'greet(move m1)\nlet n = m1.len()',
      snapshots: [
        {
          badge: 'L1',
          line: 1,
          tone: 'normal',
          caption: 'm1 moved into g1',
          stack: [
            { name: 'main', vars: [{ name: 'm1', state: 'moved', pointsTo: 'b1', faded: true }] },
            { name: 'greet', vars: [{ name: 'g1', state: 'owned', pointsTo: 'b1' }] },
          ],
          heap: [{ id: 'b1', label: 'buf', cells: ['H', 'i'], state: 'live' }],
        },
        {
          badge: 'L2',
          line: 2,
          tone: 'error',
          caption: 'use after move',
          errorBanner: 'ERROR [use_after_move]: m1 moved',
          stack: [{ name: 'main', vars: [{ name: 'm1', state: 'error' }] }],
          heap: [],
        },
      ],
    };

    const html = renderToStaticMarkup(React.createElement(MemoryDiagramWidget, { block }));
    expect(html).toContain('bb-aqua-card');
    expect(html).toContain('COMPARE ALL');
    expect(html).toContain('L1');
    expect(html).toContain('L2');
    expect(html).toContain('marker-end="url(#arrow-active-');
    expect(html).toContain('marker-end="url(#arrow-faded-');
    expect(html).toContain('bb-aqua-emblem is-error');
  });

  it('renders inline markdown inside links and strips markdown cleanly for titles', () => {
    const html = renderToStaticMarkup(
      React.createElement(RichText, { text: 'See [`provide`](#ch/services-provide) or [Blood](https://blood-lang.org).' })
    );
    expect(html).toContain('<a href="#ch/services-provide"><code class="bb-inline-code">provide</code></a>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(stripInlineMarkdown('Linear Types, Arenas & `defer`')).toBe('Linear Types, Arenas & defer');
  });
});
