/* Yeşil Hat - İstanbul minibüs ve dolmuş hatlarını elektrikliye geçiş önceliğine göre sıralar. */
(function () {
  "use strict";

  const DIESEL_KG_CO2_PER_L = 2.68;
  // Türkiye'de bir otomobil: yılda 13.859 km (TÜİK, 2024) x 7 L/100 km benzin (varsayım) x 2,35 kg CO2/L (EPA)
  const CAR_TON_CO2_PER_YEAR = (13859 * 0.07 * 2.35) / 1000; // yaklaşık 2,3 ton
  // Yokuş: 5 tonluk aracı 1 m yükseltmek 0,0136 kWh ister. Elektrikli araçta bu enerji %85 verimle tekerleğe
  // ulaşır, inişte yarısı frenlemeyle geri kazanılır. Dizelde motor verimi %35'tir (1 L motorin yaklaşık 10 kWh);
  // inişte motor daha az yakıt harcadığı için tırmanış enerjisinin yarısının karşılandığı varsayılır.
  const KWH_PER_M_CLIMB = (5000 * 9.81) / 3.6e6;
  const DOWNHILL_RECOVERY = 0.5;
  const EV_DRIVE_EFF = 0.85;
  const CHARGE_EFF = 0.9; // şebekeden bataryaya şarj verimi
  const SHORT_LINE_KM = 3; // bundan kısa hatlarda yükseklik örneklemesi güvenilir değil
  const DIESEL_L_PER_M_CLIMB = KWH_PER_M_CLIMB / (0.35 * 9.96);
  // Belirsizlik aralığı: iki tüketim varsayımı da ölçüme dayanmıyor. Alt uç: elektrikli araç %30 fazla tüketir
  // (dolu, klimalı araç; 0,42 yerine yaklaşık 0,55 kWh/km). Üst uç: dizel araç %40 fazla yakar (10 yerine 14 L/100 km).
  const RANGE_KWH = 1.3;
  const RANGE_DIESEL = 1.4;

  // Tahmini değerler: arayüzden değiştirilebilir.
  const PARAMS = [
    { key: "speed", label: "Ortalama hız (duraklar dahil)", unit: "km/sa", min: 10, max: 30, step: 1, def: 18 },
    { key: "hours", label: "Günlük çalışma süresi", unit: "saat", min: 4, max: 20, step: 1, def: 10 },
    { key: "diesel", label: "Dizel minibüs tüketimi (düz yolda)", unit: "L/100 km", min: 8, max: 22, step: 0.5, def: 10 },
    { key: "kwh", label: "Elektrikli minibüs tüketimi (düz yolda)", unit: "kWh/km", min: 0.2, max: 0.8, step: 0.01, def: 0.42 },
    { key: "hill", label: "Yokuş etkisi", unit: "%", min: 0, max: 100, step: 10, def: 100 },
    { key: "grid", label: "Şebeke elektriğinin karbonu", unit: "kg CO₂/kWh", min: 0, max: 0.7, step: 0.02, def: 0.44 },
    { key: "range", label: "Elektrikli minibüs menzili", unit: "km", min: 100, max: 400, step: 10, def: 210 },
    { key: "power", label: "Son durak şarj gücü", unit: "kW", min: 20, max: 150, step: 10, def: 60 },
    { key: "wait", label: "Son durakta bekleme", unit: "dk", min: 2, max: 30, step: 1, def: 10 },
  ];
  const COSTS = [
    { key: "dieselPrice", label: "Motorin fiyatı", unit: "TL/L", min: 40, max: 150, step: 1, def: 90 },
    { key: "elecPrice", label: "Elektrik fiyatı", unit: "TL/kWh", min: 2, max: 20, step: 0.5, def: 9 },
    { key: "chargerCost", label: "Bir şarj noktası (kurulum dahil)", unit: "milyon TL", min: 0.5, max: 5, step: 0.1, def: 1.5 },
    { key: "vehicleExtra", label: "Elektrikli aracın fiyat farkı", unit: "milyon TL", min: 0, max: 8, step: 0.25, def: 3 },
  ];
  const WEIGHTS = [
    { key: "wCharge", label: "Şarj uyumu", def: 40 },
    { key: "wShare", label: "Ortak son durak", def: 25 },
    { key: "wCarbon", label: "Karbon etkisi", def: 35 },
  ];

  const state = { p: {}, lines: [], terminals: [], fleet: {}, ranked: [], selected: null, cmp: [], topN: 20, filter: "all", ilce: "all", query: "", override: {} };
  [...PARAMS, ...COSTS, ...WEIGHTS].forEach((d) => (state.p[d.key] = d.def));

  // Karşılaştırma: en çok 4 hat sabitlenir, seçili hat beşinci sütun olur. Renk hatta bağlıdır; bir hat
  // çıkarılınca kalanların rengi değişmez. Seçili hat haritadaki gibi turuncudur.
  const CMP_MAX = 4;
  const CMP_COLORS = ["#257de0", "#ec4647", "#6a4ce2", "#ee7fac"], SEL_COLOR = "#e08a00";
  const cmpSlot = new Map(); // hat kimliği -> renk sırası
  function pin(id) {
    if (state.cmp.includes(id)) return true;
    if (state.cmp.length >= CMP_MAX) return false;
    const used = new Set(cmpSlot.values());
    let k = 0;
    while (used.has(k)) k++;
    cmpSlot.set(id, k); state.cmp.push(id);
    return true;
  }
  function unpin(id) { state.cmp = state.cmp.filter((x) => x !== id); cmpSlot.delete(id); }
  const cmpColor = (id) => CMP_COLORS[cmpSlot.get(id)];
  // Eski tek hatlı arayüz (soru kutusu ve video betikleri kullanır): ilk sabitlenen hat.
  Object.defineProperty(state, "compare", {
    get: () => state.cmp[0] || null,
    set: (id) => { state.cmp = []; cmpSlot.clear(); if (id) pin(id); },
  });

  const $ = (id) => document.getElementById(id);
  const fmt = (n, d = 0) => n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const trLower = (s) => s.toLocaleLowerCase("tr-TR");
  // Arama için: büyük-küçük harf ve Türkçe karakter farkını yok sayar ("uskudar" = "Üsküdar").
  const FOLD = { "ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u" };
  const fold = (s) => trLower(String(s)).replace(/i\u0307/g, "i").replace(/[çğıöşüâîû]/g, (c) => FOLD[c]);
  // "KADIKÖY - PENDİK" -> "Kadıköy - Pendik"
  // Aramada her sözcük ayrı aranır: "kadikoy pendik" = "Kadıköy - Pendik".
  const matchQ = (key, q) => q.replace(/[-–.,:()\/]+/g, " ").split(/\s+/).filter(Boolean).every((w) => key.includes(w));
  const titleTr = (s) => trLower(s).replace(/(^|[\s\-.(\/])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase("tr-TR"));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TYPE_LABEL = { minibus: "Minibüs", dolmus: "Dolmuş" };
  const fmtTL = (n) => (n >= 1e9 ? fmt(n / 1e9, 1) + " milyar TL" : n >= 1e6 ? fmt(n / 1e6, 1) + " milyon TL" : fmt(n) + " TL");
  const fmtYears = (y) => (isFinite(y) ? fmt(y, 1) + " yıl" : "geri ödemez");

  // ---------- Hesap ----------
  // Bir hat grubunun şarj noktası ihtiyacı. Her hattın aynı anda son durakta bekleyen araç sayısı son duraklarına
  // eşit bölünür; aynı son durağı kullanan hatların ihtiyacı toplanıp yukarı yuvarlanır. Böylece ortak son durak
  // gerçekten daha az şarj noktası demektir.
  function plugsFor(lines) {
    const need = new Map();
    for (const l of lines) for (const t of l.terminals) need.set(t, (need.get(t) || 0) + l.busy / l.terminals.length);
    let plugs = 0;
    for (const v of need.values()) plugs += Math.max(1, Math.ceil(v - 1e-9));
    return { plugs, terminals: need.size };
  }

  function compute() {
    const p = state.p;
    const dailyKm = p.speed * p.hours;
    const battery = p.range * p.kwh; // kWh
    const perStop = (p.power * p.wait) / 60; // son durakta alınan kWh

    // Hat başına araç sayısı yayımlanmıyor: toplam ruhsat, minibüste hat üzerindeki durak sayısıyla,
    // dolmuşta hat uzunluğuyla orantılı dağıtılır. Kullanıcı gerçek sayıyı girerse o kullanılır.
    for (const type of ["minibus", "dolmus"]) {
      const group = state.lines.filter((l) => l.type === type);
      const demand = (l) => (type === "minibus" ? Math.max(1, l.stops) : l.km);
      const total = group.reduce((s, l) => s + demand(l), 0);
      const fleet = state.fleet[type] || group.length;
      for (const l of group) {
        l.vehEst = Math.max(1, Math.round((fleet * demand(l)) / total));
        l.vehicles = state.override[l.id] || l.vehEst;
      }
    }

    let maxSaved = 0;
    for (const l of state.lines) {
      const annualKm = l.vehicles * dailyKm * 365;
      l.climbUsed = l.km < SHORT_LINE_KM ? state.medianClimb : l.climb || 0;
      const climb = (l.climbUsed * p.hill) / 100; // km başına tırmanış, m
      l.kwhKm = p.kwh + (climb * KWH_PER_M_CLIMB * (1 - DOWNHILL_RECOVERY)) / EV_DRIVE_EFF; // bataryadan
      l.dieselRate = p.diesel + climb * DIESEL_L_PER_M_CLIMB * (1 - DOWNHILL_RECOVERY) * 100; // L/100 km
      l.dieselL = (annualKm * l.dieselRate) / 100;
      l.kwhYear = (annualKm * l.kwhKm) / CHARGE_EFF; // şebekeden çekilen
      l.saved = Math.max(0, (l.dieselL * DIESEL_KG_CO2_PER_L - l.kwhYear * p.grid) / 1000); // ton CO2 / yıl
      maxSaved = Math.max(maxSaved, l.saved);
      const kwhYearLo = (annualKm * (l.kwhKm + p.kwh * (RANGE_KWH - 1))) / CHARGE_EFF;
      const dieselLHi = (annualKm * (l.dieselRate + p.diesel * (RANGE_DIESEL - 1))) / 100;
      l.savedLo = Math.max(0, (l.dieselL * DIESEL_KG_CO2_PER_L - kwhYearLo * p.grid) / 1000);
      l.savedHi = Math.max(0, (dieselLHi * DIESEL_KG_CO2_PER_L - l.kwhYear * p.grid) / 1000);
      l.fuelLo = l.dieselL * p.dieselPrice - kwhYearLo * p.elecPrice;
      l.fuelHi = dieselLHi * p.dieselPrice - l.kwhYear * p.elecPrice;

      // Maliyet: aynı anda son durakta bekleyen araç kadar şarj noktası.
      const tripMin = (l.km / p.speed) * 60;
      l.busy = (l.vehicles * p.wait) / (tripMin + p.wait);
      l.plugs = plugsFor([l]).plugs; // hat tek başına kurulursa
      l.invest = (l.plugs * p.chargerCost + l.vehicles * p.vehicleExtra) * 1e6;
      l.fuelSaving = l.dieselL * p.dieselPrice - l.kwhYear * p.elecPrice; // TL / yıl
      l.payback = l.fuelSaving > 0 ? l.invest / l.fuelSaving : Infinity;

      // Şarj uyumu: son durakta alınan enerjinin bir seferin enerjisine oranı (r). Puan kademesizdir.
      const needTrip = l.km * l.kwhKm; // tek sefer kWh
      const r = needTrip > 0 ? perStop / needTrip : 2;
      const trips = dailyKm / l.km;
      const deficit = trips * Math.max(0, needTrip - perStop); // gün içinde bataryadan eksilen kWh
      l.tripsPerDay = trips;
      l.chargeMode = r >= 1 ? "full" : deficit <= battery ? "day" : "midday";
      l.sCharge = r >= 2 ? 100 : r >= 1 ? 85 + 15 * (r - 1) : (35 + 50 * r) * Math.min(1, battery / deficit);
      l.shared = Math.max(...l.terminals.map((t) => state.terminals[t].lines));
      l.others = l.shared - 1; // son durağı kullanan başka hat sayısı
      l.sShare = Math.min(100, (Math.log(1 + l.others) / Math.log(10)) * 100);
    }
    const wSum = p.wCharge + p.wShare + p.wCarbon || 1;
    for (const l of state.lines) {
      l.sCarbon = maxSaved ? Math.sqrt(l.saved / maxSaved) * 100 : 0;
      l.score = (l.sCharge * p.wCharge + l.sShare * p.wShare + l.sCarbon * p.wCarbon) / wSum;
    }
    state.ranked = [...state.lines].sort((a, b) => b.score - a.score);
    state.ranked.forEach((l, i) => (l.rank = i + 1));
  }

  // ---------- Hava kalitesi (İBB ölçüm istasyonları, yıllık NO2 ortalaması) ----------
  const NO2_STEPS = [[25, "#c9b6e4"], [40, "#9a6fd0"], [55, "#6d3bb0"], [Infinity, "#3f1273"]];
  const no2Color = (v) => NO2_STEPS.find(([max]) => v < max)[1];
  const NEAR_KM = 2;
  function distKm(a, b, c, d) {
    const r = Math.PI / 180, x = (d - b) * r * Math.cos(((a + c) / 2) * r), y = (c - a) * r;
    return Math.sqrt(x * x + y * y) * 6371;
  }
  function attachAir(air) {
    state.air = air.stations.filter((s) => s.no2 != null && s.name.trim() !== "Mobil");
    state.airPeriod = air.period;
    for (const l of state.lines) {
      const main = l.variants.find((v) => v.main) || l.variants[0];
      let best = null;
      for (const st of state.air) for (const seg of main.paths) for (const pt of seg) {
        const d = distKm(pt[0], pt[1], st.lat, st.lon);
        if (d <= NEAR_KM && (!best || d < best.km)) best = { name: st.name.trim(), no2: st.no2, km: d };
      }
      l.air = best;
    }
    airLayer = L.layerGroup();
    for (const st of state.air) {
      L.circleMarker([st.lat, st.lon], { renderer, radius: 9, color: "#fff", weight: 2, fillColor: no2Color(st.no2), fillOpacity: 0.95 })
        .bindTooltip(`<b>${esc(st.name.trim())}</b> hava ölçüm istasyonu<br>NO₂: ${fmt(st.no2, 1)} µg/m³${st.pm10 != null ? " · PM10: " + fmt(st.pm10, 1) + " µg/m³" : ""}<br>Yıllık ortalama (${esc(air.period)})`)
        .addTo(airLayer);
    }
    $("airToggle").disabled = false;
  }

  // ---------- Harita ----------
  let map, renderer, termLayer, variantLayer, airLayer;
  function initMap() {
    renderer = L.canvas({ padding: 0.3, tolerance: 6 });
    map = L.map("map", { preferCanvas: true, zoomControl: true }).setView([41.03, 29.02], window.innerWidth < 860 ? 9 : 10);
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları · Hatlar: İBB Açık Veri',
    }).addTo(map);
    // OSM karoları açılmazsa bir kez OSM Fransa'nın "humanitarian" karolarına geçilir (anahtar gerekmez).
    let tileOk = 0, tileErr = 0;
    osm.on("tileload", () => tileOk++);
    osm.on("tileerror", () => {
      tileErr++;
      if (tileErr < 4 || tileOk > 2 || !map.hasLayer(osm)) return;
      osm.remove();
      L.tileLayer("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", {
        maxZoom: 19, subdomains: "abc",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları · Karolar: <a href="https://www.hotosm.org/">HOT</a>, <a href="https://www.openstreetmap.fr/">OSM France</a> · Hatlar: İBB Açık Veri',
      }).addTo(map);
      state.tiles = "hot"; // test için
    });
    termLayer = L.layerGroup().addTo(map);
    variantLayer = L.layerGroup().addTo(map);
    for (const l of state.lines) {
      const main = l.variants.find((v) => v.main) || l.variants[0];
      l.layer = L.polyline(main.paths, { renderer, weight: 2, color: "#5f7d6c", opacity: 0.5 }).addTo(map);
      l.layer.bindTooltip(() => `<b>${esc(l.no)}</b> ${esc(l.name)}<br>Sıra ${l.rank} · Puan ${fmt(l.score)}`, { sticky: true });
      l.layer.on("click", () => { if (!state.picking) select(l.id, false); }); // halk.js haritadan nokta seçerken hat açılmaz
    }
  }

  function paintMap() {
    const chosen = new Set(state.ranked.slice(0, state.topN).map((l) => l.id));
    const terms = new Set();
    for (const l of state.lines) {
      const on = chosen.has(l.id);
      const sel = state.selected === l.id;
      const cmp = !sel && state.cmp.includes(l.id);
      l.layer.setStyle({ color: sel ? SEL_COLOR : cmp ? cmpColor(l.id) : on ? "#0b8a43" : "#5f7d6c", weight: sel || cmp ? 5 : on ? 3.2 : 1.6, opacity: sel || cmp ? 1 : on ? 0.95 : 0.5 });
      if (on || sel || cmp) l.layer.bringToFront();
      if (on) l.terminals.forEach((t) => terms.add(t));
    }
    termLayer.clearLayers();
    for (const t of terms) {
      const tm = state.terminals[t];
      L.circleMarker([tm.lat, tm.lon], { renderer, radius: 5, color: "#fff", weight: 2, fillColor: "#e08a00", fillOpacity: 1 })
        .bindTooltip(`Son durak · ${tm.lines} hat kullanıyor`)
        .addTo(termLayer);
    }
  }

  // ---------- Arayüz ----------
  function renderKpis() {
    const lines = state.lines;
    const fleet = (state.fleet.minibus || 0) + (state.fleet.dolmus || 0);
    const saved = lines.reduce((s, l) => s + l.saved, 0);
    const lo = lines.reduce((s, l) => s + l.savedLo, 0), hi = lines.reduce((s, l) => s + l.savedHi, 0);
    const km = lines.reduce((s, l) => s + l.km, 0);
    $("kpis").innerHTML = [
      [fmt(lines.length), "hat"],
      [fmt(km), "km güzergâh"],
      [fmt(fleet), `ruhsatlı araç (İBB, ${state.fleetYear || ""})`],
      [fmt(saved / 1000, 1) + " bin ton", `tahmini CO₂/yıl, hepsi elektrikli olursa (aralık ${fmt(lo / 1000)}-${fmt(hi / 1000)} bin ton)`],
    ].map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join("");
  }

  function renderScenario() {
    const top = state.ranked.slice(0, state.topN);
    const sum = (f) => top.reduce((s, l) => s + f(l), 0);
    const shared = plugsFor(top), alone = sum((l) => l.plugs);
    const invest = (shared.plugs * state.p.chargerCost + sum((l) => l.vehicles) * state.p.vehicleExtra) * 1e6;
    const saving = sum((l) => l.fuelSaving);
    $("topNLabel").textContent = state.topN;
    $("scenarioOut").innerHTML = [
      [fmt(sum((l) => l.saved)) + " ton", "CO₂ önlenir (yılda)"],
      [fmt(sum((l) => l.dieselL) / 1e6, 1) + " milyon L", "dizel yakılmaz (yılda)"],
      [fmt(sum((l) => l.vehicles)), "araç elektrikli olur"],
      [fmt(shared.plugs), `şarj noktası, ${fmt(shared.terminals)} son durakta`],
      [fmtTL(invest), "yatırım"],
      [fmtYears(saving > 0 ? invest / saving : Infinity), "yakıt tasarrufuyla geri ödeme"],
    ].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join("");
    const years = (f) => fmtYears(f > 0 ? invest / f : Infinity);
    $("scenarioNote").innerHTML = `Bütün değerler tahmindir ve aşağıdaki varsayımlara bağlıdır. <b>Aralık:</b> elektrikli araç %30 fazla tüketirse yılda ${fmt(sum((l) => l.savedLo))} ton CO₂ ve ${years(sum((l) => l.fuelLo))} geri ödeme; dizel araç %40 fazla yakıyorsa ${fmt(sum((l) => l.savedHi))} ton ve ${years(sum((l) => l.fuelHi))}. Önlenen CO₂, yaklaşık ${fmt(sum((l) => l.saved) / CAR_TON_CO2_PER_YEAR)} otomobilin bir yıllık egzozuna denk.` +
      (alone > shared.plugs ? ` Hatlar tek tek kurulsaydı ${fmt(alone)} şarj noktası gerekirdi; ortak son duraklar ${fmt(alone - shared.plugs)} tanesini kazandırıyor.` : "");
  }

  function renderList() {
    const q = fold(state.query.trim());
    const rows = isBasit() ? state.ranked.slice(0, 10) // Basit görünüm: süzgeçler gizli, yalnızca ilk 10 hat
      : state.ranked.filter((l) => (state.filter === "all" || l.type === state.filter) && (state.ilce === "all" || l.ilce.includes(state.ilce)) && (!q || matchQ(l.key, q)));
    $("list").innerHTML = rows.map((l) => `<li data-id="${esc(l.id)}" class="${l.id === state.selected ? "active" : ""}" tabindex="0">
        <span class="rank">${l.rank}</span>
        <span class="nm"><span class="${l.rank <= state.topN ? "in" : ""}">${esc(l.no)} · ${esc(l.name)}</span><small>${TYPE_LABEL[l.type]} · ${fmt(l.km, 1)} km · ~${fmt(l.vehicles)} araç</small></span>
        <span class="score">${fmt(l.score)}</span></li>`).join("") || '<li style="grid-template-columns:1fr;cursor:default">Sonuç yok.</li>';
  }

  // Görünüm: Basit (arama, harita, hat sonucu, ilk 10 hat) ya da Ayrıntılı (her şey). Sınıfı index.html'deki küçük betik koyar.
  const root = document.documentElement;
  const isBasit = () => root.classList.contains("mod-basit");
  function setMode(m, save = true) {
    m = m === "ayrinti" ? "ayrinti" : "basit";
    root.classList.toggle("mod-basit", m === "basit");
    root.classList.toggle("mod-ayrinti", m === "ayrinti");
    if (save) { try { localStorage.setItem("yesilHat.mod", m); } catch (e) { /* depolama yok */ } }
    if (state.ranked) { renderList(); if (map) map.invalidateSize(); changed(); }
  }

  const VERDICT = {
    full: "Araç son durakta beklerken aldığı şarjla bir sonraki seferi çıkarabiliyor: gün boyu depoya dönmeden çalışır.",
    day: "Son durak şarjı tek başına yetmiyor, ama batarya günü tamamlıyor: gece depoda şarj yeterli.",
    midday: "Hat uzun: gün ortasında ek şarj molası ya da daha büyük batarya gerekir.",
  };

  // Yapay zekâ değerlendirmesi: data/yorumlar.json, varsayılan ayarlarla yazılmış metinler.
  const isDefault = () => [...PARAMS, ...COSTS, ...WEIGHTS].every((d) => state.p[d.key] === d.def);
  function aiNote(l) {
    const text = state.ai && state.ai.yorumlar && state.ai.yorumlar[l.no];
    if (!text) return "";
    const changed = !isDefault() || Object.keys(state.override).length > 0; // başka bir hatta girilen araç sayısı da sıralamayı değiştirir
    const note = changed
      ? `<b>Ayarları değiştirdin:</b> bu metin sitenin varsayılan ayarlarına göre yazıldı, yukarıdaki sayılarla uyuşmayabilir.`
      : `Sitenin varsayılan ayarlarına göre yazıldı.`;
    return `<div class="ai"><h3>Yapay zekâ değerlendirmesi</h3><p class="ai-text">${esc(text)}</p>
      <p class="ai-note${changed ? " changed" : ""}">Bu metin yapay zekâ destekli araçlarla yazıldı; hatalı olabilir. ${note}</p></div>`;
  }

  const kiyasQuery = (l) => {
    const nos = state.cmp.filter((id) => id !== l.id).map((id) => state.lines.find((x) => x.id === id)).filter(Boolean).map((x) => encodeURIComponent(x.no));
    return nos.length ? "&kiyas=" + nos.join(",") : "";
  };
  // Hattı açan bağlantıyı panoya kopyalar; pano yoksa bağlantıyı gösterir.
  function copyLink(l) {
    const url = location.origin + location.pathname + "?hat=" + encodeURIComponent(l.no) + kiyasQuery(l);
    const btn = $("btnLink"), out = $("linkOut");
    const done = () => { btn.textContent = "Kopyalandı"; setTimeout(() => { if (btn.isConnected) btn.textContent = "Bağlantıyı kopyala"; }, 1800); };
    const fallback = () => {
      let ok = false;
      try {
        const t = document.createElement("input");
        t.value = url; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
        document.body.appendChild(t); t.select(); ok = document.execCommand("copy"); t.remove();
      } catch (e) { ok = false; }
      if (ok) { done(); return; }
      out.hidden = false;
      out.innerHTML = `Kopyalanamadı, bağlantıyı elle kopyala: <a href="${esc(url)}">${esc(url)}</a>`;
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(done, fallback);
    else fallback();
  }

  // Yükseklik profili: güzergâhın en uzun parçası, 250 m aralıklı SRTM yükseklikleri.
  function elevSvg(l) {
    const e = l.elev;
    if (!e || e.length < 4) return "";
    const W = 320, H = 84, lo = Math.min(...e), hi = Math.max(...e), span = Math.max(20, hi - lo);
    const X = (i) => (i / (e.length - 1)) * W, Y = (v) => 6 + (1 - (v - lo) / span) * (H - 12);
    const line = e.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");
    return `<figure class="elev"><figcaption>Yükseklik profili <small>en alçak ${fmt(lo)} m · en yüksek ${fmt(hi)} m</small></figcaption>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Güzergâh boyunca yükseklik: en alçak ${fmt(lo)} metre, en yüksek ${fmt(hi)} metre"><path d="${line} L${W} ${H} L0 ${H} Z" fill="#cfe9da"/><path d="${line}" fill="none" stroke="#0b8a43" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
      <small class="elev-x"><span>başlangıç</span><span>${fmt((e.length - 1) * 0.25, 1)} km</span></small></figure>`;
  }

  // Basit görünümdeki hat sonucu: sıra, tek cümle, otomobil karşılığı, paylaşma düğmeleri.
  function ozet(l) {
    const N = state.lines.length, url = location.origin + location.pathname + "?hat=" + encodeURIComponent(l.no);
    const where = l.rank <= 20 ? "İlk 20 hat arasında: önce elektrikli olması gerekenlerden." : l.rank <= N / 2 ? "Sıralamanın ilk yarısında." : "Sıralamanın ikinci yarısında: önce başka hatların geçmesi daha çok işe yarar.";
    const cars = Math.max(1, Math.round(l.saved / CAR_TON_CO2_PER_YEAR));
    const gain = l.saved > 0
      ? `Bu hat elektrikli olursa yılda yaklaşık <b>${fmt(l.saved)} ton CO₂</b> (karbondioksit) önlenir. Bu, yaklaşık <b>${fmt(cars)} otomobilin</b> bir yılda çıkardığı kadardır.`
      : "Seçili ayarlarla bu hatta CO₂ kazancı çıkmıyor.";
    const wa = "https://wa.me/?text=" + encodeURIComponent(`${l.no} ${l.name} hattı, elektrikliye geçişte ${N} hat içinde ${l.rank}. sırada. Senin hattın kaçıncı? ${url}`);
    return `<div class="ozet only-basit">
        <p class="ozet-sira"><b>${l.rank}.</b> <span>sırada<small>${N} hat içinde</small></span></p>
        <p class="ozet-yer">${where}</p>
        <p class="ozet-yazi">${gain}</p>
        <p class="ozet-not">Elektrikli minibüsün egzozu yoktur; sokağa duman bırakmaz. Sayılar bir öğrenci projesinin tahminidir.</p>
        <div class="ozet-btn">
          <a class="wa" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp'ta paylaş</a>
          <button type="button" id="btnCardB">Hat kartını indir</button>
          <button type="button" id="btnAyrinti">Ayrıntıları gör</button>
        </div>
      </div>`;
  }

  function renderDetail() {
    const box = $("detail");
    const l = state.lines.find((x) => x.id === state.selected);
    if (!l) { box.hidden = true; document.dispatchEvent(new CustomEvent("yesilhat:detail")); return; }
    box.hidden = false;
    box.innerHTML = `<button class="close" type="button" aria-label="Kapat">×</button>
      <h2>${esc(l.no)} · ${esc(l.name)}</h2>
      ${ozet(l)}
      <p class="sub">${TYPE_LABEL[l.type]} · Öncelik sırası ${l.rank} / ${state.lines.length} · Puan ${fmt(l.score)} / 100${l.ilce.length ? "<br>Geçtiği ilçeler: " + esc(l.ilce.join(", ")) : ""}</p>
      <div class="facts">
        <div><span>Hat uzunluğu</span><b>${fmt(l.km, 1)} km</b></div>
        <div><span>${state.override[l.id] ? "Araç (senin girdiğin)" : "Tahmini araç"}</span><b>${fmt(l.vehicles)}</b></div>
        <div><span>Araç başına günlük sefer</span><b>${fmt(l.tripsPerDay)}</b></div>
        <div><span>Bir seferin enerjisi</span><b>${fmt(l.km * l.kwhKm, 1)} kWh</b></div>
        <div><span>Yılda yakılan dizel</span><b>${fmt(l.dieselL)} L</b></div>
        <div><span>Yılda önlenecek CO₂</span><b>${fmt(l.saved)} ton</b></div>
        <div><span>Hat üzerindeki durak</span><b>${l.stops ? fmt(l.stops) : "veri yok"}</b></div>
        <div><span>Son durağı kullanan başka hat</span><b>${l.others}</b></div>
        <div><span>Km başına tırmanış</span><b>${fmt(l.climbUsed, 1)} m${l.km < SHORT_LINE_KM ? " (ortanca)" : ""}</b></div>
        <div><span>Yakındaki NO₂ ölçümü</span><b>${!state.air ? "veri yok" : l.air ? fmt(l.air.no2, 1) + " µg/m³" : "2 km içinde istasyon yok"}</b></div>
        <div><span>Şarj noktası (tek başına)</span><b>${fmt(l.plugs)}</b></div>
        <div><span>Tahmini yatırım</span><b>${fmtTL(l.invest)}</b></div>
        <div><span>Yıllık yakıt tasarrufu</span><b>${fmtTL(Math.max(0, l.fuelSaving))}</b></div>
      </div>
      ${elevSvg(l)}
      <p class="payback">Yakıt tasarrufuyla geri ödeme: <b>${fmtYears(l.payback)}</b></p>
      ${l.air ? `<p class="airnote">Güzergâha ${fmt(l.air.km, 1)} km uzaklıktaki ${esc(l.air.name)} istasyonunda yıllık NO₂ ortalaması ${fmt(l.air.no2, 1)} µg/m³${l.air.no2 > 40 ? "; bu, AB'nin 40 µg/m³ yıllık sınırının üstünde" : ""}. NO₂'nin başlıca kaynağı trafik egzozudur.</p>` : ""}
      <div class="bars">
        <div class="bar"><span>Şarj uyumu</span><i style="--v:${l.sCharge}%"></i><b>${fmt(l.sCharge)}</b></div>
        <div class="bar"><span>Ortak son durak</span><i style="--v:${l.sShare}%"></i><b>${fmt(l.sShare)}</b></div>
        <div class="bar"><span>Karbon etkisi</span><i style="--v:${l.sCarbon}%"></i><b>${fmt(l.sCarbon)}</b></div>
      </div>
      <p class="verdict">${VERDICT[l.chargeMode]}</p>
      <details class="terms"><summary>Bu terimler ne demek?</summary>
        <p><b>Şarj uyumu:</b> araç son durakta beklerken aldığı şarjla bir sonraki seferi çıkarabiliyor mu?</p>
        <p><b>Ortak son durak:</b> aynı son durağı kaç hat kullanıyor? Çok hat kullanıyorsa bir şarj noktası hepsine hizmet eder.</p>
        <p><b>Karbon etkisi:</b> hat elektrikli olursa yılda ne kadar karbondioksit (CO₂) önlenir?</p>
        <p><b>kWh:</b> elektrik enerjisi birimi; bir evin yaklaşık üç saatlik tüketimi 1 kWh'tir.</p>
        <p><b>NO₂ (µg/m³):</b> egzozdan çıkan azot dioksit gazının havadaki miktarı; yüksek olması kirli hava demektir.</p>
        <p><b>Km başına tırmanış:</b> hattın her kilometresinde toplam kaç metre yokuş çıkıldığı.</p>
      </details>
      ${aiNote(l)}
      <div class="vehbox">
        <label for="vehIn">Araç sayısı tahmindir (durak sayısından). Gerçek sayıyı biliyorsan gir:</label>
        <span><input type="number" id="vehIn" min="1" max="999" step="1" placeholder="${l.vehEst}" value="${state.override[l.id] || ""}" inputmode="numeric"><button type="button" id="vehOk">Uygula</button>${state.override[l.id] ? '<button type="button" id="vehReset">Tahmine dön</button>' : ""}</span>
        <small id="vehErr" hidden>1 ile 999 arasında bir tam sayı gir.</small>
      </div>
      <div class="actions">
        <button type="button" id="btnCompare"${!state.cmp.includes(l.id) && state.cmp.length >= CMP_MAX ? " disabled" : ""}>${state.cmp.includes(l.id) ? "Karşılaştırmadan çıkar" : state.cmp.length >= CMP_MAX ? "Karşılaştırma dolu (4 hat)" : "Karşılaştırmaya ekle"}</button>
        <button type="button" id="btnCard">Hat kartını indir / paylaş</button>
        <button type="button" id="btnStory">Hikâye kartı (9:16)</button>
        <button type="button" id="btnLink">Bağlantıyı kopyala</button>
        <button type="button" id="btnMap" class="only-phone">Haritada gör</button>
      </div>
      <p class="linkout" id="linkOut" hidden></p>`;
    $("btnLink").onclick = () => copyLink(l);
    $("btnCardB").onclick = () => shareCard(l);
    $("btnAyrinti").onclick = () => { setMode("ayrinti"); $("detail").scrollIntoView({ block: "start" }); };
    $("btnMap").onclick = () => $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    box.querySelector(".close").onclick = () => select(null);
    $("btnCompare").onclick = () => { if (state.cmp.includes(l.id)) unpin(l.id); else pin(l.id); paintMap(); renderDetail(); renderCompare(); };
    $("btnCard").onclick = () => shareCard(l);
    $("btnStory").onclick = () => shareCard(l, true);
    const setVeh = (v) => { if (v) state.override[l.id] = v; else delete state.override[l.id]; refresh(); };
    $("vehOk").onclick = () => { const v = Math.round(Number($("vehIn").value)); if (v >= 1 && v <= 999) setVeh(v); else $("vehErr").hidden = false; };
    $("vehIn").onkeydown = (e) => { if (e.key === "Enter") $("vehOk").click(); };
    if ($("vehReset")) $("vehReset").onclick = () => setVeh(0);
    document.dispatchEvent(new CustomEvent("yesilhat:detail")); // halk.js: bugünün havası, benim payım, talep
  }

  // İlçe tablosu: filtreyle aynı kural, bir hat geçtiği her ilçede sayılır.
  function renderDistricts() {
    const by = new Map();
    for (const l of state.lines) for (const d of l.ilce) {
      const r = by.get(d) || by.set(d, { name: d, lines: 0, saved: 0, best: l }).get(d);
      r.lines++; r.saved += l.saved;
      if (l.rank < r.best.rank) r.best = l;
    }
    const rows = [...by.values()].sort((a, b) => b.saved - a.saved);
    $("districts").innerHTML = `<thead><tr><th>İlçe</th><th>Hat</th><th>CO₂ (ton/yıl)</th><th>En uygun hat</th></tr></thead><tbody>${rows.map((r) =>
      `<tr data-ilce="${esc(r.name)}" tabindex="0" role="button" aria-pressed="${r.name === state.ilce}" class="${r.name === state.ilce ? "active" : ""}"><td>${esc(r.name)}</td><td>${r.lines}</td><td>${fmt(r.saved)}</td><td>${esc(r.best.no)} <small>${esc(r.best.name)} (${r.best.rank}.)</small></td></tr>`).join("")}</tbody>`;
  }

  function setDistrict(name, zoom = true) {
    state.ilce = name;
    $("ilceFilter").value = name;
    renderList();
    renderDistricts();
    if (zoom && name !== "all") {
      const inside = state.lines.filter((l) => l.ilce.includes(name));
      if (inside.length) map.fitBounds(L.featureGroup(inside.map((l) => l.layer)).getBounds(), { padding: [30, 30], maxZoom: 13 });
    }
  }

  function renderFind() {
    const q = fold($("find").value.trim()), out = $("findOut");
    if (!q) { out.hidden = true; out.innerHTML = ""; return; }
    const hits = state.ranked.filter((l) => matchQ(l.key, q))
      .sort((a, b) => (fold(b.no) === q) - (fold(a.no) === q)).slice(0, 6);
    out.hidden = false;
    out.innerHTML = hits.map((l) => `<li data-id="${esc(l.id)}" tabindex="0"><b>${esc(l.no)}</b> ${esc(l.name)}<small>${l.rank}. sırada · ${esc(l.ilce.join(", "))}</small></li>`).join("") || "<li class=\"none\">Bu adla bir minibüs ya da dolmuş hattı bulunamadı.</li>";
  }

  // [etiket, değer, biçim, büyük olan mı iyi (null: iyi-kötü yok)]
  const CMP_ROWS = [
    ["Öncelik sırası", (l) => l.rank, (v) => fmt(v), false],
    ["Puan", (l) => l.score, (v) => fmt(v), true],
    ["Şarj uyumu", (l) => l.sCharge, (v) => fmt(v), true],
    ["Ortak son durak", (l) => l.sShare, (v) => fmt(v), true],
    ["Karbon etkisi", (l) => l.sCarbon, (v) => fmt(v), true],
    ["Hat uzunluğu", (l) => l.km, (v) => fmt(v, 1) + " km", null],
    ["Km başına tırmanış", (l) => l.climbUsed, (v) => fmt(v, 1) + " m", false],
    ["Tahmini araç", (l) => l.vehicles, (v) => fmt(v), null],
    ["Önlenecek CO₂ (yıl)", (l) => l.saved, (v) => fmt(v) + " ton", true],
    ["Tahmini yatırım", (l) => l.invest, (v) => fmtTL(v), false],
    ["Geri ödeme", (l) => l.payback, (v) => fmtYears(v), false],
  ];

  // Karşılaştırılan hatlar: sabitlenenler, sonra (sabit değilse) seçili hat.
  function compareLines() {
    const out = state.cmp.map((id) => state.lines.find((x) => x.id === id)).filter(Boolean).map((l) => ({ l, color: cmpColor(l.id), pinned: true }));
    const b = state.lines.find((x) => x.id === state.selected);
    if (b && !state.cmp.includes(b.id)) out.push({ l: b, color: SEL_COLOR, pinned: false });
    return out;
  }

  function renderCompare() {
    const box = $("compare");
    const cols = compareLines();
    if (!state.cmp.length) { box.hidden = true; return; }
    box.hidden = false;
    const head = `<button class="close" type="button" aria-label="Karşılaştırmayı kapat">×</button><h2>Karşılaştırma</h2>`;
    const room = CMP_MAX - state.cmp.length;
    const hint = room > 0 ? `Listeden ya da haritadan başka bir hat seçip "Karşılaştırmaya ekle" dersen o da tabloya girer (${room} yer daha var).` : "En çok 4 hat sabitlenir; yenisini eklemek için birini çıkar.";
    if (cols.length < 2) {
      box.innerHTML = `${head}<p class="note"><b>${esc(cols[0].l.no)}</b> · ${esc(cols[0].l.name)} sabitlendi. Karşılaştırmak için listeden ya da haritadan ikinci bir hat seç.</p>`;
    } else {
      const sw = (c) => `<i class="cmp-sw" style="background:${c.color}"></i>`;
      // Bir satırda en iyi değer: hepsi aynıysa işaretlenmez.
      const best = (get, hi) => {
        const vs = cols.map((c) => get(c.l));
        if (hi === null || vs.every((v) => v === vs[0])) return null;
        return hi ? Math.max(...vs) : Math.min(...vs);
      };
      const table = `<div class="cmp-wrap"><table class="cmp cmp-n"><thead><tr><th></th>${cols.map((c) =>
        `<th>${sw(c)}${esc(c.l.no)}<small class="cmp-nm">${esc(c.l.name)}</small>${c.pinned ? `<button type="button" class="cmp-x" data-id="${esc(c.l.id)}" aria-label="${esc(c.l.no)} hattını karşılaştırmadan çıkar">×</button>` : `<small>seçili</small>`}</th>`).join("")}</tr></thead><tbody>${CMP_ROWS.map(([label, get, show, hi]) => {
          const top = best(get, hi);
          return `<tr><td>${label}</td>${cols.map((c) => `<td class="${top !== null && get(c.l) === top ? "win" : ""}">${show(get(c.l))}</td>`).join("")}</tr>`;
        }).join("")}</tbody></table></div>`;
      // Grafik: her gösterge kendi ölçeğinde; çubuk o göstergedeki en büyük değere göre çizilir.
      const chart = CMP_ROWS.map(([label, get, show]) => {
        const vs = cols.map((c) => get(c.l)), max = Math.max(...vs.filter(isFinite), 0) || 1;
        return `<div class="cmp-m"><h4>${label}</h4>${cols.map((c, i) => {
          const v = vs[i], w = isFinite(v) ? Math.max(0, (v / max) * 100) : 0;
          return `<div class="cmp-r" title="${esc(c.l.no)} ${esc(c.l.name)} · ${label}: ${esc(show(v))}"><span class="cmp-no">${esc(c.l.no)}</span><span class="cmp-track"><i style="width:${w.toFixed(1)}%;background:${c.color}"></i></span><b>${show(v)}</b></div>`;
        }).join("")}</div>`;
      }).join("");
      box.innerHTML = `${head}${table}
      <p class="note">Yeşil yazılan değer o satırda en iyi olandır. ${hint}</p>
      <ul class="cmp-legend">${cols.map((c) => `<li>${sw(c)}<b>${esc(c.l.no)}</b> ${esc(c.l.name)}</li>`).join("")}</ul>
      <h3>Grafik</h3>
      <div class="cmp-chart" role="img" aria-label="Karşılaştırılan hatların göstergeleri çubuk grafik olarak; aynı değerler yukarıdaki tabloda da var">${chart}</div>
      <p class="note">Her göstergenin ölçeği ayrıdır: çubuk, o göstergede en yüksek değere sahip hatta tam uzunluktadır. Sırada ve geri ödemede kısa çubuk daha iyidir.</p>`;
      box.querySelectorAll(".cmp-x").forEach((x) => (x.onclick = () => { unpin(x.dataset.id); paintMap(); renderDetail(); renderCompare(); }));
    }
    box.querySelector(".close").onclick = () => { state.compare = null; paintMap(); renderDetail(); renderCompare(); };
  }

  // Paylaşılabilir hat kartı: 1080x1350 PNG. Harita karosu kullanmaz, güzergâh çizgisi veriden çizilir.
  function drawCard(l) {
    const W = 1080, H = 1350, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    if (!g.roundRect) g.roundRect = (x, y, w, h) => g.rect(x, y, w, h); // eski tarayıcılar
    const font = (px, w = 400) => (g.font = `${w} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`);
    g.fillStyle = "#f5f8f6"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#0b8a43"; g.fillRect(0, 0, W, 150);
    g.fillStyle = "#fff"; font(54, 700); g.fillText("Yeşil Hat", 70, 82);
    font(28); g.fillText("Hangi hat önce elektriklensin?", 70, 124);

    g.fillStyle = "#17231c"; font(92, 800); g.fillText(l.no, 70, 290);
    font(36, 600); g.fillStyle = "#5d6b63";
    const rowsOut = []; let cur = "";
    for (const w of l.name.split(" ")) {
      if (cur && g.measureText(cur + " " + w).width > W - 140) { rowsOut.push(cur); cur = w; } else cur = cur ? cur + " " + w : w;
    }
    rowsOut.push(cur);
    rowsOut.slice(0, 2).forEach((t, i) => g.fillText(i === 1 && rowsOut.length > 2 ? t + "…" : t, 70, 350 + i * 46));

    const box = { x: 70, y: 430, w: W - 140, h: 420 };
    g.fillStyle = "#fff"; g.strokeStyle = "#dfe6e1"; g.lineWidth = 2;
    g.beginPath(); g.roundRect(box.x, box.y, box.w, box.h, 28); g.fill(); g.stroke();
    const main = l.variants.find((v) => v.main) || l.variants[0];
    const pts = main.paths.flat();
    const lat0 = pts.reduce((s, q) => s + q[0], 0) / pts.length, kx = Math.cos((lat0 * Math.PI) / 180);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const q of pts) { const x = q[1] * kx; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, q[0]); maxY = Math.max(maxY, q[0]); }
    const pad = 50, sc = Math.min((box.w - 2 * pad) / (maxX - minX || 1e-6), (box.h - 2 * pad) / (maxY - minY || 1e-6));
    const ox = box.x + (box.w - (maxX - minX) * sc) / 2, oy = box.y + (box.h - (maxY - minY) * sc) / 2;
    const P = (q) => [ox + (q[1] * kx - minX) * sc, oy + (maxY - q[0]) * sc];
    g.strokeStyle = "#0b8a43"; g.lineWidth = 9; g.lineJoin = g.lineCap = "round";
    for (const seg of main.paths) { g.beginPath(); seg.forEach((q, i) => { const [x, y] = P(q); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); }
    for (const seg of main.paths) for (const q of [seg[0], seg[seg.length - 1]]) {
      const [x, y] = P(q);
      g.beginPath(); g.arc(x, y, 15, 0, 2 * Math.PI); g.fillStyle = "#e08a00"; g.fill(); g.lineWidth = 5; g.strokeStyle = "#fff"; g.stroke();
    }

    g.fillStyle = "#06592b"; font(150, 800); g.fillText(l.rank + ".", 70, 1030);
    const rw = g.measureText(l.rank + ".").width;
    g.fillStyle = "#17231c"; font(40, 600); g.fillText("sırada", 70 + rw + 24, 975);
    g.fillStyle = "#5d6b63"; font(30); g.fillText(`${state.lines.length} hat içinde elektrikliye geçiş önceliği`, 70 + rw + 24, 1022);

    [[fmt(l.score) + " / 100", "puan"], [fmt(l.saved) + " ton", "CO₂ önlenir (yılda)"], [fmtYears(l.payback), "geri ödeme"]].forEach(([b, s], i) => {
      const x = 70 + i * 320;
      g.fillStyle = "#e6f4ec"; g.beginPath(); g.roundRect(x, 1090, 300, 130, 22); g.fill();
      g.fillStyle = "#06592b"; font(42, 700); g.fillText(b, x + 22, 1150);
      g.fillStyle = "#5d6b63"; font(24); g.fillText(s, x + 22, 1192);
    });
    g.fillStyle = "#5d6b63"; font(24);
    const local = !location.hostname || location.hostname === "localhost" || location.hostname.startsWith("127.");
    g.fillText("Tahmini değerlerdir · Veri: İBB Açık Veri" + (local ? "" : " · " + location.host), 70, 1290);
    return c;
  }

  // Hikâye boyutu (1080x1920): aynı kart, altında yükseklik profili ve site adresi. Üstte ve altta
  // Instagram'ın kendi düğmeleri için boşluk bırakılır.
  function drawStory(l) {
    const W = 1080, H = 1920, TOP = 170, c = document.createElement("canvas");
    c.width = W; c.height = H;
    const g = c.getContext("2d");
    if (!g.roundRect) g.roundRect = (x, y, w, h) => g.rect(x, y, w, h);
    const font = (px, w = 400) => (g.font = `${w} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`);
    g.fillStyle = "#f5f8f6"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#0b8a43"; g.fillRect(0, 0, W, TOP);
    g.drawImage(drawCard(l), 0, 0, W, 1250, 0, TOP, W, 1250); // kartın alt yazısı hariç
    let y = TOP + 1262;
    const e = l.elev;
    if (e && e.length >= 4) {
      const box = { x: 70, y, w: W - 140, h: 170 }, lo = Math.min(...e), hi = Math.max(...e), span = Math.max(20, hi - lo);
      g.fillStyle = "#fff"; g.strokeStyle = "#dfe6e1"; g.lineWidth = 2;
      g.beginPath(); g.roundRect(box.x, box.y, box.w, box.h, 22); g.fill(); g.stroke();
      const X = (i) => box.x + 24 + (i / (e.length - 1)) * (box.w - 48), Y = (v) => box.y + 56 + (1 - (v - lo) / span) * (box.h - 76);
      g.beginPath(); e.forEach((v, i) => (i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v))));
      g.strokeStyle = "#0b8a43"; g.lineWidth = 5; g.lineJoin = "round"; g.stroke();
      g.lineTo(X(e.length - 1), box.y + box.h - 16); g.lineTo(X(0), box.y + box.h - 16); g.closePath(); g.fillStyle = "rgba(11,138,67,.18)"; g.fill();
      g.fillStyle = "#5d6b63"; font(24); g.fillText(`Yükseklik: en alçak ${fmt(lo)} m · en yüksek ${fmt(hi)} m`, box.x + 24, box.y + 38);
      y += box.h + 20;
    }
    g.fillStyle = "#17231c"; font(40, 700); g.fillText("Senin hattın kaçıncı sırada?", 70, y + 50);
    const local = !location.hostname || location.hostname === "localhost" || location.hostname.startsWith("127.");
    g.fillStyle = "#06592b"; font(32, 600); g.fillText(local ? "yesilhatsa.github.io/yesil-hat" : location.host + location.pathname.replace(/\/$/, ""), 70, y + 98);
    g.fillStyle = "#5d6b63"; font(22); g.fillText("Tahmini değerlerdir · Veri: İBB Açık Veri", 70, y + 138);
    return c;
  }

  function shareCard(l, story = false) {
    (story ? drawStory(l) : drawCard(l)).toBlob((blob) => {
      const name = `yesil-hat-${l.no}${story ? "-hikaye" : ""}.png`;
      const file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && window.matchMedia("(max-width: 860px)").matches) {
        navigator.share({ files: [file], title: "Yeşil Hat", text: `${l.no} ${l.name} hattı ${state.lines.length} hat içinde ${l.rank}. sırada.` }).catch(() => {});
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
  }

  function select(id, pan = true, animate = true) {
    state.selected = id; // kapatmak için karttaki × düğmesi
    variantLayer.clearLayers();
    const l = state.lines.find((x) => x.id === state.selected);
    if (l) {
      l.variants.filter((v) => !v.main).forEach((v) => L.polyline(v.paths, { renderer, weight: 2, color: "#e08a00", opacity: 0.45, dashArray: "4 5", interactive: false }).addTo(variantLayer));
      if (pan) {
        const bounds = l.layer.getBounds();
        state.lines.forEach((x) => { if (x.id !== l.id && state.cmp.includes(x.id)) bounds.extend(x.layer.getBounds()); }); // karşılaştırılan hatlar da görünsün
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14, animate });
      }
    }
    paintMap();
    renderDetail();
    renderCompare();
    renderList();
    if (l && animate && window.matchMedia("(max-width: 860px)").matches) $("detail").scrollIntoView({ behavior: animate ? "smooth" : "auto", block: "start" });
  }

  function refresh() {
    compute();
    renderKpis();
    paintMap(); renderScenario();
    renderList();
    renderDetail();
    renderCompare();
    renderDistricts();
    changed();
  }
  const changed = () => document.dispatchEvent(new CustomEvent("yesilhat:change")); // ek dosyalar (son durak tablosu) için

  let refreshQueued = false;
  function buildControls() {
    const make = (d, isWeight) => {
      const min = isWeight ? 0 : d.min, max = isWeight ? 100 : d.max, step = isWeight ? 5 : d.step;
      const digits = String(step).includes(".") ? String(step).split(".")[1].length : 0;
      const show = (v) => fmt(v, digits) + (isWeight ? "" : " " + d.unit);
      return `<div class="param"><label for="p_${d.key}"><span>${d.label}</span><output id="o_${d.key}">${show(state.p[d.key])}</output></label>
        <input type="range" id="p_${d.key}" data-key="${d.key}" data-digits="${digits}" data-unit="${isWeight ? "" : d.unit}" min="${min}" max="${max}" step="${step}" value="${state.p[d.key]}"></div>`;
    };
    $("params").innerHTML = PARAMS.map((d) => make(d, false)).join("");
    $("costs").innerHTML = COSTS.map((d) => make(d, false)).join("");
    $("weights").innerHTML = WEIGHTS.map((d) => make(d, true)).join("");
    document.querySelectorAll(".param input").forEach((el) => el.addEventListener("input", () => {
      state.p[el.dataset.key] = Number(el.value);
      $("o_" + el.dataset.key).textContent = fmt(Number(el.value), Number(el.dataset.digits)) + (el.dataset.unit ? " " + el.dataset.unit : "");
      if (!refreshQueued) { refreshQueued = true; requestAnimationFrame(() => { refreshQueued = false; refresh(); }); }
    }));
    $("reset").onclick = () => { [...PARAMS, ...COSTS, ...WEIGHTS].forEach((d) => (state.p[d.key] = d.def)); buildControls(); refresh(); };
  }

  function bind() {
    $("topN").max = state.lines.length;
    $("topN").addEventListener("input", (e) => { state.topN = Number(e.target.value); paintMap(); renderScenario(); renderList(); changed(); });
    $("typeFilter").addEventListener("change", (e) => { state.filter = e.target.value; renderList(); });
    $("search").addEventListener("input", (e) => { state.query = e.target.value; renderList(); });
    const names = [...new Set(state.lines.flatMap((l) => l.ilce))].sort((a, b) => a.localeCompare(b, "tr"));
    $("ilceFilter").innerHTML = `<option value="all">Tüm ilçeler</option>` + names.map((n) => `<option>${esc(n)}</option>`).join("");
    $("ilceFilter").addEventListener("change", (e) => setDistrict(e.target.value));
    const pickDistrict = (e) => { const tr = e.target.closest("tr[data-ilce]"); if (tr) setDistrict(tr.dataset.ilce === state.ilce ? "all" : tr.dataset.ilce); };
    $("districts").addEventListener("click", pickDistrict);
    $("districts").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickDistrict(e); } });
    $("airToggle").addEventListener("change", (e) => {
      if (!airLayer) return;
      if (e.target.checked) airLayer.addTo(map); else airLayer.remove();
      $("airLegend").hidden = !e.target.checked;
    });
    $("find").addEventListener("input", renderFind);
    // Önce sonuç listesi kapanır, sonra hat açılır: liste kapanırken sayfa kaymasın, kart başından görünsün.
    const pickFound = (e) => {
      const li = e.target.closest("li[data-id]"); if (!li) return;
      const id = li.dataset.id;
      $("find").value = ""; renderFind(); $("find").blur();
      if (state.selected !== id) select(id);
      else if (window.matchMedia("(max-width: 860px)").matches) $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    $("findOut").addEventListener("click", pickFound);
    $("findOut").addEventListener("keydown", (e) => { if (e.key === "Enter") pickFound(e); });
    $("find").addEventListener("keydown", (e) => { if (e.key === "Enter") { const first = $("findOut").querySelector("li[data-id]"); if (first) first.click(); } });
    $("modBtn").onclick = () => { setMode(isBasit() ? "ayrinti" : "basit"); window.scrollTo(0, 0); };
    document.querySelectorAll("button[data-mod]").forEach((b) => (b.onclick = () => { setMode(b.dataset.mod); window.scrollTo(0, 0); }));
    const pick = (e) => { const li = e.target.closest("li[data-id]"); if (li) select(li.dataset.id); };
    $("list").addEventListener("click", pick);
    $("list").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
  }

  // Karşılama kutusu: kapatılınca localStorage'da hatırlanır, depolama yoksa yalnızca bu oturumda gizlenir.
  const WELCOME_KEY = "yesilHat.welcome";
  (function welcome() {
    const box = $("welcome");
    if (!box) return;
    let seen = false;
    try { seen = localStorage.getItem(WELCOME_KEY) === "1"; } catch (e) { /* depolama yok */ }
    box.hidden = seen;
    $("welcomeOk").onclick = () => {
      box.hidden = true;
      try { localStorage.setItem(WELCOME_KEY, "1"); } catch (e) { /* depolama yok */ }
    };
  })();

  if (!window.L) {
    $("list").innerHTML = '<li style="grid-template-columns:1fr;cursor:default">Harita kütüphanesi yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.</li>';
    return;
  }
  fetch("data/routes.json")
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => {
      state.lines = data.lines;
      // Kaynak veride bazı tireler "?" olarak bozulmuş.
      state.lines.forEach((l) => (l.ilce = l.ilce || []));
      state.lines.forEach((l) => (l.name = titleTr(l.name.replace(/\s*\?\s*/g, " - ").replace(/\s+/g, " ").trim())));
      // Arama anahtarı: numara, güzergâh adı, ilçeler ve güzergâh çeşitlerinin adları (semt ve son durak sözcükleri). Tireler boşluk sayılır.
      state.lines.forEach((l) => (l.key = fold([l.no, l.name, ...l.ilce, ...new Set(l.variants.map((v) => v.name || ""))].join(" ")).replace(/[-–.,:()\/]+/g, " ").replace(/\s+/g, " ")));
      const climbs = state.lines.filter((l) => l.km >= SHORT_LINE_KM).map((l) => l.climb || 0).sort((a, b) => a - b);
      state.medianClimb = climbs[Math.floor(climbs.length / 2)] || 0;
      state.terminals = data.terminals;
      state.fleet = { minibus: (data.fleet["Minibüs"] || {}).count, dolmus: (data.fleet["Taksi Dolmuş"] || {}).count };
      state.fleetYear = (data.fleet["Minibüs"] || {}).year;
      document.querySelectorAll(".n-lines").forEach((el) => (el.textContent = state.lines.length));
      document.querySelectorAll(".n-mb").forEach((el) => (el.textContent = state.lines.filter((l) => l.type === "minibus").length));
      document.querySelectorAll(".n-td").forEach((el) => (el.textContent = state.lines.filter((l) => l.type === "dolmus").length));
      compute();
      initMap();
      buildControls();
      bind();
      setMode(isBasit() ? "basit" : "ayrinti", false);
      refresh();
      // Paylaşılabilir bağlantı: ?hat=C50 bir hattı açar, ?n=30 senaryodaki hat sayısını ayarlar.
      const qs = new URLSearchParams(location.search);
      const n = Number(qs.get("n"));
      if (Number.isInteger(n) && n >= 1 && n <= state.lines.length) { state.topN = n; $("topN").value = n; paintMap(); renderScenario(); renderList(); }
      const hat = qs.get("hat");
      const byNo = (v) => v && state.lines.find((l) => fold(l.no) === fold(v) || l.id === v);
      const found = byNo(hat);
      if (hat && !found) { $("findOut").hidden = false; $("findOut").innerHTML = `<li class="none">Bağlantıdaki "${esc(hat.slice(0, 40))}" hattı bulunamadı. Hat numarasını ya da semtini yukarıya yazabilirsin.</li>`; }
      const ilce = qs.get("ilce"); // ?ilce=Kadıköy
      const ilceName = ilce && state.lines.flatMap((l) => l.ilce).find((d) => fold(d) === fold(ilce));
      if (ilceName) setDistrict(ilceName, false);
      // ?hat=C50&kiyas=A31 iki hattı, ?hat=C50&kiyas=A31,B12 daha fazlasını karşılaştırır (en çok 4 sabit hat)
      (qs.get("kiyas") || "").split(",").map((v) => byNo(v.trim())).filter(Boolean).forEach((l) => pin(l.id));
      const pinned = state.cmp.length > 0;
      if (found) select(found.id, true, false);
      else if (pinned) { paintMap(); renderCompare(); }
      else if (location.hash.length > 1) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }
      window.__yesilHatCard = drawCard; window.__yesilHatStory = drawStory; // test için
      // Ek dosyaların (tur, harita animasyonu, soru kutusu, grafikler) kullandığı arayüz.
      const defs = [...PARAMS, ...COSTS];
      window.yesilHat = {
        state, map, select, setDistrict, refresh, plugsFor, fold, fmt, fmtTL, fmtYears, chargeEff: CHARGE_EFF, pin, unpin, setMode, isBasit, carTon: CAR_TON_CO2_PER_YEAR, dieselKg: DIESEL_KG_CO2_PER_L,
        params: defs.map((d) => ({ key: d.key, label: d.label, unit: d.unit, min: d.min, max: d.max, step: d.step, def: d.def })),
        setTopN(n) { n = Math.max(1, Math.min(state.lines.length, Math.round(n))); state.topN = n; $("topN").value = n; paintMap(); renderScenario(); renderList(); changed(); },
        setParam(key, value) {
          const d = defs.find((x) => x.key === key);
          if (!d || !isFinite(value)) return false;
          state.p[key] = Math.max(d.min, Math.min(d.max, Math.round(value / d.step) * d.step));
          buildControls(); refresh();
          return true;
        },
        resetParams() { $("reset").click(); },
        setType(t) { state.filter = ["minibus", "dolmus"].includes(t) ? t : "all"; $("typeFilter").value = state.filter; renderList(); },
        setAir(on) { const el = $("airToggle"); if (el.disabled) return false; el.checked = !!on; el.dispatchEvent(new Event("change")); return true; },
        visible() { return state.ranked.filter((l) => (state.filter === "all" || l.type === state.filter) && (state.ilce === "all" || l.ilce.includes(state.ilce))); },
      };
      document.dispatchEvent(new CustomEvent("yesilhat:ready"));
      window.__yesilHat = state; // test için
      fetch("data/air.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((air) => {
        attachAir(air);
        renderDetail();
        if (qs.get("hava") === "1") { $("airToggle").checked = true; $("airToggle").dispatchEvent(new Event("change")); }
      }).catch(() => { $("airToggle").closest("label").hidden = true; });
      // Yapay zekâ yorumları: dosya yoksa ya da bozuksa sessizce atlanır.
      fetch("data/yorumlar.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((ai) => {
        if (ai && ai.yorumlar) { state.ai = ai; renderDetail(); if ($("aiSrc")) $("aiSrc").hidden = false; }
      }).catch(() => {});
    })
    .catch((err) => { $("list").innerHTML = `<li style="grid-template-columns:1fr">Veri yüklenemedi (${esc(err.message)}).</li>`; });
})();
