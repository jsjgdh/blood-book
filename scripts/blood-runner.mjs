import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import manifest from '../content/book.json' with { type:'json' };

const execute = promisify(execFile);
const compiler = process.env.BLOOD_BIN || 'blood';
export const pinnedVersion = manifest.specVersion;

export async function toolchain() {
  try {
    const {stdout,stderr} = await execute(compiler,['--version'],{timeout:10000,windowsHide:true});
    const version = (stdout+' '+stderr).trim();
    return {available:version.match(/\d+\.\d+\.\d+/)?.[0]===pinnedVersion,version};
  } catch (error) {
    return {available:false,version:error.message};
  }
}

export async function runExample(code,{test=false,trusted=false,deps=[],grants=[],native=false}={}) {
  if(!trusted) throw Error('Only run trusted local Blood code. The compiler is not a sandbox.');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'blood-book-'));
  try {
    const fields=['    name: "book_example"'];
    if(deps.length) fields.push('    deps: [\n        '+deps.join('\n        ')+'\n    ]');
    if(grants.length) fields.push('    grants: [\n        '+grants.join('\n        ')+'\n    ]');
    await fs.writeFile(path.join(dir,'package.blood'),'Package {\n'+fields.join('\n')+'\n}\n');
    await fs.writeFile(path.join(dir,'example.blood'),code);
    let stdout='';
    if(deps.length) {
      try {
        const lock=await execute(compiler,['pkg','lock'],{cwd:dir,timeout:120000,maxBuffer:1024*1024,windowsHide:true});
        stdout+=lock.stdout+lock.stderr;
      } catch(error) {
        return {passed:false,stdout:stdout+(error.stdout||'')+(error.stderr||'')+'\n'+error.message};
      }
    }
    // A passing test run alone can miss problems in code that no test reaches.
    // The VM refuses host effects, so examples that use the file system run natively.
    const commands = test ? [['check'],[...(native ? ['test'] : ['test','--engine','vm'])]] : [['check']];
    for(const args of commands) {
      stdout+='blood '+args.join(' ')+'\n';
      try {
        const result=await execute(compiler,args,{cwd:dir,timeout:120000,maxBuffer:1024*1024,windowsHide:true});
        stdout+=result.stdout+result.stderr;
      } catch(error) {
        return {passed:false,stdout:stdout+(error.stdout||'')+(error.stderr||'')+'\n'+error.message};
      }
    }
    return {passed:true,stdout};
  } finally {
    await fs.rm(dir,{recursive:true,force:true});
  }
}
