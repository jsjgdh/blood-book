import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { toolchain, pinnedVersion } from './blood-runner.mjs';

// Terminal listings show commands the reader will type. A command that the
// pinned compiler does not have sends the reader into an error message that the
// lesson never explains. This script asks the compiler about each verb and flag.

const execute = promisify(execFile);
const compiler = process.env.BLOOD_BIN || 'blood';
const chapters = path.resolve(import.meta.dirname, '../content/chapters');
const VERBS_WITH_SUBCOMMANDS = new Set(['pkg', 'toolchain', 'rewrite', 'cache', 'load', 'update', 'daemon', 'lsp']);
const GLOBAL_FLAGS = new Set(['--help', '-h', '--version', '-V', '--help-all', '--json', '--no-color', '--color', '--db', '--frozen', '--self-profile', '--store-branch', '--slot', '--read-only-store', '--self-profile-json', '--self-profile-trace', '--format', '--all-errors']);

const help = new Map();
async function helpFor(chain) {
  const key = chain.join(' ');
  if (help.has(key)) return help.get(key);
  let text = '';
  try {
    const result = await execute(compiler, [...chain.slice(1), '-h'], { timeout: 20000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    text = result.stdout + result.stderr;
  } catch (error) {
    text = String(error.stdout || '') + String(error.stderr || '');
  }
  help.set(key, text);
  return text;
}

/** Split a shell line into commands, so `blood check && blood test` checks both. */
function segments(line) {
  return line.split(/&&|\|\||[|;]/).map((s) => s.trim()).filter(Boolean);
}

function tokens(segment) {
  return segment.replace(/^\$\s*/, '').replace(/^>\s*/, '').replace(/^\([^)]*\)\s*/, '').split(/\s+/).filter(Boolean);
}

async function checkCommand(segment) {
  const parts = tokens(segment);
  if (parts[0] !== 'blood') return null;
  const problems = [];
  const chain = ['blood'];
  let i = 1;
  while (i < parts.length && parts[i].startsWith('-')) {
    const flag = parts[i].split('=')[0];
    if (!GLOBAL_FLAGS.has(flag)) problems.push(`unknown global flag ${flag}`);
    i++;
  }
  if (i >= parts.length) return null;
  const verb = parts[i];
  chain.push(verb);
  i++;
  const verbHelp = await helpFor(chain);
  if (!verbHelp.includes(`blood ${verb}`)) problems.push(`unknown verb ${verb}`);
  if (VERBS_WITH_SUBCOMMANDS.has(verb) && i < parts.length && !parts[i].startsWith('-')) {
    const sub = parts[i];
    chain.push(sub);
    i++;
    if (!new RegExp(`\\b${sub}\\b`).test(verbHelp)) problems.push(`unknown ${verb} subcommand ${sub}`);
  }
  const helpText = await helpFor(chain);
  for (; i < parts.length; i++) {
    const token = parts[i];
    if (token === '--') break;
    if (!token.startsWith('-') || token === '-') continue;
    const flag = token.split('=')[0];
    if (GLOBAL_FLAGS.has(flag)) continue;
    if (!helpText.includes(flag)) problems.push(`unknown flag ${flag}`);
  }
  return problems.length ? problems.map((p) => `${p} in "${segment}"`) : null;
}

const files = (await fs.readdir(chapters)).filter((f) => f.endsWith('.md')).sort();
const tc = await toolchain();
if (!tc.available) {
  console.error(`No commands checked. Install Blood ${pinnedVersion} or set BLOOD_BIN. ${tc.version}`);
  process.exit(2);
}

let checked = 0, failed = 0;
for (const file of files) {
  const lines = (await fs.readFile(path.join(chapters, file), 'utf8')).replace(/\r\n/g, '\n').split('\n');
  let inTerminal = false;
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (line.startsWith('```')) {
      inTerminal = !inTerminal && line.startsWith('```terminal');
      continue;
    }
    if (!inTerminal) continue;
    for (const segment of segments(line)) {
      if (tokens(segment)[0] !== 'blood') continue;
      checked++;
      const problems = await checkCommand(segment);
      if (problems) {
        failed++;
        console.error(`FAIL ${file}:${n + 1}\n  ${problems.join('\n  ')}`);
      }
    }
  }
}
console.log(`Compiler ${tc.version} · ${checked} blood commands, ${failed} failed.`);
if (failed) process.exitCode = 1;
