/* Sunum modunun (?sunum=1) görünmez tarayıcı denemesi. Kullanım: node chk_sunum.mjs <adres> <çıktı klasörü> */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const errors = [];
const ok = (name, cond, extra = "") => console.log((cond ? "TAMAM " : "HATA  ") + name + (extra ? "  " + extra : ""));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = { "1920": { width: 1920, height: 1080 }, "1366": { width: 1366, height: 768 }, telefon: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };

for (const [tag, vp] of Object.entries(VPS)) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(tag + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  await page.goto(base + "?sunum=1", { waitUntil: "networkidle2" });
  await page.waitForFunction(() => window.yesilHat && window.__yesilHatSunum && window.__yesilHatPlan && window.__yesilHatShow && window.yesilHat.state.air);
  await wait(800);
  const first = await page.evaluate(() => {
    const q = (x) => document.querySelector(x), m = q("#map").getBoundingClientRect();
    return { cls: document.documentElement.className, panel: q("#panel").getClientRects().length, top: q(".top").getClientRects().length, mapFull: Math.round(m.width) === innerWidth && Math.round(m.height) === innerHeight,
      title: q(".s-title").textContent, show: window.__yesilHatShow.playing(), count: window.__yesilHatSunum.count, overflow: document.documentElement.scrollWidth > innerWidth };
  });
  ok(tag + " sunum modu açılıyor: panel gizli, harita tam ekran", /mod-sunum/.test(first.cls) && !first.panel && !first.top && first.mapFull && first.title === "Yeşil Hat" && !first.show && first.count === 10 && !first.overflow, JSON.stringify(first));

  const film = await page.evaluate(async () => {
    const v = window.__yesilHatSunum.video, t0 = v.currentTime;
    await new Promise((r) => setTimeout(r, 800));
    const r = v.getBoundingClientRect();
    return { on: v.classList.contains("on"), ready: v.readyState, moved: v.currentTime !== t0, vis: getComputedStyle(v).visibility, w: Math.round(r.width), h: Math.round(r.height) };
  });
  ok(tag + " kapakta döngü videosu görünüyor ve oynuyor", film.on && film.ready >= 2 && film.moved && film.vis === "visible" && film.w >= 300 && film.h >= 300, JSON.stringify(film));
  await page.evaluate(() => window.__yesilHatSunum.go(1));
  await wait(900);
  const film2 = await page.evaluate(() => { const v = window.__yesilHatSunum.video; return { on: v.classList.contains("on"), paused: v.paused, vis: getComputedStyle(v).visibility }; });
  ok(tag + " ikinci sahnede video kapanıyor, harita görünüyor", !film2.on && film2.paused && film2.vis === "hidden", JSON.stringify(film2));
  await page.evaluate(() => window.__yesilHatSunum.go(0));

  const fits = [];
  for (let i = 0; i < 10; i++) {
    await page.evaluate((k) => window.__yesilHatSunum.go(k), i);
    await page.waitForFunction(() => !window.__yesilHatSunum.busy(), { timeout: 9000 });
    await wait(i === 7 ? 1500 : 700);
    const r = await page.evaluate(() => {
      const q = (x) => document.querySelector(x), s = window.yesilHat.state, box = q(".s-in"), card = q(".sunum");
      const inside = [...box.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(), c = card.getBoundingClientRect(); return b.right <= c.right + 1 && b.left >= c.left - 1; });
      return { i: window.__yesilHatSunum.index(), n: s.topN, sel: s.selected, fit: box.firstElementChild.getBoundingClientRect().top >= box.getBoundingClientRect().top - 1 && box.lastElementChild.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1 && inside, zoom: box.style.zoom, text: box.textContent.replace(/\s+/g, " ").trim(),
        playing: window.__yesilHatPlan.playing(), yil: !q("#yilBox").hidden, kicker: q(".s-kicker").textContent };
    });
    fits.push(r.fit); if (r.zoom) console.log("     " + tag + " sahne " + (i + 1) + " küçültüldü: " + r.zoom);
    await page.screenshot({ path: path.join(out, `${tag}-sahne-${i + 1}.png`) });
    if (i === 1) {
      const w = await page.evaluate(() => { const L = window.yesilHat.state.lines.filter((l) => l.air); return { near: L.length, over: L.filter((l) => l.air.no2 > 40).length, air: document.querySelector("#airToggle").checked }; });
      ok(tag + " sahne 2 (halk): NO₂ sayıları hesapla aynı, hava katmanı açık", w.near > 0 && r.text.includes(w.over + " hat") && r.text.includes("yakın " + w.near + " hat") && r.text.includes("8 dB") && w.air && /Sorun · Halk/i.test(r.kicker), r.kicker + " | " + w.over + "/" + w.near);
    }
    if (i === 2) {
      const w = await page.evaluate(() => { const s = window.yesilHat.state, d = s.lines.reduce((a, l) => a + l.dieselL, 0); return { ml: Math.round(d / 1e6).toLocaleString("tr-TR"), tl: (d * s.p.dieselPrice / 1e9).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), co2: Math.round(d * 2.68 / 1e6).toLocaleString("tr-TR"), air: document.querySelector("#airToggle").checked }; });
      ok(tag + " sahne 3 (devlet ve belediye): dizel, TL ve CO₂ hesapla aynı, hava katmanı kapandı", r.text.includes(w.ml + " milyon L") && r.text.includes(w.tl + " milyar TL") && r.text.includes(w.co2 + " bin ton") && r.text.includes("%83") && !w.air, [w.ml, w.tl, w.co2].join(" / "));
    }
    if (i === 8) {
      const w = await page.evaluate(() => { const rows = window.__yesilHatPlan.terminalRows(), s = window.yesilHat.state; return { n: s.topN, rows: rows.length, plugs: rows.reduce((a, x) => a + x.plugs, 0), want: window.yesilHat.plugsFor(s.ranked.slice(0, 20)).plugs, mw: (rows.reduce((a, x) => a + x.kw, 0) / 1000).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }; });
      ok(tag + " sahne 9 (kullanıcı): son durak, şarj noktası ve MW tabloyla aynı", w.n === 20 && w.plugs === w.want && r.text.includes(w.rows + " son durak") && r.text.includes(w.plugs + " şarj noktası") && r.text.includes(w.mw + " MW") && !r.playing, JSON.stringify(w));
    }
    if (i === 3) {
      const want = await page.evaluate(() => { const s = window.yesilHat.state, v = window.__yesilHatSunum.scen(s.lines.length); return { co2: Math.round(s.lines.reduce((a, l) => a + l.saved, 0)).toLocaleString("tr-TR"), cars: Math.round(v.cars).toLocaleString("tr-TR") }; });
      ok(tag + " sahne 4: sayaç 174 hatta toplam CO₂'ye ulaşıyor", r.n === 174 && r.text.includes(want.co2) && r.text.includes(want.cars + " otomobilin"), r.text.slice(0, 160));
    }
    if (i === 4) {
      const want = await page.evaluate(() => { const s = window.yesilHat.state, top = s.ranked.slice(0, 20); return { co2: Math.round(top.reduce((a, l) => a + l.saved, 0)).toLocaleString("tr-TR"), plugs: String(window.yesilHat.plugsFor(top).plugs), card: [...document.querySelectorAll("#scenarioOut .stat")].map((e) => e.textContent.trim().replace(/\s+/g, " ")).join(" | ") }; });
      ok(tag + " sahne 5: 20 hatta sayılar senaryo kartıyla aynı", r.n === 20 && r.text.includes(want.co2 + " ton") && r.text.includes(want.plugs + "şarj noktası") && want.card.includes(want.co2) && want.card.includes(want.plugs), r.text.slice(40, 260) + " || kart: " + want.card);
    }
    if (i === 6) ok(tag + " sahne 7: birinci hat seçili", await page.evaluate((sel) => sel === window.yesilHat.state.ranked[0].id, r.sel) && r.text.includes("puan"), r.text.slice(0, 120));
    if (i === 7) ok(tag + " sahne 8: yıl yıl oynuyor", r.playing && r.yil, r.kicker);
    if (i === 9) {
      const after = await page.evaluate(() => ({ playing: window.__yesilHatPlan.playing(), yil: !document.querySelector("#yilBox").hidden, n: window.yesilHat.state.topN, qr: document.querySelector(".s-qr img").naturalWidth > 0 }));
      ok(tag + " sahne 10: oynatma durdu, QR yüklendi", !after.playing && !after.yil && after.n === 20 && after.qr, JSON.stringify(after));
    }
  }
  ok(tag + " on sahnenin yazısı karta sığıyor", fits.every(Boolean), fits.map((f, i) => (f ? "" : "sahne " + (i + 1))).filter(Boolean).join(", "));

  // Klavye
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("PageDown");
  const k1 = await page.evaluate(() => window.__yesilHatSunum.index());
  await page.keyboard.press("ArrowLeft");
  const k2 = await page.evaluate(() => window.__yesilHatSunum.index());
  await page.keyboard.press("5");
  const k3 = await page.evaluate(() => window.__yesilHatSunum.index());
  await page.keyboard.press("End");
  const k4 = await page.evaluate(() => window.__yesilHatSunum.index());
  ok(tag + " klavye: ok tuşları, sayı ve End çalışıyor", k1 === 2 && k2 === 1 && k3 === 4 && k4 === 9, [k1, k2, k3, k4].join(","));
  await page.close();
}
ok("konsol hatası yok", errors.length === 0, errors.join(" | "));
await browser.close();
