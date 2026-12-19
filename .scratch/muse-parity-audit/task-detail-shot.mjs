import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:8787';const OUT=path.resolve('.scratch/muse-parity-audit/evidence');const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1440,height:710},locale:'zh-CN',colorScheme:'light'});
await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();
await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});await page.waitForTimeout(1000);
const fab=page.locator('[data-testid="floating-assistant-avatar"]');
console.log('fab count',await fab.count());
await fab.click(); await sleep(800);
console.log('drawer open', await page.locator('[data-testid="assistant-drawer"]').getAttribute('data-open'));
const cards=page.locator('[data-testid="activity-card"]');
console.log('cards',await cards.count());
if(await cards.count()){await cards.first().click(); await sleep(1200); await page.screenshot({path:path.join(OUT,'22-task-detail-modal.png')});console.log('modal?',await page.locator('[role="dialog"]').count()); const r=await page.evaluate(()=>{const el=document.querySelector('[role="dialog"] [class*="muse-modal-card"]')||document.querySelector('[role="dialog"]');if(!el)return null;const b=el.getBoundingClientRect();return{x:b.x,y:b.y,w:b.width,h:b.height,radius:getComputedStyle(el).borderRadius};});console.log('MODAL',r);}
// also capture approvals/identity after confirming; and drawer collapsed? no
await browser.close();
