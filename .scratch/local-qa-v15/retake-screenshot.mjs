import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
const BASE="http://127.0.0.1:8787"; const OUT=path.resolve(".scratch/local-qa-v15");
const TOKEN=fs.readFileSync("/tmp/muse-qa-token","utf8").trim();
function findChromium(){const root=path.join(os.homedir(),"Library","Caches","ms-playwright");for(const d of fs.readdirSync(root).filter(n=>n.startsWith("chromium-")).sort().reverse()){for(const rel of [["chrome-mac-arm64","Google Chrome for Testing.app","Contents","MacOS","Google Chrome for Testing"]]){const p=path.join(root,d,...rel);if(fs.existsSync(p))return p;}}throw new Error("no chromium");}
const browser=await chromium.launch({headless:true,executablePath:findChromium(),args:["--no-sandbox","--disable-dev-shm-usage"]});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:"zh-CN",colorScheme:"light"});
await context.addCookies([{name:"muse_session",value:TOKEN,url:BASE,httpOnly:true,sameSite:"Lax"}]);
const page=await context.newPage();
try{
  await page.goto(BASE,{waitUntil:"networkidle"});
  await page.getByTestId("connection-status").waitFor();
  await page.getByTestId("rail-library").click(); await page.getByTestId("library-view").waitFor();
  const sb=page.getByTestId("sidebar"); if((await sb.getAttribute("data-collapsed"))==="true") await page.getByTestId("sidebar-toggle").click();
  await page.getByTestId("library-filter-web").click();
  const card=page.locator('[data-testid="library-artifact-card"]').filter({hasText:"QA-V15 回拍空间"}).first();
  await card.waitFor({timeout:10000});
  await card.scrollIntoViewIfNeeded();
  await card.getByTestId("library-artifact-card-iframe").contentFrame().locator("#counter").waitFor({timeout:10000});
  await page.waitForTimeout(700);
  await page.screenshot({path:path.join(OUT,"11-library-space-iframe.png"),fullPage:false});
  console.log("screenshot retaken");
} catch(e){console.error(e);process.exitCode=1;} finally { await browser.close().catch(()=>{}); }
