import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

// Reuse the production output, including its resolved Markdown and syntax widgets.
const html = await readFile('dist/index.html','utf8');
const entry = html.match(/<script[^>]*src="([^"]+)"/)?.[1];
const sheet = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"/)?.[1];
if (!entry || !sheet) throw Error('Missing Vite entry or stylesheet');
const {outputFiles} = await build({
  entryPoints:['dist'+entry], bundle:true, write:false, format:'iife', minify:true, target:'es2022',
});
const css = await readFile('dist'+sheet,'utf8');
const art = await readFile('dist/summit.webp','base64');
const js = outputFiles[0].text.replaceAll('./summit.webp','data:image/webp;base64,'+art)
  .replace(/<\/script/gi,'<\\/script');
const offline = html.replace(/<script[^>]+><\/script>|<link rel="(?:modulepreload|stylesheet)"[^>]*>/g,'')
  .replace('</head>',()=>'<style>'+css+'</style></head>')
  .replace('</body>',()=>'<script>'+js+'</script></body>');
await writeFile('dist/Blood-Book.html',offline);
console.log('Offline edition written to dist/Blood-Book.html');
