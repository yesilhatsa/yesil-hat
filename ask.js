/* Yeşil Hat - soru kutusu (deneme).
   Bu bilgisayarda çalışan ince ayarlı model, Türkçe soruyu küçük bir komuta çevirir; hesabı ve cevabı site yapar.
   Model hiçbir sayı söylemez. Kutu yalnızca model sunucusuna ulaşılabilen bilgisayarda görünür:
   site yerelde açıldığında ya da adrese ?model=1 eklendiğinde (?model=0 kapatır). */
(function () {
  "use strict";
  const SERVER = "http://127.0.0.1:8770";
  const KEY = "yesilHat.model";
  const qs = new URLSearchParams(location.search);
  let forced = false;
  try {
    if (qs.get("model") === "1") localStorage.setItem(KEY, "1");
    if (qs.get("model") === "0") localStorage.removeItem(KEY);
    forced = localStorage.getItem(KEY) === "1";
  } catch (e) { forced = qs.get("model") === "1"; }
  const local = ["127.0.0.1", "localhost"].includes(location.hostname);
  if (!forced && !local) return; // halka açık sitede hiçbir istek atılmaz

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n, d = 0) => n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const EXAMPLES = ["Kadıköy'de en uygun hat hangisi?", "C50 ile A31'i karşılaştır", "Şarj gücü 120 kW olsa ilk 40 hat", "Motorin 110 lira olursa", "Ayarları sıfırla"];

  function timeout(ms) { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }

  document.addEventListener("yesilhat:ready", async () => {
    const api = window.yesilHat;
    let info = null;
    try { info = await (await fetch(SERVER + "/saglik", { signal: timeout(2500) })).json(); } catch (e) { info = null; }
    if (!info && !forced) return;

    const card = document.createElement("section");
    card.className = "card ask";
    card.innerHTML = `<label for="askIn">Haritaya soru sor <span class="ask-tag">deneme</span></label>
      <form id="askForm"><input type="text" id="askIn" maxlength="200" autocomplete="off" placeholder="Örnek: Kadıköy'de en uygun hat hangisi?"><button type="submit">Sor</button></form>
      <div class="ask-chips">${EXAMPLES.map((x) => `<button type="button" class="chip">${esc(x)}</button>`).join("")}</div>
      <div class="ask-out" id="askOut" aria-live="polite"></div>
      <p class="ask-note">Ekibin ince ayar yaptığı model soruyu komuta çevirir; sayıları model değil, sitenin hesabı üretir. Model yalnızca bu bilgisayarda çalışır.</p>`;
    const find = document.querySelector(".card.find");
    find.parentNode.insertBefore(card, find.nextSibling);
    const input = card.querySelector("#askIn"), out = card.querySelector("#askOut"), btn = card.querySelector("form button");
    if (!info) { out.innerHTML = `<p class="ask-err">Model sunucusuna ulaşılamadı. Bu bilgisayarda <b>model-sunucu.bat</b> dosyasını çalıştır, sonra sayfayı yenile.</p>`; input.disabled = btn.disabled = true; return; }

    // ---- Komutu uygula: her alan doğrulanır, tanınmayan alan yok sayılır ----
    const lineBy = (text) => {
      const q = api.fold(String(text)).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
      if (!q) return [];
      const exact = api.state.ranked.filter((l) => api.fold(l.no) === q);
      if (exact.length) return exact;
      const words = q.split(" ");
      return api.state.ranked.filter((l) => { const k = l.key || api.fold(l.no + " " + l.name); return words.every((w) => k.includes(w)); });
    };
    const districtBy = (text) => {
      const q = api.fold(String(text)).trim();
      return [...new Set(api.state.lines.flatMap((l) => l.ilce))].find((d) => api.fold(d) === q);
    };
    const lineText = (l) => `<b>${esc(l.no)}</b> ${esc(l.name)} (${l.rank}. sırada, ${fmt(l.score)} puan)`;

    // Soruda adı geçen ilçe: model ilçe adını yanlış yazarsa (eğitimde görmediği ad) sorudaki ad kullanılır.
    const districtIn = (text) => {
      const q = " " + api.fold(String(text)).replace(/[^a-z0-9]/g, " ") + " ";
      const hits = [...new Set(api.state.lines.flatMap((l) => l.ilce))].filter((d) => q.includes(" " + api.fold(d)));
      return hits.length === 1 ? hits[0] : null;
    };

    function apply(cmd, question = "") {
      const s = api.state, msgs = [];
      if (!cmd || typeof cmd !== "object" || Array.isArray(cmd) || cmd.anlasilmadi) {
        return ["Bunu haritayla ilgili bir soru olarak anlayamadım. Bir hat numarası, bir ilçe, hat sayısı ya da bir varsayım yazabilirsin; aşağıdaki örneklere bak."];
      }
      // Her soru temiz bir listeyle başlar: önceki sorunun ilçe, tür ve karşılaştırma seçimi taşınmaz. Varsayımlar ve hat sayısı kalır.
      if (s.ilce !== "all") api.setDistrict("all", false);
      if (s.filter !== "all") api.setType("hepsi");
      s.compare = null;
      if (cmd.sifirla === true) { api.resetParams(); msgs.push("Bütün varsayımlar ilk haline döndü."); }
      if (cmd.ayar && typeof cmd.ayar === "object") {
        for (const [k, v] of Object.entries(cmd.ayar)) {
          const d = api.params.find((x) => x.key === k);
          if (!d || typeof v !== "number" || !isFinite(v)) continue;
          api.setParam(k, v);
          const now = s.p[k];
          msgs.push(`${esc(d.label)}: <b>${fmt(now, String(d.step).includes(".") ? String(d.step).split(".")[1].length : 0)} ${esc(d.unit)}</b>` + (Math.abs(now - v) > 1e-9 ? ` (istenen ${fmt(v, 2)} izin verilen aralığın dışında)` : ""));
        }
      }
      if (typeof cmd.tur === "string") {
        const t = { minibus: "minibus", dolmus: "dolmus", hepsi: "all" }[cmd.tur];
        if (t) { api.setType(t); msgs.push(t === "all" ? "Bütün hat türleri listeleniyor." : `Yalnızca ${t === "minibus" ? "minibüs" : "dolmuş"} hatları listeleniyor.`); }
      }
      if (typeof cmd.ilce === "string") {
        const d = districtIn(question) || districtBy(cmd.ilce);
        if (d) { api.setDistrict(d); msgs.push(`${esc(d)} ilçesinden geçen ${api.visible().length} hat listelendi.`); }
        else msgs.push(`"${esc(cmd.ilce)}" adında, hattı olan bir ilçe bulunamadı.`);
      }
      if (typeof cmd.n === "number" && isFinite(cmd.n)) api.setTopN(cmd.n);
      if (typeof cmd.hava === "boolean") msgs.push(api.setAir(cmd.hava) ? (cmd.hava ? "Hava kalitesi (NO₂) katmanı açıldı." : "Hava kalitesi katmanı kapandı.") : "Hava kalitesi verisi yüklenemedi.");

      let target = null;
      if (typeof cmd.kiyas === "string") {
        const k = lineBy(cmd.kiyas)[0];
        if (k) s.compare = k.id; else msgs.push(`"${esc(cmd.kiyas)}" hattı bulunamadı.`);
      }
      if (typeof cmd.hat === "string") {
        const hits = lineBy(cmd.hat);
        if (hits.length) { target = hits[0]; if (hits.length > 1) msgs.push(`"${esc(cmd.hat)}" için ${hits.length} hat bulundu; sıralamada en üstteki açıldı.`); }
        else msgs.push(`"${esc(cmd.hat)}" hattı bulunamadı.`);
      } else if (typeof cmd.sec === "number" && Number.isInteger(cmd.sec)) {
        const list = api.visible();
        target = cmd.sec < 0 ? list[list.length + cmd.sec] : list[cmd.sec - 1];
        if (!target) msgs.push("Listede o sırada bir hat yok.");
      }
      if (target) {
        api.select(target.id, true, false);
        const cmp = s.lines.find((l) => l.id === s.compare && l.id !== target.id);
        msgs.push(cmp ? `${lineText(target)} ile ${lineText(cmp)} karşılaştırılıyor; tablo aşağıda.` : `${lineText(target)} açıldı; ayrıntılar hat kartında.`);
      } else if (s.selected) api.select(s.selected, typeof cmd.kiyas === "string", false);
      else api.refresh();

      if (typeof cmd.n === "number" || cmd.ayar || cmd.sifirla) { // senaryo özeti: sayılar sitenin hesabından okunur
        const top = s.ranked.slice(0, s.topN), sum = (f) => top.reduce((a, l) => a + f(l), 0);
        const invest = (api.plugsFor(top).plugs * s.p.chargerCost + sum((l) => l.vehicles) * s.p.vehicleExtra) * 1e6, saving = sum((l) => l.fuelSaving);
        msgs.push(`En uygun <b>${s.topN}</b> hat elektrikli olursa: yılda yaklaşık <b>${fmt(sum((l) => l.saved))} ton</b> CO₂ önlenir, <b>${fmt(api.plugsFor(top).plugs)}</b> şarj noktası gerekir, yatırım yakıt tasarrufuyla <b>${saving > 0 ? fmt(invest / saving, 1) + " yılda" : "hiç"}</b> geri döner. Bunlar tahmindir.`);
      }
      return msgs.length ? msgs : ["Komut anlaşıldı ama yapılacak bir şey bulunamadı."];
    }

    async function ask(text) {
      text = text.trim();
      if (!text || btn.disabled) return;
      btn.disabled = true;
      out.innerHTML = `<p class="ask-wait">Model soruyu çeviriyor…</p>`;
      try {
        const r = await fetch(SERVER + "/sor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ soru: text.slice(0, 200) }), signal: timeout(60000) });
        const res = await r.json();
        if (!r.ok) throw new Error(res.hata || r.status);
        const msgs = apply(res.komut, text);
        out.innerHTML = msgs.map((m) => `<p>${m}</p>`).join("") +
          `<p class="ask-cmd">Modelin çevirisi: <code>${esc(res.ham || "")}</code>${res.komut ? "" : " (geçerli bir komut değil)"} · ${fmt(res.ms / 1000, 1)} sn</p>`;
      } catch (e) {
        out.innerHTML = `<p class="ask-err">Modelden cevap alınamadı (${esc(e.message || e)}). model-sunucu.bat çalışıyor mu?</p>`;
      }
      btn.disabled = false;
    }
    card.querySelector("#askForm").addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
    card.querySelector(".ask-chips").addEventListener("click", (e) => { const c = e.target.closest(".chip"); if (c) { input.value = c.textContent; ask(c.textContent); } });
    window.__yesilHatAsk = { apply, ask }; // test için
  });
})();
