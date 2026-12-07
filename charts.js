/* Yeşil Hat - grafikler: (1) senaryo kartındaki altı sayının hat sayısına göre eğrisi, (2) seçilen göstergede en
   yüksek 10 hat, (3) ilçelere göre önlenecek CO₂. Bütün sayılar sitenin hesabından (window.yesilHat) okunur;
   kart kapalıyken hiçbir şey hesaplanmaz. */
(function () {
  "use strict";
  document.addEventListener("yesilhat:ready", () => {
    const api = window.yesilHat, s = api.state, fmt = api.fmt;
    const $ = (id) => document.getElementById(id);
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const card = $("grafikCard");
    if (!card) return;
    card.hidden = false;

    // ---------- 1. Senaryo eğrileri ----------
    // Her gösterge için dizi: i. eleman, en uygun i+1 hat elektrikli olursa değer. Senaryo kartıyla aynı kural
    // (şarj noktaları ortak son duraklarda paylaşılır).
    const STATS = [
      { key: "co2", label: "CO₂ önlenir", unit: "ton/yıl", show: (v) => fmt(v) },
      { key: "diesel", label: "Dizel yakılmaz", unit: "milyon L/yıl", show: (v) => fmt(v, 1) },
      { key: "veh", label: "Araç elektrikli olur", unit: "araç", show: (v) => fmt(v) },
      { key: "plugs", label: "Şarj noktası", unit: "adet", show: (v) => fmt(v) },
      { key: "invest", label: "Yatırım", unit: "milyar TL", show: (v) => fmt(v, 1) },
      { key: "payback", label: "Geri ödeme", unit: "yıl", show: (v) => (isFinite(v) ? fmt(v, 1) : "geri ödemez") },
    ];
    let series = null;
    function buildSeries() {
      const out = { co2: [], diesel: [], veh: [], plugs: [], invest: [], payback: [] };
      let co2 = 0, diesel = 0, veh = 0, saving = 0;
      const top = [];
      for (const l of s.ranked) {
        top.push(l);
        co2 += l.saved; diesel += l.dieselL; veh += l.vehicles; saving += l.fuelSaving;
        const plugs = api.plugsFor(top).plugs;
        const invest = (plugs * s.p.chargerCost + veh * s.p.vehicleExtra) * 1e6;
        out.co2.push(co2); out.diesel.push(diesel / 1e6); out.veh.push(veh); out.plugs.push(plugs);
        out.invest.push(invest / 1e9); out.payback.push(saving > 0 ? invest / saving : Infinity);
      }
      return out;
    }

    const W = 100, H = 100; // çizim alanı birimleri; çizgi kalınlığı ölçekten etkilenmez
    function renderScenario() {
      series = buildSeries();
      const N = s.ranked.length, n = s.topN;
      const X = (i) => (N > 1 ? (i / (N - 1)) * W : 0);
      $("gSen").innerHTML = STATS.map((st) => {
        const vals = series[st.key], fin = vals.filter(isFinite), max = Math.max(...fin, 0) || 1;
        const Y = (v) => H - (Math.min(v, max) / max) * H;
        let d = "", pen = false;
        vals.forEach((v, i) => { if (!isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(2)} ${Y(v).toFixed(2)} `; pen = true; });
        const cur = vals[n - 1];
        return `<figure class="g-s" data-key="${st.key}">
          <figcaption>${st.label} <small>${st.unit}</small></figcaption>
          <p class="g-read"><b>${st.show(cur)}</b> <span>${fmt(n)} hat</span></p>
          <div class="g-plot" tabindex="0" role="img" aria-label="${st.label} (${st.unit}), hat sayısına göre. ${fmt(n)} hatta ${st.show(cur)}, ${fmt(N)} hatta ${st.show(vals[N - 1])}. Değerler aşağıdaki tabloda.">
            <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" class="g-grid" vector-effect="non-scaling-stroke"/>
              <path d="${d}" class="g-line" vector-effect="non-scaling-stroke"/>
            </svg>
            <i class="g-cross" hidden></i>
            ${isFinite(cur) ? `<i class="g-dot" style="left:${X(n - 1).toFixed(2)}%;top:${Y(cur).toFixed(2)}%"></i>` : ""}
          </div>
          <div class="g-x"><span>1</span><span>en çok ${st.show(max)}</span><span>${fmt(N)} hat</span></div>
        </figure>`;
      }).join("");
      // Tablo: grafikteki değerlerin okunabilir karşılığı
      const picks = [...new Set([5, 10, 20, 50, 100, N, n].filter((v) => v >= 1 && v <= N))].sort((a, b) => a - b);
      $("gSenTable").innerHTML = `<thead><tr><th>Hat</th>${STATS.map((st) => `<th>${st.label}<br><small>${st.unit}</small></th>`).join("")}</tr></thead><tbody>${picks.map((k) =>
        `<tr class="${k === n ? "active" : ""}"><td>${fmt(k)}</td>${STATS.map((st) => `<td>${st.show(series[st.key][k - 1])}</td>`).join("")}</tr>`).join("")}</tbody>`;
    }

    // İmleç: bütün küçük grafiklerde aynı hat sayısını gösterir. Tıklayınca senaryo o sayıya geçer.
    function hover(k) {
      const N = s.ranked.length;
      document.querySelectorAll("#gSen .g-s").forEach((fig) => {
        const st = STATS.find((x) => x.key === fig.dataset.key), read = fig.querySelector(".g-read"), cross = fig.querySelector(".g-cross");
        const at = k || s.topN;
        read.innerHTML = `<b>${st.show(series[st.key][at - 1])}</b> <span>${fmt(at)} hat</span>`;
        cross.hidden = !k;
        if (k) cross.style.left = (N > 1 ? ((k - 1) / (N - 1)) * 100 : 0).toFixed(2) + "%";
      });
    }
    const nAt = (plot, clientX) => {
      const r = plot.getBoundingClientRect(), N = s.ranked.length;
      return Math.max(1, Math.min(N, Math.round(1 + ((clientX - r.left) / Math.max(1, r.width)) * (N - 1))));
    };
    let keyN = 0;
    const sen = $("gSen");
    sen.addEventListener("pointermove", (e) => { const p = e.target.closest(".g-plot"); if (p) hover(nAt(p, e.clientX)); });
    sen.addEventListener("pointerleave", () => hover(0));
    sen.addEventListener("pointerout", (e) => { if (e.target.closest(".g-plot") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".g-plot"))) hover(0); });
    sen.addEventListener("click", (e) => { const p = e.target.closest(".g-plot"); if (p) api.setTopN(nAt(p, e.clientX)); });
    sen.addEventListener("keydown", (e) => {
      const p = e.target.closest(".g-plot");
      if (!p) return;
      const N = s.ranked.length, step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (step) { e.preventDefault(); keyN = Math.max(1, Math.min(N, (keyN || s.topN) + step * (e.shiftKey ? 10 : 1))); hover(keyN); }
      else if ((e.key === "Enter" || e.key === " ") && keyN) { e.preventDefault(); const key = p.closest(".g-s").dataset.key; api.setTopN(keyN); keyN = 0; const again = document.querySelector(`#gSen .g-s[data-key="${key}"] .g-plot`); if (again) again.focus(); }
    });
    sen.addEventListener("focusout", () => { keyN = 0; hover(0); });

    // ---------- 2. En yüksek 10 hat ----------
    const METRICS = [
      { key: "score", label: "Puan (0-100)", get: (l) => l.score, show: (v) => fmt(v) },
      { key: "saved", label: "Önlenecek CO₂ (ton/yıl)", get: (l) => l.saved, show: (v) => fmt(v) },
      { key: "diesel", label: "Yakılan dizel (bin L/yıl)", get: (l) => l.dieselL / 1000, show: (v) => fmt(v) },
      { key: "veh", label: "Tahmini araç", get: (l) => l.vehicles, show: (v) => fmt(v) },
      { key: "km", label: "Hat uzunluğu (km)", get: (l) => l.km, show: (v) => fmt(v, 1) },
      { key: "climb", label: "Km başına tırmanış (m)", get: (l) => l.climbUsed, show: (v) => fmt(v, 1) },
      { key: "invest", label: "Tahmini yatırım (milyon TL)", get: (l) => l.invest / 1e6, show: (v) => fmt(v, 1) },
      { key: "no2", label: "Yakındaki NO₂ ölçümü (µg/m³)", get: (l) => (l.air ? l.air.no2 : NaN), show: (v) => fmt(v, 1) },
    ];
    // Yatay çubuk listesi. rows: [{ id, name, sub, v }]; değer çubuğun ucunda yazılır.
    const bars = (rows, show, attr) => {
      const max = Math.max(...rows.map((r) => r.v), 0) || 1;
      return rows.map((r) => `<li><button type="button" ${attr}="${esc(r.id)}" title="${esc(r.name)}${r.sub ? " · " + esc(r.sub) : ""}: ${esc(show(r.v))}">
        <span class="g-nm"><b>${esc(r.name)}</b>${r.sub ? ` <small>${esc(r.sub)}</small>` : ""}</span>
        <span class="g-track"><i style="width:${((r.v / max) * 100).toFixed(1)}%"></i></span><span class="g-val">${show(r.v)}</span></button></li>`).join("");
    };
    function renderTop() {
      const sel = $("gMetric");
      if (!sel.options.length) sel.innerHTML = METRICS.map((m) => `<option value="${m.key}">${m.label}</option>`).join("");
      [...sel.options].forEach((o) => { if (o.value === "no2") o.hidden = o.disabled = !s.air; });
      const m = METRICS.find((x) => x.key === sel.value) || METRICS[0];
      const rows = s.lines.map((l) => ({ id: l.id, name: l.no, sub: l.name, v: m.get(l) })).filter((r) => isFinite(r.v)).sort((a, b) => b.v - a.v).slice(0, 10);
      $("gTop").innerHTML = bars(rows, m.show, "data-id");
    }
    $("gMetric").addEventListener("change", renderTop);
    $("gTop").addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b) api.select(b.dataset.id); });

    // ---------- 3. İlçeler ----------
    function renderIlce() {
      const by = new Map();
      for (const l of s.lines) for (const d of l.ilce) by.set(d, (by.get(d) || 0) + l.saved);
      const rows = [...by].map(([name, v]) => ({ id: name, name, v })).sort((a, b) => b.v - a.v).slice(0, 10);
      $("gIlce").innerHTML = bars(rows, (v) => fmt(v), "data-ilce");
    }
    $("gIlce").addEventListener("click", (e) => { const b = e.target.closest("button[data-ilce]"); if (b) api.setDistrict(b.dataset.ilce === s.ilce ? "all" : b.dataset.ilce); });

    function render() {
      if (!card.open || !card.getClientRects().length) return; // kapalıyken ya da Basit görünümde gizliyken çizilmez
      renderScenario(); renderTop(); renderIlce();
    }
    let queued = false;
    document.addEventListener("yesilhat:change", () => {
      if (queued || !card.open || !card.getClientRects().length) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; render(); });
    });
    card.addEventListener("toggle", render);
    if (new URLSearchParams(location.search).get("grafik") === "1") card.open = true; // ?grafik=1 kartı açık getirir
    render();
    window.__yesilHatCharts = { render, series: () => series, hover }; // test için
  });
})();
