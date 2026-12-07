/* Yeşil Hat - haritada hareket eden araç noktaları: senaryodaki hatların üzerinde gidip gelen küçük beyaz noktalar.
   Süs amaçlıdır, gerçek araç konumu değildir. ?anim=0 ile ya da "hareketi azalt" ayarı açıkken çalışmaz. */
(function () {
  "use strict";
  const reduced = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function longestPath(l) {
    const v = (l.variants || []).find((x) => x.main) || (l.variants || [])[0];
    let best = null, bl = -1;
    for (const p of v ? v.paths : []) if (p.length > bl) { bl = p.length; best = p; }
    return best;
  }

  let on = false, canvas, ctx, map, st, raf = 0, sig = "", dots = [], visible = true, zooming = false, last = 0, dpr = 1;
  const disabled = () => {
    try { if (localStorage.getItem("yesilHat.noMapAnim") === "1") return true; } catch (e) { /* depolama yok */ }
    return /[?&]anim=0(&|$)/.test(location.search) || reduced();
  };
  function init(yh) {
    if (disabled() || on) return;
    on = true; map = yh.map; st = yh.state;
    canvas = document.createElement("canvas"); canvas.className = "map-anim"; canvas.setAttribute("aria-hidden", "true");
    map.getContainer().appendChild(canvas);
    ctx = canvas.getContext("2d");
    size();
    map.on("resize", size);
    map.on("zoomstart", () => { zooming = true; canvas.classList.add("zooming"); });
    map.on("zoomend", () => { zooming = false; canvas.classList.remove("zooming"); });
    document.addEventListener("visibilitychange", () => (document.hidden ? pause() : resume()));
    if ("IntersectionObserver" in window) new IntersectionObserver((es) => { visible = es[0].isIntersecting; visible ? resume() : pause(); }).observe(map.getContainer());
    window.__yesilHatAnim = { dots: () => dots.map((d) => ({ ...d.pos, lineId: d.id })), running: () => raf !== 0 }; // test için
    resume();
  }
  function size() {
    const s = map.getSize(); dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = s.x * dpr; canvas.height = s.y * dpr; canvas.style.width = s.x + "px"; canvas.style.height = s.y + "px";
  }
  function rebuild() {
    dots = [];
    let budget = 90;
    for (const l of st.ranked.slice(0, st.topN)) {
      const p = longestPath(l); if (!p || p.length < 2) continue;
      const c = Math.cos(p[0][0] * Math.PI / 180), cum = [0];
      for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot((p[i][1] - p[i - 1][1]) * c, p[i][0] - p[i - 1][0]));
      const len = cum[cum.length - 1]; if (!(len > 0)) continue;
      const k = Math.max(1, Math.min(3, Math.round(len * 111 / 12)));
      for (let i = 0; i < k && budget > 0; i++, budget--) dots.push({ id: l.id, p, cum, len, u: (i / k + Math.random() * 0.2) * len, dir: i % 2 ? -1 : 1, pos: null });
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; // ~30 fps yeter
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const s = st.topN + "|" + st.ranked.slice(0, st.topN).map((l) => l.id).join(",");
    if (s !== sig) { sig = s; rebuild(); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (zooming) return;
    const speed = 0.0045 * dt; // derece/sn (~0,5 km/sn görsel hız)
    ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#0b8a43"; ctx.lineWidth = 2;
    ctx.beginPath();
    for (const d of dots) {
      d.u += speed * d.dir;
      if (d.u > d.len) { d.u = d.len; d.dir = -1; } else if (d.u < 0) { d.u = 0; d.dir = 1; }
      let a = 0, b = d.cum.length - 1;
      while (b - a > 1) { const m = (a + b) >> 1; if (d.cum[m] <= d.u) a = m; else b = m; }
      const f = (d.u - d.cum[a]) / ((d.cum[b] - d.cum[a]) || 1);
      const pa = map.latLngToContainerPoint(d.p[a]), pb = map.latLngToContainerPoint(d.p[b]);
      const x = pa.x + (pb.x - pa.x) * f, y = pa.y + (pb.y - pa.y) * f;
      d.pos = { x, y, a, b, f };
      ctx.moveTo(x + 3.2, y); ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    }
    ctx.fill(); ctx.stroke();
  }
  function pause() { if (raf) cancelAnimationFrame(raf); raf = 0; if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height); }
  function resume() { if (on && !raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  const ready = () => { if (window.yesilHat) init(window.yesilHat); };
  if (window.yesilHat) ready(); else document.addEventListener("yesilhat:ready", ready, { once: true });
})();
