import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { toolchain, pinnedVersion } from './blood-runner.mjs';

// The appendix on diagnostics must list the codes the reader will meet. Every
// code below comes from a listing in the book, so the table describes real
// refusals instead of a remembered list. Run with --markdown to print it.

const execute = promisify(execFile);
const compiler = process.env.BLOOD_BIN || 'blood';
const chapters = path.resolve(import.meta.dirname, '../content/chapters');
const markdown = process.argv.includes('--markdown');

const tc = await toolchain();
if (!tc.available) {
  console.error(`No table generated. Install Blood ${pinnedVersion} or set BLOOD_BIN. ${tc.version}`);
  process.exit(2);
}

async function refusal(code, manifest) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blood-diag-'));
  try {
    const lines = manifest ? manifest.split(';').map((line) => '    ' + line.trim()) : [];
    await fs.writeFile(path.join(dir, 'package.blood'), 'Package {\n    name: "book_listing"\n' + lines.join('\n') + (lines.length ? '\n' : '') + '}\n');
    await fs.writeFile(path.join(dir, 'listing.blood'), code + '\n');
    if (manifest.includes('deps:')) {
      await execute(compiler, ['pkg', 'lock'], { cwd: dir, timeout: 120000, windowsHide: true });
    }
    try {
      await execute(compiler, ['check', 'listing.blood'], { cwd: dir, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
      return null;
    } catch (error) {
      return String(error.stdout || '') + String(error.stderr || '');
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const PACKAGE_LINES = {
  http: ['deps: [Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }]',
    'grants: [Grant { via: ["http", "schedule"], caps: [.Clock] }, Grant { via: ["http", "tls"], caps: [.Fs] }, Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }]'],
  sql: ['deps: [Dep { name: "sql", source: .Blood, caps: [.Clock] }, Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }]',
    'grants: [Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }]'],
};

/** The first sentence the compiler prints, with the file coordinates removed. */
function message(output, code) {
  const line = output.split('\n').find((text) => /rejected|unsupported|error:/.test(text)) ?? '';
  const short = line
    .split(' at listing.blood')[0]
    .replace(/^\[[a-z]+\]\s*/, '')
    .replace(new RegExp('^(rejected|unsupported) ' + code + ':?\s*'), '')
    .replace(/\(book_listing:[^)]*\)\s*$/, '')
    .replace(/\(in [^)]*\)\s*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/`/g, '')
    .trim();
  return short.length > 150 ? short.slice(0, 147).trimEnd() + '...' : short;
}

const found = new Map();
for (const file of (await fs.readdir(chapters)).filter((name) => name.endsWith('.md')).sort()) {
  const lines = (await fs.readFile(path.join(chapters, file), 'utf8')).replace(/\r\n/g, '\n').split('\n');
  for (let n = 0; n < lines.length; n++) {
    if (!/^```blood[^\n]*status="compile-error"/.test(lines[n])) continue;
    const deps = (/deps="([^"]*)"/.exec(lines[n])?.[1] ?? '').split(/\s+/);
    const manifest = [
      /manifest="([^"]*)"/.exec(lines[n])?.[1] ?? '',
      deps.flatMap((name) => PACKAGE_LINES[name] ?? []).join(';'),
    ].filter(Boolean).join(';');
    const body = [];
    let i = n + 1;
    while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
    const output = await refusal(body.join('\n').trim(), manifest);
    n = i;
    if (!output) continue;
    const code = output.match(/\b(?:rejected|unsupported)\s+([a-z][a-z0-9_]+)/i)?.[1]
      ?? output.match(/\b(syntax_error|type_error)\b/)?.[1] ?? 'unknown';
    if (!found.has(code)) found.set(code, { text: message(output, code), where: `${file.replace(/\.md$/, '')}` });
  }
}

const rows = [...found].sort(([a], [b]) => a.localeCompare(b));
if (markdown) {
  console.log('| Code | Usual meaning |');
  console.log('| --- | --- |');
  for (const [code, { text }] of rows) console.log(`| \`${code}\` | ${text.replace(/\|/g, '\\|')} |`);
} else {
  for (const [code, { text, where }] of rows) console.log(`${code}\t${where}\t${text}`);
  console.log(`Compiler ${tc.version} · ${rows.length} codes from the broken listings.`);
}
