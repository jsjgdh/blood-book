import http from 'node:http';
import { toolchain,runExample } from './blood-runner.mjs';
const tc=await toolchain();if(!tc.available){console.error('Pinned compiler unavailable: '+tc.version);process.exit(2);}
if(!process.argv.includes('--trusted-local')){console.error('Use --trusted-local only for your own trusted examples. This is not a security sandbox.');process.exit(2);}
const allowed=new Set(['http://localhost:5173','http://127.0.0.1:5173','http://localhost:4173','http://127.0.0.1:4173']);
let busy=false;
const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin;
  if(!allowed.has(origin)){res.writeHead(403).end();return;}
  res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Blood-Book');
  if(req.method==='OPTIONS'){res.writeHead(204).end();return;}
  if(req.url!=='/api/check'||req.method!=='POST'||req.headers['x-blood-book']!=='local-trusted'){res.writeHead(403).end();return;}
  if(busy){res.writeHead(429).end();return;}busy=true;
  try{let body='';for await(const chunk of req){body+=chunk;if(body.length>65536){res.writeHead(413).end();return;}}
  const {code}=JSON.parse(body);if(typeof code!=='string'||!code.trim()){res.writeHead(400).end();return;}
  const result=await runExample(code,{trusted:true});
  res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({...result,diagnostics:[{severity:result.passed?'ok':'error',code:result.passed?'compiler_check':'compiler_error',message:result.passed?'Real Blood check succeeded. Tests were not executed.':'Blood rejected the example. See compiler output.'}]}));
  }catch(e){res.writeHead(500).end();}finally{busy=false;}
});server.listen(4099,'127.0.0.1',()=>console.log('Trusted local Blood checker at 127.0.0.1:4099'));
