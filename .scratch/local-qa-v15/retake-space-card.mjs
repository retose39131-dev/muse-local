import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
const BASE="http://127.0.0.1:8787";
const OUT=path.resolve(".scratch/local-qa-v15");
const TOKEN=fs.readFileSync("/tmp/muse-qa-token","utf8").trim();
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function api(p,{method="GET",body}={}){const r=await fetch(BASE+p,{method,headers:{cookie:`muse_session=${TOKEN}`,...(body!==undefined?{"content-type":"application/json"}:{})},body:body!==undefined?JSON.stringify(body):undefined});const t=await r.text();if(!r.ok)throw new Error(`${method} ${p} -> ${r.status} ${t}`);return t?JSON.parse(t):null;}
function findChromium(){const root=path.join(os.homedir(),"Library","Caches","ms-playwright");for(const d of fs.readdirSync(root).filter(n=>n.startsWith("chromium-")).sort().reverse()){for(const rel of [["chrome-mac-arm64","Google Chrome for Testing.app","Contents","MacOS","Google Chrome for Testing"],["chrome-mac","Google Chrome for Testing.app","Contents","MacOS","Google Chrome for Testing"]]){const p=path.join(root,d,...rel);if(fs.existsSync(p))return p;}}throw new Error("no chromium");}
let threadId=null, artifactId=null, memBefore=null, autoBefore=null;
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"zh-CN",colorScheme:"light"});
await context.addCookies([{name:"muse_session",value:TOKEN,url:BASE,httpOnly:true,sameSite:"Lax"}]);
const page=await context.newPage();
try{
  autoBefore=await api("/api/settings/memory"); await api("/api/settings/memory",{method:"PUT",body:{autoExtract:false}});
  memBefore=new Set((await api("/api/memories")).memories.map(m=>m.id));
  const existing=new Set((await api("/api/threads")).threads.map(t=>t.id));
  const created=await api("/api/threads",{method:"POST",body:{title:"QA-V15-回拍"}}); threadId=created.thread.id;
  await page.goto(BASE,{waitUntil:"networkidle"});
  await page.getByTestId("connection-status").waitFor();
  // Passkey warning screenshot in General settings (English leftover evidence)
  await page.getByTestId("rail-menu").click();
  await page.getByTestId("rail-menu-popover").waitFor();
  await page.getByTestId("rail-menu-settings").click();
  await page.getByTestId("settings-general-panel").waitFor();
  const warning=page.getByTestId("passkey-https-note");
  await warning.waitFor({timeout:10000});
  await warning.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const warningText=await warning.innerText();
  await page.screenshot({path:path.join(OUT,"21-settings-general-passkey-english.png"),fullPage:false});
  console.log("PASSKEY_WARNING:",JSON.stringify(warningText));
  await page.getByTestId("settings-close").click();
  await page.getByTestId("settings-modal").waitFor({state:"detached"});
  // Create a Space and capture the Library card after the card iframe actually paints
  const prompt="请调用 create_space 工具发布一个空间：title 为「QA-V15 回拍空间」，fileName 为「qa-v15-retake.html」，html 为完整 HTML 单页应用，深色背景，页面显示「QA-V15 回拍空间」，并包含一个 id 为 counter 的按钮「点击 +1」和 id 为 value 的计数文本，用内联 script 实现点击递增。只调用这一个工具，不要做其他事。";
  const sent=await api(`/api/threads/${threadId}/messages`,{method:"POST",body:{content:prompt}});
  for(let i=0;i<200;i++){const st=await api(`/api/threads/${threadId}`);if(st.latestRun?.id===sent.run.id&&st.latestRun.status==="completed")break;if(["failed","cancelled"].includes(st.latestRun?.status))throw new Error("run failed "+st.latestRun.error);await sleep(350);}
  await page.getByTestId("rail-library").click(); await page.getByTestId("library-view").waitFor();
  const sidebar=page.getByTestId("sidebar"); if((await sidebar.getAttribute("data-collapsed"))==="true"){await page.getByTestId("sidebar-toggle").click();}
  await page.getByTestId("library-filter-web").click();
  const card=page.locator('[data-testid="library-artifact-card"]').filter({hasText:"QA-V15 回拍空间"}).first();
  await card.waitFor({timeout:15000});
  const cardFrame=card.getByTestId("library-artifact-card-iframe");
  await cardFrame.waitFor({timeout:10000});
  await page.frameLocator('[data-testid="library-artifact-card-iframe"]').locator("#counter").waitFor({timeout:10000});
  await page.waitForTimeout(700);
  await page.screenshot({path:path.join(OUT,"11-library-space-iframe.png"),fullPage:false});
  artifactId=(await api("/api/artifacts")).artifacts.find(a=>a.title==="QA-V15 回拍空间")?.id ?? null;
  console.log("SPACE_SCREENSHOT_OK", artifactId);
} catch(e){ console.error("ERR", e); process.exitCode=1; }
finally{
  try{
    if(artifactId) await api(`/api/artifacts/${artifactId}`,{method:"DELETE"}).catch(()=>{});
    if(threadId) await api(`/api/threads/${threadId}`,{method:"DELETE"}).catch(()=>{});
    for(const m of (await api("/api/memories")).memories){ if(!memBefore?.has(m.id)||m.content.includes("QA-V15")) await api(`/api/memories/${m.id}`,{method:"DELETE"}).catch(()=>{}); }
    if(autoBefore) await api("/api/settings/memory",{method:"PUT",body:{autoExtract:autoBefore.autoExtract}}).catch(()=>{});
  }catch(e){console.error("CLEANUP",e);}
  await browser.close().catch(()=>{});
}
