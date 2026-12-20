"use strict";
// Run with Node 22 and Playwright on the module path. No network or real microphone.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { once } = require("node:events");
const { preview } = require("../backend/src/preview");
const express = require("../backend/node_modules/express");
const root = path.resolve(__dirname, "..");
const images = path.join(root, ".local", "screens");
const errors = [];
async function main() {
  await fs.mkdir(images, {recursive:true});
  const staticApp = express();
  for (const f of ["index.html","manifest.json","config.js"]) {
    staticApp.get("/audio-geo-notes/" + f, (_,res) => res.sendFile(path.join(root,f)));
  }
  staticApp.get("/audio-geo-notes/", (_,res) => res.sendFile(path.join(root,"index.html")));
  for (const dir of ["assets","vendor","js","css"]) staticApp.use("/audio-geo-notes/"+dir,express.static(path.join(root,dir)));
  const site = staticApp.listen(0,"127.0.0.1");
  await once(site,"listening");
  const url = "http://127.0.0.1:" + site.address().port + "/audio-geo-notes/";
  let browser, local, data;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined, headless:true,
      args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"]});
    const shot = (p, name) => p.screenshot({path:path.join(images,name+".png")});
    async function open(address,width,height,options={}) {
      const ctx = await browser.newContext({viewport:{width,height},isMobile:width<=760,hasTouch:width<=760,
        permissions:["microphone","geolocation","clipboard-write","clipboard-read"],
        geolocation:{latitude:46.8065, longitude:7.1619,accuracy:10}});
      const p = await ctx.newPage();
      p.setDefaultTimeout(6500);
      p.on("pageerror",e=>{console.error("JS",e);errors.push(e.message)});
      p.on("response",r=>{ if(r.status()>=400 && r.url().startsWith("http://127.0.0.1")) errors.push(r.status()+" "+r.url()) });
      p.on("request",r=>{ if(address.startsWith(url) && r.url().includes("/api/")) errors.push("API call in private mode"); });
      await p.route("https://**/*", route=>{
        const target = route.request().url();
        if (options.ok === "first" || (options.ok === "second" && target.includes("cartocdn.com"))) {
          return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="white"/></svg>'});
        }
        return route.abort();
      });
      await p.goto(address);
      await p.waitForSelector(".marker",{state:"attached"});
      if (!options.ok) await p.waitForSelector("#map-status:not([hidden])",{state:"attached"});
      await p.waitForTimeout(180);
      return p;
    }
    const tileOptions = {};
    const p = await open(url,1366,790,tileOptions);
    const on = (p,selector) => p.locator(selector).isVisible();
    const click = (p,selector) => p.locator(selector).first().click();
    const playing = p => p.waitForFunction(()=>!document.querySelector("#audio").paused && document.querySelector("#audio").currentTime>.04);
    const tap = (p,selector) => p.locator(selector).first().tap();
    await shot(p,"carte");
    assert.equal(await p.locator(".row").count(),6);
    assert.equal(await on(p,"#live-filter"),false);
    assert.equal(await on(p,"#map-status"),true);
    assert.ok(await p.locator(".vw-city").count()>0);
    const ids = await p.locator(".row").evaluateAll(els=>els.map(el=>el.dataset.id));
    for(const id of ids){
      await click(p,'.row[data-id="'+id+'"]');
      await playing(p);
      assert.ok(await p.locator("#audio").evaluate(a=>a.duration>12));
    }
    await click(p,"#share");
    assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),url+"#note=demo_passage");
    await click(p,"#player-close");
    await click(p,".cluster");
    assert.equal(await p.locator(".row").count(),2);
    assert.equal(await p.locator(".leaflet-overlay-pane path").count(),2);
    await shot(p,"groupe");
    await click(p,".row");
    await playing(p);
    await shot(p,"lecture");
    const before = await p.locator("#track").innerText();
    tileOptions.ok="second";
    await click(p,"#retry-map");
    await p.waitForSelector("#map-status",{state:"hidden"});
    assert.ok((await p.locator(".leaflet-control-attribution").innerText()).includes("CARTO"));
    assert.equal(await p.locator("#track").innerText(),before);
    assert.equal(await p.locator(".row").count(),2);
    tileOptions.ok="first";
    await click(p,"#refresh");
    await p.waitForSelector('.leaflet-tile-loaded[src*="openstreetmap"]');
    assert.equal(await p.locator("#track").innerText(),before);
    console.log("OK 6 clips, group, deep link, tile fallback + both retries");
    await p.context().close();
    const fault = await open(url,1240,760);
    let tries=0;
    const broken="**/sounds/minuit.mp3";
    await fault.route(broken,route=>++tries===1 ? route.abort() : route.continue());
    await click(fault,'.row[data-id="demo_minuit"]');
    await playing(fault);
    assert.ok(tries>=2);
    assert.equal(await fault.locator("#track-info").innerText(),"Rythme nocturne");
    await click(fault,"#player-close");
    let failed=0;
    await fault.route("**/sounds/quais.mp3",route=>{failed++;return route.abort()});
    await click(fault,'.row[data-id="demo_quais"]');
    await fault.getByText("Son indisponible. Appuie sur lecture pour réessayer.").waitFor();
    await fault.waitForTimeout(750);
    assert.equal(failed,2);
    await fault.unroute("**/sounds/quais.mp3");
    await click(fault,"#play"); await playing(fault);
    await click(fault,"#player-close");
    await fault.route("**/sounds/aurore.mp3",route=>route.abort());
    await click(fault,'.row[data-id="demo_aurore"]');
    await fault.getByText("Nouvel essai de lecture…").waitFor();
    await click(fault,'.row[data-id="demo_passage"]');
    await playing(fault); await fault.waitForTimeout(750);
    assert.equal(await fault.locator("#track").innerText(),"Le passage");
    await fault.context().close();
    console.log("OK one automatic retry, manual recovery and track change during failure");
    for(const [w,h] of [[390,844],[320,568],[844,390],[768,1024]]) {
      const m = await open(url,w,h);
      await shot(m,"carte-"+w);
      assert.equal(await m.locator(".row").count(),6);
      if(w<=760) await tap(m,"#mobile-list");
      await click(m,".row");
      await playing(m);
      await shot(m,"lecture-"+w);
      assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await click(m,"#player-close");
      await click(m,"#menu-toggle"); await click(m,"#project");
      await click(m,"#walk"); await playing(m);
      await click(m,"#player-close");
      if(w===390){
        await tap(m,"#record-btn");
        assert.equal(await on(m,"#publish"),false);
        await tap(m,"#record");await m.waitForTimeout(1150);await tap(m,"#record");
        await m.waitForSelector("#preview:not([hidden])");
        await m.fill("#title","Ma voix");
        await tap(m,"#pin");
        await m.touchscreen.tap(78,218);
        await tap(m,"#pin-done"); await tap(m,"#pin-private");
        assert.equal(await m.locator("#track").innerText(),"Ma voix");
        assert.equal(await on(m,"#private-download"),true);
        assert.equal(await on(m,"#share"),false);
        await tap(m,"#play"); await playing(m);
        await tap(m,"#delete"); await tap(m,"#accept");
        await m.waitForSelector("#player",{state:"hidden"});
        await tap(m,"#menu-toggle");await tap(m,"#fribourg");
        await m.waitForSelector("#mobile-list");
        await tap(m,"#mobile-list");
        assert.equal(await on(m,"#empty"),true);
        await tap(m,"#discover");
        assert.equal(await m.locator(".row").count(),6);
      }
      console.log("OK layout + presentation",w,h);
      await m.context().close();
    }
    const link = await open(url+"#note=demo_quais",390,844);
    assert.equal(await link.locator("#track").innerText(),"Le long des quais");
    assert.ok(await link.locator("#audio").evaluate(a=>a.paused));
    await link.goto(url+"#features");await link.waitForSelector("#presentation[open]");
    await click(link,"#project-back"); await link.context().close();
    const denied = await open(url,375,667);
    await denied.evaluate(()=>{
      Object.defineProperty(navigator,"geolocation",{value:{getCurrentPosition:(_,err)=>err({code:1})}});
      Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:()=>Promise.reject(new DOMException("denied","NotAllowedError"))});
    });
    await tap(denied,"#center");
    assert.match(await denied.locator("#toast").innerText(),/refusée/);
    await tap(denied,"#record-btn"); await tap(denied,"#record");
    assert.match(await denied.locator("#studio-error").innerText(),/Micro refusé/);
    await tap(denied,"#studio-close"); await tap(denied,"#mobile-list"); await tap(denied,".row");
    await playing(denied);
    await denied.context().close();
    console.log("OK microphone and location denied, tour still playable");
    data=await fs.mkdtemp(path.join(root,".local","web-test-"));
    const port = 20000 + Math.floor(Math.random()*20000);
    local = await preview({port,data});
    const apiURL = "http://127.0.0.1:"+port+"/";
    const a=await open(apiURL,1280,800), b=await open(apiURL,390,844);
    await a.waitForSelector("#status.connected");
    await a.context().setOffline(true);
    await a.waitForSelector("#status.connected",{state:"hidden"});
    await click(a,"#record-btn");
    await a.waitForSelector("#studio[open]");
    await a.context().setOffline(false);
    await a.waitForSelector("#status.connected");
    assert.equal(await on(a,"#publish"),false);
    await click(a,"#studio-close");
    console.log("OK reconnection keeps private capture private");
    await click(a,"#record-btn");await click(a,"#new-audio");
    await a.fill("#title","Essai local");
    await click(a,"#record");await a.waitForTimeout(1250);await click(a,"#record");await click(a,"#publish");
    await a.waitForSelector("#player:not([hidden])");
    assert.equal(await a.locator("#track").innerText(),"Essai local");
    await tap(b,"#center");await tap(b,"#menu-toggle");await tap(b,"#refresh-menu");
    await tap(b,"#mobile-list");
    await b.getByText("Essai local",{exact:true}).first().tap(); await playing(b);
    await tap(b,"#like");await b.waitForSelector('#like[aria-pressed=true]');
    await tap(b,"#like");await b.waitForSelector('#like[aria-pressed=false]');
    assert.equal(await on(b,"#delete"),false);
    await click(a,"#delete");await click(a,"#accept");await a.waitForSelector("#player",{state:"hidden"});
    await tap(b,"#player-close");
    await click(a,"#record-btn");await click(a,"#new-live");
    await a.fill("#title","Essai direct");
    await click(a,"#publish");
    await a.waitForSelector("#broadcast:not([hidden])");
    await tap(b,"#menu-toggle");await tap(b,"#refresh-menu");
    await tap(b,"#mobile-list");
    await b.getByText("Essai direct",{exact:true}).first().tap();
    await b.waitForFunction(()=>document.querySelector("#audio").currentTime>0,null,{timeout:13500});
    await click(a,"#stop-live");await a.waitForSelector("#broadcast",{state:"hidden"});
    assert.equal(local.store.listStreams(true).length,0);
    console.log("OK recording, publication, voting, deletion and live across two browser contexts");
    assert.deepEqual(errors,[]);
    console.log("OK no client errors");
  }finally{
    await browser?.close();
    site.close();
    if(local) { local.server.close(); await once(local.server,"close"); }
    if(data && path.dirname(data)===path.join(root,".local") && /^web-test-[a-zA-Z0-9]{6}$/.test(path.basename(data))) await fs.rm(data,{recursive:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
