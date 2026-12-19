import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:8787';const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1440,height:710},locale:'zh-CN'});await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});await page.waitForTimeout(800);
await page.keyboard.press('Meta+,'); await sleep(500);
const read=async()=>page.evaluate(()=>{const root=getComputedStyle(document.documentElement);const el=document.querySelector('.text-accent');return {accentVar:root.getPropertyValue('--accent').trim(),colorAccentVar:root.getPropertyValue('--color-accent').trim(),textAccentColor:el?getComputedStyle(el).color:null,textAccentEl:el?el.className.slice(0,80):null};});
console.log('before',await read());
await page.locator('[data-testid="accent-rose"]').click(); await sleep(300);
console.log('after rose',await read());
// help rows tag names
await page.locator('[data-testid="settings-nav-help"]').click(); await sleep(300);
console.log('help rows', await page.evaluate(()=>[...document.querySelectorAll('[data-testid="settings-modal"] [class*="rounded-12"]')].map(e=>({tag:e.tagName,text:e.textContent.trim().slice(0,30)})).slice(0,10)));
await browser.close();
