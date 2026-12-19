import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE='http://127.0.0.1:8787';
const OUT=path.resolve('.scratch/muse-parity-audit/evidence');
const TOKEN=fs.readFileSync('/tmp/muse-parity-token','utf8').trim();
function findChromium(){const root=path.join(os.homedir(),'Library','Caches','ms-playwright');for(const dir of fs.readdirSync(root).filter(n=>n.startsWith('chromium-')).sort().reverse()){for(const rel of [['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],['chrome-mac-arm64','Chromium.app','Contents','MacOS','Chromium']]){const c=path.join(root,dir,...rel);if(fs.existsSync(c))return c;}}throw new Error('no chromium');}
const metrics={};
const errors=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function shot(page,name,fullPage=false){await page.waitForTimeout(350);await page.screenshot({path:path.join(OUT,name),fullPage});console.log('SHOT',name);}
async function ensureSidebar(page,open){const sb=page.locator('[data-testid="sidebar"]');if(!(await sb.count()))return;const collapsed=(await sb.getAttribute('data-collapsed'))==='true';if(collapsed===open){const t=page.locator('[data-testid="sidebar-toggle"]').first();if(await t.count()){await t.click();await sleep(500);}}}
async function rect(page,sel){return page.evaluate(s=>{const el=document.querySelector(s);if(!el)return null;const r=el.getBoundingClientRect();const cs=getComputedStyle(el);return {x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),bg:cs.backgroundColor,color:cs.color,radius:cs.borderRadius,font:cs.fontSize+'/'+cs.lineHeight+' '+cs.fontWeight,shadow:cs.boxShadow.slice(0,80)};},sel);}

const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:['--no-sandbox','--disable-dev-shm-usage']});
const ctx=await browser.newContext({viewport:{width:1440,height:710},locale:'zh-CN',colorScheme:'light'});
await ctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const page=await ctx.newPage();
page.on('pageerror',e=>errors.push('PAGEERROR '+e.message));
page.on('console',m=>{if(m.type()==='error') errors.push('CONSOLE '+m.text());});
await page.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{});
await page.waitForTimeout(1200);
console.log('TITLE', await page.title());
console.log('HAS_RAIL', await page.locator('[data-testid="icon-rail"]').count(), 'LOGIN', await page.locator('input[type=password]').count());

// 1 main with sidebar
await shot(page,'01-main-sidebar-open.png');
metrics.mainSidebarOpen={rail:await rect(page,'[data-testid="icon-rail"]'),sidebar:await rect(page,'[data-testid="sidebar"]')};
const sbClose=page.locator('[data-testid="sidebar"] [data-testid="sidebar-close"]');
if(await sbClose.count()) await sbClose.click();
await sleep(500);
await shot(page,'02-main-sidebar-collapsed.png');
metrics.mainCollapsed={rail:await rect(page,'[data-testid="icon-rail"]'),sidebar:await rect(page,'[data-testid="sidebar"]'),composer:await rect(page,'[data-testid="chat-composer-form"]'),input:await rect(page,'[data-testid="chat-composer"]'),floating:await rect(page,'[data-testid="floating-avatar-layer"]'),avatar:await rect(page,'[data-testid="floating-assistant-avatar"]'),bubbleAssistant:await rect(page,'[data-testid="chat-message"][data-role="assistant"] [class*="rounded-[22px]"]'),bubbleOwner:await rect(page,'[data-testid="chat-message"][data-role="owner"] [class*="rounded-[22px]"]')};

// 2 rail hover tooltip
const railFeed=page.locator('[data-testid="rail-feed"]');
await railFeed.hover(); await sleep(300);
await shot(page,'03-rail-tooltip.png');
metrics.tooltip=await rect(page,'[role="tooltip"]');
// bottom menu
await page.locator('[data-testid="rail-menu"]').click(); await sleep(300);
await shot(page,'04-bottom-menu.png');
metrics.bottomMenu=await rect(page,'[data-testid="rail-menu-popover"]');
await page.keyboard.press('Escape'); await sleep(200);

// 3 shortcuts
await page.keyboard.press('Meta+/'); await sleep(400);
await shot(page,'05-shortcuts-modal.png');
metrics.shortcuts={modal:await rect(page,'[data-testid="shortcuts-modal"] [class*="muse-modal-card"]'), close:await rect(page,'[data-testid="shortcuts-close"]')};
await page.keyboard.press('Escape'); await sleep(200);

// 4 command palette
await page.keyboard.press('Meta+K'); await sleep(500);
await shot(page,'06-command-palette.png');
metrics.palette={modal:await rect(page,'[data-testid="command-palette"] [class*="muse-modal-card"]'), input:await rect(page,'[data-testid="command-palette-input"]'), row:await rect(page,'[data-testid="command-palette-result"]')};
await page.locator('[data-testid="command-palette-input"]').fill('微信'); await sleep(400);
await shot(page,'07-command-palette-query.png');
await page.keyboard.press('Escape'); await sleep(200);

// 5 drawer
await page.locator('[data-testid="floating-assistant-avatar"]').click(); await sleep(700);
await shot(page,'08-drawer-activity.png');
metrics.drawer={drawer:await rect(page,'[data-testid="assistant-drawer"]'),tablist:await rect(page,'[role="tablist"]'),tabActive:await rect(page,'[role="tab"][aria-selected="true"]'),row:await rect(page,'[data-testid="activity-card"]'),avatar:await rect(page,'[data-testid="assistant-avatar-edit"]'),name:await rect(page,'[data-testid="assistant-name"]')};
await page.locator('[data-testid="assistant-tab-1"]').click(); await sleep(500);
await shot(page,'09-drawer-approvals.png');
metrics.drawerApprovalItem=await rect(page,'[data-testid="approval-history-item"]');
await page.locator('[data-testid="assistant-tab-2"]').click(); await sleep(400);
await shot(page,'10-drawer-identity.png');
metrics.identity={soul:await rect(page,'[data-testid="identity-soul-card"]'),memory:await rect(page,'[data-testid="identity-memory-card"]'),grid:await rect(page,'[data-testid="identity-gradient-grid"]')};
await page.locator('[data-testid="assistant-tab-3"]').click(); await sleep(400);
await shot(page,'11-drawer-email.png');
metrics.drawerEmail={title:await rect(page,'[data-testid="email-inbox-panel"] h3')};
await page.locator('[data-testid="assistant-drawer-close"]').click(); await sleep(500);

// 6 feed
await page.locator('[data-testid="rail-feed"]').click(); await sleep(700);
await shot(page,'12-feed.png');
metrics.feed={h1:await rect(page,'[data-testid="feed-view"] h1'),card:await rect(page,'[data-testid="feed-card"]'),prompt:await rect(page,'[data-testid="feed-prompt-card"]')};
await page.locator('[data-testid="feed-guidance-open"]').click(); await sleep(500);
await shot(page,'13-feed-guidance-dialog.png');
metrics.feedDialog=await rect(page,'[role="dialog"] [class*="muse-modal-card"]');
await page.keyboard.press('Escape'); await sleep(200);

// 7 ideas
await page.locator('[data-testid="rail-ideas"]').click(); await sleep(600);
await shot(page,'14-ideas.png');
metrics.ideas={h1:await rect(page,'[data-testid="ideas-view"] h1'),card:await rect(page,'[data-testid="idea-card"]'),row:await rect(page,'[data-testid="ideas-view"] section > div')};

// 8 goals
await page.locator('[data-testid="rail-goals"]').click(); await sleep(600);
await shot(page,'15-goals.png');
metrics.goals={h1:await rect(page,'[data-testid="goals-view"] h1'),row:await rect(page,'[data-testid="goal-item"]'),cat:await rect(page,'[data-testid="goal-category-health"]')};
await page.locator('[data-testid="goal-category-health"]').click(); await sleep(400);
await shot(page,'16-goal-create-dialog.png');
metrics.goalDialog=await rect(page,'[role="dialog"] [class*="muse-modal-card"]');
await page.keyboard.press('Escape'); await sleep(200);

// 9 library
await page.locator('[data-testid="rail-library"]').click(); await sleep(500); await ensureSidebar(page,true); await sleep(500);
await shot(page,'17-library-default.png');
metrics.library={sidebar:await rect(page,'[data-testid="sidebar"]'),h1:await rect(page,'[data-testid="library-view"] h1'),card:await rect(page,'[data-testid="library-artifact-card"]')};
await page.locator('[data-testid="library-filter-documents"]').click(); await sleep(500);
await shot(page,'18-library-documents.png');
await page.locator('[data-testid="library-system-files"]').click(); await sleep(700);
await shot(page,'19-system-files.png');
metrics.systemFiles={h1:await rect(page,'[data-testid="system-files-browser"] h1'),table:await rect(page,'[data-testid="system-files-browser"] table'),row:await rect(page,'[data-testid="system-file-row"]')};
const hb=page.getByText('HEARTBEAT.md',{exact:true}).first();
if(await hb.count()){await hb.click(); await sleep(800); await shot(page,'20-editor-heartbeat.png');
  metrics.editor={header:await rect(page,'[data-testid="document-editor"] header'),title:await rect(page,'[data-testid="document-title"]'),content:await rect(page,'[data-testid="document-editor-content"]'),sidebar:await rect(page,'[data-testid="sidebar"]'),doc:await rect(page,'[data-testid="document-editor"]')};
  await page.locator('[data-testid="document-more-menu"]').click(); await sleep(300); await shot(page,'21-editor-more-menu.png'); await page.keyboard.press('Escape');
  await page.locator('[data-testid="document-back"]').click(); await sleep(500);
}

// 10 task detail
await page.locator('[data-testid="rail-chat"]').click(); await sleep(500);
if(!(await page.locator('[data-testid="floating-assistant-avatar"]').count())) {}
// open drawer via avatar if visible; if sidebar is open, drawer button may be hidden? ensure
if(!(await page.locator('[data-testid="assistant-drawer"][data-open="true"]').count())){
  const fab=page.locator('[data-testid="floating-assistant-avatar"]');
  if(await fab.count()) {await fab.click(); await sleep(600);}
}
const act=page.locator('[data-testid="activity-card"]').first();
if(await act.count()){await act.click(); await sleep(900); await shot(page,'22-task-detail-modal.png'); metrics.taskDetail={modal:await rect(page,'[role="dialog"] [class*="muse-modal-card"]')}; await page.keyboard.press('Escape'); await sleep(400);}

// close drawer
const dclose=page.locator('[data-testid="assistant-drawer-close"]');
if(await dclose.count()) {await dclose.click().catch(()=>{}); await sleep(300);}

// 11 settings
await page.keyboard.press('Meta+,'); await sleep(700);
await shot(page,'23-settings-general.png');
metrics.settings={modal:await rect(page,'[data-testid="settings-modal"] [class*="muse-modal-card"]'),nav:await rect(page,'[data-testid="settings-modal"] aside'),navItem:await rect(page,'[data-testid="settings-nav-general"]'),close:await rect(page,'[data-testid="settings-close"]')};
for(const [tab,name] of [['browser','24-settings-browser.png'],['connectors','25-settings-connectors.png'],['permissions','26-settings-permissions.png'],['devices','27-settings-devices.png'],['help','28-settings-help.png'],['legal','29-settings-legal.png'],['wallet','30-settings-wallet.png'],['vault','31-settings-vault.png'],['notifications','32-settings-channels.png'],['data','33-settings-data.png']]){
  await page.locator(`[data-testid="settings-nav-${tab}"]`).click(); await sleep(450); await shot(page,name);
}
// dark
await page.locator('[data-testid="settings-nav-general"]').click(); await sleep(300);
await page.locator('[data-testid="settings-theme-dark"]').click(); await sleep(450);
await shot(page,'34-settings-dark.png');
await page.keyboard.press('Escape'); await sleep(400);
await shot(page,'35-main-dark.png');
metrics.dark={body:await rect(page,'body'),composer:await rect(page,'[data-testid="chat-composer-form"]')};
// reset light
await page.keyboard.press('Meta+,'); await sleep(500);
await page.locator('[data-testid="settings-theme-light"]').click(); await sleep(300);
await page.keyboard.press('Escape'); await sleep(300);

// 12 sidebar right-click / side chats
const sidebarClose2=page.locator('[data-testid="sidebar-close"]');
// reopen sidebar via toggle
if((await page.locator('[data-testid="sidebar"]').getAttribute('data-collapsed'))==='true'){
  await page.locator('[data-testid="rail-chat"]').click();
  const toggle=page.locator('[data-testid="sidebar-toggle"]').first();
  if(await toggle.count()) {await toggle.click(); await sleep(500);}
}
await shot(page,'36-main-sidebar.png');

fs.writeFileSync(path.join(OUT,'metrics-desktop.json'),JSON.stringify({metrics,errors},null,2));
console.log('DESKTOP_ERRORS',errors.length, errors.slice(0,10));

// 13 mobile
const mctx=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',colorScheme:'light',isMobile:true,hasTouch:true});
await mctx.addCookies([{name:'muse_session',value:TOKEN,url:BASE,httpOnly:true,sameSite:'Lax'}]);
const mp=await mctx.newPage();
mp.on('pageerror',e=>errors.push('MOBILE PAGEERROR '+e.message));
await mp.goto(BASE,{waitUntil:'networkidle'}).catch(()=>{}); await mp.waitForTimeout(1200);
await shot(mp,'37-mobile-main.png');
metrics.mobileMain={main:await rect(mp,'[data-testid="main-scroll"]'),nav:await rect(mp,'[data-testid="mobile-bottom-nav"]'),composer:await rect(mp,'[data-testid="chat-composer-form"]')};
const msb=mp.locator('[data-testid="sidebar-toggle"]').first();
if(await msb.count()){await msb.click(); await sleep(500); await shot(mp,'38-mobile-sidebar.png'); await mp.keyboard.press('Escape'); await sleep(200);}
const mlib=mp.locator('[data-testid="mobile-nav-library"]');
if(await mlib.count()){await mlib.click(); await sleep(700); await shot(mp,'39-mobile-library.png');}
fs.writeFileSync(path.join(OUT,'metrics-mobile.json'),JSON.stringify({metrics,errors},null,2));
await browser.close();
console.log('DONE');
