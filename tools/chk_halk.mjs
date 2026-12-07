/* Telefonda "halktan biri" gözüyle ölçüm: sayfa uzunluğu, ilk ekran, dokunma hedefleri, yazı boyu, terimler, hattını bulma
   adımları. Ayrıca 3B görünümün kalktığını ve harita animasyonunun çalıştığını denetler.
   Kullanım: node chk_halk.mjs <adres> <çıktı klasörü> */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const ok = (name, cond, extra = "") => console.log((cond ? "TAMAM " : "HATA  ") + name + (extra ? "  " + extra : ""));
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errors = [], urls = [];
let bytes = 0;
const cdp = await page.createCDPSession();
await cdp.send("Network.enable");
cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
page.on("request", (r) => urls.push(r.url()));
page.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(e.message));
const t0 = Date.now();
await page.goto(base, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.yesilHat && document.querySelectorAll("#list li").length > 0);
const tReady = Date.now() - t0;
await new Promise((r) => setTimeout(r, 2500));
await page.screenshot({ path: path.join(out, "telefon-ilk-ekran.png") });

const r = await page.evaluate(async () => {
  const q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)];
  const vh = innerHeight, o = {};
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  o.btn3d = !!q("#btn3d") || !!q(".v3d");
  const A = window.__yesilHatAnim;
  o.anim = !!A && A.running();
  const d1 = A ? A.dots() : []; await new Promise((res) => setTimeout(res, 600)); const d2 = A ? A.dots() : [];
  o.dots = d2.length; o.moving = d2.some((d, i) => d1[i] && (Math.abs(d.x - d1[i].x) + Math.abs(d.y - d1[i].y)) > 0.2);
  o.screens = +(document.documentElement.scrollHeight / vh).toFixed(1);
  // Her kartın başlığı kaçıncı ekranda başlıyor
  o.cards = qa("#panel > .card, #panel > details, .mapwrap").filter(shown).map((c) => {
    const h = c.querySelector("h2, summary, label");
    return [(c.id || c.className.split(" ").pop()) + ": " + (h ? h.textContent.trim().slice(0, 28) : ""), +((c.getBoundingClientRect().top + scrollY) / vh).toFixed(1), +(c.getBoundingClientRect().height / vh).toFixed(1)];
  });
  // Dokunma hedefleri
  const targets = qa("button, a[href], input, select, summary, [role=button], #list li").filter(shown);
  const small = targets.filter((e) => { const b = e.getBoundingClientRect(); return b.width < 44 || b.height < 44; });
  const tiny = targets.filter((e) => { const b = e.getBoundingClientRect(); return b.width < 24 || b.height < 24; });
  o.targets = targets.length; o.small = small.length; o.tiny = tiny.length;
  o.smallEx = [...new Set(small.map((e) => (e.id ? "#" + e.id : e.tagName.toLowerCase() + (e.className ? "." + String(e.className).split(" ")[0] : "")) + " " + Math.round(e.getBoundingClientRect().width) + "x" + Math.round(e.getBoundingClientRect().height)))].slice(0, 14);
  // Yazı boyu: görünen harflerin ne kadarı 12 px ve 14 px altında
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let all = 0, u12 = 0, u14 = 0, words = 0, text = "";
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement, t = n.textContent.trim();
    if (!t || !p || !shown(p) || p.closest("script, style, .leaflet-container")) continue;
    if (p.closest("details:not([open])") && !p.closest("summary")) continue;
    const fs = parseFloat(getComputedStyle(p).fontSize);
    all += t.length; if (fs < 12) u12 += t.length; if (fs < 14) u14 += t.length;
    words += t.split(/\s+/).length; text += " " + t;
  }
  o.words = words; o.under12 = Math.round((u12 / all) * 100); o.under14 = Math.round((u14 / all) * 100);
  const count = (re) => (text.match(re) || []).length;
  o.terms = { "CO₂": count(/CO₂/g), kWh: count(/kWh/g), "NO₂": count(/NO₂/g), senaryo: count(/senaryo/gi), "şarj uyumu": count(/şarj uyumu/gi), "milyar/milyon TL": count(/mily(ar|on) TL/g), tahmin: count(/tahmin/gi) };
  // Görev: hattını bul. Arama kutusu kaçıncı ekranda, sonuca dokununca kart görünüyor mu
  const find = q("#find");
  o.findTop = +((find.getBoundingClientRect().top + scrollY) / vh).toFixed(2);
  find.focus(); find.value = "kadıköy"; find.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((res) => setTimeout(res, 300));
  const items = qa("#findOut li");
  o.findResults = items.length; o.findFirst = items[0] ? items[0].textContent.trim().slice(0, 70) : "";
  if (items[0]) (items[0].querySelector("button, a") || items[0]).click();
  await new Promise((res) => setTimeout(res, 900));
  const det = q("#detail"), b = det.getBoundingClientRect();
  o.detailShown = !det.hidden; o.detailTopInView = Math.round(b.top); o.detailScreens = +(b.height / vh).toFixed(1);
  o.detailWords = det.textContent.trim().split(/\s+/).length;
  o.detailButtons = det.querySelectorAll("button, a, input").length;
  o.detailHead = det.textContent.trim().replace(/\s+/g, " ").slice(0, 260);
  return o;
});
await page.screenshot({ path: path.join(out, "telefon-hat-secildi.png") });
console.log(JSON.stringify(r, null, 1));
console.log("istek:", urls.length, " aktarılan:", Math.round(bytes / 1024), "KB  hazır olma:", tReady, "ms");
ok("3B düğmesi yok", !r.btn3d);
ok("3B dosyası istenmiyor", !urls.some((u) => /view3d|three/.test(u)));
ok("harita animasyonu çalışıyor", r.anim && r.dots > 0 && r.moving, r.dots + " nokta");
ok("konsol hatası yok", errors.length === 0, errors.join(" | "));
await browser.close();
