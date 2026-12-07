/* Basit / Ayrıntılı görünüm ve açılış gösterisinin görünmez tarayıcı denemesi. Kullanım: node chk_basit.mjs <adres> <çıktı klasörü> */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const errors = [];
const ok = (name, cond, extra = "") => console.log((cond ? "TAMAM " : "HATA  ") + name + (extra ? "  " + extra : ""));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = { masaustu: { width: 1366, height: 900 }, telefon: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };

async function open(tag, query) {
  const ctx = await browser.createBrowserContext(); // her açılış temiz depolamayla
  const page = await ctx.newPage();
  await page.setViewport(VPS[tag]);
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(tag + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  await page.goto(base + query, { waitUntil: "networkidle2" });
  await page.waitForFunction(() => window.yesilHat && window.__yesilHatPlan && window.__yesilHatShow && document.querySelectorAll("#list li").length > 0);
  return page;
}
const shown = `(sel) => { const e = document.querySelector(sel); return !!e && e.getClientRects().length > 0; }`;

for (const tag of ["masaustu", "telefon"]) {
  // 1) Varsayılan açılış: Basit
  let page = await open(tag, "");
  let r = await page.evaluate(async (shownSrc) => {
    const shown = eval(shownSrc), q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)];
    const o = {};
    o.mod = document.documentElement.className;
    o.hidden = [".kpis", ".scenario", "#grafikCard", "#ilceCard", "#durakCard", "#tourBtn", "#welcome", ".air-toggle", "#search"].filter(shown);
    o.visible = [".find", "#map", "#list", "#yilBtnMap", "#modBtn", ".more-btn", ".find-intro"].filter((x) => !shown(x));
    o.rows = qa("#list li").length;
    o.showPlaying = window.__yesilHatShow.playing() || !q("#showBox").hidden;
    o.screens = +(document.documentElement.scrollHeight / innerHeight).toFixed(1);
    // hattını bul
    const find = q("#find");
    find.focus(); find.value = "kadıköy"; find.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((res) => setTimeout(res, 200));
    o.found = qa("#findOut li[data-id]").length;
    qa("#findOut li[data-id]")[0].click();
    await new Promise((res) => setTimeout(res, 1200));
    const det = q("#detail"), b = det.getBoundingClientRect(), l = window.yesilHat.state.lines.find((x) => x.id === window.yesilHat.state.selected);
    o.detTop = Math.round(b.top); o.detH = Math.round(b.height); o.vh = innerHeight;
    o.ozet = shown("#detail .ozet"); o.facts = shown("#detail .facts") || shown("#detail .bars") || shown("#detail .actions");
    o.rankText = q(".ozet-sira b").textContent; o.rank = l.rank;
    o.yazi = q(".ozet-yazi").textContent;
    o.cars = Math.max(1, Math.round(l.saved / window.yesilHat.carTon)); o.saved = Math.round(l.saved);
    o.wa = decodeURIComponent(q(".ozet-btn .wa").href);
    o.no = l.no;
    o.overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    // yazı boyu ve dokunma hedefleri
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let all = 0, u14 = 0; const smallText = new Set();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const p = n.parentElement, t = n.textContent.trim();
      if (!t || !p || !p.getClientRects().length || p.closest("script, style, .leaflet-container")) continue;
      const fs = parseFloat(getComputedStyle(p).fontSize);
      all += t.length; if (fs < 14) { u14 += t.length; smallText.add(t.slice(0, 30) + " " + fs); }
    }
    o.under14 = Math.round((u14 / all) * 100); o.smallText = [...smallText].slice(0, 8);
    const targets = qa("button, a[href], input, select, summary, #list li").filter((e) => e.getClientRects().length > 0 && !e.closest(".leaflet-container") && !e.closest(".foot")); // alt bilgideki bağlantı satır içi yazıdır
    o.targets = targets.length;
    o.small = targets.filter((e) => { const c = e.getBoundingClientRect(); return c.height < 44; }).map((e) => (e.id || e.className || e.tagName) + " " + Math.round(e.getBoundingClientRect().height));
    return o;
  }, shown);
  console.log(tag, JSON.stringify(r));
  ok(tag + " site Basit açılıyor", /mod-basit/.test(r.mod) && !/mod-ayrinti/.test(r.mod));
  ok(tag + " ayrıntı kartları gizli", r.hidden.length === 0, r.hidden.join(","));
  ok(tag + " arama, harita, liste, düğmeler görünür", r.visible.length === 0, r.visible.join(","));
  ok(tag + " listede 10 hat", r.rows === 10, String(r.rows));
  ok(tag + " otomatik tarayıcıda gösteri kendiliğinden oynamıyor", !r.showPlaying);
  ok(tag + " arama sonucu açılınca kart başından görünüyor", r.found > 0 && r.detTop >= -2 && r.detTop < r.vh * 0.6, "üst " + r.detTop + " px");
  ok(tag + " hat sonucu sığıyor (bir ekrandan kısa)", r.detH < r.vh, r.detH + " px");
  ok(tag + " özet görünür, ayrıntı gizli", r.ozet && !r.facts);
  ok(tag + " sıra ve otomobil sayısı hesapla aynı", r.rankText === r.rank + "." && r.yazi.includes(r.cars.toLocaleString("tr-TR") + " otomobilin") && r.yazi.includes(r.saved.toLocaleString("tr-TR") + " ton"), r.yazi);
  ok(tag + " WhatsApp bağlantısı hattı taşıyor", r.wa.startsWith("https://wa.me/?text=") && r.wa.includes("?hat=" + r.no) && r.wa.includes(r.rank + ". sırada"), r.wa.slice(0, 120));
  ok(tag + " yatay taşma yok", !r.overflow);
  ok(tag + " küçük yazı ve küçük düğme yok", r.under14 === 0 && r.small.length === 0, "14 px altı %" + r.under14 + " " + r.smallText.join(" | ") + " küçük: " + r.small.join(","));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(out, `${tag}-basit-hat.png`), fullPage: tag === "telefon" });

  // 2) Yıl yıl oynatma (haritadaki düğme)
  await page.evaluate(() => { window.__yilMs = 120; document.querySelector("#yilBtnMap").click(); });
  await wait(300);
  const playing = await page.evaluate(() => ({ p: window.__yesilHatPlan.playing(), t: document.querySelector("#yilBtnMap").textContent, box: !document.querySelector("#yilBox").hidden }));
  await wait(1600);
  const played = await page.evaluate(() => ({ p: window.__yesilHatPlan.playing(), t: document.querySelector("#yilBtnMap").textContent, n: window.yesilHat.state.topN, y: document.querySelector("#yilBox .yil-y").textContent }));
  ok(tag + " haritadaki düğme yıl yıl oynatıyor", playing.p && playing.box && /Durdur/.test(playing.t) && !played.p && played.n === 20 && played.y === "2035" && /Yeniden/.test(played.t), JSON.stringify(played));

  // 3) Ayrıntıları gör -> Ayrıntılı; düğmeyle geri Basit; seçim hatırlanıyor
  r = await page.evaluate(async (shownSrc) => {
    const shown = eval(shownSrc), q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)], o = {};
    q("#btnAyrinti").click();
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    await new Promise((res) => setTimeout(res, 200));
    o.mod = document.documentElement.className; o.facts = shown("#detail .facts"); o.ozet = shown("#detail .ozet");
    o.rows = qa("#list li").length; o.figs = qa("#gSen .g-s").length; o.kpis = shown(".kpis"); o.scen = shown(".scenario");
    o.saved = localStorage.getItem("yesilHat.mod");
    o.mapW = q("#map").getBoundingClientRect().width;
    q("#modBtn").click();
    o.mod2 = document.documentElement.className; o.rows2 = qa("#list li").length; o.saved2 = localStorage.getItem("yesilHat.mod");
    q(".more-btn").click();
    o.mod3 = document.documentElement.className;
    return o;
  }, shown);
  ok(tag + " 'Ayrıntıları gör' Ayrıntılı görünümü açıyor", /mod-ayrinti/.test(r.mod) && r.facts && !r.ozet && r.rows === 174 && r.figs === 6 && r.kpis && r.scen && r.saved === "ayrinti", JSON.stringify(r));
  ok(tag + " düğmeyle Basit'e dönülüyor, liste düğmesi yine Ayrıntılı açıyor", /mod-basit/.test(r.mod2) && r.rows2 === 10 && r.saved2 === "basit" && /mod-ayrinti/.test(r.mod3));
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForFunction(() => window.yesilHat);
  ok(tag + " seçilen görünüm sonraki girişte hatırlanıyor", await page.evaluate(() => document.documentElement.classList.contains("mod-ayrinti")));
  await page.browserContext().close();

  // 4) Bağlantılar
  for (const [query, want] of [["?mod=ayrinti", "ayrinti"], ["?hat=C50&kiyas=A31", "ayrinti"], ["?hat=C50", "basit"], ["?grafik=1", "ayrinti"]]) {
    page = await open(tag, query);
    const got = await page.evaluate(() => ({ c: document.documentElement.className, det: !document.querySelector("#detail").hidden, oz: !!document.querySelector("#detail .ozet") && document.querySelector("#detail .ozet").getClientRects().length > 0 }));
    ok(tag + " " + query + " -> " + want, got.c.includes("mod-" + want) && (query.includes("hat=") ? got.det && got.oz === (want === "basit") : true), JSON.stringify(got));
    await page.browserContext().close();
  }

  // 5) Açılış gösterisi: ?show=1 ile baştan sona, sonra dokunarak geçme
  page = await open(tag, "?show=1");
  await wait(2600);
  const mid = await page.evaluate(() => ({ p: window.__yesilHatShow.playing(), n: window.yesilHat.state.topN, box: !document.querySelector("#showBox").hidden, t: document.querySelector("#showBox").textContent }));
  await page.screenshot({ path: path.join(out, `${tag}-gosteri.png`) });
  await page.waitForFunction(() => window.yesilHat.state.topN === 174 && /otomobil/.test(document.querySelector("#showBox").textContent), { timeout: 8000 });
  const top = await page.evaluate(() => ({ n: window.yesilHat.state.topN, t: document.querySelector("#showBox").textContent }));
  await page.waitForFunction(() => !window.__yesilHatShow.playing(), { timeout: 8000 });
  await wait(300);
  const end = await page.evaluate(() => ({ p: window.__yesilHatShow.playing(), n: window.yesilHat.state.topN, box: !document.querySelector("#showBox").hidden, t: document.querySelector("#showBox").textContent, pulse: document.querySelector(".find").classList.contains("pulse"), seen: localStorage.getItem("yesilHat.show") }));
  await page.screenshot({ path: path.join(out, `${tag}-gosteri-son.png`) });
  ok(tag + " gösteri oynuyor ve hat sayısı artıyor", mid.p && mid.box && mid.n > 1 && mid.n < 174, mid.n + " | " + mid.t);
  ok(tag + " gösteri 174 hatta ulaşıyor", top.n === 174 && /174 hat/.test(top.t), top.t);
  ok(tag + " gösteri bitince senaryo 20 hatta, son cümle görünür", !end.p && end.n === 20 && end.box && /kaçıncı/.test(end.t) && end.pulse && end.seen === "1", JSON.stringify(end));
  await wait(4800);
  ok(tag + " gösteri kutusu kendiliğinden kapanıyor", await page.evaluate(() => document.querySelector("#showBox").hidden));
  await page.evaluate(() => window.__yesilHatShow.play());
  await wait(2300);
  await page.evaluate(() => document.querySelector("#find").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  const skip = await page.evaluate(() => ({ p: window.__yesilHatShow.playing(), n: window.yesilHat.state.topN, box: !document.querySelector("#showBox").hidden }));
  ok(tag + " dokununca gösteri geçiliyor", !skip.p && skip.n === 20 && !skip.box, JSON.stringify(skip));
  await page.browserContext().close();
}
ok("konsol hatası yok", errors.length === 0, errors.join(" | "));
await browser.close();
