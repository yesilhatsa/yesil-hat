/* 3B görünüm ve harita animasyonları (Yeşil Hat).
   three.js yalnızca "3B görünüm" düğmesine ilk basışta CDN'den yüklenir. */
(function () {
  "use strict";
  const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm";
  const reduced = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fmt = (n) => Math.round(n).toLocaleString("tr-TR");
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const trTitle = (s) => String(s).toLocaleLowerCase("tr-TR").replace(/(^|[\s\-.(\/])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("tr-TR"));

  // Senaryo: en uygun topN hat. Şarj noktası sayısı app.js plugsFor ile aynı yoldan, son durak başına.
  function scenario(st) { return st.ranked.slice(0, st.topN); }
  function plugsPerTerminal(lines) {
    const need = new Map();
    for (const l of lines) for (const t of l.terminals) need.set(t, (need.get(t) || 0) + l.busy / l.terminals.length);
    const out = new Map();
    for (const [t, v] of need) out.set(t, Math.max(1, Math.ceil(v - 1e-9)));
    return out;
  }
  function signature(st) {
    return st.topN + "|" + st.selected + "|" + st.ranked.slice(0, st.topN).map((l) => l.id).join(",");
  }
  function mainPaths(l) {
    const v = (l.variants || []).find((x) => x.main) || (l.variants || [])[0];
    return v ? v.paths : [];
  }
  function longestPath(l) {
    let best = null, bl = -1;
    for (const p of mainPaths(l)) if (p.length > bl) { bl = p.length; best = p; }
    return best;
  }

  // =====================================================================
  // Bölüm 1: 3B görünüm
  // =====================================================================
  let THREE = null, view = null;

  function openView() {
    const yh = window.yesilHat;
    if (!yh || view) return;
    const root = document.createElement("div");
    root.className = "v3d";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Yeşil Hat 3B görünüm");
    const n = yh.state.lines.length;
    root.innerHTML = `
      <div class="v3d-msg" data-msg>3B görünüm yükleniyor…</div>
      <div class="v3d-head">
        <div class="v3d-title">Yeşil Hat · 3B görünüm<small>İstanbul minibüs ve dolmuş ağı</small></div>
        <button type="button" class="v3d-close">Kapat ✕</button>
      </div>
      <div class="v3d-panel">
        <div class="v3d-count"><b data-count></b><span data-plugs></span></div>
        <input type="range" min="1" max="${n}" step="1" aria-label="Senaryodaki hat sayısı">
        <div class="v3d-legend">
          <span><i class="l-on"></i>Senaryodaki hatlar (elektrikli)</span>
          <span><i class="l-off"></i>Diğer hatlar</span>
          <span><i class="l-sel"></i>Seçili hat</span>
          <span><i class="l-col"></i>Son durak · sütun boyu = şarj noktası</span>
        </div>
        <div class="v3d-hint">Sürükle: döndür · Tekerlek ya da iki parmak: yakınlaştır · Dokun: ayrıntı</div>
      </div>`;
    document.body.appendChild(root);
    const prevFocus = document.activeElement;
    const closeBtn = root.querySelector(".v3d-close");
    const slider = root.querySelector("input[type=range]");
    const msg = root.querySelector("[data-msg]");
    view = { root, closed: false, prevFocus, cleanup: [] };
    const v = view;

    const onKey = (e) => { if (e.key === "Escape") closeView(); };
    document.addEventListener("keydown", onKey);
    v.cleanup.push(() => document.removeEventListener("keydown", onKey));
    closeBtn.onclick = closeView;
    closeBtn.focus();

    const updCount = () => {
      const st = yh.state, sc = scenario(st);
      root.querySelector("[data-count]").textContent = `En uygun ${st.topN} hat`;
      let plugs = 0; for (const x of plugsPerTerminal(sc).values()) plugs += x;
      root.querySelector("[data-plugs]").textContent = `${fmt(plugs)} şarj noktası`;
      slider.value = st.topN;
    };
    updCount();
    v.updCount = updCount;
    slider.addEventListener("input", () => {
      const val = +slider.value;
      if (typeof yh.setTopN === "function") yh.setTopN(val);
      else { yh.state.topN = val; }
      updCount();
    });

    const fail = (text) => { if (v.closed) return; msg.textContent = text; msg.hidden = false; };
    if (!hasWebGL()) { fail("Bu cihaz ya da tarayıcı 3B çizimi (WebGL) desteklemiyor. Harita görünümü olduğu gibi çalışmaya devam ediyor."); return; }
    (THREE ? Promise.resolve(THREE) : import(THREE_URL).then((m) => (THREE = m)))
      .then(() => { if (!v.closed) { try { build(v, yh); msg.hidden = true; } catch (e) { console.warn(e); fail("3B görünüm başlatılamadı. Harita görünümü olduğu gibi çalışmaya devam ediyor."); } } })
      .catch(() => fail("3B görünüm için gereken dosya indirilemedi (internet bağlantısını kontrol edin). Harita görünümü olduğu gibi çalışmaya devam ediyor."));
  }

  function hasWebGL() {
    try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); } catch (e) { return false; }
  }

  function closeView() {
    const v = view;
    if (!v) return;
    v.closed = true;
    view = null;
    for (const f of v.cleanup.splice(0)) { try { f(); } catch (e) { console.warn(e); } }
    v.root.remove();
    const b = document.getElementById("btn3d");
    if (b) b.focus(); else if (v.prevFocus && v.prevFocus.focus) v.prevFocus.focus();
    mapAnim.resume();
  }

  function build(v, yh) {
    const T = THREE, st = yh.state, root = v.root;
    const noMotion = reduced();

    // --- Projeksiyon: eşdikdörtgen, enlem kosinüs düzeltmeli
    let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
    for (const l of st.lines) for (const p of mainPaths(l)) for (const [la, lo] of p) {
      if (la < minLat) minLat = la; if (la > maxLat) maxLat = la; if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
    }
    const lat0 = (minLat + maxLat) / 2, lon0 = (minLon + maxLon) / 2, cosL = Math.cos(lat0 * Math.PI / 180);
    const span = Math.max((maxLon - minLon) * cosL, maxLat - minLat);
    const K = 100 / span; // ağ yaklaşık 100 birim genişlikte
    const X = (lo) => (lo - lon0) * cosL * K, Z = (la) => -(la - lat0) * K;
    const unitKm = 111.32 / K; // 1 birim kaç km

    // --- Sahne
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(0x0d1512, 1);
    root.insertBefore(renderer.domElement, root.firstChild);
    const scene = new T.Scene();
    scene.fog = new T.Fog(0x0d1512, 120, 260);
    const camera = new T.PerspectiveCamera(42, 1, 0.5, 600);
    scene.add(new T.HemisphereLight(0xcfe8da, 0x0d1512, 0.9));
    const sun = new T.DirectionalLight(0xffffff, 1.4); sun.position.set(-40, 80, 30); scene.add(sun);

    const disposables = [];
    const keep = (o) => { disposables.push(o); return o; };

    // Zemin ve ince ızgara
    const ground = new T.Mesh(keep(new T.PlaneGeometry(600, 600)), keep(new T.MeshBasicMaterial({ color: 0x101b16 })));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; scene.add(ground);
    const grid = new T.GridHelper(220, 22, 0x1b2a23, 0x16231d); grid.position.y = -0.02; scene.add(grid);
    keep(grid.geometry); keep(grid.material);

    // Değişen katmanlar (senaryoya bağlı)
    const dyn = new T.Group(); scene.add(dyn);
    const matDim = keep(new T.LineBasicMaterial({ color: 0x3f5a4b, transparent: true, opacity: 0.75 }));
    const matOn = keep(new T.LineBasicMaterial({ color: 0x3ddc84 }));
    const matSel = keep(new T.LineBasicMaterial({ color: 0xff9f2e }));
    const matCurtain = keep(new T.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
    const H_ON = 1.4, H_SEL = 2.2;

    // Sütunlar
    const MAXCOL = Math.max(1, st.terminals.length);
    const colGeo = keep(new T.CylinderGeometry(0.42, 0.42, 1, 14, 1)); colGeo.translate(0, 0.5, 0);
    const colMat = keep(new T.MeshStandardMaterial({ color: 0xe08a00, emissive: 0x8a4a00, emissiveIntensity: 0.55, roughness: 0.45, metalness: 0.1 }));
    const cols = new T.InstancedMesh(colGeo, colMat, MAXCOL);
    cols.instanceMatrix.setUsage(T.DynamicDrawUsage);
    cols.count = 0; scene.add(cols);
    const capGeo = keep(new T.RingGeometry(0.55, 1.0, 24)); capGeo.rotateX(-Math.PI / 2);
    const capMat = keep(new T.MeshBasicMaterial({ color: 0xe08a00, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false }));
    const caps = new T.InstancedMesh(capGeo, capMat, MAXCOL); caps.count = 0; caps.position.y = 0.03; scene.add(caps);
    const colState = new Map(); // terminal -> {cur, target, plugs}
    let colOrder = [];
    const PLUG_H = 0.55;

    // Hareket eden araç noktaları
    const dotTex = keep(makeDotTexture(T));
    const MAXDOT = 360;
    const dotPos = new Float32Array(MAXDOT * 3);
    const dotGeo = keep(new T.BufferGeometry()); dotGeo.setAttribute("position", new T.BufferAttribute(dotPos, 3).setUsage(T.DynamicDrawUsage));
    const dotMat = keep(new T.PointsMaterial({ color: 0xd9ffe9, size: 1.5, map: dotTex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true }));
    const dots = new T.Points(dotGeo, dotMat); dots.frustumCulled = false; scene.add(dots);
    let dotTracks = []; // {pts:Float32Array xyz, cum:[], len, u, speed}

    let segLine = { on: [], sel: [], off: [] }; // segment -> line id
    let lineObjs = {};

    function track(l, y) {
      const p = longestPath(l); if (!p || p.length < 2) return null;
      const pts = new Float32Array(p.length * 3), cum = [0];
      for (let i = 0; i < p.length; i++) { pts[i * 3] = X(p[i][1]); pts[i * 3 + 1] = y; pts[i * 3 + 2] = Z(p[i][0]); }
      for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 2] - pts[i * 3 - 1]));
      return { pts, cum, len: cum[cum.length - 1] };
    }

    function rebuild(first) {
      for (const c of dyn.children.slice()) { dyn.remove(c); c.geometry.dispose(); }
      const sc = scenario(st), on = new Set(sc.map((l) => l.id));
      const groups = { off: [], on: [], sel: [] }, ids = { off: [], on: [], sel: [] };
      const curtain = [], ccol = [];
      for (const l of st.lines) {
        const g = st.selected === l.id ? "sel" : on.has(l.id) ? "on" : "off";
        const y = g === "sel" ? H_SEL : g === "on" ? H_ON : 0.02;
        for (const p of mainPaths(l)) for (let i = 1; i < p.length; i++) {
          const ax = X(p[i - 1][1]), az = Z(p[i - 1][0]), bx = X(p[i][1]), bz = Z(p[i][0]);
          groups[g].push(ax, y, az, bx, y, bz); ids[g].push(l.id);
          if (g !== "off") { // yere inen ışık perdesi
            const c = g === "sel" ? [0.45, 0.25, 0.03] : [0.05, 0.32, 0.15];
            curtain.push(ax, y, az, bx, y, bz, bx, 0, bz, ax, y, az, bx, 0, bz, ax, 0, az);
            ccol.push(...c, ...c, 0, 0, 0, ...c, 0, 0, 0, 0, 0, 0);
          }
        }
      }
      const mats = { off: matDim, on: matOn, sel: matSel };
      lineObjs = {};
      for (const g of ["off", "on", "sel"]) {
        if (!groups[g].length) continue;
        const geo = new T.BufferGeometry(); geo.setAttribute("position", new T.Float32BufferAttribute(groups[g], 3));
        const obj = new T.LineSegments(geo, mats[g]); obj.userData.group = g; obj.renderOrder = g === "off" ? 0 : 2;
        dyn.add(obj); lineObjs[g] = obj;
      }
      segLine = ids;
      if (curtain.length) {
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.Float32BufferAttribute(curtain, 3));
        geo.setAttribute("color", new T.Float32BufferAttribute(ccol, 3));
        const m = new T.Mesh(geo, matCurtain); m.renderOrder = 1; dyn.add(m);
      }
      // Sütun hedefleri: kalanlar mevcut boyundan, yeniler sıfırdan büyür
      const plugs = plugsPerTerminal(sc);
      for (const [t, s] of colState) { if (!plugs.has(t)) s.target = 0; }
      for (const [t, k] of plugs) {
        const s = colState.get(t);
        if (s) { s.target = k * PLUG_H; s.plugs = k; } else colState.set(t, { cur: 0, target: k * PLUG_H, plugs: k });
      }
      if (first) for (const s of colState.values()) s.cur = 0;
      // Araç noktaları
      dotTracks = [];
      if (!noMotion) {
        let budget = MAXDOT;
        for (const l of sc) {
          const tr = track(l, (st.selected === l.id ? H_SEL : H_ON) + 0.05); if (!tr || tr.len <= 0) continue;
          const km = tr.len * unitKm, k = Math.max(1, Math.min(5, Math.round(km / 7)));
          for (let i = 0; i < k && budget > 0; i++, budget--) dotTracks.push({ tr, u: (i / k + Math.random() * 0.15) * tr.len, dir: i % 2 ? -1 : 1 });
        }
      }
      dotGeo.setDrawRange(0, dotTracks.length);
      v.updCount();
      v.colAnim = true;
    }

    function updateCols(dt) {
      let i = 0, moving = false; colOrder = [];
      const m = new T.Matrix4(), q = new T.Quaternion(), s3 = new T.Vector3(), p3 = new T.Vector3();
      const ease = noMotion ? 1 : 1 - Math.pow(0.02, dt); // ~1 sn'de yerine oturur
      for (const [t, s] of colState) {
        s.cur += (s.target - s.cur) * ease;
        if (Math.abs(s.target - s.cur) < 0.01) s.cur = s.target; else moving = true;
        if (s.cur <= 0.001 && s.target === 0) { colState.delete(t); continue; }
        const tm = st.terminals[t];
        p3.set(X(tm.lon), 0, Z(tm.lat)); s3.set(1, Math.max(0.001, s.cur), 1);
        m.compose(p3, q, s3); cols.setMatrixAt(i, m);
        s3.set(1, 1, 1); m.compose(p3, q, s3); caps.setMatrixAt(i, m);
        colOrder.push(t); i++;
      }
      cols.count = caps.count = i;
      cols.instanceMatrix.needsUpdate = caps.instanceMatrix.needsUpdate = true;
      cols.computeBoundingSphere && (cols.boundingSphere = null);
      return moving;
    }

    function updateDots(dt) {
      const sp = 3.2 * dt; // birim/sn
      for (let i = 0; i < dotTracks.length; i++) {
        const d = dotTracks[i], tr = d.tr;
        d.u += sp * d.dir;
        if (d.u > tr.len) { d.u = tr.len; d.dir = -1; } else if (d.u < 0) { d.u = 0; d.dir = 1; }
        let a = 0, b = tr.cum.length - 1;
        while (b - a > 1) { const mid = (a + b) >> 1; if (tr.cum[mid] <= d.u) a = mid; else b = mid; }
        const f = (d.u - tr.cum[a]) / ((tr.cum[b] - tr.cum[a]) || 1), P = tr.pts;
        dotPos[i * 3] = P[a * 3] + (P[b * 3] - P[a * 3]) * f;
        dotPos[i * 3 + 1] = P[a * 3 + 1];
        dotPos[i * 3 + 2] = P[a * 3 + 2] + (P[b * 3 + 2] - P[a * 3 + 2]) * f;
      }
      dotGeo.attributes.position.needsUpdate = true;
    }

    // --- Kamera: kendi yörünge denetimi (sürükle, tekerlek, iki parmak)
    const target = new T.Vector3(0, 0, 4);
    const orb = { theta: -0.3, phi: 0.78, r: 92 };
    const narrow = () => root.clientWidth < 600;
    if (narrow()) { orb.theta = 1.25; orb.phi = 0.85; orb.r = 118; }
    let lastUser = -1e9, pointers = new Map(), pinch0 = 0, r0 = 0, downAt = null;
    const el = renderer.domElement;
    const placeCam = () => {
      orb.phi = Math.max(0.25, Math.min(1.35, orb.phi)); orb.r = Math.max(30, Math.min(260, orb.r));
      camera.position.set(target.x + orb.r * Math.sin(orb.phi) * Math.sin(orb.theta), target.y + orb.r * Math.cos(orb.phi), target.z + orb.r * Math.sin(orb.phi) * Math.cos(orb.theta));
      camera.lookAt(target);
    };
    const onDown = (e) => {
      el.setPointerCapture && el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); r0 = orb.r; downAt = null; }
      lastUser = performance.now();
    };
    const onMove = (e) => {
      const p = pointers.get(e.pointerId); if (!p) return;
      if (pointers.size === 1) {
        orb.theta -= (e.clientX - p.x) * 0.006; orb.phi -= (e.clientY - p.y) * 0.005;
      }
      p.x = e.clientX; p.y = e.clientY;
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch0 > 0 && d > 0) orb.r = r0 * pinch0 / d; }
      lastUser = performance.now(); v.dirty = true;
    };
    const onUp = (e) => {
      pointers.delete(e.pointerId);
      if (downAt && pointers.size === 0 && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 8) pick(e.clientX, e.clientY);
      if (pointers.size === 0) downAt = null;
    };
    const onWheel = (e) => { e.preventDefault(); orb.r *= Math.exp(e.deltaY * 0.0012); lastUser = performance.now(); v.dirty = true; };
    el.addEventListener("pointerdown", onDown); el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp); el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    // --- Dokununca etiket
    const label = document.createElement("div"); label.className = "v3d-label"; label.hidden = true; root.appendChild(label);
    const ray = new T.Raycaster(), ndc = new T.Vector2();
    let labelAt = null;
    function pick(cx, cy) {
      const r = el.getBoundingClientRect();
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      ray.params.Line.threshold = Math.max(0.4, orb.r / 90);
      const hc = ray.intersectObject(cols, false)[0];
      const targets = ["sel", "on", "off"].map((g) => lineObjs[g]).filter(Boolean);
      const hl = ray.intersectObjects(targets, false).sort((a, b) => (a.object.userData.group === "off") - (b.object.userData.group === "off") || a.distance - b.distance)[0];
      if (hc && (!hl || hc.distance <= hl.distance + 2)) {
        const t = colOrder[hc.instanceId], s = colState.get(t);
        label.innerHTML = `Son durak · <b>${s ? s.plugs : 0}</b> şarj noktası`;
        const tm = st.terminals[t]; labelAt = new T.Vector3(X(tm.lon), s ? s.target : 0, Z(tm.lat));
      } else if (hl) {
        const id = segLine[hl.object.userData.group][Math.floor(hl.index / 2)];
        const l = st.lines.find((x) => x.id === id);
        label.innerHTML = `<b>${esc(l.no)}</b> ${esc(trTitle(l.name))}`;
        labelAt = hl.point.clone();
      } else { labelAt = null; }
      label.hidden = !labelAt;
      v.dirty = true;
    }

    // --- Boyut
    const resize = () => {
      const w = root.clientWidth, h = root.clientHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); v.dirty = true;
    };
    resize();
    window.addEventListener("resize", resize);

    // --- Döngü
    let raf = 0, last = performance.now(), sig = signature(st), frame = 0;
    rebuild(true);
    placeCam();
    const v3 = new T.Vector3();
    function loop(now) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (++frame % 10 === 0) { const s = signature(st); if (s !== sig) { sig = s; rebuild(false); label.hidden = true; labelAt = null; } }
      if (!noMotion && now - lastUser > 4000) orb.theta += dt * 0.06;
      placeCam();
      updateCols(dt);
      if (dotTracks.length) updateDots(dt);
      renderer.render(scene, camera);
      if (labelAt) { v3.copy(labelAt).project(camera); label.style.left = ((v3.x + 1) / 2) * root.clientWidth + "px"; label.style.top = ((1 - v3.y) / 2) * root.clientHeight + "px"; }
      v.frames = (v.frames || 0) + 1;
    }
    const start = () => { if (!raf && !v.closed) { last = performance.now(); raf = requestAnimationFrame(loop); } };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    start();
    v.isRunning = () => raf !== 0;

    window.__v3d = { renderer, info: () => ({ geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, calls: renderer.info.render.calls }), cols: () => [...colState.entries()].map(([t, s]) => ({ t, plugs: s.plugs, cur: s.cur, target: s.target })), running: () => raf !== 0, dots: () => dotTracks.length,
      screenOfColumn: (i) => { const t = colOrder[i], s = colState.get(t), tm = st.terminals[t]; const q = new T.Vector3(X(tm.lon), s.cur * 0.5, Z(tm.lat)).project(camera); return { x: ((q.x + 1) / 2) * root.clientWidth, y: ((1 - q.y) / 2) * root.clientHeight }; } };

    v.cleanup.push(() => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("resize", resize);
      el.removeEventListener("wheel", onWheel);
      for (const c of dyn.children) c.geometry.dispose();
      for (const d of disposables) d.dispose && d.dispose();
      cols.dispose(); caps.dispose();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      el.remove();
      window.__v3dLast = { running: false, info: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures } };
      window.__v3d = null;
    });
  }

  function makeDotTexture(T) {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(200,255,225,.9)"); gr.addColorStop(1, "rgba(61,220,132,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t;
  }

  // =====================================================================
  // Bölüm 2: Leaflet haritasında hareket eden araç noktaları
  // =====================================================================
  const mapAnim = (function () {
    let on = false, canvas, ctx, map, st, raf = 0, sig = "", dots = [], visible = true, zooming = false, last = 0, dpr = 1;
    const disabled = () => {
      try { if (localStorage.getItem("yesilHat.noMapAnim") === "1") return true; } catch (e) {}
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
      window.__v3dMapAnim = { dots: () => dots.map((d) => ({ ...d.pos, lineId: d.id })), running: () => raf !== 0 };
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
    function resume() { if (on && !raf && visible && !document.hidden && !view) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    return { init, pause, resume };
  })();

  // =====================================================================
  // Bağlantı
  // =====================================================================
  function ready() {
    const yh = window.yesilHat; if (!yh) return;
    const b = document.getElementById("btn3d");
    if (b && !b.dataset.v3d) { b.dataset.v3d = "1"; b.addEventListener("click", () => { mapAnim.pause(); openView(); }); }
    mapAnim.init(yh);
  }
  if (window.yesilHat) ready(); else document.addEventListener("yesilhat:ready", ready, { once: true });
})();
