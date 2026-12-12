/* Yeşil Hat - halk için beş araç. Bütün hesap tarayıcıda yapılır; konum hiçbir yere gönderilmez.
   1. Buradan nereye minibüs var?  (konum -> yakın duraklar, geçen hatlar; ikinci nokta -> doğrudan ve tek aktarmalı hatlar)
   2. Bugün hattımın havası        (data/hava-gunluk.json: İBB istasyonlarının son 24 saatlik ortalaması)
   3. Hattım elektrikli olsun      (Google Form'a bağlantı; sayaç, özet CSV adresi verilince açılır)
   4. Benim payım                  (yolcunun payına düşen yıllık dizel ve CO2; paylaşılabilir kart)
   5. Okulumun / evimin önünden    (300 m içinden geçen hatlar, tahmini araç ve geçiş sayısı; paylaşılabilir kart)
   Sayılar sitenin hesabından (window.yesilHat) okunur; hepsi tahmindir. */
(function () {
  "use strict";

  const CFG = {
    stopM: 500,        // "yakın durak" yarıçapı
    walkM: 500,        // güzergâha yürüme mesafesi (nereden nereye)
    frontM: 300,       // "önümden geçen" yarıçapı
    walkMPerMin: 75,   // yürüme hızı
    occupancy: 10,     // araçtaki ortalama yolcu (varsayım; ölçüm değil)
    weeks: 48,         // yılda binilen hafta (tatiller hariç, varsayım)
    airKm: 3,          // hattın havası: güzergâha en çok bu kadar uzak istasyon
    airStaleH: 36,     // bu kadar saatten eski günlük veri "güncel değil" sayılır
    // Hattım elektrikli olsun: form adresi ve alanları. hatEntry boşsa hat numarası forma taşınmaz; csv boşsa sayaç gizlidir.
    talep: {
      acik: true,
      form: "https://docs.google.com/forms/d/e/1FAIpQLSf74iB0zZBvNZCqeVM8M1oD6iONvDKMhduhFDlBR8AaI1M-KA/viewform",
      evetEntry: "entry.1846316445", // "Kullandığınız hattın elektrikli araçlarla çalışmasını ister misiniz?" -> Evet
      hatEntry: "",                  // formda "Hangi hattı kullanıyorsunuz?" sorusu açılınca: "entry.NNN"
      csv: "",                       // yalnızca özet sekmesinin (hat, sayı) yayımlanmış CSV adresi
    },
  };
  // İstanbul dışındaki konumlar reddedilir (yanlış GPS, başka şehir).
  const BOUNDS = { minLat: 40.75, maxLat: 41.65, minLon: 27.9, maxLon: 29.95 };
  const GENERIC = new Set(["Minibüs durağı", "Dolmuş durağı"]);
  const R = Math.PI / 180, EARTH = 6371000;
  const distM = (a, b, c, d) => { const x = (d - b) * R * Math.cos(((a + c) / 2) * R), y = (c - a) * R; return Math.sqrt(x * x + y * y) * EARTH; };
  const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* depolama yok */ } },
  };

  function start() {
    const api = window.yesilHat, s = api.state, fmt = api.fmt, fold = api.fold, map = api.map;
    const isPhone = () => window.matchMedia("(max-width: 860px)").matches;
    const metre = (m) => (m < 950 ? fmt(Math.max(10, Math.round(m / 10) * 10)) + " m" : fmt(m / 1000, 1) + " km");
    const walkMin = (m) => Math.max(1, Math.ceil(m / CFG.walkMPerMin));
    const lineIdx = new Map(s.lines.map((l, i) => [l.id, i]));

    // ---------- Geometri ----------
    function prep() {
      if (s.lines[0]._g) return;
      for (const l of s.lines) {
        let a = 90, b = -90, c = 180, d = -180;
        l._g = l.variants.map((v) => v.paths.map((pts) => {
          const cum = [0];
          for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
          for (const p of pts) { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); }
          return { pts, cum };
        }));
        l._bb = [a, b, c, d];
      }
    }
    // Noktaya maxM'den yakın geçen her güzergâh parçası için en yakın yer: { d, along, vi, pi }.
    function hits(l, lat, lon, maxM) {
      const dLat = maxM / 111000, dLon = maxM / (111000 * Math.cos(lat * R)), bb = l._bb, out = [];
      if (lat < bb[0] - dLat || lat > bb[1] + dLat || lon < bb[2] - dLon || lon > bb[3] + dLon) return out;
      const kx = Math.cos(lat * R) * R * EARTH, ky = R * EARTH;
      l._g.forEach((paths, vi) => paths.forEach((g, pi) => {
        let best = Infinity, along = 0;
        for (let i = 1; i < g.pts.length; i++) {
          const ax = (g.pts[i - 1][1] - lon) * kx, ay = (g.pts[i - 1][0] - lat) * ky, bx = (g.pts[i][1] - lon) * kx, by = (g.pts[i][0] - lat) * ky;
          const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
          const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
          const d = Math.hypot(ax + t * dx, ay + t * dy);
          if (d < best) { best = d; along = g.cum[i - 1] + t * (g.cum[i] - g.cum[i - 1]); }
        }
        if (best <= maxM) out.push({ d: best, along, vi, pi });
      }));
      return out;
    }
    const near = (pt, maxM) => {
      prep();
      const out = [];
      for (const l of s.lines) { const h = hits(l, pt.lat, pt.lon, maxM); if (h.length) out.push({ l, hit: h.reduce((m, x) => (x.d < m.d ? x : m)), all: h }); }
      return out.sort((a, b) => a.hit.d - b.hit.d);
    };

    // ---------- Duraklar (ilk kullanımda yüklenir) ----------
    let stops = null, stopsWait = null, grid = null, lineStops = null;
    const CELL = 0.005;
    function loadStops() {
      if (stops) return Promise.resolve(stops);
      if (!stopsWait) stopsWait = fetch("data/duraklar.json").then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
        stops = d.stops.map((x, i) => ({ i, lat: x[0], lon: x[1], name: d.names[x[2]], lines: x[3], key: fold(d.names[x[2]]) }));
        grid = new Map(); lineStops = s.lines.map(() => []);
        for (const st of stops) {
          const k = Math.floor(st.lat / CELL) + ":" + Math.floor(st.lon / CELL);
          (grid.get(k) || grid.set(k, []).get(k)).push(st);
          for (const li of st.lines) lineStops[li].push(st);
        }
        return stops;
      }).catch((e) => { stopsWait = null; throw e; });
      return stopsWait;
    }
    function stopsNear(lat, lon, maxM) {
      const out = [], n = Math.ceil(maxM / 400), cy = Math.floor(lat / CELL), cx = Math.floor(lon / CELL);
      for (let y = cy - n; y <= cy + n; y++) for (let x = cx - n; x <= cx + n; x++) for (const st of grid.get(y + ":" + x) || []) {
        const d = distM(lat, lon, st.lat, st.lon);
        if (d <= maxM) out.push({ st, d });
      }
      return out.sort((a, b) => a.d - b.d);
    }
    const placeName = (pt) => {
      if (pt.name) return pt.name;
      if (!stops) return "Seçtiğin nokta";
      const n = stopsNear(pt.lat, pt.lon, 250).find((x) => !GENERIC.has(x.st.name));
      return n ? n.st.name + " yakını" : "Seçtiğin nokta";
    };

    // ---------- Harita katmanı ----------
    const layer = L.layerGroup().addTo(map);
    const pin = (pt, label, cls) => L.marker([pt.lat, pt.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: "halk-pin " + cls, html: `<span>${label}</span>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(layer);
    function drawFound(rows) {
      for (const r of rows) for (const h of r.show || [r.hit]) L.polyline(r.l.variants[h.vi].paths[h.pi], { color: "#1d6fd6", weight: 5, opacity: 0.8, interactive: false }).addTo(layer);
    }
    // Güzergâhın iki uzaklık (m) arasındaki parçası.
    function slice(l, h, from, to) {
      const g = l._g[h.vi][h.pi], lo = Math.min(from, to), hi = Math.max(from, to), out = [];
      const at = (d) => { let i = 1; while (i < g.cum.length - 1 && g.cum[i] < d) i++; const t = (d - g.cum[i - 1]) / ((g.cum[i] - g.cum[i - 1]) || 1); return [g.pts[i - 1][0] + t * (g.pts[i][0] - g.pts[i - 1][0]), g.pts[i - 1][1] + t * (g.pts[i][1] - g.pts[i - 1][1])]; };
      out.push(at(lo));
      g.pts.forEach((q, i) => { if (g.cum[i] > lo && g.cum[i] < hi) out.push(q); });
      out.push(at(hi));
      return out;
    }
    function drawTrips(rows) {
      for (const r of rows) {
        L.polyline(r.l.variants[r.a.vi].paths[r.a.pi], { color: "#1d6fd6", weight: 3, opacity: 0.3, interactive: false }).addTo(layer);
        L.polyline(slice(r.l, r.a, r.a.along, r.b.along), { color: "#1d6fd6", weight: 6, opacity: 0.9, interactive: false }).addTo(layer);
      }
    }
    function fit(points, radius) {
      const b = L.latLngBounds(points.map((p) => [p.lat, p.lon]));
      const padLat = radius / 111000, padLon = radius / (111000 * Math.cos(points[0].lat * R));
      b.extend([b.getSouth() - padLat, b.getWest() - padLon]); b.extend([b.getNorth() + padLat, b.getEast() + padLon]);
      map.fitBounds(b, { padding: [24, 24], maxZoom: 16, animate: false });
    }

    // ---------- Konum seçme ----------
    const pts = { a: null, b: null, on: null }; // nereden, nereye, önümden
    let pickCancel = null;
    function setPoint(which, lat, lon, name) {
      if (lat < BOUNDS.minLat || lat > BOUNDS.maxLat || lon < BOUNDS.minLon || lon > BOUNDS.maxLon) return false;
      pts[which] = { lat, lon, name: name || "" };
      loadStops().then(render, render);
      return true;
    }
    function useGps(which, msg) {
      if (!navigator.geolocation) { msg.textContent = "Bu tarayıcı konum vermiyor. Haritadan seçebilir ya da durak adı yazabilirsin."; return; }
      msg.textContent = "Konumun alınıyor…";
      navigator.geolocation.getCurrentPosition((p) => {
        if (!setPoint(which, p.coords.latitude, p.coords.longitude)) msg.textContent = "Konumun İstanbul dışında görünüyor. Haritadan bir yer seçebilirsin.";
      }, (e) => {
        msg.textContent = (e.code === 1 ? "Konum izni verilmedi." : "Konum alınamadı.") + " Haritadan seçebilir ya da durak adı yazabilirsin.";
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    }
    function pickOnMap(which) {
      if (pickCancel) pickCancel();
      const el = map.getContainer(), tip = document.createElement("div");
      tip.className = "halk-pick";
      tip.innerHTML = `<span>Haritada bir yere dokun</span><button type="button">Vazgeç</button>`;
      el.parentNode.appendChild(tip);
      s.picking = true; el.classList.add("halk-picking");
      const done = () => { s.picking = false; el.classList.remove("halk-picking"); tip.remove(); map.off("click", onClick); pickCancel = null; };
      const onClick = (e) => {
        done();
        if (!setPoint(which, e.latlng.lat, e.latlng.lng)) { render(); return; }
        if (isPhone()) setTimeout(() => $("halk").scrollIntoView({ behavior: "smooth", block: "start" }), 350);
      };
      tip.querySelector("button").onclick = () => { done(); if (isPhone()) $("halk").scrollIntoView({ block: "start" }); };
      map.on("click", onClick);
      pickCancel = done;
      if (isPhone()) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // Durak adıyla arama: aynı adı taşıyan yakın duraklar tek satırda toplanır.
    function stopSearch(q) {
      q = fold(q.trim());
      if (q.length < 2 || !stops) return [];
      const groups = new Map();
      for (const st of stops) {
        if (GENERIC.has(st.name) || !st.key.includes(q)) continue;
        const k = st.key + "|" + Math.round(st.lat / 0.008) + "|" + Math.round(st.lon / 0.01);
        const g = groups.get(k) || groups.set(k, { name: st.name, key: st.key, lat: 0, lon: 0, n: 0, lines: new Set() }).get(k);
        g.lat += st.lat; g.lon += st.lon; g.n++; st.lines.forEach((li) => g.lines.add(li));
      }
      return [...groups.values()].map((g) => ({ name: g.name, key: g.key, lat: g.lat / g.n, lon: g.lon / g.n, lines: [...g.lines] }))
        .sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || (b.lines.length - a.lines.length)).slice(0, 6);
    }
    function pickerHtml(which, label) {
      const p = pts[which];
      if (p) return `<div class="halk-yer" data-which="${which}"><span><small>${label}</small><b>${esc(placeName(p))}</b></span><button type="button" data-act="clear">Değiştir</button></div>`;
      return `<div class="halk-sec" data-which="${which}">
          <p class="halk-lbl">${label}</p>
          <div class="halk-btns"><button type="button" data-act="gps">Konumumu kullan</button><button type="button" data-act="map">Haritadan seç</button></div>
          <input type="search" class="halk-q" placeholder="ya da durak, cadde adı yaz" autocomplete="off" aria-label="${label}: durak ya da cadde adı">
          <ul class="find-out halk-qout" hidden></ul>
          <p class="halk-msg" role="status"></p>
        </div>`;
    }
    function bindPickers(root) {
      root.querySelectorAll("[data-which]").forEach((box) => {
        const which = box.dataset.which, msg = box.querySelector(".halk-msg");
        box.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => {
          if (b.dataset.act === "gps") useGps(which, msg);
          else if (b.dataset.act === "map") pickOnMap(which);
          else { pts[which] = null; render(); }
        }));
        const q = box.querySelector(".halk-q"), out = box.querySelector(".halk-qout");
        if (!q) return;
        const show = () => {
          const found = stopSearch(q.value);
          out.hidden = q.value.trim().length < 2;
          out.innerHTML = found.map((g, i) => `<li data-i="${i}" tabindex="0"><b>${esc(g.name)}</b><small>${g.lines.length ? "Hatlar: " + esc(g.lines.slice(0, 3).map((li) => s.lines[li].no + " " + s.lines[li].name).join(", ")) + (g.lines.length > 3 ? ` ve ${g.lines.length - 3} hat daha` : "") : "yakınından geçen hat bulunamadı"}</small></li>`).join("")
            || '<li class="none">Bu adla bir durak bulunamadı. Haritadan seçmeyi dene.</li>';
          out._found = found;
        };
        q.addEventListener("input", () => loadStops().then(show, () => { msg.textContent = "Durak listesi yüklenemedi."; }));
        const choose = (e) => { const li = e.target.closest("li[data-i]"); if (!li) return; const g = out._found[Number(li.dataset.i)]; setPoint(which, g.lat, g.lon, g.name); };
        out.addEventListener("click", choose);
        out.addEventListener("keydown", (e) => { if (e.key === "Enter") choose(e); });
        q.addEventListener("keydown", (e) => { if (e.key === "Enter") { const li = out.querySelector("li[data-i]"); if (li) li.click(); } });
      });
    }

    // ---------- 1. Buradan nereye? ----------
    const rankChip = (l) => `<i class="halk-sira${l.rank <= 20 ? " ilk" : ""}" title="Elektrikliye geçiş önceliği">${l.rank}. sıra</i>`;
    const lineRow = (l, sub) => `<li data-id="${esc(l.id)}" tabindex="0"><b>${esc(l.no)}</b> ${esc(l.name)} ${rankChip(l)}<small>${sub}</small></li>`;
    // Gidiş yönündeki uç: o uca en yakın, adı olan durak.
    function endName(l, h, forward) {
      const pth = l.variants[h.vi].paths[h.pi], e = forward ? pth[pth.length - 1] : pth[0], li = lineIdx.get(l.id);
      const c = stopsNear(e[0], e[1], 350).filter((x) => !GENERIC.has(x.st.name));
      const own = c.find((x) => x.st.lines.includes(li)) || c[0];
      return own ? own.st.name : "";
    }
    function direct(A, B) {
      const out = [];
      for (const l of s.lines) {
        const ha = hits(l, A.lat, A.lon, CFG.walkM); if (!ha.length) continue;
        const hb = hits(l, B.lat, B.lon, CFG.walkM); if (!hb.length) continue;
        let best = null;
        for (const x of ha) for (const y of hb) {
          if (x.vi !== y.vi || x.pi !== y.pi || Math.abs(x.along - y.along) < 300) continue;
          if (!best || x.d + y.d < best.a.d + best.b.d) best = { a: x, b: y };
        }
        if (best) out.push({ l, hit: best.a, a: best.a, b: best.b, km: Math.abs(best.b.along - best.a.along) / 1000, to: endName(l, best.a, best.b.along > best.a.along) });
      }
      return out.sort((p, q) => (p.a.d + p.b.d) - (q.a.d + q.b.d) || p.l.rank - q.l.rank);
    }
    // Tek aktarma: A'dan geçen bir hat ile B'den geçen bir hat aynı duraktan geçiyorsa.
    function transfer(A, B, nearA, nearB) {
      const out = [];
      for (const x of nearA.slice(0, 25)) for (const y of nearB.slice(0, 25)) {
        if (x.l === y.l) continue;
        const li = lineIdx.get(x.l.id), lj = lineIdx.get(y.l.id);
        let best = null;
        for (const st of lineStops[li]) {
          if (!st.lines.includes(lj)) continue;
          const dA = distM(A.lat, A.lon, st.lat, st.lon), dB = distM(B.lat, B.lon, st.lat, st.lon);
          if (dA < 400 || dB < 400) continue; // aktarma durağı uçlardan biriyse aktarma anlamsız
          if (!best || dA + dB < best.sum) best = { st, sum: dA + dB };
        }
        if (best) out.push({ x, y, st: best.st, score: best.sum + (x.hit.d + y.hit.d) * 3 });
      }
      const seen = new Set();
      return out.sort((p, q) => p.score - q.score).filter((r) => { const k = r.x.l.id + "|" + r.y.l.id; if (seen.has(r.x.l.id) || seen.has("y" + r.y.l.id) || seen.has(k)) return false; seen.add(r.x.l.id); seen.add("y" + r.y.l.id); return true; }).slice(0, 3);
    }
    function nereyeHtml() {
      const A = pts.a, B = pts.b;
      let h = `<p class="halk-intro">Bulunduğun yerden hangi minibüs ve dolmuş hatları geçiyor? Gideceğin yeri de seçersen iki noktayı bağlayan hatları gösteririz.</p>` + pickerHtml("a", "Neredesin?");
      if (!A) return h + gizlilik();
      h += pickerHtml("b", "Nereye gideceksin? (istersen)");
      if (!stops) return h + `<p class="halk-msg">Duraklar yükleniyor…</p>`;
      const nearA = near(A, CFG.walkM), speed = s.p.speed;
      pin(A, "A", "a");
      if (!B) {
        const byName = new Map();
        for (const x of stopsNear(A.lat, A.lon, CFG.stopM)) {
          if (!x.st.lines.length) continue;
          const k = GENERIC.has(x.st.name) ? "#" + x.st.i : x.st.key, g = byName.get(k);
          if (g) x.st.lines.forEach((li) => { if (!g.st.lines.includes(li)) g.st.lines.push(li); });
          else byName.set(k, { d: x.d, st: { name: x.st.name, lines: [...x.st.lines] } });
        }
        const st = [...byName.values()].slice(0, 4);
        L.circle([A.lat, A.lon], { radius: CFG.stopM, color: "#0b8a43", weight: 1.5, fillOpacity: 0.06, interactive: false }).addTo(layer);
        drawFound(nearA); fit([A], CFG.stopM);
        h += `<h3>Yakınındaki duraklar <small>(${metre(CFG.stopM)} içinde)</small></h3>`;
        h += st.length ? `<ul class="halk-durak">${st.map((x) => `<li><b>${esc(x.st.name)}</b><small>${metre(x.d)} · yürüyerek yaklaşık ${walkMin(x.d)} dk</small><span class="halk-chips">${x.st.lines.slice(0, 10).map((li) => `<button type="button" data-id="${esc(s.lines[li].id)}" title="${esc(s.lines[li].no + " · " + s.lines[li].name)}">${esc(s.lines[li].no)}</button>`).join("")}${x.st.lines.length > 10 ? `<i>+${x.st.lines.length - 10}</i>` : ""}</span></li>`).join("")}</ul>`
          : `<p class="halk-yok">Bu uzaklıkta minibüs ya da dolmuş durağı görünmüyor.</p>`;
        h += `<h3>Buradan geçen hatlar <small>(${nearA.length})</small></h3>`;
        h += nearA.length ? `<ul class="find-out halk-list">${nearA.slice(0, 12).map((r) => lineRow(r.l, `güzergâh ${metre(r.hit.d)} uzağından geçiyor`)).join("")}</ul>${nearA.length > 12 ? `<p class="halk-not">En yakın 12 hat gösteriliyor; toplam ${nearA.length} hat var.</p>` : ""}`
          : `<p class="halk-yok">${metre(CFG.walkM)} içinde minibüs ya da dolmuş hattı bulamadık. Haritadan başka bir nokta deneyebilirsin.</p>`;
      } else {
        const nearB = near(B, CFG.walkM), dir = direct(A, B);
        pin(B, "B", "b");
        drawTrips(dir.slice(0, 8)); fit([A, B], 300);
        h += `<h3>Doğrudan giden hatlar <small>(${dir.length})</small></h3>`;
        h += dir.length ? `<ul class="find-out halk-list">${dir.slice(0, 8).map((r) => lineRow(r.l,
            `Binmek için ${metre(r.a.d)}, inince ${metre(r.b.d)} yürürsün · hat üzerinde ${fmt(r.km, 1)} km, yaklaşık ${fmt(Math.max(1, Math.round((r.km / speed) * 60)))} dk${r.to ? ` · <span class="halk-yon">${esc(r.to)} yönüne giden araç</span>` : ""}`)).join("")}</ul>`
          : `<p class="halk-yok">Bu iki noktayı doğrudan bağlayan minibüs ya da dolmuş hattı bulamadık.</p>`;
        if (dir.length < 2) {
          const tr = transfer(A, B, nearA.filter((x) => !dir.some((d) => d.l === x.l)), nearB.filter((y) => !dir.some((d) => d.l === y.l)));
          if (tr.length) {
            tr.forEach((r) => drawFound([r.x, r.y]));
            h += `<h3>Tek aktarmayla</h3><ul class="halk-akt">${tr.map((r) => `<li><button type="button" data-id="${esc(r.x.l.id)}" title="${esc(r.x.l.name)}">${esc(r.x.l.no)}</button> ile <b>${esc(r.st.name)}</b>${GENERIC.has(r.st.name) ? "na" : " durağına"} git, orada <button type="button" data-id="${esc(r.y.l.id)}" title="${esc(r.y.l.name)}">${esc(r.y.l.no)}</button> hattına geç.<small>${esc(r.x.l.name)} → ${esc(r.y.l.name)}</small></li>`).join("")}</ul>`;
          } else if (!dir.length) h += `<p class="halk-not">Tek aktarmalı bir yol da bulamadık. Başlangıçtan ${nearA.length}, varıştan ${nearB.length} hat geçiyor.</p>`;
        }
      }
      return h + `<p class="halk-not">Mavi çizgiler bulunan hatlardır; bir hatta dokununca kartı açılır. Yalnızca minibüs ve dolmuş hatları aranır (otobüs, metro yok). Güzergâhlar İBB açık verisindendir; sefer saati ve ücret bilgisi yoktur, yön ve süre tahmindir.</p>` + gizlilik();
    }
    const gizlilik = () => `<p class="halk-not">Konumun yalnızca bu cihazda hesap için kullanılır; hiçbir yere gönderilmez, kaydedilmez.</p>`;

    // ---------- 5. Okulumun / evimin önünden ----------
    const YER = { okul: ["Okulum", "Okulumun önünden", "okulumun"], ev: ["Evim", "Evimin önünden", "evimin"], mahalle: ["Mahallem", "Mahallemden", "seçtiğim noktanın"] };
    const front = { yer: "okul", ad: "" };
    function frontData() {
      const P = pts.on;
      if (!P) return null;
      const rows = near(P, CFG.frontM), sum = (f) => rows.reduce((a, r) => a + f(r.l), 0);
      return { P, rows, vehicles: sum((l) => l.vehicles), passes: sum((l) => l.vehicles * l.tripsPerDay), saved: sum((l) => l.saved), diesel: sum((l) => l.dieselL) };
    }
    function onumdenHtml() {
      let h = `<p class="halk-intro">Okulunun, evinin ya da mahallenin önünden kaç minibüs ve dolmuş hattı geçiyor? Bir nokta seç, sayalım.</p>
        <div class="halk-yerler" role="group" aria-label="Neresi?">${Object.entries(YER).map(([k, v]) => `<button type="button" data-yer="${k}" aria-pressed="${front.yer === k}">${v[0]}</button>`).join("")}</div>` + pickerHtml("on", "Neresi?");
      const d = frontData();
      if (!d) return h + gizlilik();
      pin(d.P, "•", "on");
      L.circle([d.P.lat, d.P.lon], { radius: CFG.frontM, color: "#e08a00", weight: 2, fillOpacity: 0.08, interactive: false }).addTo(layer);
      drawFound(d.rows); fit([d.P], CFG.frontM + 150);
      if (!d.rows.length) return h + `<p class="halk-yok">${metre(CFG.frontM)} yakınından geçen minibüs ya da dolmuş hattı bulamadık. Haritadan ana caddeye yakın bir nokta deneyebilirsin.</p>` + gizlilik();
      h += `<div class="halk-sonuc"><p class="halk-buyuk"><b>${d.rows.length}</b><span>minibüs ve dolmuş hattı<small>${YER[front.yer][2]} ${metre(CFG.frontM)} yakınından geçiyor</small></span></p>
        <div class="halk-stats">
          <div><b>~${fmt(d.vehicles)}</b><span>dizel araç bu hatlarda çalışıyor</span></div>
          <div><b>~${fmt(Math.round(d.passes / 10) * 10)}</b><span>geçiş, bir günde</span></div>
          <div><b>${fmt(d.saved)} ton</b><span>CO₂ önlenir (yılda), hepsi elektrikli olursa</span></div>
        </div>
        <p class="halk-yazi">Bu araçların hepsi elektrikli olsa, buradan geçerken egzoz dumanı bırakmazlardı.</p>
        <label class="halk-ad">Kartta görünecek ad (istersen)<input type="text" id="halkAd" maxlength="40" placeholder="örnek: okulunun adı" value="${esc(front.ad)}" autocomplete="off"></label>
        <div class="ozet-btn"><button type="button" class="wa" id="halkFrontCard">Kartı indir / paylaş</button></div></div>
        <h3>Geçen hatlar</h3><ul class="find-out halk-list">${d.rows.map((r) => lineRow(r.l, `${metre(r.hit.d)} uzağından geçiyor · tahmini ${fmt(r.l.vehicles)} araç`)).join("")}</ul>
        <p class="halk-not">Araç ve geçiş sayıları tahmindir: hat başına araç sayısı yayımlanmadığı için ruhsat sayısından dağıtılır; geçiş sayısı her aracın gün boyu çalıştığı varsayımına dayanır.</p>`;
      return h + gizlilik();
    }

    // ---------- Kartlar ----------
    const HOST = () => { const h = location.hostname; return !h || h === "localhost" || h.startsWith("127.") ? "yesilhatsa.github.io/yesil-hat" : location.host + location.pathname.replace(/\/$/, ""); };
    function cardBase(label) {
      const W = 1080, H = 1350, c = document.createElement("canvas");
      c.width = W; c.height = H;
      const g = c.getContext("2d");
      if (!g.roundRect) g.roundRect = (x, y, w, h) => g.rect(x, y, w, h);
      const font = (px, w = 400) => (g.font = `${w} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`);
      g.fillStyle = "#f5f8f6"; g.fillRect(0, 0, W, H);
      g.fillStyle = "#0b8a43"; g.fillRect(0, 0, W, 150);
      g.fillStyle = "#fff"; font(54, 700); g.fillText("Yeşil Hat", 70, 82);
      font(28); g.fillText("Hangi hat önce elektriklensin?", 70, 124);
      g.fillStyle = "#06592b"; font(30, 700); g.fillText(label.toLocaleUpperCase("tr-TR"), 70, 232);
      const fit = (t, maxW) => { if (g.measureText(t).width <= maxW) return t; while (t.length > 1 && g.measureText(t + "…").width > maxW) t = t.slice(0, -1); return t + "…"; };
      const wrap = (t, x, y, maxW, lh, maxLines) => {
        const rows = []; let cur = "";
        for (const w of t.split(" ")) { if (cur && g.measureText(cur + " " + w).width > maxW) { rows.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; }
        rows.push(cur);
        rows.slice(0, maxLines).forEach((r, i) => g.fillText(i === maxLines - 1 && rows.length > maxLines ? fit(r + " …", maxW) : r, x, y + i * lh));
        return y + Math.min(rows.length, maxLines) * lh;
      };
      const stat = (i, b, t) => {
        const x = 70 + i * 320;
        g.fillStyle = "#e6f4ec"; g.beginPath(); g.roundRect(x, 1010, 300, 150, 22); g.fill();
        g.fillStyle = "#06592b"; font(42, 700); g.fillText(fit(b, 262), x + 20, 1072);
        g.fillStyle = "#5d6b63"; font(22); wrap(t, x + 20, 1108, 262, 28, 2);
      };
      const foot = () => { g.fillStyle = "#5d6b63"; font(24); g.fillText("Tahmini değerlerdir · Veri: İBB Açık Veri · " + HOST(), 70, 1290); };
      return { c, g, font, W, H, fit, wrap, stat, foot };
    }
    function drawFront() {
      const d = frontData();
      if (!d || !d.rows.length) return null;
      const k = cardBase(YER[front.yer][1]), g = k.g;
      let y = 232;
      if (front.ad.trim()) { g.fillStyle = "#17231c"; k.font(44, 700); g.fillText(k.fit(front.ad.trim(), k.W - 140), 70, 292); y = 292; }
      g.fillStyle = "#06592b"; k.font(170, 800); g.fillText(String(d.rows.length), 70, y + 190);
      const nw = g.measureText(String(d.rows.length)).width;
      g.fillStyle = "#17231c"; k.font(42, 700); g.fillText("minibüs ve dolmuş hattı", 70 + nw + 26, y + 120);
      g.fillStyle = "#5d6b63"; k.font(30); g.fillText(`${YER[front.yer][2]} ${metre(CFG.frontM)} yakınından geçiyor`, 70 + nw + 26, y + 168);
      // Küçük harita: seçilen noktanın çevresindeki hatlar (harita karosu yok, çizgiler veriden).
      const box = { x: 70, y: y + 230, w: k.W - 140, h: 1010 - 30 - (y + 230) };
      g.save(); g.fillStyle = "#fff"; g.strokeStyle = "#dfe6e1"; g.lineWidth = 2; g.beginPath(); g.roundRect(box.x, box.y, box.w, box.h, 28); g.fill(); g.stroke(); g.clip();
      const span = 900, sc = Math.min(box.w, box.h * 1.6) / (2 * span), kx = Math.cos(d.P.lat * R) * R * EARTH, ky = R * EARTH;
      const X = (lon) => box.x + box.w / 2 + (lon - d.P.lon) * kx * sc, Y = (lat) => box.y + box.h / 2 - (lat - d.P.lat) * ky * sc;
      g.lineJoin = g.lineCap = "round"; g.strokeStyle = "#0b8a43"; g.lineWidth = 6; g.globalAlpha = 0.75;
      for (const r of d.rows) for (const h of r.all) { const pth = r.l.variants[h.vi].paths[h.pi]; g.beginPath(); pth.forEach((q, i) => (i ? g.lineTo(X(q[1]), Y(q[0])) : g.moveTo(X(q[1]), Y(q[0])))); g.stroke(); }
      g.globalAlpha = 1;
      g.beginPath(); g.arc(box.x + box.w / 2, box.y + box.h / 2, CFG.frontM * sc, 0, 2 * Math.PI); g.fillStyle = "rgba(224,138,0,.12)"; g.fill(); g.strokeStyle = "#e08a00"; g.lineWidth = 4; g.setLineDash([14, 10]); g.stroke(); g.setLineDash([]);
      g.beginPath(); g.arc(box.x + box.w / 2, box.y + box.h / 2, 16, 0, 2 * Math.PI); g.fillStyle = "#e08a00"; g.fill(); g.lineWidth = 5; g.strokeStyle = "#fff"; g.stroke();
      g.restore();
      k.stat(0, "~" + fmt(d.vehicles), "dizel araç bu hatlarda çalışıyor");
      k.stat(1, "~" + fmt(Math.round(d.passes / 10) * 10), "geçiş, bir günde");
      k.stat(2, fmt(d.saved) + " ton", "CO₂ önlenir (yılda), hepsi elektrikli olursa");
      g.fillStyle = "#17231c"; k.font(28, 600); g.fillText(k.fit("Hatlar: " + d.rows.map((r) => r.l.no).join(", "), k.W - 140), 70, 1218);
      k.foot();
      return k.c;
    }
    function share(c, name, text) {
      c.toBlob((blob) => {
        const file = new File([blob], name, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] }) && isPhone()) { navigator.share({ files: [file], title: "Yeşil Hat", text }).catch(() => {}); return; }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    }

    // ---------- Panel kartı ----------
    let tab = "nereye";
    function render() {
      const pane = $("halkPane");
      if (!pane) return;
      layer.clearLayers();
      document.querySelectorAll("#halk .halk-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
      pane.innerHTML = tab === "nereye" ? nereyeHtml() : onumdenHtml();
      bindPickers(pane);
      pane.querySelectorAll("[data-yer]").forEach((b) => (b.onclick = () => { front.yer = b.dataset.yer; render(); }));
      const ad = $("halkAd"); if (ad) ad.oninput = () => { front.ad = ad.value; };
      const fc = $("halkFrontCard"); if (fc) fc.onclick = () => { const c = drawFront(); if (c) share(c, "yesil-hat-onumden.png", `${YER[front.yer][1]} ${frontData().rows.length} minibüs ve dolmuş hattı geçiyor (Yeşil Hat). Seninkinden kaç hat geçiyor?`); };
    }
    const openLine = (e) => { const el = e.target.closest("[data-id]"); if (el) api.select(el.dataset.id); };
    $("halkPane").addEventListener("click", openLine);
    $("halkPane").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("li[data-id]")) openLine(e); });
    document.querySelectorAll("#halk .halk-tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; if (pickCancel) pickCancel(); render(); }));

    // ---------- Hat kartındaki araçlar: hava, pay, talep ----------
    let airDay = null, airYear = null, talepSay = null;
    const pay = Object.assign({ dk: 20, binis: 2, gun: 5 }, store.get("yesilHat.pay") || {});
    function airHtml(l) {
      if (!airDay) return "";
      prep();
      const age = (Date.now() - new Date(airDay.updated + ":00+03:00").getTime()) / 36e5;
      const st = airDay.stations.map((x) => { const h = hits(l, x.lat, x.lon, CFG.airKm * 1000); return h.length ? { x, d: Math.min(...h.map((q) => q.d)) } : null; })
        .filter(Boolean).sort((a, b) => a.d - b.d)[0];
      if (!st) return `<div class="hh hava"><h3>Bugün bu hattın havası</h3><p class="halk-not">Bu hattın ${CFG.airKm} km yakınında ölçüm istasyonu yok.</p></div>`;
      const t = new Date(st.x.last + ":00+03:00"), when = t.toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
      if (!(age < CFG.airStaleH)) return `<div class="hh hava"><h3>Bugün bu hattın havası</h3><p class="halk-not">Güncel ölçüm alınamadı (son veri: ${esc(when)}). Yıllık ortalama için Ayrıntılı görünüme bakabilirsin.</p></div>`;
      const yr = airYear && airYear.find((y) => y.name.trim() === st.x.name);
      const row = (v, name, guide, year) => v == null ? "" : `<div class="hava-o ${v > guide ? "ust" : "alt"}"><b>${fmt(v, 0)}</b><span>${name} <small>µg/m³</small></span><i>${v > guide ? "kılavuz değerin üstünde" : "kılavuz değerin altında"}</i>${year != null ? `<small>yıllık ortalaması ${fmt(year, 0)}</small>` : ""}</div>`;
      return `<div class="hh hava"><h3>Bugün bu hattın havası</h3>
        <div class="hava-row">${row(st.x.no2, "NO₂", 25, yr && yr.no2)}${row(st.x.pm10, "PM10", 45, yr && yr.pm10)}</div>
        <p class="halk-not"><b>${esc(st.x.name)}</b> istasyonu (güzergâha ${fmt(st.d / 1000, 1)} km), son 24 saatin ortalaması, ${esc(when)} ölçümüne kadar. Kılavuz değer: Dünya Sağlık Örgütü'nün günlük önerisi (NO₂ 25, PM10 45 µg/m³). Bu, bölgedeki genel havadır; yalnızca bu hattın egzozu değildir. Kaynak: İBB Açık Veri.</p></div>`;
    }
    // Yolcunun payı: aracın km başına yakıtı ve karbonu, araçtaki ortalama yolcu sayısına bölünür.
    function payCalc(l) {
      const p = s.p, kmRaw = (pay.dk / 60) * p.speed, km = Math.min(kmRaw, l.km), yearKm = km * pay.binis * pay.gun * CFG.weeks;
      const litre = (yearKm * l.dieselRate) / 100 / CFG.occupancy, dieselKg = litre * api.dieselKg;
      const evKg = ((yearKm * l.kwhKm) / api.chargeEff) * p.grid / CFG.occupancy, saved = Math.max(0, dieselKg - evKg);
      return { km, capped: kmRaw > l.km, yearKm, litre, dieselKg, saved, carKm: saved / (0.07 * 2.35), rides: pay.binis * pay.gun * CFG.weeks };
    }
    function payHtml(l) {
      const r = payCalc(l), num = (id, label, v, min, max) => `<label>${label}<input type="number" id="${id}" min="${min}" max="${max}" step="1" value="${v}" inputmode="numeric"></label>`;
      return `<details class="hh pay"${pay.open ? " open" : ""}><summary>Benim payım: bu hatta ben ne kadar fark ederim?</summary>
        <div class="pay-in">${num("payDk", "Bir binişin kaç dakika?", pay.dk, 1, 120)}${num("payBinis", "Günde kaç biniş?", pay.binis, 1, 10)}${num("payGun", "Haftada kaç gün?", pay.gun, 1, 7)}</div>
        <div id="payOut">${payOut(l, r)}</div></details>`;
    }
    function payOut(l, r) {
      return `<p class="halk-buyuk"><b>${fmt(r.saved)} kg</b><span>CO₂ önlenir (yılda)<small>hattın elektrikli olursa, senin payına düşen (tahmin)</small></span></p>
        <p class="halk-yazi">Bugün bu hatta senin payına yılda yaklaşık <b>${fmt(r.litre)} litre dizel</b> yanıyor ve <b>${fmt(r.dieselKg)} kg CO₂</b> çıkıyor. Hat elektrikli olursa bunun <b>${fmt(r.saved)} kilosu</b> önlenir${r.saved >= 1 ? `; bu, bir otomobille yaklaşık <b>${fmt(r.carKm)} km</b> yol yapmamaya denk` : ""}. Araç egzoz dumanı da çıkarmaz.</p>
        <p class="halk-not">Varsayımlar: yılda ${CFG.weeks} hafta (${fmt(r.rides)} biniş); bir biniş ${fmt(r.km, 1)} km (ortalama hız ${fmt(s.p.speed)} km/sa${r.capped ? `, hat ${fmt(l.km, 1)} km olduğu için bununla sınırlandı` : ""}); araçta ortalama ${CFG.occupancy} yolcu (ölçüm değil, kabul); aracın tüketimi ve elektriğin karbonu sitenin hesabındaki değerler. Yolcu sayısı iki katına çıkarsa payın yarıya iner.</p>
        <div class="ozet-btn"><button type="button" id="payCard">Payımın kartını indir / paylaş</button></div>`;
    }
    function drawPay(l) {
      const r = payCalc(l), k = cardBase("Benim payım"), g = k.g;
      g.fillStyle = "#17231c"; k.font(92, 800); g.fillText(l.no, 70, 340);
      g.fillStyle = "#5d6b63"; k.font(36, 600); g.fillText(k.fit(l.name, k.W - 140), 70, 394);
      g.fillStyle = "#06592b"; k.font(170, 800); g.fillText(fmt(r.saved), 70, 620);
      const nw = g.measureText(fmt(r.saved)).width;
      k.font(80, 800); g.fillText("kg", 70 + nw + 20, 620);
      g.fillStyle = "#17231c"; k.font(42, 700); g.fillText("CO₂ önlenir (yılda)", 70, 700);
      g.fillStyle = "#5d6b63"; k.font(30); g.fillText("hattım elektrikli olursa, benim payıma düşen", 70, 748);
      g.fillStyle = "#fff"; g.strokeStyle = "#dfe6e1"; g.lineWidth = 2; g.beginPath(); g.roundRect(70, 800, k.W - 140, 170, 28); g.fill(); g.stroke();
      g.fillStyle = "#17231c"; k.font(30);
      k.wrap(`Günde ${fmt(pay.binis)} biniş, ${fmt(pay.dk)} dakika, haftada ${fmt(pay.gun)} gün. Bugün benim payıma yılda yaklaşık ${fmt(r.litre)} litre dizel yanıyor.`, 100, 858, k.W - 200, 44, 3);
      k.stat(0, fmt(r.litre) + " L", "dizel, benim payıma (yılda)");
      k.stat(1, fmt(r.dieselKg) + " kg", "CO₂, bugün benim payıma (yılda)");
      k.stat(2, fmt(r.carKm) + " km", "otomobil yoluna denk kazanç");
      g.fillStyle = "#5d6b63"; k.font(24); g.fillText(`Araçta ortalama ${CFG.occupancy} yolcu, yılda ${CFG.weeks} hafta varsayıldı.`, 70, 1218);
      k.foot();
      return k.c;
    }
    function talepHtml(l) {
      const t = CFG.talep;
      if (!t.acik || !t.form) return "";
      const done = (store.get("yesilHat.talep") || {})[l.no];
      const q = new URLSearchParams({ usp: "pp_url" });
      if (t.evetEntry) q.set(t.evetEntry, "Evet");
      if (t.hatEntry) q.set(t.hatEntry, l.no);
      const n = talepSay && talepSay.get(fold(l.no));
      return `<div class="hh talep"><h3>Hattım elektrikli olsun</h3>
        ${talepSay ? `<p class="halk-yazi"><b>${fmt(n || 0)}</b> kişi bu hattın elektrikli olmasını istedi.</p>` : ""}
        <p class="halk-not">Kısa anketimizi doldurarak bu hattın elektrikli olmasını istediğini söyleyebilirsin. Anket Google Formlar'da açılır.</p>
        <div class="ozet-btn"><a class="talep-btn" id="talepBtn" href="${esc(t.form + "?" + q.toString())}" target="_blank" rel="noopener">${done ? "Anketi yeniden aç" : "Hattım elektrikli olsun"}</a></div>
        ${done ? `<p class="halk-not" role="status">Bu cihazdan anketi açtın. Gönderdiysen teşekkürler.</p>` : ""}
        ${talepSay ? `<p class="halk-not">Sayı anket yanıtlarından gelir; aynı kişi birden çok kez doldurabildiği için bir göstergedir, sayım değildir.</p>` : ""}</div>`;
    }
    function renderLine() {
      const box = $("halkHat"), l = s.lines.find((x) => x.id === s.selected);
      if (!box) return;
      box.hidden = !l;
      if (!l) { box.innerHTML = ""; return; }
      box.innerHTML = `<h2>${esc(l.no)} · ${esc(l.name)} hattı ve sen</h2>` + airHtml(l) + payHtml(l) + talepHtml(l);
      const det = box.querySelector(".pay");
      det.addEventListener("toggle", () => { pay.open = det.open; });
      const upd = () => {
        const v = (id, min, max, cur) => { const n = Math.round(Number($(id).value)); return n >= min && n <= max ? n : cur; };
        pay.dk = v("payDk", 1, 120, pay.dk); pay.binis = v("payBinis", 1, 10, pay.binis); pay.gun = v("payGun", 1, 7, pay.gun);
        store.set("yesilHat.pay", { dk: pay.dk, binis: pay.binis, gun: pay.gun });
        $("payOut").innerHTML = payOut(l, payCalc(l));
        bindPay();
      };
      const bindPay = () => { $("payCard").onclick = () => share(drawPay(l), `yesil-hat-${l.no}-payim.png`, `${l.no} hattı elektrikli olursa benim payıma yılda yaklaşık ${fmt(payCalc(l).saved)} kg CO₂ önlenir (tahmin).`); };
      ["payDk", "payBinis", "payGun"].forEach((id) => $(id).addEventListener("input", upd));
      bindPay();
      const tb = $("talepBtn");
      if (tb) tb.addEventListener("click", () => { const m = store.get("yesilHat.talep") || {}; m[l.no] = new Date().toISOString().slice(0, 10); store.set("yesilHat.talep", m); setTimeout(renderLine, 400); });
    }
    document.addEventListener("yesilhat:detail", renderLine);
    document.addEventListener("yesilhat:change", () => { if (pts.on && tab === "onumden") render(); });

    fetch("data/hava-gunluk.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { if (d && Array.isArray(d.stations)) { airDay = d; renderLine(); } }).catch(() => {});
    fetch("data/air.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { airYear = d.stations; renderLine(); }).catch(() => {});
    // Talep sayacı: özet CSV (hat, sayı) ya da ham yanıtlar (içinde "hat" geçen sütun; "elektrikli" sütunu varsa yalnızca Evet).
    if (CFG.talep.acik && CFG.talep.csv) fetch(CFG.talep.csv).then((r) => (r.ok ? r.text() : Promise.reject())).then((txt) => {
      const rows = txt.trim().split(/\r?\n/).map((ln) => ln.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
      const head = rows.shift().map((h) => fold(h)), hi = head.findIndex((h) => h.includes("hat")), ni = head.findIndex((h) => h.includes("sayi") || h.includes("adet")), ei = head.findIndex((h) => h.includes("elektrikli"));
      if (hi < 0) return;
      const m = new Map();
      for (const r of rows) {
        const k = fold(r[hi] || "").replace(/\s+/g, ""); if (!k) continue;
        if (ni >= 0) m.set(k, (m.get(k) || 0) + (Number(r[ni]) || 0));
        else if (ei < 0 || fold(r[ei] || "") === "evet") m.set(k, (m.get(k) || 0) + 1);
      }
      talepSay = m; renderLine();
    }).catch(() => {});

    // Bağlantı: ?arac=onumden sekmeyi, ?a=41.01,29.03 (&b=...) ve ?onum=41.01,29.03 noktayı açar.
    const qs = new URLSearchParams(location.search), ll = (v) => { const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(v || ""); return m ? [Number(m[1]), Number(m[2])] : null; };
    if (qs.get("arac") === "onumden" || qs.has("onum")) tab = "onumden";
    if (YER[qs.get("yer")]) front.yer = qs.get("yer");
    render();
    [["a", "a"], ["b", "b"], ["onum", "on"]].forEach(([k, w]) => { const p = ll(qs.get(k)); if (p) setPoint(w, p[0], p[1]); });
    renderLine();

    window.__yesilHatHalk = { cfg: CFG, pts, setPoint, setTab(t) { tab = t === "onumden" ? "onumden" : "nereye"; render(); }, near, direct: (A, B) => loadStops().then(() => { prep(); return direct(A, B); }), frontData, drawFront, drawPay, payCalc, pay, front, loadStops, render };
  }

  if (window.yesilHat) start(); else document.addEventListener("yesilhat:ready", start, { once: true });
})();
