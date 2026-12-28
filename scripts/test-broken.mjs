import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { toolchain, pinnedVersion } from './blood-runner.mjs';

// The book shows code that must fail to compile, so the reader learns to read
// a refusal. If the compiler starts to accept one of those listings, the lesson
// is wrong. This script compiles each one and prints the diagnostic code it
// really produces, so the prose can name the right code.

const execute = promisify(execFile);
const compiler = process.env.BLOOD_BIN || 'blood';
const chapters = path.resolve(import.meta.dirname, '../content/chapters');

const tc = await toolchain();
if (!tc.available) {
  console.error(`No listings checked. Install Blood ${pinnedVersion} or set BLOOD_BIN. ${tc.version}`);
  process.exit(2);
}

async function checkCode(code, manifest = '') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blood-broken-'));
  try {
    // Some refusals depend on the package manifest, for example a missing capability.
    // A listing states those lines with manifest="..." so the check sees the same file.
    const lines = manifest ? manifest.split(';').map((line) => '    ' + line.trim()) : [];
    await fs.writeFile(path.join(dir, 'package.blood'), 'Package {\n    name: "book_listing"\n' + lines.join('\n') + (lines.length ? '\n' : '') + '}\n');
    await fs.writeFile(path.join(dir, 'listing.blood'), code + '\n');
    if (manifestInside(manifest)) {
      // A listing that names a package needs its lock file before the compiler reads it.
      await execute(compiler, ['pkg', 'lock'], { cwd: dir, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    }
    try {
      const result = await execute(compiler, ['check', 'listing.blood'], { cwd: dir, timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
      return { ok: true, output: result.stdout + result.stderr };
    } catch (error) {
      return { ok: false, output: String(error.stdout || '') + String(error.stderr || '') };
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

// The manifest lines each package needs. Keep in step with scripts/test-blood.mjs.
const PACKAGE_LINES = {
  http: ['deps: [Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }]',
    'grants: [Grant { via: ["http", "schedule"], caps: [.Clock] }, Grant { via: ["http", "tls"], caps: [.Fs] }, Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }]'],
  sql: ['deps: [Dep { name: "sql", source: .Blood, caps: [.Clock] }, Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }]',
    'grants: [Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }]'],
};

function packageLines(names) {
  return names.filter((name) => name && PACKAGE_LINES[name]).flatMap((name) => PACKAGE_LINES[name]).join(';');
}

function manifestInside(manifest) {
  return manifest.includes('deps:');
}

function diagnosticCode(output) {
  const match = output.match(/\b(?:rejected|error|refused|unsupported)\s+([a-z][a-z0-9_]+)/i) ?? output.match(/\b(syntax_error|type_error|unbound_name)\b/);
  return match?.[1] ?? 'unknown';
}

const files = (await fs.readdir(chapters)).filter((f) => f.endsWith('.md')).sort();
let checked = 0, wrong = 0;
const codes = new Map();
for (const file of files) {
  const lines = (await fs.readFile(path.join(chapters, file), 'utf8')).replace(/\r\n/g, '\n').split('\n');
  for (let n = 0; n < lines.length; n++) {
    if (!/^```blood[^\n]*status="compile-error"/.test(lines[n])) continue;
    if (/snippet="/.test(lines[n])) throw Error(`${file}:${n + 1} marks a snippet as a broken listing`);
    // A listing states manifest lines with manifest="caps: [.Fs]", and names
    // packages with deps="http sql". Both are optional.
    const manifest = [
      /manifest="([^"]*)"/.exec(lines[n])?.[1] ?? '',
      packageLines((/deps="([^"]*)"/.exec(lines[n])?.[1] ?? '').split(/\s+/)),
    ].filter(Boolean).join(';');
    const body = [];
    let i = n + 1;
    while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
    const result = await checkCode(body.join('\n').trim(), manifest);
    checked++;
    if (result.ok) {
      wrong++;
      console.error(`COMPILES ${file}:${n + 1} — the listing must fail, but the compiler accepts it`);
    } else {
      const code = diagnosticCode(result.output);
      codes.set(code, (codes.get(code) ?? 0) + 1);
      console.log(`${file}:${n + 1} ${code}`);
    }
    n = i;
  }
}
console.log(`Compiler ${tc.version} · ${checked} broken listings, ${wrong} accepted.`);
console.log('Diagnostics:', [...codes].map(([code, count]) => `${code}×${count}`).join(', '));
if (wrong) process.exitCode = 1;
