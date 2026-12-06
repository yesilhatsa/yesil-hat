/* tanıtım turu: karartılmış sayfa, hedefin çevresinde bir aydınlık pencere ve küçük bir açıklama kartı */
(function () {
  "use strict";
  const PHONE = "(max-width: 860px)";
  const isPhone = () => window.matchMedia(PHONE).matches;
  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* depolama yok */ } return null; };
  const $ = (s) => document.querySelector(s);
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const assumptions = () => [...document.querySelectorAll("details.assumptions")].find((d) => /Varsayımlar/.test(d.querySelector("summary")?.textContent || ""));

  // need: o adımda uygulamanın olması gereken durum (topN, seçili hat)
  const STEPS = [
    { title: "Yeşil Hat nedir?", text: "Bu site, İstanbul'daki minibüs ve dolmuş hatlarını elektrikli araca geçmeye en uygun olandan başlayarak sıralıyor. Kısa bir turla nasıl kullanılacağını gösterelim." },
    { target: () => [$(".find")], title: "Kendi hattını bul", text: "Hangi hatta biniyorsan numarasını, semtini ya da ilçesini buraya yaz. Hattın kaçıncı sırada, hemen görürsün." },
    { target: () => [$(".mapwrap")], title: "Harita", text: "Yeşil çizgiler senaryoya giren, yani elektrikli olacak hatlar. Turuncu noktalar şarj istasyonu kurulacak son duraklar." },
    { target: () => [$(".scenario")], need: { topN: 40 }, title: "Kaç hat elektrikli olsun?", text: "Kaydırıcıyla kaç hattın elektrikli olacağını seçersin. Şimdi 40 yaptık: harita ve aşağıdaki kutular, önlenecek karbondioksit (CO₂), şarj noktası ve maliyetle birlikte değişti." },
    { target: () => [$("#detail h2"), $("#detail .sub"), $("#detail .bars")], need: { first: true }, title: "Hat kartı", text: "Birinci sıradaki hattı açtık. Kartta hattın sırası ve 100 üzerinden puanı var. Üç çubuk puanın nereden geldiğini gösterir: şarj uyumu, ortak son durak ve karbon etkisi." },
    { target: () => [$("#detail .actions")], need: { first: true }, title: "Kartın düğmeleri", text: "Bir hattı başka hatlarla (en çok beş hat) karşılaştırabilir, hat kartını resim olarak indirip paylaşabilir ya da bağlantısını kopyalayıp gönderebilirsin." },
    { target: () => [assumptions()], title: "Varsayımlar ve puanlama", text: "Buradaki her varsayımı kendin değiştirebilirsin; sıralama hemen yenilenir. Sayılar bir öğrenci projesinin tahminleridir." },
  ];

  let api = null, idx = -1, saved = null, trigger = null, ui = null, raf = 0, wantStart = false;

  function build() {
    const block = document.createElement("div"); block.className = "tour-block";
    const spot = document.createElement("div"); spot.className = "tour-spot"; spot.setAttribute("aria-hidden", "true");
    const card = document.createElement("div");
    card.className = "tour-card"; card.tabIndex = -1;
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", "Tanıtım turu");
    card.innerHTML = `<p class="tour-count" aria-live="polite"></p><h2 class="tour-title"></h2><p class="tour-text"></p>
      <div class="tour-nav"><button type="button" class="tour-skip"></button><span></span><button type="button" class="tour-back">Geri</button><button type="button" class="tour-next">İleri</button></div>`;
    card.querySelector(".tour-skip").onclick = () => end();
    card.querySelector(".tour-back").onclick = () => go(-1);
    card.querySelector(".tour-next").onclick = () => go(1);
    card.addEventListener("keydown", onKey);
    document.body.append(block, spot, card);
    return { block, spot, card };
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); end(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
    else if (e.key === "Tab") { // odak kartın içinde kalsın
      const f = [...ui.card.querySelectorAll("button")].filter(visible);
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  }

  function apply(need) {
    const s = api.state;
    const topN = need && need.topN ? need.topN : saved.topN;
    if (s.topN !== topN) api.setTopN(topN);
    const sel = need && need.first ? s.ranked[0] && s.ranked[0].id : saved.selected;
    if (s.selected !== sel) api.select(sel || null, !!(need && need.first), false);
  }

  function targets(step) {
    if (!step.target) return [];
    const els = step.target();
    return els.every(visible) ? els : null;
  }

  function go(dir) {
    let i = idx + dir;
    while (i >= 0 && i < STEPS.length) {
      apply(STEPS[i].need);
      if (targets(STEPS[i])) { show(i); return; }
      i += dir; // hedef yok ya da gizli: adımı atla
    }
    if (dir > 0) end(); else apply(STEPS[idx].need);
  }

  function show(i) {
    idx = i;
    const step = STEPS[i], c = ui.card;
    c.querySelector(".tour-count").textContent = `${i + 1} / ${STEPS.length}`;
    c.querySelector(".tour-title").textContent = step.title;
    c.querySelector(".tour-text").textContent = step.text;
    const last = i === STEPS.length - 1, first = i === 0;
    c.querySelector(".tour-next").textContent = last ? "Bitir" : "İleri";
    c.querySelector(".tour-skip").textContent = "Turu atla";
    c.querySelector(".tour-skip").hidden = last;
    c.querySelector(".tour-back").disabled = first;
    bring(targets(step));
    place();
    if (document.activeElement !== c && !c.contains(document.activeElement)) c.focus();
  }

  function union(els) {
    const rs = els.map((e) => e.getBoundingClientRect());
    const r = { left: Math.min(...rs.map((x) => x.left)), top: Math.min(...rs.map((x) => x.top)), right: Math.max(...rs.map((x) => x.right)), bottom: Math.max(...rs.map((x) => x.bottom)) };
    r.width = r.right - r.left; r.height = r.bottom - r.top;
    return r;
  }

  // Hedefi görünür alana getir (telefonda alttaki kartın üstüne).
  function bring(els) {
    if (!els || !els.length) return;
    if (isPhone()) {
      const r = union(els);
      window.scrollTo({ top: Math.max(0, r.top + window.scrollY - 12), behavior: "auto" });
    } else {
      els[0].scrollIntoView({ block: "start", behavior: "auto" });
    }
  }

  const PAD = 6;
  function place() {
    if (!ui || idx < 0) return;
    const els = targets(STEPS[idx]);
    const { spot, card } = ui;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    if (!els || !els.length) {
      spot.classList.add("none");
      Object.assign(spot.style, { left: vw / 2 + "px", top: vh / 2 + "px", width: "0px", height: "0px" });
    } else {
      spot.classList.remove("none");
      const r = union(els);
      const left = Math.max(0, r.left - PAD), top = Math.max(0, r.top - PAD);
      const right = Math.min(vw, r.right + PAD), bottom = Math.max(top, Math.min(vh, r.bottom + PAD));
      Object.assign(spot.style, { left: left + "px", top: top + "px", width: Math.max(0, right - left) + "px", height: bottom - top + "px" });
    }
    if (isPhone()) { card.style.left = card.style.top = ""; card.classList.remove("center"); return; }
    if (!els || !els.length) { card.classList.add("center"); card.style.left = card.style.top = ""; return; }
    card.classList.remove("center");
    const r = union(els), cw = card.offsetWidth, ch = card.offsetHeight, g = 14;
    let x, y;
    if (r.right + g + cw <= vw - 8) { x = r.right + g; y = r.top; }
    else if (r.left - g - cw >= 8) { x = r.left - g - cw; y = r.top; }
    else if (r.bottom + g + ch <= vh - 8) { x = r.left; y = r.bottom + g; }
    else if (r.top - g - ch >= 8) { x = r.left; y = r.top - g - ch; }
    else { x = vw - cw - 16; y = vh - ch - 16; }
    x = Math.max(8, Math.min(x, vw - cw - 8)); y = Math.max(8, Math.min(y, vh - ch - 8));
    card.style.left = x + "px"; card.style.top = y + "px";
  }
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
  const onResize = () => { if (idx >= 0) { bring(targets(STEPS[idx])); schedule(); } };

  function start(from) {
    if (!api) { wantStart = true; trigger = from || null; return; }
    if (idx >= 0) return;
    trigger = from || document.activeElement;
    const m = api.map;
    saved = { topN: api.state.topN, selected: api.state.selected, view: m ? { c: m.getCenter(), z: m.getZoom() } : null, x: window.scrollX, y: window.scrollY };
    ui = ui || build();
    document.documentElement.classList.add("tour-on");
    ui.block.hidden = ui.spot.hidden = ui.card.hidden = false;
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", schedule, true);
    idx = -1;
    go(1);
  }

  function end() {
    if (idx < 0) return;
    idx = -1;
    window.removeEventListener("resize", onResize);
    window.removeEventListener("scroll", schedule, true);
    apply(null);
    if (saved.view && api.map) api.map.setView(saved.view.c, saved.view.z, { animate: false });
    ui.block.hidden = ui.spot.hidden = ui.card.hidden = true;
    document.documentElement.classList.remove("tour-on");
    ls("yesilHat.welcome", "1");
    const w = $("#welcome"); if (w) w.hidden = true;
    window.scrollTo(saved.x, saved.y);
    let t = trigger;
    if (t && (!document.contains(t) || !visible(t))) t = $("#tourBtn");
    if (t && visible(t)) t.focus({ preventScroll: true });
  }

  function init() {
    api = window.yesilHat;
    if (!api) return;
    const btn = $("#tourBtn"), wt = $("#welcomeTour");
    if (btn) { btn.hidden = ls("yesilHat.noTourButton") === "1"; btn.onclick = () => start(btn); }
    if (wt) { wt.hidden = false; wt.onclick = () => start(wt); }
    document.documentElement.classList.toggle("tour-calm", calm());
    if (wantStart || new URLSearchParams(location.search).get("tur") === "1") start(trigger);
  }

  window.yesilHatTour = { start: () => start(), end, get step() { return idx; } };
  if (window.yesilHat) init(); else document.addEventListener("yesilhat:ready", init, { once: true });
})();
