/* Yeşil Hat - açılış gösterisi: siteye ilk girişte haritada hatlar öncelik sırasıyla yeşile döner, sayaç akar (yaklaşık
   8 saniye), sonra senaryo eski hat sayısına döner. Bir kez oynar; dokununca ya da bir tuşa basınca geçilir.
   ?show=1 her zaman oynatır, ?show=0 kapatır. "Hareketi azalt" ayarı açıkken ve otomatik tarayıcılarda oynamaz. */
(function () {
  "use strict";
  const KEY = "yesilHat.show";
  document.addEventListener("yesilhat:ready", () => {
    const api = window.yesilHat, s = api.state, fmt = api.fmt, box = document.getElementById("showBox");
    if (!box) return;
    const qs = new URLSearchParams(location.search);
    let raf = 0, target = 0, hideTimer = 0;

    const text = (html) => { box.innerHTML = `<button type="button" class="show-x" aria-label="Gösteriyi geç">×</button>${html}`; box.querySelector(".show-x").onclick = () => finish(true); };
    const onAny = (e) => { if (e.type === "keydown" && ["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) return; finish(true); };
    function listen(on) {
      for (const t of ["pointerdown", "keydown", "wheel", "touchstart"]) document[on ? "addEventListener" : "removeEventListener"](t, onAny, { capture: true, passive: true });
    }
    // quick: kullanıcı geçti; kutu hemen kapanır. Değilse son cümle birkaç saniye kalır.
    function finish(quick) {
      if (!raf && box.hidden) return;
      cancelAnimationFrame(raf); raf = 0;
      listen(false);
      clearTimeout(hideTimer);
      if (target && s.topN !== target) api.setTopN(target);
      try { localStorage.setItem(KEY, "1"); } catch (e) { /* depolama yok */ }
      if (quick) { box.hidden = true; return; }
      text(`Yeşil Hat hepsini sıraladı.<br><b>Senin hattın kaçıncı sırada?</b><small>Hattını arama kutusuna yaz.</small>`);
      const find = document.querySelector(".find");
      if (find) { find.classList.remove("pulse"); void find.offsetWidth; find.classList.add("pulse"); }
      hideTimer = setTimeout(() => { box.hidden = true; }, 4500);
    }

    function play() {
      if (raf) return;
      clearTimeout(hideTimer);
      target = s.topN;
      const N = s.ranked.length, cum = [];
      let c = 0;
      for (const l of s.ranked) { c += l.saved; cum.push(c); }
      const cars = Math.round(cum[N - 1] / api.carTon);
      // Süreler (ms): giriş, büyüme, bekleme, geri dönüş
      const A = 1500, B = 3800, C = 1700, D = 1300;
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      box.hidden = false;
      listen(true);
      api.setTopN(1);
      const t0 = performance.now();
      let lastN = 1, lastSet = 0, phase = "";
      const setN = (n, now) => { if (n !== lastN && now - lastSet > 60) { lastN = n; lastSet = now; api.setTopN(n); } };
      const tick = (now) => {
        const t = now - t0;
        if (t < A) {
          if (phase !== "a") { phase = "a"; text(`İstanbul'da İBB Açık Veri'ye göre <b>${fmt(s.ranked.filter((l) => l.type === "minibus").length)}</b> minibüs ve <b>${fmt(s.ranked.filter((l) => l.type === "dolmus").length)}</b> taksi dolmuş hattı var.<small>Hepsi elektrikli olsa ne olurdu?</small>`); }
        } else if (t < A + B) {
          phase = "b";
          const n = Math.max(1, Math.round(1 + ease((t - A) / B) * (N - 1)));
          setN(n, now);
          text(`<span class="big">${fmt(lastN)} hat</span>elektrikli olursa yılda <b>${fmt(cum[lastN - 1])} ton</b> CO₂ önlenir.`);
        } else if (t < A + B + C) {
          if (phase !== "c") { phase = "c"; if (lastN !== N) { lastN = N; api.setTopN(N); } text(`<span class="big">${fmt(N)} hat</span>yılda <b>${fmt(cum[N - 1])} ton</b> CO₂ önlenir: yaklaşık <b>${fmt(cars)}</b> otomobilin bir yılda çıkardığı kadar.<small>Tahmindir.</small>`); }
        } else if (t < A + B + C + D) {
          if (phase !== "d") { phase = "d"; text(`Ama hepsi aynı anda olmaz.<br><b>Önce hangi hat?</b>`); }
          const n = Math.max(target, Math.round(N - ease((t - A - B - C) / D) * (N - target)));
          setN(n, now);
        } else { finish(false); return; }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    window.__yesilHatShow = { play, finish, playing: () => raf !== 0 }; // test ve video için
    let seen = false;
    try { seen = localStorage.getItem(KEY) === "1"; } catch (e) { /* depolama yok */ }
    const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const blocked = qs.get("show") === "0" || qs.get("anim") === "0" || qs.has("hat") || qs.has("kiyas") || qs.has("n") || qs.get("tur") === "1" || qs.get("grafik") === "1" || qs.get("sunum") === "1" || calm || navigator.webdriver;
    // Tanıtım (intro.js) açıksa gösteri o kapanınca başlar.
    const intro = document.getElementById("intro");
    if (qs.get("show") === "1" || (!seen && !blocked)) { if (intro && !intro.hidden) document.addEventListener("yesilhat:intro", play, { once: true }); else play(); }
  });
})();
