/* Yeşil Hat - sunum modu (?sunum=1): harita tam ekran, solda büyük yazılı sahne kartı. Sahneler tuşla ilerler:
   sağ ok / boşluk / PageDown ileri, sol ok / PageUp geri, 1-9 ve 0 sahneye git, F tam ekran, Esc çıkış.
   Akış: Sorun (halk; devlet ve belediye) -> Çözüm -> Kullanıcı. Sayılar sitenin hesabından (window.yesilHat) okunur.
   Dışarıdan alınan iki sayı: elektrikli otobüsün 10 km/sa'te yaklaşık 8 dB daha sessiz olması (NZ Transport Agency
   Waka Kotahi, Research Report 703, 2022) ve Türkiye'nin ham petrolde %83 dışa bağımlılığı (Ember, 12 Haziran 2026). */
(function () {
  "use strict";
  if (new URLSearchParams(location.search).get("sunum") !== "1") return;

  function start() {
    const api = window.yesilHat, s = api.state, fmt = api.fmt, map = api.map, L = window.L;
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const N = s.ranked.length, BASE = 20; // BASE: sunumda anlatılan senaryo (ilk 20 hat)
    const el = document.createElement("section");
    el.className = "sunum";
    el.setAttribute("aria-label", "Sunum");
    el.innerHTML = `<div class="s-in" aria-live="polite"></div>
      <nav class="s-nav"><button type="button" class="s-prev" aria-label="Önceki sahne">‹</button><span class="s-dots"></span><button type="button" class="s-next" aria-label="Sonraki sahne">›</button>
      <span class="s-hint">→ ileri · ← geri · F tam ekran · Esc çıkış</span></nav>`;
    document.body.appendChild(el);
    const box = el.querySelector(".s-in");
    map.invalidateSize();

    // Kapak sahnesinin arka planı: elektrikli minibüs döngüsü (ekibin kendi animasyonu, 4 sn, sessiz).
    // Dosya açılamazsa kaldırılır ve kapakta harita görünür.
    const vid = document.createElement("video");
    vid.className = "s-video";
    vid.muted = true; vid.loop = true; vid.playsInline = true; vid.preload = "auto";
    vid.setAttribute("aria-hidden", "true");
    vid.addEventListener("error", () => vid.remove());
    vid.src = "media/yesilhat-dongu.mp4";
    document.body.appendChild(vid);
    const film = (on) => {
      vid.classList.toggle("on", on);
      if (on && !calm) { const p = vid.play(); if (p && p.catch) p.catch(() => {}); } else vid.pause();
    };

    // Senaryo sayıları: senaryo kartıyla aynı kural (şarj noktaları ortak son duraklarda paylaşılır).
    function scen(n) {
      const top = s.ranked.slice(0, n), sum = (f) => top.reduce((a, l) => a + f(l), 0);
      const co2 = sum((l) => l.saved), veh = sum((l) => l.vehicles), saving = sum((l) => l.fuelSaving), plugs = api.plugsFor(top).plugs;
      const invest = (plugs * s.p.chargerCost + veh * s.p.vehicleExtra) * 1e6;
      return { co2, veh, plugs, invest, diesel: sum((l) => l.dieselL), payback: saving > 0 ? invest / saving : Infinity, cars: co2 / api.carTon };
    }

    // Harita: kartın kapladığı yer boş bırakılarak çerçevelenir.
    const wide = () => window.matchMedia("(min-width: 900px)").matches;
    const pad = () => {
      const r = el.getBoundingClientRect();
      return wide() ? { paddingTopLeft: [r.width + 30, 30], paddingBottomRight: [30, 30] } : { paddingTopLeft: [16, 16], paddingBottomRight: [16, r.height + 16] };
    };
    // Genel görünüm: şehrin çekirdeği (Esenyurt - Tuzla). Silivri ve Çatalca'daki birkaç hat çerçevenin dışında kalır.
    const allBounds = L.latLngBounds([40.83, 28.62], [41.17, 29.40]);
    const overview = () => map.fitBounds(allBounds, { ...pad(), animate: !calm });

    // Hat sayısını yumuşak değiştirir; her adımda step(n) çağrılır.
    let raf = 0;
    function tween(from, to, ms, step, done) {
      cancelAnimationFrame(raf); raf = 0;
      if (calm || ms <= 0) { api.setTopN(to); step(to); if (done) done(); fit(); return; }
      const t0 = performance.now(), ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      let last = -1, lastSet = 0;
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / ms), n = Math.round(from + (to - from) * ease(p));
        if (n !== last && (now - lastSet > 60 || p === 1)) { const first = last < 0; last = n; lastSet = now; api.setTopN(n); step(n); if (first) fit(); } // sayılar yazılınca yeniden ölç
        if (p < 1) raf = requestAnimationFrame(tick); else { raf = 0; if (done) done(); fit(); }
      };
      raf = requestAnimationFrame(tick);
    }
    const put = (key, text) => { const e = box.querySelector(`[data-k="${key}"]`); if (e) e.textContent = text; };
    const stat = (key, value, label) => `<li><b data-k="${key}">${value}</b><span>${label}</span></li>`;
    const years = (y) => (isFinite(y) ? fmt(y, 1) + " yıl" : "geri ödemez");
    const billion = (v) => (v >= 1e9 ? fmt(v / 1e9, 1) + " milyar TL" : fmt(v / 1e6) + " milyon TL");

    const fleet = (s.fleet.minibus || 0) + (s.fleet.dolmus || 0);
    const all = scen(N);
    let timer = 0;

    const SCENES = [
      { name: "Kapak",
        enter() { api.select(null, false, false); api.setTopN(1); overview(); film(true); },
        leave() { film(false); },
        html: () => `<div class="s-logo" aria-hidden="true"></div><h2 class="s-title s-cover">Yeşil Hat</h2>
          <p class="s-lead">Hangi hat önce elektriklensin?</p>
          <p class="s-text">İstanbul'un minibüs ve dolmuş hatları için elektrikliye geçiş sıralaması.</p>` },
      { sec: "Sorun", name: "Halk",
        enter() { api.select(null, false, false); api.setTopN(1); overview(); api.setAir(true); },
        leave() { api.setAir(false); },
        html: () => {
          const near = s.lines.filter((l) => l.air), over = near.filter((l) => l.air.no2 > 40);
          return `<h2 class="s-title">Halk için: egzoz ve gürültü, kapının önünde.</h2>
          <p class="s-lead">${fmt(N)} hat ve ${fmt(fleet)} araç her gün mahallenin içinden geçiyor.</p>
          <ul class="s-stats s-col s-mid">
            ${near.length ? stat("no2", fmt(over.length) + " hat", `yıllık NO₂ ortalaması AB sınırının (40 µg/m³) üstünde olan bir bölgeden geçiyor (ölçüm istasyonuna yakın ${fmt(near.length)} hat içinde)`) : ""}
            ${stat("db", "≈ 8 dB", "elektrikli otobüs dur-kalkta dizelden bu kadar sessiz (Yeni Zelanda ulaştırma kurumu ölçümü, 2022)")}
          </ul>
          <p class="s-note">NO₂'nin başlıca kaynağı trafik egzozudur; ölçüm bölgenin genel havasıdır (İBB istasyonları, haritadaki mor noktalar). Gürültü farkı 10 km/sa'te ölçüldü; 30 km/sa'te fark kalmıyor.</p>`;
        } },
      { sec: "Sorun", name: "Devlet ve belediye",
        enter() { api.select(null, false, false); api.setTopN(1); overview(); },
        html: () => `<h2 class="s-title">Devlet ve belediye için: ithal yakıt, karbon yükü.</h2>
          <ul class="s-stats">
            ${stat("d1", "≈ " + fmt(all.diesel / 1e6) + " milyon L", "dizel yakılıyor, her yıl (tahmin)")}
            ${stat("d2", "≈ " + fmt((all.diesel * s.p.dieselPrice) / 1e9, 1) + " milyar TL", `motorin gideri, her yıl (${fmt(s.p.dieselPrice)} TL/L ile)`)}
            ${stat("d3", "%83", "Türkiye'nin ham petrolde dışa bağımlılığı (Ember, Haziran 2026)")}
            ${stat("d4", "≈ " + fmt((all.diesel * api.dieselKg) / 1e6) + " bin ton", "CO₂ egzozdan, her yıl (tahmin)")}
          </ul>
          <p class="s-text">Ve belediyenin elinde "hangi hattan başlamalı?" sorusunu yanıtlayan açık bir araç yok.</p>` },
      { sec: "Çözüm", name: "Hepsi elektrikli olsa",
        enter() {
          api.select(null, false, false); overview();
          const step = (n) => { const v = scen(n); put("n", fmt(n) + " hat elektrikli"); put("co2", fmt(v.co2)); };
          tween(1, N, 4200, step, () => { put("cars", `Yaklaşık ${fmt(all.cars)} otomobilin bir yılda çıkardığı kadar. Yılda ${fmt(all.diesel / 1e6)} milyon litre dizel yakılmaz.`); });
        },
        html: () => `<h2 class="s-title">Hepsi elektrikli olsa?</h2>
          <p class="s-lead" data-k="n">1 hat elektrikli</p>
          <div class="s-big"><b data-k="co2">0</b><span>ton CO₂ önlenir, her yıl</span></div>
          <p class="s-text" data-k="cars">&nbsp;</p>
          <p class="s-note">Tahmindir. Elektriği üreten santrallerin karbonu hesaba katılmıştır.</p>` },
      { sec: "Çözüm", name: "Önce hangisi?",
        enter() {
          api.select(null, false, false); overview();
          const step = (n) => { const v = scen(n); put("n", fmt(n)); put("co2", fmt(v.co2) + " ton"); put("dz", fmt(v.diesel / 1e6, 1) + " milyon L"); put("veh", fmt(v.veh)); put("plugs", fmt(v.plugs)); put("invest", billion(v.invest)); put("payback", years(v.payback)); };
          tween(s.topN > BASE ? s.topN : N, BASE, 1800, step);
        },
        html: () => `<h2 class="s-title">Hepsi aynı anda olmaz. Önce hangisi?</h2>
          <p class="s-lead">En uygun <b data-k="n">${fmt(N)}</b> hat elektrikli olursa:</p>
          <ul class="s-stats">
            ${stat("co2", "", "CO₂ önlenir, her yıl")}
            ${stat("dz", "", "dizel yakılmaz, her yıl")}
            ${stat("veh", "", "araç elektrikli olur")}
            ${stat("plugs", "", "şarj noktası gerekir")}
            ${stat("invest", "", "yatırım")}
            ${stat("payback", "", "yakıt tasarrufuyla geri ödeme")}
          </ul>
          <p class="s-note">Hepsi tahmindir; varsayımların her biri sitede değiştirilebilir.</p>` },
      { sec: "Çözüm", name: "Nasıl sıraladık?",
        enter() { api.select(null, false, false); api.setTopN(BASE); overview(); },
        html: () => {
          const w = [s.p.wCharge, s.p.wShare, s.p.wCarbon], sum = w[0] + w[1] + w[2] || 1, pct = (v) => "%" + fmt((v / sum) * 100);
          return `<h2 class="s-title">Her hatta üç soru sorduk.</h2>
          <ol class="s-q">
            <li><b>Şarj uyumu <i>${pct(w[0])}</i></b><span>Araç son durakta beklerken aldığı şarj, bir sonraki sefere yetiyor mu?</span></li>
            <li><b>Ortak son durak <i>${pct(w[1])}</i></b><span>Aynı son durağı kaç hat kullanıyor? Bir şarj noktası hepsine hizmet eder.</span></li>
            <li><b>Karbon etkisi <i>${pct(w[2])}</i></b><span>Hat elektrikli olursa yılda ne kadar CO₂ önlenir?</span></li>
          </ol>
          <p class="s-note">Hat başına araç sayısı yayımlanmıyor; durak sayısından tahmin edildi.</p>`;
        } },
      { sec: "Çözüm", name: "Birinci hat",
        enter() {
          api.setTopN(BASE);
          const l = s.ranked[0];
          api.select(l.id, false, false);
          map.fitBounds(l.layer.getBounds(), { ...pad(), maxZoom: 14, animate: !calm });
        },
        leave() { api.select(null, false, false); },
        html: () => {
          const l = s.ranked[0], bar = (name, v) => `<div class="s-bar"><span>${name}</span><i style="--v:${v}%"></i><b>${fmt(v)}</b></div>`;
          return `<h2 class="s-title">${esc(l.no)} · ${esc(l.name)}</h2>
          <div class="s-big s-row"><b>${fmt(l.score)}</b><span>puan (100 üzerinden)<br>${fmt(N)} hat içinde 1. sırada</span></div>
          <div class="s-bars">${bar("Şarj uyumu", l.sCharge)}${bar("Ortak son durak", l.sShare)}${bar("Karbon etkisi", l.sCarbon)}</div>
          <ul class="s-stats">
            ${stat("l1", fmt(l.saved) + " ton", "CO₂ önlenir, her yıl")}
            ${stat("l2", fmt(l.vehicles), "araç (tahmin)")}
            ${stat("l3", fmt(l.plugs), "şarj noktası")}
            ${stat("l4", years(l.payback), "geri ödeme")}
          </ul>`;
        } },
      { sec: "Çözüm", name: "Yıl yıl",
        enter() {
          api.select(null, false, false); api.setTopN(BASE); overview();
          timer = setTimeout(() => { if (window.__yesilHatPlan && !window.__yesilHatPlan.playing()) window.__yesilHatPlan.play(); }, 700);
        },
        leave() { clearTimeout(timer); if (window.__yesilHatPlan) window.__yesilHatPlan.stop(); },
        html: () => `<h2 class="s-title">2027'den 2035'e, yıl yıl.</h2>
          <p class="s-lead">İlk ${fmt(BASE)} hat dokuz yıla dağıtılırsa harita böyle yeşile döner.</p>
          <p class="s-note">Bu bir takvim önerisi değil, gösterimdir. Tahmindir.</p>` },
      { sec: "Kullanıcı", name: "Kim kullanır?",
        enter() { api.select(null, false, false); overview(); },
        html: () => {
          api.setTopN(BASE); // son durak tablosu o anki senaryodan okunur
          const rows = window.__yesilHatPlan ? window.__yesilHatPlan.terminalRows() : [], v = scen(BASE);
          const mw = rows.reduce((a, r) => a + r.kw, 0) / 1000;
          return `<h2 class="s-title">Kim kullanır?</h2>
          <ol class="s-q">
            <li><b>Halk</b><span>Hattını yazar, sırasını görür, WhatsApp'ta paylaşır. Telefonda, tek ekranda.</span></li>
            <li><b>Belediye</b><span>Hangi hat önce, kaç araç, ne kadar yatırım? İlk ${fmt(BASE)} hat: ${fmt(v.veh)} araç, ${billion(v.invest)}.</span></li>
            <li><b>Elektrik dağıtım şirketi</b><span>Hangi son durakta kaç kW gerekir? ${fmt(rows.length)} son durak, ${fmt(v.plugs)} şarj noktası, ${fmt(mw, 1)} MW. Tablo Excel'e iner.</span></li>
          </ol>
          <p class="s-note">Üçü de aynı açık veriye ve aynı hesaba bakar. Sayılar tahmindir.</p>`;
        } },
      { name: "Senin hattın",
        enter() { api.select(null, false, false); api.setTopN(BASE); overview(); },
        html: () => `<h2 class="s-title">Senin hattın kaçıncı sırada?</h2>
          <div class="s-qr"><img src="qr.svg" alt="Yeşil Hat sitesinin QR kodu"></div>
          <p class="s-lead">Kamerayı koda tut, hattını yaz.</p>
          <p class="s-url">yesilhatsa.github.io/yesil-hat</p>` },
    ];

    el.querySelector(".s-dots").innerHTML = SCENES.map((sc, i) => `<button type="button" data-i="${i}" aria-label="${i + 1}. sahne: ${esc(sc.name)}"></button>`).join("");
    let idx = -1;
    function go(i) {
      i = Math.max(0, Math.min(SCENES.length - 1, i));
      if (i === idx) return;
      cancelAnimationFrame(raf); raf = 0;
      if (idx >= 0 && SCENES[idx].leave) SCENES[idx].leave();
      idx = i;
      const sc = SCENES[i];
      box.innerHTML = `<p class="s-kicker">${i + 1} / ${SCENES.length} · ${sc.sec ? esc(sc.sec) + " · " : ""}${esc(sc.name)}</p>${sc.html()}`;
      el.dataset.scene = i + 1;
      el.querySelectorAll(".s-dots button").forEach((b, k) => b.classList.toggle("on", k === i));
      el.querySelector(".s-prev").disabled = i === 0;
      el.querySelector(".s-next").disabled = i === SCENES.length - 1;
      fit();
      box.querySelectorAll("img").forEach((im) => { if (!im.complete) im.addEventListener("load", fit, { once: true }); }); // resim yüklenince yeniden ölç
      sc.enter();
    }
    // Yazı karta sığmıyorsa (alışılmadık ekran oranı) içerik küçültülür.
    function fit() {
      box.style.zoom = "";
      const kids = box.children;
      if (!kids.length) return;
      const need = kids[kids.length - 1].getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top, have = box.clientHeight;
      if (need > have + 1) box.style.zoom = Math.max(0.55, have / need).toFixed(3);
    }
    el.querySelector(".s-prev").onclick = () => go(idx - 1);
    el.querySelector(".s-next").onclick = () => go(idx + 1);
    el.querySelector(".s-dots").onclick = (e) => { const b = e.target.closest("button[data-i]"); if (b) go(Number(b.dataset.i)); };
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const k = e.key;
      if (k === "ArrowRight" || k === "PageDown" || k === " " || k === "Enter") { e.preventDefault(); go(idx + 1); }
      else if (k === "ArrowLeft" || k === "PageUp" || k === "Backspace") { e.preventDefault(); go(idx - 1); }
      else if (k === "Home") go(0);
      else if (k === "End") go(SCENES.length - 1);
      else if (/^[0-9]$/.test(k)) go(k === "0" ? 9 : Number(k) - 1);
      else if (k === "f" || k === "F") { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); }
      else if (k === "Escape" && !document.fullscreenElement) location.href = location.pathname + "?mod=ayrinti";
    });
    window.addEventListener("resize", () => { map.invalidateSize(); fit(); });
    window.__yesilHatSunum = { go, index: () => idx, count: SCENES.length, scen, busy: () => raf !== 0, video: vid }; // test için
    go(0);
  }

  if (window.yesilHat) start(); else document.addEventListener("yesilhat:ready", start, { once: true });
})();
