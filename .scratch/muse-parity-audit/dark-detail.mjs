import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:8787';const OUT=path.resolve('.scratch/muse-parity-audit/evidence');const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1440,height:710},locale:'zh-CN'});await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});
await page.evaluate(()=>localStorage.setItem('muse.theme','dark'));await page.reload({waitUntil:'networkidle'}).catch(()=>{});await page.waitForTimeout(700);
await page.locator('[data-testid="floating-assistant-avatar"]').click();await sleep(600);
await page.locator('[data-testid="activity-card"]').first().click();await sleep(900);
await page.screenshot({path:path.join(OUT,'42-task-detail-dark.png')});
await browser.close();
