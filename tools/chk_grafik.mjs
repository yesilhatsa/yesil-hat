/* Çoklu karşılaştırma ve grafik kartının görünmez tarayıcı denemesi. Kullanım: node chk_grafik.mjs <adres> <çıktı klasörü> */
import puppeteer from "puppeteer-core";
import fs from "node:fs";
import path from "node:path";

const [base, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", headless: true });
const errors = [];
const ok = (name, cond, extra = "") => console.log((cond ? "TAMAM " : "HATA  ") + name + (extra ? "  " + extra : ""));

for (const [tag, vp] of [["masaustu", { width: 1366, height: 900 }], ["telefon", { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on("console", (m) => { if (m.type() === "error" && !/ERR_CONNECTION_REFUSED/.test(m.text())) errors.push(tag + ": " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + ": " + e.message));
  await page.goto(base + "?hat=C50&kiyas=A31,D11,XYZ&grafik=1", { waitUntil: "networkidle2" });
  await page.waitForFunction(() => window.yesilHat && window.__yesilHatCharts && window.__yesilHatPlan);
  const r = await page.evaluate(async () => {
    const s = window.yesilHat.state, q = (x) => document.querySelector(x), qa = (x) => [...document.querySelectorAll(x)];
    const o = {};
    o.cols = qa("#compare .cmp-n thead th").length - 1; // sabit 2 + seçili 1
    o.pinned = s.cmp.length;
    o.compareGetter = s.compare === s.cmp[0];
    // iki hat daha ekle, beşincisi dolu olmalı
    const others = s.ranked.filter((l) => !s.cmp.includes(l.id) && l.id !== s.selected).slice(0, 3);
    window.yesilHat.select(others[0].id, false, false); q("#btnCompare").click();
    window.yesilHat.select(others[1].id, false, false); q("#btnCompare").click();
    window.yesilHat.select(others[2].id, false, false);
    o.full = q("#btnCompare").disabled && s.cmp.length === 4;
    o.cols5 = qa("#compare .cmp-n thead th").length - 1;
    o.bars = qa("#compare .cmp-r").length; // 11 gösterge x 5 hat
    o.wins = qa("#compare td.win").length;
    o.colors = [...new Set(qa("#compare thead .cmp-sw").map((e) => e.style.background))].length;
    // tablo değerleri hat kartıyla aynı mı (seçili hat: son sütun)
    const l = s.lines.find((x) => x.id === s.selected);
    o.rankCell = qa("#compare tbody tr")[0].lastElementChild.textContent === String(l.rank);
    // birini çıkar: kalanların rengi değişmemeli
    const before = qa("#compare thead th").slice(1).map((th) => th.textContent + th.querySelector(".cmp-sw").style.background);
    qa("#compare .cmp-x")[1].click();
    const after = qa("#compare thead th").slice(1).map((th) => th.textContent + th.querySelector(".cmp-sw").style.background);
    o.colorKept = after.every((a) => before.includes(a)) && after.length === 4;
    // grafikler
    const ser = window.__yesilHatCharts.series();
    const top = s.ranked.slice(0, s.topN), sum = (f) => top.reduce((a, x) => a + f(x), 0);
    o.figs = qa("#gSen .g-s").length;
    o.co2 = Math.abs(ser.co2[s.topN - 1] - sum((x) => x.saved)) < 1e-6;
    o.plugs = ser.plugs[s.topN - 1] === window.yesilHat.plugsFor(top).plugs;
    o.scenarioText = q("#scenarioOut .stat b").textContent + " | " + q('#gSen .g-s[data-key="co2"] .g-read b').textContent;
    o.topBars = qa("#gTop li").length; o.ilceBars = qa("#gIlce li").length;
    o.tableRows = qa("#gSenTable tbody tr").length;
    // tıklama: senaryo değişmeli
    const plot = q('#gSen .g-s[data-key="co2"] .g-plot'), rc = plot.getBoundingClientRect();
    plot.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rc.left + rc.width / 2, clientY: rc.top + 5 }));
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    o.clickN = s.topN;
    o.dotAfter = !!q('#gSen .g-s[data-key="co2"] .g-dot');
    window.yesilHat.setTopN(20);
    // gösterge değiştir
    q("#gMetric").value = "km"; q("#gMetric").dispatchEvent(new Event("change"));
    o.kmFirst = q("#gTop .g-val").textContent;
    o.kmMax = Math.max(...s.lines.map((x) => x.km));
    q("#gMetric").value = "score"; q("#gMetric").dispatchEvent(new Event("change"));
    o.overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    o.cardOverflow = qa("#grafikCard *, #compare *").filter((e) => !e.closest(".cmp-wrap, .durak-wrap") && e.getBoundingClientRect().right > (q("#panel").getBoundingClientRect().right || document.documentElement.clientWidth) + 1).length;
    return o;
  });
  console.log(tag, JSON.stringify(r));
  ok(tag + " bağlantıdan 2 hat sabit + seçili = 3 sütun", r.cols === 3 && r.pinned === 2 && r.compareGetter);
  ok(tag + " 4 sabit hatta düğme kapanıyor, 5 sütun", r.full && r.cols5 === 5 && r.colors === 5);
  ok(tag + " grafikte 55 çubuk", r.bars === 55, String(r.bars));
  ok(tag + " seçili hattın sırası tabloda doğru", r.rankCell);
  ok(tag + " hat çıkınca renkler korunuyor", r.colorKept);
  ok(tag + " 6 senaryo grafiği, toplamlar senaryo kartıyla aynı", r.figs === 6 && r.co2 && r.plugs, r.scenarioText);
  ok(tag + " 10 hat ve 10 ilçe çubuğu", r.topBars === 10 && r.ilceBars === 10);
  ok(tag + " grafiğe tıklayınca senaryo değişiyor", r.clickN > 60 && r.clickN < 115 && r.dotAfter, String(r.clickN));
  ok(tag + " gösterge değişince en uzun hat başta", r.kmFirst.replace(",", ".") === r.kmMax.toFixed(1), r.kmFirst);
  ok(tag + " taşma yok", !r.overflow && r.cardOverflow === 0, String(r.cardOverflow));
  for (const [id, name] of [["compare", "karsilastirma"], ["grafikCard", "grafikler"]]) {
    const el = await page.$("#" + id);
    await el.evaluate((e) => e.scrollIntoView());
    await el.screenshot({ path: path.join(out, `${tag}-${name}.png`) });
  }
  await page.close();
}
ok("konsol hatası yok", errors.length === 0, errors.join(" | "));
await browser.close();
