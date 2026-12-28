import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import manifest from '../content/book.json' with {type:'json'};

const installed = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'
].find(existsSync);
const server = await preview({preview:{host:'127.0.0.1',port:4183}});
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.BROWSER_BIN || installed, headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:850}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())});
  const root=server.resolvedUrls.local[0];
  await page.goto(root);
  const click=selector=>page.locator(selector).first().click();
  const visible=selector=>page.locator(selector).first().waitFor({state:'visible'});
  const navigate=async hash=>{await page.evaluate(h=>{location.hash=h},hash)};
  await click('.step');
  assert.match(await page.locator('.explain h3').innerText(),/guests/);
  await click('.primary');
  await visible('[data-chapter="welcome"]');
  const lessons=manifest.parts.flatMap(p=>p.chapters);
  const pathButton=page.locator('.side-title button');
  const lessonLinks=page.locator('.sidelist a[href^="#ch/"]:not(.bb-side-sublink)');
  assert.equal(await lessonLinks.count(),lessons.length);
  await pathButton.click();
  await page.reload();
  await visible('[data-chapter="welcome"]');
  assert.match(await pathButton.innerText(), /Core path/);
  assert.equal(await lessonLinks.count(),lessons.length-manifest.practice.length);
  await pathButton.click();
  assert.equal(await lessonLinks.count(),lessons.length);
  await click('.bb-toc-link[href$="/exercise"]');
  await page.waitForURL('**/#ch/welcome/exercise');
  const editor=page.locator('#exercise textarea');
  await editor.fill('assert beds == 7');
  await editor.press('Control+Enter');
  await visible('#exercise .pass');
  await click('button:has-text("Compare Solution")');
  assert(await editor.isEditable()===false);
  await click('button:has-text("Restore My Attempt")');
  await page.locator('#chapter-notes').fill('Read equality twice');
  await page.reload();
  await visible('#exercise .bb-rail-label');
  assert.equal(await editor.inputValue(),'assert beds == 7');
  assert.equal(await page.locator('#chapter-notes').inputValue(),'Read equality twice');
  // Inline Playground inside CodeBlock: stays on chapter page, edits inline, runs in WebAssembly
  await click('.bb-playground-toggle');
  await visible('.bb-code-card.is-editing textarea');
  assert.match(page.url(), /#ch\/welcome/);
  await click('.bb-code-card.is-editing .is-run');
  await page.waitForFunction(()=>document.querySelector('.bb-inline-output')?.textContent?.includes('PASS  beds for tonight'));
  await page.waitForFunction(()=>document.querySelector('.bb-inline-output')?.textContent?.includes('wasm ·'));
  await page.locator('.bb-code-card.is-editing textarea').fill('namespace arrival\n\ntest "beds for tonight" {\n    let guests: u64 = 4\n    let arrivals: u64 = 2\n    let beds = guests + arrivals\n    assert beds == 5\n}\n');
  await page.locator('.bb-code-card.is-editing textarea').press('Control+Enter');
  await page.waitForFunction(()=>document.querySelector('.bb-inline-output')?.textContent?.includes('FAIL  beds for tonight'));
  await click('.bb-code-card.is-editing button:has-text("Reset")');
  await click('.bb-code-card.is-editing .bb-playground-toggle');

  await navigate('playground/welcome.blood');
  await visible('.playground textarea');
  assert.match(await page.locator('.playground textarea').inputValue(),/guests/);
  await click('.playground .bb-btn-primary');
  await visible('.playground .bb-challenge-status.pass');
  await page.locator('.playground textarea').fill('let mut count = 2');
  assert.equal(await page.locator('.playground .bb-challenge-status').count(),0);
  await page.locator('.playground textarea').press('Control+Enter');
  await visible('.playground .bb-challenge-status.fail');
  await page.keyboard.press('Control+k');
  await page.locator('.bb-search-input').fill('beds for tonight');
  await page.locator('.bb-search-input').press('Enter');
  await visible('[data-chapter="welcome"]');
  await page.goBack();
  await visible('.playground');
  await page.waitForSelector('html[data-theme=dark]');
  await click('.theme');
  await page.waitForSelector('html[data-theme=light]');
  await click('.theme');
  await page.waitForSelector('html[data-theme=dark]');
  await navigate('terminal');
  await visible('.bb-term-input');
  await page.locator('.bb-term-input').fill('blood --version');
  await page.locator('.bb-term-input').press('Enter');
  await page.waitForFunction(()=>document.querySelector('.bb-term-output')?.textContent?.includes('0.0.25'));
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:840});
    for(const entry of lessons) {
      await navigate('ch/'+entry.id);
      await visible('[data-chapter="'+entry.id+'"] #exercise textarea');
      const issues=await page.evaluate(()=>({
        overflow:document.documentElement.scrollWidth>innerWidth+1,
        missingQuiz:!document.querySelector('.bb-quiz-opt'),
        empty:!document.querySelector('h1')?.textContent
      }));
      assert(!Object.values(issues).some(Boolean),entry.id+' at '+width+': '+JSON.stringify(issues));
    }
    for(const view of ['terminal','index','glossary','errors','playground','roadmap','home']){
      await navigate(view);
      await page.waitForFunction(name=>document.title===(name==='home'?'':name+' · ')+'The Blood Book',view);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),view+' overflow at '+width);
    }
  }
  await click('.menu');
  await click('.sidelist a[href="#ch/welcome"]');
  await visible('[data-chapter="welcome"]');
  await click('.bb-statusbar .bb-status-btn');
  await visible('.bb-term-drawer');
  await page.locator('.bb-term-drawer .bb-term-input').fill('blood run welcome.blood');
  await page.locator('.bb-term-drawer .bb-term-input').press('Enter');
  await page.waitForFunction(()=>document.querySelector('.bb-term-drawer-output')?.textContent?.includes('PASS'));
  await click('.bb-term-drawer button[aria-label="Close terminal drawer"]');
  await page.goto(new URL('../dist/Blood-Book.html',import.meta.url).href);
  await visible('.bb-hero-terminal');
  await visible('.bb-derive-widget');
  await visible('.bb-sm-widget');
  await click('.bb-sm-widget button[role="tab"]:has-text("FIXED")');
  await page.waitForFunction(()=>document.querySelector('.bb-sm-verdict')?.textContent?.includes('PROVED'));
  await click('.primary');
  await visible('[data-chapter="welcome"]');
  assert.deepEqual(errors,[]);
  console.log(lessons.length+' lessons checked on desktop and mobile. Navigation, drafts, practice, search, theme, terminal drawer, widgets and playground passed.');
} finally {
  await browser?.close();
  await server.close();
}
