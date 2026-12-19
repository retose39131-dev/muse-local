import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { chromium } from 'playwright-core';
const BASE='http://127.0.0.1:8787';const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1440,height:710},locale:'zh-CN'});await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});await page.waitForTimeout(800);
const info=async(sel)=>page.evaluate(s=>{const el=document.querySelector(s);if(!el)return null;const cs=getComputedStyle(el);return {fontSize:cs.fontSize,fontWeight:cs.fontWeight,lineHeight:cs.lineHeight,fontFamily:cs.fontFamily.slice(0,50)};},sel);
console.log('send button', await info('[data-testid="send-message"]'));
console.log('attach button', await info('[data-testid="attach-files"]'));
console.log('input', await info('[data-testid="chat-composer"]'));
console.log('rail chat button', await info('[data-testid="rail-chat"]'));
console.log('floating avatar', await info('[data-testid="floating-assistant-avatar"]'));
await page.keyboard.press('Meta+,'); await sleep(500);
console.log('settings nav button', await info('[data-testid="settings-nav-general"]'));
console.log('settings signout', await info('[data-testid="settings-sign-out"]'));
console.log('settings close', await info('[data-testid="settings-close"]'));
await browser.close();
