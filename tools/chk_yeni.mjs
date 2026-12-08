/* Halk için beş yeni aracın görünmez tarayıcı denemesi. Kullanım: node chk_yeni.mjs <adres> <çıktı klasörü> */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const errors = [];
let fails = 0, total = 0;
const ok = (name, cond, extra = "") => { total++; if (!cond) fails++; console.log((cond ? "TAMAM " : "HATA  ") + name + (extra ? "  " + extra : "")); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const VPS = { masaustu: { width: 1366, height: 900 }, telefon: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const origin = new URL(base).origin;

async function open(tag, query, geo) {
  const ctx = await browser.createBrowserContext();
  if (geo) await ctx.overridePermissions(origin, ["geolocation"]);
  const page = await ctx.newPage();
  await page.setViewport(VPS[tag]);
  if (geo) await page.setGeolocation(geo);
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_REFUSED|Failed to load resource/.test(m.text())) errors.push(tag + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  await page.goto(base + query, { waitUntil: "networkidle2" });
  await page.waitForFunction(() => window.yesilHat && window.__yesilHatHalk && document.querySelectorAll("#list li").length > 0);
  return page;
}
const shot = async (page, name, sel) => {
  if (sel) await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "start" }), sel);
  await wait(500);
  await page.screenshot({ path: path.join(out, name) });
};
// Sayfadaki küçük yazı, küçük düğme ve yatay taşma denetimi (Basit görünüm kuralları).
const audit = () => {
  const qa = (x) => [...document.querySelectorAll(x)], o = {};
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), small = new Set();
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const p = n.parentElement, t = n.textContent.trim();
    if (!t || !p || !p.getClientRects().length || p.closest("script, style, .leaflet-container")) continue;
    const fs = parseFloat(getComputedStyle(p).fontSize);
    if (fs < 14) small.add(t.slice(0, 24) + " " + fs);
  }
  o.smallText = [...small].slice(0, 6);
  o.smallBtn = qa("button, a[href], input, select, summary, li[data-id], li[data-i]").filter((e) => e.getClientRects().length > 0 && !e.closest(".leaflet-container") && !e.closest(".foot") && e.getBoundingClientRect().height < 44)
    .map((e) => (e.id || e.className || e.tagName) + " " + Math.round(e.getBoundingClientRect().height)).slice(0, 6);
  o.overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
  return o;
};
const auditOk = (tag, name, a) => ok(`${tag} ${name}: küçük yazı, küçük düğme, yatay taşma yok`, !a.smallText.length && !a.smallBtn.length && !a.overflow, JSON.stringify(a));

