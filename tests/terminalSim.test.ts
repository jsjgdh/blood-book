import { describe, expect, it } from 'vitest';
import {
  createTerminalWorkspace,
  executeTerminalCommand,
} from '../src/core/terminalSim';

const sampleSnippets = {
  'welcome.blood': 'namespace welcome\n\ntest "counts beds" {\n    let beds: u64 = 5\n    assert beds == 5\n}\n',
  'broken.blood': 'namespace broken\n\nfn bad() {\n    let mut x = 1\n}\n',
};

describe('Interactive Blood CLI terminal simulator', () => {
  it('prints pinned toolchain version', () => {
    const ws = createTerminalWorkspace(sampleSnippets, '0.0.25');
    const res = executeTerminalCommand('blood --version', ws);
    expect(res.lines[0].kind).toBe('ok');
    expect(res.lines[0].text).toContain('0.0.25');
  });

  it('serves built-in blood guide cards and handles unknown topics', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const indexRes = executeTerminalCommand('blood guide', ws);
    expect(indexRes.lines.some((l) => l.text.includes('ownership'))).toBe(true);

    const trapsRes = executeTerminalCommand('blood guide traps', ws);
    expect(trapsRes.lines.some((l) => l.text.includes('SecureMap'))).toBe(true);

    const badRes = executeTerminalCommand('blood guide nonexistent', ws);
    expect(badRes.lines[0].kind).toBe('err');
  });

  it('checks valid and invalid Blood files via blood check', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const okRes = executeTerminalCommand('blood check welcome.blood', ws);
    expect(okRes.lines[0].kind).toBe('ok');
    expect(okRes.lines[0].text).toContain('0 errors');

    const errRes = executeTerminalCommand('blood check broken.blood', ws);
    expect(errRes.lines.some((l) => l.kind === 'err' && l.text.includes('unexpected_let_mut'))).toBe(true);
  });

  it('discovers named test blocks in blood test', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const res = executeTerminalCommand('blood test welcome.blood', ws);
    expect(res.lines.some((l) => l.kind === 'ok' && l.text.includes('counts beds'))).toBe(true);
  });

  it('scaffolds a new package with blood new and allows cat + blood test', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const created = executeTerminalCommand('blood new trail_cli', ws);
    expect(created.workspace.files['trail_cli.blood']).toBeDefined();

    const inspected = executeTerminalCommand('cat trail_cli.blood', created.workspace);
    expect(inspected.lines.some((l) => l.text.includes('namespace trail_cli'))).toBe(true);

    const tested = executeTerminalCommand('blood test trail_cli.blood', created.workspace);
    expect(tested.lines.some((l) => l.kind === 'ok' && l.text.includes('greets traveler'))).toBe(true);
  });

  it('supports blood run, blood fmt, tree, grep, and new guide cards', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const runRes = executeTerminalCommand('blood run welcome.blood', ws);
    expect(runRes.lines.some((l) => l.kind === 'ok' && l.text.includes('counts beds'))).toBe(true);

    const fmtRes = executeTerminalCommand('blood fmt --check welcome.blood', ws);
    expect(fmtRes.lines[0].kind).toBe('ok');

    const treeRes = executeTerminalCommand('tree welcome', ws);
    expect(treeRes.lines.some((l) => l.text.includes('welcome.blood'))).toBe(true);

    const grepRes = executeTerminalCommand('grep beds welcome.blood', ws);
    expect(grepRes.lines.some((l) => l.text.includes('welcome.blood:4'))).toBe(true);

    const sqlGuide = executeTerminalCommand('blood guide sql', ws);
    expect(sqlGuide.lines.some((l) => l.text.includes('sql.sqlite.Memory'))).toBe(true);
  });

  it('supports ls filtering, clear, help, and unknown commands', () => {
    const ws = createTerminalWorkspace(sampleSnippets);
    const filtered = executeTerminalCommand('ls welcome', ws);
    expect(filtered.lines[0].text).toContain('welcome.blood');

    const cleared = executeTerminalCommand('clear', ws);
    expect(cleared.clear).toBe(true);

    const unknown = executeTerminalCommand('foobar', ws);
    expect(unknown.lines[0].kind).toBe('err');
  });
});
