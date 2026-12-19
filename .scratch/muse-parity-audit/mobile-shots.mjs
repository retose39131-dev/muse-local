import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:8787';const OUT=path.resolve('.scratch/muse-parity-audit/evidence');const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',colorScheme:'light',isMobile:true,hasTouch:true});
await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();const errs=[];page.on('pageerror',e=>errs.push(e.message));
await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});await page.waitForTimeout(1000);
const shot=async n=>{await page.waitForTimeout(350);await page.screenshot({path:path.join(OUT,n)});console.log('SHOT',n);};
await shot('37-mobile-main.png');
// mobile top-left nav button is visible
const btns=page.locator('[data-testid="sidebar-toggle"]');
console.log('toggles',await btns.count());
for(let i=0;i<await btns.count();i++){console.log(i, await btns.nth(i).isVisible());}
const vis=page.locator('[data-testid="sidebar-toggle"]:visible').first();
if(await vis.count()){await vis.click();await sleep(500);await shot('38-mobile-sidebar.png');}
// close sidebar via overlay/close
await page.keyboard.press('Escape');await sleep(300);
const overlay=page.locator('[data-testid="sidebar"] [data-testid="sidebar-close"]:visible').first();
if(await overlay.count()) {await overlay.click().catch(()=>{}); await sleep(400);}
const mlib=page.locator('[data-testid="mobile-nav-library"]');
if(await mlib.count()){await mlib.click();await sleep(800);await shot('39-mobile-library.png');}
// mobile more menu
const more=page.locator('[data-testid="mobile-more-button"]');
if(await more.count()){await more.click();await sleep(300);await shot('40-mobile-more.png');await page.keyboard.press('Escape');}
// mobile settings
if(await more.count()){await more.click();await sleep(300);await page.locator('[data-testid="mobile-settings-button"]').click().catch(()=>{});await sleep(600);await shot('41-mobile-settings.png');}
console.log('ERRORS',errs);
await browser.close();