for (const tag of ["masaustu", "telefon"]) {
  // Deneme noktaları: C50 hattının üstünde iki yer (hattın %15'i ve %70'i).
  let page = await open(tag, "?show=0&anim=0");
  const P = await page.evaluate(() => {
    const l = window.yesilHat.state.lines.find((x) => x.no === "C50"), pts = (l.variants.find((v) => v.main) || l.variants[0]).paths[0];
    return { a: pts[Math.floor(pts.length * 0.15)], b: pts[Math.floor(pts.length * 0.7)], id: l.id };
  });
  await page.close();

  // ---------- 1. Buradan nereye? ----------
  page = await open(tag, "?show=0&anim=0", { latitude: P.a[0], longitude: P.a[1] });
  let r = await page.evaluate(() => ({ card: !!document.querySelector("#halk").getClientRects().length, tabs: document.querySelectorAll("#halk .halk-tabs button").length, mod: document.documentElement.className, hat: document.querySelector("#halkHat").hidden }));
  ok(tag + " 'Senin için' kartı Basit görünümde görünüyor, iki sekmeli", r.card && r.tabs === 2 && /mod-basit/.test(r.mod) && r.hat);
  await shot(page, `${tag}-1-nereye-bos.png`, "#halk");
  await page.evaluate(() => document.querySelector('#halk [data-which="a"] [data-act="gps"]').click());
  await page.waitForFunction(() => document.querySelectorAll("#halk .halk-list li[data-id]").length > 0, { timeout: 15000 });
  await wait(600);
  r = await page.evaluate(() => {
    const H = window.__yesilHatHalk, q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)];
    return { a: H.pts.a, stops: qa(".halk-durak li").length, chips: qa(".halk-durak .halk-chips button").length, lines: qa(".halk-list li[data-id]").length, near: H.near(H.pts.a, H.cfg.walkM).length,
      hasC50: qa(".halk-list li[data-id] b").some((b) => b.textContent === "C50"), yer: q(".halk-yer b").textContent, sel: window.yesilHat.state.selected, pinA: qa(".halk-pin.a").length, sira: qa(".halk-list .halk-sira").length };
  });
  ok(tag + " konum düğmesi: yakın duraklar ve geçen hatlar listeleniyor", r.stops > 0 && r.chips > 0 && r.lines > 0 && r.lines === Math.min(12, r.near) && r.hasC50 && r.pinA === 1 && r.sira === r.lines, JSON.stringify(r));
  auditOk(tag, "nereden", await page.evaluate(audit));
  await shot(page, `${tag}-1-nereye-konum.png`, "#halk");
  if (tag === "telefon") { await shot(page, `${tag}-1-nereye-konum-harita.png`, "#map"); }

  // Varış: haritadan seç (gerçek tıklama). Seçim sırasında hat açılmamalı.
  await page.evaluate(() => document.querySelector('#halk [data-which="b"] [data-act="map"]').click());
  await wait(tag === "telefon" ? 900 : 300);
  const tip = await page.evaluate(() => !!document.querySelector(".halk-pick") && window.yesilHat.state.picking === true);
  await page.evaluate((b) => { window.yesilHat.map.setView(b, 15, { animate: false }); }, P.b);
  await wait(500);
  const xy = await page.evaluate((b) => { const m = window.yesilHat.map, p = m.latLngToContainerPoint(b), c = m.getContainer().getBoundingClientRect(); return { x: c.left + p.x, y: c.top + p.y }; }, P.b);
  if (tag === "telefon") await page.touchscreen.tap(xy.x, xy.y); else await page.mouse.click(xy.x, xy.y);
  await page.waitForFunction(() => window.__yesilHatHalk.pts.b && document.querySelectorAll("#halk h3").length > 0, { timeout: 8000 });
  await wait(900);
  r = await page.evaluate((id) => {
    const H = window.__yesilHatHalk, qa = (x) => [...document.querySelectorAll(x)], rows = qa(".halk-list li[data-id]");
    const c50 = rows.find((li) => li.dataset.id === id);
    return { b: H.pts.b, picking: !!window.yesilHat.state.picking, tip: !!document.querySelector(".halk-pick"), sel: window.yesilHat.state.selected, n: rows.length, c50: c50 ? c50.textContent.replace(/\s+/g, " ") : "", pins: qa(".halk-pin").length, h3: qa("#halk h3").map((h) => h.textContent) };
  }, P.id);
  const dB = Math.hypot((r.b.lat - P.b[0]) * 111000, (r.b.lon - P.b[1]) * 84000);
  ok(tag + " haritadan seçme: ipucu çıkıyor, nokta tıklanan yere konuyor, hat açılmıyor", tip && !r.picking && !r.tip && dB < 40 && r.sel === null, `sapma ${Math.round(dB)} m, seçili ${r.sel}`);
  ok(tag + " iki nokta: doğrudan giden hatlarda C50 var, yürüme ve süre yazıyor", r.n > 0 && /C50/.test(r.c50) && /yürürsün/.test(r.c50) && /km, yaklaşık \d+ dk/.test(r.c50) && r.pins === 2, r.c50.slice(0, 200));
  auditOk(tag, "nereden nereye", await page.evaluate(audit));
  await shot(page, `${tag}-1-nereye-iki-nokta.png`, "#halk");
  if (tag === "masaustu") await shot(page, `${tag}-1-nereye-iki-nokta-ust.png`, ".top");
  else await shot(page, `${tag}-1-nereye-iki-nokta-harita.png`, "#map");

  // Sonuca dokununca hat kartı ve "hat ve sen" kartı açılır.
  await page.evaluate((id) => document.querySelector(`.halk-list li[data-id="${id}"]`).click(), P.id);
  await wait(1500);
  r = await page.evaluate(() => {
    const q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)], H = window.__yesilHatHalk, l = window.yesilHat.state.lines.find((x) => x.id === window.yesilHat.state.selected);
    const box = q("#halkHat");
    return { sel: l && l.no, shown: !box.hidden && box.getClientRects().length > 0, title: q("#halkHat h2").textContent, hava: qa(".hava-o").map((e) => e.textContent.replace(/\s+/g, " ")), havaNot: (q(".hava .halk-not") || {}).textContent || "",
      talep: q("#talepBtn") ? q("#talepBtn").href : "", talepTarget: q("#talepBtn") ? q("#talepBtn").target : "", sayac: /kişi bu hattın/.test(box.textContent), detH: q("#detail").getBoundingClientRect().height, vh: innerHeight };
  });
  ok(tag + " sonuca dokununca hat kartı ve 'hat ve sen' kartı açılıyor", r.sel === "C50" && r.shown && /C50/.test(r.title));
  ok(tag + " hat sonucu hâlâ bir ekrana sığıyor", r.detH < r.vh, Math.round(r.detH) + " px");

  // ---------- 2. Bugün hattımın havası ----------
  ok(tag + " bugünün havası: istasyon, NO₂/PM10, kılavuz karşılaştırması, saat", r.hava.length >= 1 && r.hava.every((t) => /kılavuz değerin (üstünde|altında)/.test(t)) && /istasyonu \(güzergâha [\d,]+ km\)/.test(r.havaNot) && /son 24 saat/.test(r.havaNot), r.hava.join(" | ") + " || " + r.havaNot.slice(0, 90));

  // ---------- 3. Hattım elektrikli olsun ----------
  ok(tag + " talep düğmesi formu yeni sekmede açıyor, 'Evet' dolu, sayaç gizli", r.talep.startsWith("https://docs.google.com/forms/d/e/") && r.talep.includes("usp=pp_url") && r.talep.includes("entry.1846316445=Evet") && r.talepTarget === "_blank" && !r.sayac, r.talep.slice(-60));

  // ---------- 4. Benim payım ----------
  r = await page.evaluate(async () => {
    const q = (x) => document.querySelector(x), H = window.__yesilHatHalk, l = window.yesilHat.state.lines.find((x) => x.id === window.yesilHat.state.selected), o = {};
    q("#halkHat .pay summary").click();
    await new Promise((res) => setTimeout(res, 150));
    o.open = q("#halkHat .pay").open;
    const set = (id, v) => { const e = q(id); e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); };
    set("#payDk", 30); set("#payBinis", 2); set("#payGun", 5);
    const c = H.payCalc(l), p = window.yesilHat.state.p;
    // Bağımsız hesap: 30 dk x hız, hat uzunluğuyla sınırlı; 2 biniş x 5 gün x 48 hafta; araçta 10 yolcu.
    const km = Math.min((30 / 60) * p.speed, l.km), yearKm = km * 2 * 5 * 48, litre = yearKm * l.dieselRate / 100 / 10;
    const saved = Math.max(0, litre * 2.68 - yearKm * l.kwhKm / 0.9 * p.grid / 10);
    o.calc = [c.litre, c.saved]; o.want = [litre, saved];
    o.text = q("#payOut").textContent.replace(/\s+/g, " ");
    o.big = q("#payOut .halk-buyuk b").textContent;
    const cv = H.drawPay(l), d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let dark = 0;
    for (let i = 0; i < d.length; i += 4 * 97) if (d[i] < 90) dark++;
    o.card = [cv.width, cv.height, dark];
    o.saved = Math.round(saved); o.litre = Math.round(litre);
    return o;
  });
  ok(tag + " benim payım: sayılar bağımsız hesapla aynı ve ekranda yazıyor", r.open && Math.abs(r.calc[0] - r.want[0]) < 1e-6 && Math.abs(r.calc[1] - r.want[1]) < 1e-6 && r.big === r.saved.toLocaleString("tr-TR") + " kg" && r.text.includes(r.litre.toLocaleString("tr-TR") + " litre dizel") && /tahmin/.test(r.text) && /Varsayımlar/.test(r.text), r.big + " | " + r.text.slice(0, 110));
  ok(tag + " benim payım kartı çiziliyor (1080x1350)", r.card[0] === 1080 && r.card[1] === 1350 && r.card[2] > 300, String(r.card));
  auditOk(tag, "hat ve sen kartı", await page.evaluate(audit));
  await shot(page, `${tag}-2-3-4-hat-ve-sen.png`, "#halkHat");
  if (tag === "telefon") { await page.evaluate(() => window.scrollBy(0, 520)); await wait(300); await page.screenshot({ path: path.join(out, `${tag}-4-benim-payim.png`) }); }
  const payPng = await page.evaluate(() => { const H = window.__yesilHatHalk, l = window.yesilHat.state.lines.find((x) => x.id === window.yesilHat.state.selected); return H.drawPay(l).toDataURL("image/png"); });
  fs.writeFileSync(path.join(out, "kart-benim-payim.png"), Buffer.from(payPng.split(",")[1], "base64"));
  await page.close();

  // ---------- 5. Okulumun / evimin önünden ----------
  page = await open(tag, "?show=0&anim=0");
  await page.evaluate(() => document.querySelector('#halk [data-tab="onumden"]').click());
  await wait(200);
  // Durak adıyla arama: C50'nin geçtiği, adı olan bir durak.
  const stopName = await page.evaluate(async (id) => {
    const H = window.__yesilHatHalk, stops = await H.loadStops(), li = window.yesilHat.state.lines.findIndex((x) => x.id === id);
    const st = stops.find((x) => x.lines.includes(li) && x.lines.length >= 3 && !/durağı$/.test(x.name) && x.name.length > 8);
    return st.name;
  }, P.id);
  await page.type('#halk [data-which="on"] .halk-q', stopName.slice(0, 9).toLocaleLowerCase("tr-TR"), { delay: 20 });
  await page.waitForFunction(() => document.querySelectorAll("#halk .halk-qout li[data-i]").length > 0, { timeout: 8000 });
  await shot(page, `${tag}-5-onumden-arama.png`, "#halk");
  await page.evaluate(() => document.querySelector("#halk .halk-qout li[data-i]").click());
  await page.waitForFunction(() => document.querySelector("#halk .halk-sonuc"), { timeout: 8000 });
  await wait(700);
  r = await page.evaluate(async () => {
    const q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)], H = window.__yesilHatHalk, d = H.frontData(), o = {};
    o.n = d.rows.length; o.big = q(".halk-sonuc .halk-buyuk b").textContent; o.rows = qa(".halk-list li[data-id]").length;
    o.veh = d.rows.reduce((a, x) => a + x.l.vehicles, 0); o.stats = qa(".halk-stats b").map((b) => b.textContent);
    o.maxD = Math.max(...d.rows.map((x) => x.hit.d)); o.yer = q(".halk-yer b").textContent;
    q('[data-yer="ev"]').click();
    await new Promise((res) => setTimeout(res, 150));
    o.evText = q(".halk-sonuc .halk-buyuk small").textContent;
    q('[data-yer="okul"]').click();
    await new Promise((res) => setTimeout(res, 150));
    const ad = q("#halkAd"); ad.value = "Örnek Anadolu Lisesi"; ad.dispatchEvent(new Event("input", { bubbles: true }));
    const cv = H.drawFront(), px = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data; let green = 0;
    for (let i = 0; i < px.length; i += 4 * 53) if (px[i] < 60 && px[i + 1] > 110 && px[i + 2] < 110) green++;
    o.card = [cv.width, cv.height, green]; o.png = cv.toDataURL("image/png");
    return o;
  });
  fs.writeFileSync(path.join(out, "kart-onumden.png"), Buffer.from(r.png.split(",")[1], "base64"));
  ok(tag + " önümden: durak adıyla nokta seçiliyor, hat sayısı ve liste hesapla aynı", r.n > 0 && r.big === String(r.n) && r.rows === r.n && r.maxD <= 300 && r.stats[0] === "~" + r.veh.toLocaleString("tr-TR") && r.yer.length > 3, JSON.stringify({ n: r.n, stats: r.stats, yer: r.yer }));
  ok(tag + " önümden: 'Evim' seçilince yazı değişiyor, kart çiziliyor", /evimin 300 m yakınından/.test(r.evText) && r.card[0] === 1080 && r.card[1] === 1350 && r.card[2] > 200, r.evText + " " + r.card);
  auditOk(tag, "önümden", await page.evaluate(audit));
  await shot(page, `${tag}-5-onumden.png`, "#halk");
  if (tag === "masaustu") await shot(page, `${tag}-5-onumden-ust.png`, ".top"); else await shot(page, `${tag}-5-onumden-harita.png`, "#map");

  // Tek aktarma: doğrudan hattı olmayan, ama ortak duraktan bağlanan iki uç aranır.
  r = await page.evaluate(async () => {
    const H = window.__yesilHatHalk, L = window.yesilHat.state.lines, ends = (l) => { const p = (l.variants.find((v) => v.main) || l.variants[0]).paths[0]; return [p[0], p[p.length - 1]]; };
    for (let i = 0; i < L.length; i += 3) for (let j = 1; j < L.length; j += 5) {
      if (i === j) continue;
      const A = { lat: ends(L[i])[0][0], lon: ends(L[i])[0][1] }, B = { lat: ends(L[j])[1][0], lon: ends(L[j])[1][1] };
      if ((await H.direct(A, B)).length) continue;
      H.setTab("nereye"); H.setPoint("a", A.lat, A.lon); H.setPoint("b", B.lat, B.lon);
      await new Promise((res) => setTimeout(res, 250));
      const li = [...document.querySelectorAll(".halk-akt li")];
      if (li.length) return { tried: [L[i].no, L[j].no], n: li.length, text: li[0].textContent.replace(/\s+/g, " "), none: /doğrudan bağlayan/.test(document.querySelector("#halkPane").textContent), btn: li[0].querySelectorAll("button[data-id]").length };
    }
    return { n: 0 };
  });
  ok(tag + " doğrudan hat yoksa tek aktarma öneriliyor", r.n > 0 && r.none && r.btn === 2 && /hattına geç/.test(r.text), JSON.stringify(r).slice(0, 260));
  auditOk(tag, "tek aktarma", await page.evaluate(audit));
  await shot(page, `${tag}-1-nereye-aktarma.png`, "#halk");

  // Bağlantıyla açılış ve İstanbul dışı konum
  await page.close();
  page = await open(tag, `?show=0&anim=0&onum=${P.a[0]},${P.a[1]}&yer=mahalle`);
  await page.waitForFunction(() => document.querySelector("#halk .halk-sonuc"), { timeout: 8000 });
  r = await page.evaluate(() => ({ tab: document.querySelector('#halk [data-tab="onumden"]').getAttribute("aria-selected"), yer: document.querySelector('[data-yer="mahalle"]').getAttribute("aria-pressed"), out: window.__yesilHatHalk.setPoint("a", 39.92, 32.85) }));
  ok(tag + " ?onum= bağlantısı sekmeyi ve noktayı açıyor; İstanbul dışı konum reddediliyor", r.tab === "true" && r.yer === "true" && r.out === false);
  await page.close();

  // Konum izni yoksa anlaşılır bir ileti
  page = await open(tag, "?show=0&anim=0");
  await page.evaluate(() => { navigator.geolocation.getCurrentPosition = (okFn, errFn) => errFn({ code: 1 }); document.querySelector('#halk [data-which="a"] [data-act="gps"]').click(); });
  await wait(200);
  r = await page.evaluate(() => document.querySelector('#halk [data-which="a"] .halk-msg').textContent);
  ok(tag + " konum izni verilmezse ileti çıkıyor", /izni verilmedi/.test(r) && /Haritadan/.test(r), r);
  // Ayrıntılı görünümde de çalışıyor, eski parçalar yerinde
  await page.evaluate(() => { window.yesilHat.setMode("ayrinti", false); window.yesilHat.select(window.yesilHat.state.ranked[0].id, false, false); });
  await wait(400);
  r = await page.evaluate(() => ({ halk: !!document.querySelector("#halk").getClientRects().length, hat: !document.querySelector("#halkHat").hidden, facts: !!document.querySelector("#detail .facts").getClientRects().length, list: document.querySelectorAll("#list li").length }));
  ok(tag + " Ayrıntılı görünümde de kartlar görünüyor, eski hat kartı yerinde", r.halk && r.hat && r.facts && r.list > 100, JSON.stringify(r));
  await page.evaluate(() => window.yesilHat.select(null));
  await wait(200);
  ok(tag + " hat kapatılınca 'hat ve sen' kartı gizleniyor", await page.evaluate(() => document.querySelector("#halkHat").hidden));
  await page.close();
}
ok("konsol hatası yok", errors.length === 0, errors.slice(0, 5).join(" || "));
console.log(`${total - fails}/${total} geçti`);
await browser.close();
process.exit(fails ? 1 : 0);
