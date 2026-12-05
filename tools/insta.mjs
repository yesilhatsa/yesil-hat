/* Yeşil Hat Instagram videoları: dikey (1080x1920), sessiz, ekranda yazılı. Siteyi görünmez bir Edge penceresinde
   açar ve kare kare kaydeder. Sayfanın saati sahtedir (her karede 1/30 sn ilerler); böylece sitenin kendi
   animasyonları (yıl yıl oynatma, 3B görünüm) takılmadan kaydedilir.

   Kullanım:  node insta.mjs <site adresi> <çıktı klasörü> [1,2,3,4,5,5f]
   Önizleme:  node insta.mjs <site adresi> <klasör> 2 --stills 3,8,14     (yalnızca bu saniyelerin görüntüsü)
   Ekip adları ve fotoğrafları: ekip.json. Gerekenler: npm install (puppeteer-core), ffmpeg, Microsoft Edge. */
import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [url, out, which = "1,2,3,4,5,5f", flag, list] = process.argv.slice(2);
const FPS = 30, W = 432, H = 768, SCALE = 2.5; // 1080x1920
const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const NAMES = { 1: "1-sorun", 2: "2-hattini-bul", 3: "3-uc-boyut", 4: "4-yil-yil", 5: "5-oylama", "5f": "5-oylama-fotolu" };

// Ekip: fotoğraflar sayfaya veri adresi olarak verilir.
const team = JSON.parse(fs.readFileSync(path.join(here, "ekip.json"), "utf8")).ekip.map((m) => {
  let photo = "";
  const file = m.foto && path.join(here, "ekip", m.foto);
  if (file && fs.existsSync(file)) photo = `data:image/${path.extname(file).slice(1).replace("jpg", "jpeg")};base64,` + fs.readFileSync(file).toString("base64");
  return { ad: m.ad || "", rol: m.rol || "", photo };
});

// Sayfa yüklenmeden önce: sahte saat. Zamanlayıcılar, kare istekleri ve Date bu saate bağlanır.
function fakeClock() {
  let now = 0, id = 1, rafs = [];
  const base = 1796000000000, timers = new Map(), RD = Date, seen = new WeakMap();
  window.__realTimeout = window.setTimeout.bind(window);
  class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(base + now); } static now() { return base + now; } }
  window.Date = FD;
  performance.now = () => now;
  window.requestAnimationFrame = (cb) => { rafs.push([id, cb]); return id++; };
  window.cancelAnimationFrame = (i) => { rafs = rafs.filter((r) => r[0] !== i); };
  window.setTimeout = (cb, ms, ...a) => { timers.set(id, { at: now + (Number(ms) || 0), cb, a }); return id++; };
  window.setInterval = (cb, ms, ...a) => { timers.set(id, { at: now + (Number(ms) || 0), cb, a, every: Math.max(1, Number(ms) || 0) }); return id++; };
  window.clearTimeout = window.clearInterval = (i) => { timers.delete(i); };
  window.__tick = (dt) => {
    now += dt;
    for (let guard = 0; guard < 500; guard++) {
      let next = null;
      for (const [i, t] of timers) if (t.at <= now && (!next || t.at < next[1].at)) next = [i, t];
      if (!next) break;
      const [i, t] = next;
      if (t.every) t.at += t.every; else timers.delete(i);
      try { if (typeof t.cb === "function") t.cb(...t.a); } catch (e) { console.error("zamanlayıcı", e); }
    }
    const run = rafs; rafs = [];
    for (const [, cb] of run) { try { cb(now); } catch (e) { console.error("kare", e); } }
    // CSS geçişleri ve animasyonları da sahte saate bağlanır.
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) seen.set(a, now - dt);
      try {
        const t = now - seen.get(a), end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
        if (t >= end) a.finish(); else { a.pause(); a.currentTime = t; }
      } catch (e) { /* yok say */ }
    }
  };
  try { localStorage.setItem("yesilHat.welcome", "1"); localStorage.setItem("yesilHat.noTourButton", "1"); localStorage.removeItem("yesilHat.model"); } catch (e) { /* yok say */ }
}

const browser = await puppeteer.launch({
  executablePath: EDGE, headless: true,
  defaultViewport: { width: W, height: H, deviceScaleFactor: SCALE },
  args: ["--hide-scrollbars", "--force-color-profile=srgb", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const key of which.split(",")) {
  if (!NAMES[key]) { console.log("bilinmeyen video:", key); continue; }
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("SAYFA HATASI", e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log("KONSOL", m.text().slice(0, 300)); });
  await page.evaluateOnNewDocument(fakeClock);
  await page.goto(url + (url.includes("?") ? "&" : "?") + "model=0", { waitUntil: "domcontentloaded", timeout: 60000 });
  // Yükleme sırasında saati gerçek hızda yürüt.
  for (let i = 0; i < 400; i++) {
    await sleep(25);
    const ready = await page.evaluate(() => { window.__tick(25); return !!(window.yesilHat && window.__yesilHatPlan && window.__yesilHat && window.__yesilHat.air); });
    if (ready) break;
    if (i === 399) throw new Error("site hazır olmadı");
  }
  await page.addScriptTag({ path: path.join(here, "insta_page.js") });
  const duration = await page.evaluate((k, t) => window.__vidInit(k, t), key, team);

  const frame = async (t) => {
    await page.evaluate((x) => { window.__vidFrame(x); window.__tick(1000 / 30); }, t);
    for (let i = 0; i < 200; i++) { // karolar ve 3B kütüphanesi gerçek zamanda yüklenir
      if (!(await page.evaluate(() => window.__vidBusy()))) break;
      await sleep(30);
      await page.evaluate(() => window.__tick(0));
    }
  };

  if (flag === "--stills") {
    const dir = path.join(out, "kare-" + NAMES[key]);
    fs.mkdirSync(dir, { recursive: true });
    const wanted = list.split(",").map(Number).sort((a, b) => a - b);
    let f = 0;
    for (const w of wanted) {
      for (; f <= Math.round(w * FPS); f++) await frame(f / FPS);
      await page.screenshot({ path: path.join(dir, `t${String(w).padStart(4, "0")}.jpg`), type: "jpeg", quality: 82 });
      console.log(NAMES[key], "görüntü", w);
    }
  } else {
    fs.mkdirSync(out, { recursive: true });
    const file = path.join(out, `yesil-hat-${NAMES[key]}.mp4`);
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium", "-movflags", "+faststart", "-r", String(FPS), file], { stdio: ["pipe", "inherit", "inherit"] });
    const total = Math.round(duration * FPS);
    for (let f = 0; f < total; f++) {
      await frame(f / FPS);
      const png = await page.screenshot({ type: "png", optimizeForSpeed: true });
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (f % 120 === 0) console.log(`${NAMES[key]} kare ${f}/${total}`);
    }
    ff.stdin.end();
    await new Promise((r) => ff.on("close", r));
    console.log("bitti", file);
  }
  await page.close();
}
await browser.close();
