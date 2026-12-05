/* Yeşil Hat Instagram videoları: sayfanın içinde çalışır. __vidInit(video, ekip) senaryoyu kurar ve süreyi döndürür;
   __vidFrame(t) t saniyesindeki adımları uygular. Sayılar sitenin kendi hesabından okunur, elle yazılmaz. */
(function () {
  "use strict";
  const api = window.yesilHat, S = api.state, map = api.map, fmt = api.fmt;
  const VW = 432, VH = 768, BAND = 140; // üst şerit: Instagram'ın üst düğmelerinin altında kalan yazı alanı
  const $ = (id) => document.getElementById(id), q = (sel) => document.querySelector(sel);
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const lineNo = (no) => S.lines.find((l) => l.no === no);

  // ---- Harita: kamerayı video yönetir, kesirli yakınlık titremesin ----
  map.options.zoomSnap = 0;
  map._fadeAnimated = false;
  map._zoomAnimated = false;
  map.fitBounds = function () { return this; };
  map.latLngToLayerPoint = function (latlng) { return this.project(L.latLng(latlng))._subtract(this.getPixelOrigin()); };
  map._getNewPixelOrigin = function (center, zoom) { return this.project(center, zoom)._subtract(this.getSize()._divideBy(2))._add(this._getMapPanePos()); };
  L.GridLayer.prototype._setZoomTransform = function (level, center, zoom) {
    const scale = this._map.getZoomScale(zoom, level.zoom);
    L.DomUtil.setTransform(level.el, level.origin.multiplyBy(scale).subtract(this._map._getNewPixelOrigin(center, zoom)), scale);
  };
  S.lines.forEach((l) => { l.layer.options.smoothFactor = 0; l.layer.options.noClip = true; });
  Element.prototype.scrollIntoView = function () {}; // kaydırmayı video yönetir

  const root = document.createElement("div");
  root.id = "vid";
  root.innerHTML = `<style>
    html { scroll-behavior: auto !important; }
    body { padding-top: ${BAND}px; }
    #vid, #vid * { box-sizing: border-box; font-family: system-ui, "Segoe UI", Roboto, sans-serif; }
    #vBand { position: fixed; z-index: 99990; left: 0; right: 0; top: 0; height: ${BAND}px; background: #06592b; color: #fff; display: flex; flex-direction: column; justify-content: flex-end; padding: 0 18px 11px; box-shadow: 0 3px 14px rgba(0,0,0,.25); }
    #vBand .brand { position: absolute; left: 18px; top: 38px; font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; opacity: .75; display: flex; align-items: center; gap: 6px; }
    #vBand .brand i { width: 13px; height: 13px; border-radius: 4px; background: #fff; display: block; }
    #vCap { font-size: 21px; line-height: 1.16; font-weight: 800; letter-spacing: -.2px; }
    #vCap small { display: block; font-size: 12.5px; font-weight: 500; opacity: .85; margin-top: 3px; letter-spacing: 0; }
    #vTap { position: fixed; z-index: 99999; width: 38px; height: 38px; margin: -19px 0 0 -19px; border-radius: 50%; background: rgba(224,138,0,.45); border: 2.5px solid #fff; box-shadow: 0 2px 10px rgba(0,0,0,.35); opacity: 0; pointer-events: none; }
    .vFull { position: fixed; inset: 0; z-index: 99995; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 96px 30px 150px; color: #fff; background: linear-gradient(165deg, #0b8a43 0%, #06592b 100%); opacity: 0; pointer-events: none; }
    .vFull .big { font-size: 104px; line-height: 1; font-weight: 800; letter-spacing: -3px; font-variant-numeric: tabular-nums; }
    .vFull .mid { font-size: 30px; line-height: 1.2; font-weight: 800; margin-top: 12px; letter-spacing: -.4px; }
    .vFull .sm { font-size: 15.5px; line-height: 1.4; margin-top: 16px; opacity: .88; font-weight: 500; }
    .vFull .lg { width: 86px; height: 86px; border-radius: 25px; background: #fff; position: relative; margin-bottom: 20px; flex: none; }
    .vFull .lg::after { content: ""; position: absolute; left: 18px; right: 18px; top: 38px; height: 10px; border-radius: 5px; background: #0b8a43; box-shadow: 0 -18px 0 -2px rgba(11,138,67,.55), 0 18px 0 -2px rgba(11,138,67,.55); }
    .vFull h1 { font-size: 58px; margin: 0; letter-spacing: -1.5px; line-height: 1; }
    .vFull h2 { font-size: 21px; margin: 10px 0 0; font-weight: 600; }
    .vFull .pill { margin-top: 30px; font-size: 20px; font-weight: 800; background: #fff; color: #06592b; padding: 11px 20px; border-radius: 999px; }
    .vFull .vote { margin-top: 26px; font-size: 17px; line-height: 1.4; font-weight: 600; }
    .vFull .vote b { display: block; font-size: 22px; font-weight: 800; }
    .vFull .tiny { margin-top: 22px; font-size: 11.5px; opacity: .75; }
    .vTeam { display: grid; gap: 14px; margin-top: 26px; width: 100%; }
    .vTeam div { background: rgba(255,255,255,.13); border-radius: 16px; padding: 13px 16px; text-align: left; display: flex; align-items: center; gap: 14px; }
    .vTeam b { font-size: 21px; display: block; line-height: 1.15; }
    .vTeam span { font-size: 13.5px; opacity: .9; display: block; }
    .vTeam i { width: 62px; height: 62px; border-radius: 50%; background: #fff center/cover no-repeat; color: #06592b; font-style: normal; font-weight: 800; font-size: 26px; display: flex; align-items: center; justify-content: center; flex: none; border: 3px solid rgba(255,255,255,.9); }
    #vShow { position: fixed; z-index: 99985; left: 0; right: 0; top: ${BAND}px; bottom: 0; background: rgba(13,24,18,.78); display: flex; align-items: flex-start; justify-content: center; opacity: 0; pointer-events: none; }
    #vShow img { width: 300px; margin-top: 18px; border-radius: 14px; box-shadow: 0 16px 50px rgba(0,0,0,.55); }
    body.vid-map .top, body.vid-map .panel > *, body.vid-map .legend, body.vid-map .air-toggle, body.vid-map .btn-3d { display: none !important; }
    body.vid-map .layout { padding: 0 !important; gap: 0 !important; }
    body.vid-map .mapwrap { height: ${VH - BAND}px !important; margin: 0 !important; }
    .v3d { top: ${BAND}px !important; }
    .v3d-head .v3d-close { visibility: hidden; }
    .leaflet-control-attribution { font-size: 8px !important; }
  </style>
  <div id="vBand"><div class="brand"><i></i>Yeşil Hat</div><div id="vCap"></div></div>
  <div id="vShow"><img alt=""></div>
  <div id="vTap"></div>`;
  document.body.appendChild(root);

  // ---- Zaman çizelgesi ----
  let acts = [];
  const at = (t, fn) => acts.push({ t0: t, t1: t, fn, done: false });
  const tween = (t0, t1, fn, curve = ease) => acts.push({ t0, t1, fn, curve, done: false, started: false });
  window.__vidFrame = (t) => {
    for (const a of acts) {
      if (a.done || t < a.t0) continue;
      if (a.t1 === a.t0) { a.fn(); a.done = true; continue; }
      const p = Math.min(1, (t - a.t0) / (a.t1 - a.t0));
      a.fn(a.curve(p), !a.started, p);
      a.started = true;
      if (p >= 1) a.done = true;
    }
  };
  window.__vidBusy = () => {
    if (document.querySelector(".v3d") && !window.__v3d && !document.querySelector(".v3d-msg.err")) return true; // 3B kütüphanesi iniyor
    const mapEl = $("map"), r = mapEl.getBoundingClientRect();
    if (r.bottom < 0 || r.top > VH || document.querySelector(".v3d") || bigCards > 0) return false; // harita görünmüyorsa bekleme
    return mapEl.querySelectorAll("img.leaflet-tile:not(.leaflet-tile-loaded)").length > 0;
  };
  let bigCards = 0;

  // ---- Yardımcılar ----
  const capEl = $("vCap");
  function cap(t, text, sub = "") {
    tween(t, t + 0.3, (p, first) => {
      if (first) capEl.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : "");
      capEl.style.opacity = p; capEl.style.transform = `translateY(${(1 - p) * 8}px)`;
    });
  }
  function full(t0, t1, html, fade = 0.35) { // tam ekran kart
    const el = document.createElement("div");
    el.className = "vFull"; el.innerHTML = html;
    root.appendChild(el);
    tween(t0, t0 + fade, (p, first) => { if (first) bigCards++; el.style.opacity = p; }, (x) => x);
    if (t1 != null) tween(t1 - fade, t1, (p, f, raw) => { el.style.opacity = 1 - p; if (raw >= 1) { el.remove(); bigCards--; } }, (x) => x);
    return el;
  }
  const pick = (target) => (typeof target === "function" ? target() : typeof target === "string" ? q(target) : target);
  function tap(t, target, action) { // parmak izi + tıklama
    const dot = $("vTap");
    tween(t - 0.45, t, (p, first) => {
      const el = pick(target); if (!el) return;
      const r = el.getBoundingClientRect();
      dot.style.left = Math.min(VW - 24, r.left + r.width / 2) + "px"; dot.style.top = r.top + r.height / 2 + "px";
      dot.style.opacity = Math.min(1, p * 2); dot.style.transform = `scale(${1.7 - 0.7 * p})`;
    });
    at(t, () => { const el = pick(target); if (action) action(el); else if (el) el.click(); });
    tween(t, t + 0.3, (p) => { dot.style.opacity = 1 - p; dot.style.transform = `scale(${1 + 0.5 * p})`; });
  }
  const topOf = (target, gap = 8) => () => { const el = pick(target); if (!el) { console.error("bulunamadı: " + target); return window.scrollY; } return Math.max(0, el.getBoundingClientRect().top + window.scrollY - BAND - gap); };
  function scroll(t0, t1, toY) { // sayfayı kaydır
    let from = 0, to = 0;
    tween(t0, t1, (p, first) => { if (first) { from = window.scrollY; to = typeof toY === "function" ? toY() : toY; } window.scrollTo(0, from + (to - from) * p); });
  }
  function cam(t0, t1, lat, lon, zoom) {
    let c0, z0;
    tween(t0, t1, (p, first) => {
      if (first) { c0 = map.getCenter(); z0 = map.getZoom(); }
      map.setView([c0.lat + (lat - c0.lat) * p, c0.lng + (lon - c0.lng) * p], z0 + (zoom - z0) * p, { animate: false });
    });
  }
  function camTo(t0, t1, line, pad = 0.25) {
    const b = line.layer.getBounds().pad(pad), c = b.getCenter();
    cam(t0, t1, c.lat, c.lng, map.getBoundsZoom(b));
  }
  function count(t0, t1, el, to, digits = 0) { tween(t0, t1, (p) => { el.textContent = fmt(to * p, digits); }, (x) => 1 - Math.pow(1 - x, 3)); }
  function typeIn(t0, t1, input, text) {
    tween(t0, t1, (p, f, raw) => { const el = pick(input); el.value = text.slice(0, Math.round(raw * text.length)); el.dispatchEvent(new Event("input", { bubbles: true })); }, (x) => x);
  }
  const VOTE = `<div class="vote">Halk oylaması<b>14 Aralık 10:00 – 15 Aralık 12:00</b></div>`;
  function endCard(t0, extra = VOTE) {
    full(t0, null, `<div class="lg"></div><h1>Yeşil Hat</h1><h2>Hangi hat önce elektriklensin?</h2><div class="pill">yesilhatsa.github.io/yesil-hat</div>${extra}<div class="tiny">Veri: İBB Açık Veri · Sonuçlar tahmindir</div>`);
    return t0 + 3.2;
  }
  function mapOnly(on) {
    document.body.classList.toggle("vid-map", on);
    window.scrollTo(0, 0);
    map.invalidateSize({ animate: false });
  }
  const allSaved = () => S.lines.reduce((a, l) => a + l.saved, 0);
  const fleet = () => (S.fleet.minibus || 0) + (S.fleet.dolmus || 0);

  // ---- Videolar ----
  const VIDEOS = {
    // 1) Sorun, rakamlarla
    1() {
      mapOnly(true);
      map.setView([41.04, 28.98], 9.3, { animate: false });
      api.setTopN(1);
      S.lines.forEach((l) => l.layer.setStyle({ color: "#3d5a4b", weight: 2, opacity: 0.8 }));
      cap(0, "");
      const a = full(0, 3.4, `<div class="sm" style="margin:0 0 6px;font-size:19px;font-weight:700;opacity:1">İstanbul'da</div><div class="big" id="vN1">0</div><div class="mid">minibüs ve dolmuş hattı</div>`, 0.01);
      a.style.opacity = 1;
      count(0.2, 1.7, a.querySelector("#vN1"), S.lines.length);
      const b = full(3.1, 6.6, `<div class="big" id="vN2" style="font-size:92px">0</div><div class="mid">ruhsatlı araç</div><div class="sm">Kaynak: İBB Açık Veri, ${S.fleetYear}</div>`);
      count(3.3, 4.9, b.querySelector("#vN2"), fleet());
      cap(6.3, `Hepsi elektrikli olursa yılda yaklaşık ${fmt(allSaved() / 1000, 1)} bin ton CO₂ önlenir`, `Tahmindir · aralık ${fmt(S.lines.reduce((x, l) => x + l.savedLo, 0) / 1000)}-${fmt(S.lines.reduce((x, l) => x + l.savedHi, 0) / 1000)} bin ton`);
      cam(6.3, 13.6, 41.03, 29.02, 9.9);
      cap(9.6, "Ama hepsi aynı anda değişemez.", "Hangi hat önce elektriklensin?");
      tween(10.4, 13.4, (p) => { const n = Math.max(1, Math.round(p * 20)); if (n !== S.topN) api.setTopN(n); }, (x) => x);
      cap(12.2, "Yeşil Hat, 174 hattı sıralıyor.".replace("174", S.lines.length), "Yeşil: ilk 20 hat · turuncu: şarj kurulacak son duraklar");
      return endCard(14.3);
    },

    // 2) Kendi hattını bul, kartını paylaş
    2() {
      const target = lineNo("C50");
      cap(0, "Sen hangi hatta biniyorsun?");
      scroll(0.1, 0.5, 0);
      tap(1.2, "#find", (el) => el.focus());
      typeIn(1.4, 2.5, "#find", "kadıköy");
      cap(2.9, "Hat numarası ya da semt yaz, hattını bul.");
      tap(3.9, () => q(`#findOut li[data-id="${target.id}"]`) || q("#findOut li[data-id]"));
      at(4.0, () => { const b = target.layer.getBounds().pad(0.2), c = b.getCenter(); map.setView(c, map.getBoundsZoom(b), { animate: false }); });
      scroll(4.2, 5.0, topOf("#map", 0));
      cap(4.6, `${target.no} ${target.name}`, "Turuncu çizgi: senin hattın");
      scroll(6.0, 7.0, topOf("#detail"));
      cap(6.4, `${S.lines.length} hat içinde ${target.rank}. sırada`, `Puan ${fmt(target.score)} / 100 · yılda yaklaşık ${fmt(target.saved)} ton CO₂ önlenir (tahmin)`);
      scroll(8.3, 9.4, topOf("#detail .elev", 150));
      cap(8.8, "Yokuşlar da hesapta.", "Her hattın yükseklik profili çıkarıldı");
      scroll(10.6, 11.6, topOf("#detail .bars", 120));
      cap(10.9, "Puan üç şeye bakıyor:", "şarj uyumu · ortak son durak · karbon etkisi");
      const show = $("vShow"), img = show.querySelector("img");
      at(12.4, () => { img.src = window.__yesilHatStory(target).toDataURL("image/png"); });
      tween(12.6, 13.2, (p) => { show.style.opacity = p; img.style.transform = `translateY(${(1 - p) * 60}px)`; });
      cap(12.8, "Hattının kartını hikâyende paylaş.", "Tek dokunuşla 9:16 kart");
      return endCard(15.4);
    },

    // 3) 3B görünüm
    3() {
      api.setTopN(20);
      cap(0, `İstanbul'un ${S.lines.length} hattı, üç boyutlu.`);
      scroll(0.1, 0.8, topOf("#map", 0));
      tap(1.5, "#btn3d");
      let cv = null, x = 0;
      const pe = (type, cx, cy) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 7, clientX: cx, clientY: cy, bubbles: true, isPrimary: true }));
      const range = () => q(".v3d-panel input[type=range]");
      const setN = (n) => { const r = range(); if (!r) return; r.value = n; r.dispatchEvent(new Event("input", { bubbles: true })); };
      cap(2.6, "Yeşil hatlar: önce elektriklenecekler.", "Hareket eden noktalar minibüsleri temsil eder");
      at(3.0, () => { cv = q(".v3d canvas"); if (!cv) return; cv.setPointerCapture = () => {}; x = 216; pe("pointerdown", x, 420); });
      tween(3.0, 7.2, (p, f, raw) => { if (!cv) return; x = 216 - raw * 150; pe("pointermove", x, 420 - raw * 22); }, (v) => v);
      at(7.25, () => { if (cv) pe("pointerup", x - 40, 380); }); // tıklama sayılmasın diye uzakta bırak
      tween(4.2, 7.0, () => { if (cv) cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -4, bubbles: true, cancelable: true })); });
      cap(7.4, "Sütunlar: son duraklardaki şarj noktaları.", "Sütun boyu = gereken şarj noktası sayısı");
      tween(8.2, 12.0, (p) => setN(Math.round(20 + p * 100)), (v) => v);
      cap(10.0, "Hat sayısını artır, ağ yeşile dönsün.");
      at(12.2, () => { if (cv) pe("pointerdown", 150, 400); });
      tween(12.2, 14.4, (p, f, raw) => { if (cv) pe("pointermove", 150 + raw * 110, 400 + raw * 14); }, (v) => v);
      return endCard(14.5);
    },

    // 4) Yıl yıl oynatma, "ya şöyle olursa", son durak tablosu
    4() {
      window.__yilMs = 880;
      api.setTopN(S.lines.length);
      map.setView([41.04, 28.98], 8.55, { animate: false });
      cap(0, "Hepsi bir günde olmaz.", "2035'e kadar yıl yıl bakalım");
      scroll(0.1, 0.9, topOf("#map", -150));
      at(0.05, () => api.setTopN(1));
      tap(1.9, "#yilBtn", () => { api.setTopN(S.lines.length); $("yilBtn").click(); });
      cap(2.3, "Her yıl sıradaki hatlar elektrikli oluyor.", "En yüksek puanlı hatlar önce");
      scroll(2.2, 3.0, topOf("#map", 0));
      cap(7.0, "Önlenen CO₂ her yıl büyüyor.", "Takvim önerisi değil, sıralamanın gösterimi · tahmin");
      // 1.9 + 9 x 0.88 = 9.8 sn'de biter
      at(10.6, () => { window.__yesilHatPlan.stop(); api.setTopN(40); });
      scroll(10.6, 11.4, topOf(".card.scenario"));
      cap(10.8, "Ya motorin 90 değil 130 TL olursa?", "Varsayımları sen değiştirirsin, hesap anında yenilenir");
      tween(11.6, 13.6, (p) => api.setParam("dieselPrice", Math.round(90 + p * 40)));
      at(14.3, () => { $("durakCard").open = true; });
      scroll(14.3, 15.2, topOf("#durakCard"));
      cap(14.6, "Hangi son durağa kaç şarj noktası?", "Güç ve günlük enerjiyle birlikte · Excel'e indirilir");
      scroll(15.6, 17.4, () => topOf("#durakCard")() + 150);
      return endCard(17.6);
    },

    // 5) Oylama çağrısı ve ekip (fotoğrafsız)
    5(team, photos = false) {
      mapOnly(true);
      map.setView([41.035, 29.0], 9.3, { animate: false });
      api.setTopN(20);
      cap(0, "");
      const rows = team.map((m) => `<div>${photos ? `<i${m.photo ? ` style="background-image:url(${m.photo})"` : ""}>${m.photo ? "" : (m.ad ? esc(m.ad.slice(0, 1)) : '<svg viewBox="0 0 24 24" width="34" height="34" fill="#06592b"><circle cx="12" cy="8" r="4.2"/><path d="M3.5 21c.6-4.6 4-7 8.5-7s7.900 2.400 8.500 7z"/></svg>')}</i>` : ""}<p style="margin:0">${m.ad ? `<b>${esc(m.ad)}</b>` : ""}<span${m.ad ? "" : ' style="font-size:17px;font-weight:700;opacity:1"'}>${esc(m.rol)}</span></p></div>`).join("");
      const a = full(0, 4.6, `<div class="mid" style="margin:0">Yeşil Hat ekibi</div><div class="vTeam">${rows}</div>`, 0.01);
      a.style.opacity = 1;
      a.querySelectorAll(".vTeam > div").forEach((el, i) => { el.style.opacity = 0; tween(0.5 + i * 0.55, 1.0 + i * 0.55, (p) => { el.style.opacity = p; el.style.transform = `translateY(${(1 - p) * 16}px)`; }); });
      cap(4.3, `İstanbul'un ${S.lines.length} minibüs ve dolmuş hattını sıraladık.`, "Hangisi önce elektriklensin?");
      cam(4.3, 9.6, 41.03, 29.03, 9.9);
      tween(5.0, 8.6, (p) => { const n = Math.max(20, Math.round(20 + p * 60)); if (n !== S.topN) api.setTopN(n); }, (x) => x);
      cap(7.4, "Haritayı aç, kendi hattına bak.", "yesilhatsa.github.io/yesil-hat");
      full(9.6, null, `<div class="lg"></div><h1>Yeşil Hat</h1><h2>Hangi hat önce elektriklensin?</h2><div class="vote" style="margin-top:34px;font-size:19px">Halk oylaması<b style="font-size:25px">14 Aralık 10:00 –<br>15 Aralık 12:00</b></div><div class="mid" style="margin-top:30px;font-size:27px">Oyunu Yeşil Hat'a ver</div><div class="pill" style="margin-top:22px">yesilhatsa.github.io/yesil-hat</div><div class="tiny">Enerjisa + EduCat İklim Değişikliği Hackathonu</div>`);
      return 14.5;
    },
    "5f"(team) { return VIDEOS[5](team, true); },
  };

  window.__vidInit = (key, team) => { acts = []; return VIDEOS[key](team); };
})();
