/* Yeşil Hat - iki ek: (1) senaryodaki hatların son duraklarında kurulacak şarj noktalarının tablosu ve CSV dosyası,
   (2) senaryonun 2035'e kadar yıl yıl oynatılması. Bütün sayılar sitenin hesabından (window.yesilHat) okunur. */
(function () {
  "use strict";
  const START = 2027, END = 2035; // gösterim yılları; takvim önerisi değildir
  const yearMs = () => Number(window.__yilMs) || 1300; // bir yılın ekranda kalma süresi

  document.addEventListener("yesilhat:ready", () => {
    const api = window.yesilHat, s = api.state, fmt = api.fmt;
    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    // ---------- Son durak tablosu ----------
    // Şarj noktası sayısı senaryo kartındakiyle aynı kuralla bulunur: hattın aynı anda bekleyen araç sayısı son
    // duraklarına eşit bölünür, durakta toplanır, yukarı yuvarlanır. Günlük enerji: her sefer sonunda alınan şarj
    // (son durak şarjı ile bir seferin enerjisinden küçük olanı), şebekeden çekilen miktar olarak.
    function terminalRows() {
      const perStop = (s.p.power * s.p.wait) / 60, by = new Map();
      for (const l of s.ranked.slice(0, s.topN)) {
        const share = 1 / l.terminals.length;
        for (const t of l.terminals) {
          const r = by.get(t) || by.set(t, { t, busy: 0, kwh: 0, lines: [] }).get(t);
          r.busy += l.busy * share;
          r.kwh += (l.vehicles * l.tripsPerDay * Math.min(perStop, l.km * l.kwhKm) * share) / api.chargeEff;
          r.lines.push(l.no + " (" + l.name + ")");
        }
      }
      const rows = [...by.values()].map((r) => {
        const tm = s.terminals[r.t], plugs = Math.max(1, Math.ceil(r.busy - 1e-9));
        return { lat: tm.lat, lon: tm.lon, lines: r.lines, plugs, kw: plugs * s.p.power, kwh: r.kwh };
      });
      return rows.sort((a, b) => b.plugs - a.plugs || b.kwh - a.kwh);
    }

    function renderTerminals() {
      const rows = terminalRows(), sum = (f) => rows.reduce((a, r) => a + f(r), 0);
      $("durakCard").hidden = false;
      $("durakNote").innerHTML = `En uygun <b>${s.topN}</b> hat için <b>${fmt(rows.length)}</b> son durakta toplam <b>${fmt(sum((r) => r.plugs))}</b> şarj noktası, <b>${fmt(sum((r) => r.kw) / 1000, 1)} MW</b> kurulu güç ve günde yaklaşık <b>${fmt(sum((r) => r.kwh) / 1000, 1)} MWh</b> enerji gerekir. Tahmindir: araç sayıları ve bekleme süresi ölçüm değildir. Şebeke bağlantısının yeterli olup olmadığı bu tabloda yoktur; onu dağıtım şirketi bilir.`;
      $("duraklar").innerHTML = `<thead><tr><th>#</th><th>Hatlar</th><th>Şarj noktası</th><th>Güç (kW)</th><th>Günlük (kWh)</th><th>Konum</th></tr></thead><tbody>${rows.map((r, i) =>
        `<tr><td>${i + 1}</td><td>${esc(r.lines.join(", "))}</td><td>${r.plugs}</td><td>${fmt(r.kw)}</td><td>${fmt(r.kwh)}</td><td><a href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lon}#map=17/${r.lat}/${r.lon}" target="_blank" rel="noopener">harita</a></td></tr>`).join("")}</tbody>`;
    }

    function downloadCsv() {
      const cell = (v) => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[";\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
      const num = (v, d = 0) => v.toFixed(d).replace(".", ","); // Türkçe Excel: ondalık virgül, ayırıcı noktalı virgül
      const out = [["Sira", "Hatlar", "Sarj noktasi", "Kurulu guc (kW)", "Gunluk enerji (kWh)", "Enlem", "Boylam"].join(";")];
      terminalRows().forEach((r, i) => out.push([i + 1, cell(r.lines.join(", ")), r.plugs, num(r.kw), num(r.kwh), num(r.lat, 5), num(r.lon, 5)].join(";")));
      const blob = new Blob(["﻿" + out.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = `yesil-hat-son-duraklar-${s.topN}-hat.csv`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    $("durakCsv").onclick = downloadCsv;
    let queued = false;
    document.addEventListener("yesilhat:change", () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; renderTerminals(); });
    });
    renderTerminals();

    // ---------- Yıl yıl oynatma ----------
    const btn = $("yilBtn"), btnMap = $("yilBtnMap"), box = $("yilBox"); // btnMap: Basit görünümde haritanın üstündeki düğme
    const label = (long, short) => { btn.textContent = long; if (btnMap) btnMap.textContent = short || long; };
    let raf = 0, target = 0;
    const years = END - START + 1;
    // y. yılın sonunda elektrikli olan hat sayısı (hatlar yıllara eşit dağıtılır)
    const countAt = (y) => Math.max(1, Math.round((target * y) / years));
    const savedOf = (n) => s.ranked.slice(0, n).reduce((a, l) => a + l.saved, 0);

    function show(year, n, cumulative, done) {
      box.innerHTML = `<button type="button" class="yil-x" aria-label="Kapat">×</button><b class="yil-y">${year}</b>
        <span><b>${fmt(n)}</b> hat elektrikli</span>
        <span>yılda <b>${fmt(savedOf(n))}</b> ton CO₂ önleniyor</span>
        <span>${START}'den beri toplam <b>${fmt(cumulative)}</b> ton</span>
        ${done ? `<small>Bu bir takvim önerisi değil: sıralamadaki ${fmt(target)} hat ${years} yıla eşit dağıtıldı. Tahmindir.</small>` : ""}`;
      box.querySelector(".yil-x").onclick = stop;
    }
    function stop() {
      cancelAnimationFrame(raf); raf = 0;
      box.hidden = true;
      label(`▶ ${END}'e kadar yıl yıl oynat`, `▶ ${END}'e kadar oynat`);
      if (target) api.setTopN(target);
    }
    function play() {
      if (raf) { stop(); return; }
      target = s.topN;
      box.hidden = false;
      label("■ Durdur");
      const cumAt = (y) => { let c = 0; for (let k = 1; k <= y; k++) c += savedOf(countAt(k)); return c; }; // y. yılın sonuna kadar
      const finish = () => { api.setTopN(target); show(END, target, cumAt(years), true); raf = 0; label("▶ Yeniden oynat"); };
      if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) { finish(); return; }
      const t0 = performance.now();
      let last = -1;
      const tick = (now) => {
        const t = (now - t0) / yearMs(); // geçen yıl sayısı (kesirli)
        if (t >= years) { finish(); return; }
        const y = Math.floor(t), f = t - y;
        const from = y ? countAt(y) : 0, to = countAt(y + 1);
        const n = Math.max(1, Math.round(from + (to - from) * Math.min(1, f * 1.25))); // yılın son beşte biri durur
        if (n !== last) { last = n; api.setTopN(n); }
        show(START + y, n, cumAt(y) + savedOf(n) * f, false);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }
    btn.hidden = false;
    btn.onclick = play;
    if (btnMap) { btnMap.hidden = false; btnMap.onclick = play; }
    window.__yesilHatPlan = { play, stop, terminalRows, playing: () => raf !== 0 }; // test ve video için
  });
})();
