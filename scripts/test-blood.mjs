import fs from 'node:fs/promises';
import path from 'node:path';
import { toolchain,runExample,pinnedVersion } from './blood-runner.mjs';

// Examples that use first-party packages need their manifest lines. Examples that
// touch the file system run natively, because the VM refuses host effects.
const setup = {
  bloodgrep: { native: true },
  config: { native: true },
  lesson_memfs: { native: true },
  ffi_abi: { deps: ['Dep { name: "abi", source: .Blood }'] },
  http_users: {
    native: true,
    deps: ['Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }'],
    grants: [
      'Grant { via: ["http", "schedule"], caps: [.Clock] }',
      'Grant { via: ["http", "tls"], caps: [.Fs] }',
      'Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }',
    ],
  },
  lesson_request_path: {
    native: true,
    deps: ['Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }'],
    grants: [
      'Grant { via: ["http", "schedule"], caps: [.Clock] }',
      'Grant { via: ["http", "tls"], caps: [.Fs] }',
      'Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }',
    ],
  },
  prefs_app: {
    deps: ['Dep { name: "ui", source: .Blood, allow_ffi: true, allow_callbacks: ["blood_ui_live_relayout_cb"] }'],
  },
  lesson_migrate_transfer: {
    native: true,
    deps: [
      'Dep { name: "sql", source: .Blood, caps: [.Clock] }',
      'Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }',
    ],
    grants: ['Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }'],
  },
  sql_orders: {
    native: true,
    deps: [
      'Dep { name: "sql", source: .Blood, caps: [.Clock] }',
      'Dep { name: "sql.sqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }',
    ],
    grants: ['Grant { via: ["sql.sqlite", "bsqlite"], caps: [.Clock, .Fs, .Stdio] }'],
  },
};

const dir=path.resolve(import.meta.dirname,'../content/snippets');
const files=(await fs.readdir(dir)).filter(f=>f.endsWith('.blood'));
const selected=[...new Set(process.argv.slice(2))];
if(selected.some(f=>!files.includes(f))) throw Error('Specify exact snippet names, for example hello.blood');
const tc=await toolchain();
if(!tc.available){
  console.error('No examples executed. Install Blood '+pinnedVersion+' or set BLOOD_BIN. '+tc.version);
  process.exit(2);
}

let passed=0, failed=0;
for(const file of selected.length?selected:files){
  const code=await fs.readFile(path.join(dir,file),'utf8');
  const test=/^\s*test\s+"/m.test(code);
  const res=await runExample(code,{test,trusted:true,...setup[file.replace(/\.blood$/,'')]});
  if(res.passed){
    passed++;
    console.log('PASS '+file+(test?' (check + tests)':' (check only)'));
  }else{
    failed++;
    console.error('FAIL '+file+'\n'+res.stdout);
  }
}
console.log('Compiler '+tc.version+' · '+passed+' passed, '+failed+' failed.');
if(failed)process.exitCode=1;
