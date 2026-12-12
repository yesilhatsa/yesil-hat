/* Yeşil Hat - ilk ziyaret tanıtımı ve halk için büyük özet cümlesi.
   Tanıtım: ilk ziyarette bir kez açılır, kapatılınca localStorage'da hatırlanır; "Proje nedir?" bağlantısıyla yeniden açılır.
   Paylaşılan bağlantılar (?hat, ?kiyas, ?sunum, ?n, ?ilce, ?grafik, ?tur, ?hava) doğrudan veriye açılır, tanıtım çıkmaz.
   Özet cümlesindeki sayılar sitenin hesabından (window.yesilHat) okunur ve senaryo değişince yenilenir. */
(function () {
  "use strict";
  const KEY = "yesilHat.intro";
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const qs = new URLSearchParams(location.search);
  const deep = ["hat", "kiyas", "sunum", "n", "ilce", "grafik", "tur", "hava"].some((k) => qs.has(k));
  const ls = (v) => { try { if (v === undefined) return localStorage.getItem(KEY); localStorage.setItem(KEY, v); } catch (e) { /* depolama yok */ } return null; };

  const box = $("intro");
  let back = null;
  function open() {
    if (!box) return;
    back = document.activeElement;
    box.hidden = false;
    document.documentElement.classList.add("intro-acik");
    $("introGo").focus({ preventScroll: true });
  }
  function close(then) {
    if (!box || box.hidden) return;
    box.hidden = true;
    document.documentElement.classList.remove("intro-acik");
    ls("1");
    try { localStorage.setItem("yesilHat.welcome", "1"); } catch (e) { /* depolama yok */ }
    const w = $("welcome"); if (w) w.hidden = true; // eski karşılama kutusu aynı şeyi söylüyor
    if (location.hash === "#proje") history.replaceState(null, "", location.pathname + location.search);
    document.dispatchEvent(new CustomEvent("yesilhat:intro"));
    if (then) then(); else if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
  }
  if (box) {
    $("introX").onclick = () => close();
    // Önce elektrikli olacak hatlar: sıralama listesi (Basit görünümde ilk 10 hat).
    $("introGo").onclick = () => close(() => {
      const list = $("list"), card = list && list.closest(".card");
      if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      if (window.yesilHat && window.yesilHat.map) window.yesilHat.map.invalidateSize();
    });
    $("introFind").onclick = () => close(() => { const f = $("find"); f.scrollIntoView({ block: "center" }); f.focus({ preventScroll: true }); });
    box.addEventListener("click", (e) => { if (e.target === box) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.hidden) close(); });
    document.querySelectorAll("[data-proje]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); open(); }));
    if (location.hash === "#proje" && !qs.has("sunum")) open();
    else if (!deep && ls() !== "1") open();
  }

  // ---------- Veri gelince: tanıtımdaki sıralama cümlesi ve büyük özet ----------
  function ready() {
    const api = window.yesilHat, s = api.state, fmt = api.fmt;
    const nm = (l) => `<b>${esc(l.no)}</b> · ${esc(l.name)}`;
    function paint() {
      const top3 = s.ranked.slice(0, 3);
      const sira = $("introSira");
      if (sira && top3.length) {
        sira.hidden = false;
        sira.innerHTML = `Sıralamayı site kendisi yapıyor. Şu an en başta: ${top3.map(nm).join(", ")}.`;
      }
      const n = s.topN, top = s.ranked.slice(0, n);
      const co2 = top.reduce((a, l) => a + l.saved, 0), cars = co2 / api.carTon, first = s.ranked[0];
      $("hoBuyuk").innerHTML = `Önce en uygun <b>${fmt(n)} hat</b> elektrikli olursa, o hatlarda egzoz dumanı kalmaz ve yolculuk daha sessiz olur.`;
      $("hoAlt").innerHTML = `İlk sırada ${nm(first)}. Hatlar; son durakta şarj olabilmesine, son durağı paylaşan hat sayısına ve önlenecek karbona göre sıralandı. Bu ${fmt(n)} hat yılda tahmini <b>${fmt(co2)} ton</b> karbondioksit önler; bu, yaklaşık ${fmt(cars)} otomobilin bir yıllık egzozu kadar.`;
      $("halkOzet").hidden = false;
    }
    paint();
    document.addEventListener("yesilhat:change", paint);
  }
  if (window.yesilHat) ready(); else document.addEventListener("yesilhat:ready", ready, { once: true });
})();
