"""Yeşil Hat - "Bugün hattımın havası": İBB hava kalitesi istasyonlarının son 24 saatlik NO2 ve PM10 ortalaması.

Kullanım: python -I tools/build_air_today.py data/hava-gunluk.json
Veri: İBB Açık Veri, api.ibb.gov.tr/havakalitesi (anahtar ya da giriş gerektirmez).
Her istasyonun son 48 saati çekilir; en son ölçümden geriye 24 saatin ortalaması alınır ("Concentration", µg/m³).
En az 6 saatlik ölçümü olmayan kirletici null yazılır. Hiç istasyon okunamazsa dosyaya dokunulmaz (çıkış kodu 1).
GitHub Actions bu betiği günde üç kez çalıştırır (.github/workflows/hava.yml).
"""
import datetime as dt
import json
import statistics
import sys
import time
import urllib.parse
import urllib.request

BASE = "https://api.ibb.gov.tr/havakalitesi/OpenDataPortalHandler/"
UA = "Mozilla/5.0 (compatible; air-quality-fetch)"
POLLUTANTS = {"NO2": "no2", "PM10": "pm10"}
MIN_HOURS = 6
MAX_VALID = 2000
TR = dt.timezone(dt.timedelta(hours=3))


def get(url, tries=4):
    for attempt in range(tries):
        time.sleep(0.4)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except Exception as e:  # ağ hatası: artan beklemeyle yeniden dene
            wait = 2 ** (attempt + 1)
            print(f"  hata ({e}), {wait} s sonra tekrar", file=sys.stderr)
            time.sleep(wait)
    raise RuntimeError("istek başarısız: " + url)


def main(out_path):
    now = dt.datetime.now(TR).replace(tzinfo=None)
    start = now - dt.timedelta(hours=48)
    stations = get(BASE + "GetAQIStations")
    result, newest = [], None
    for s in stations:
        name = (s.get("Name") or "").strip()
        if not name or name == "Mobil":
            continue
        lon, lat = (float(x) for x in s["Location"].split("(")[1].rstrip(")").split())
        q = urllib.parse.urlencode({"StationId": s["Id"], "StartDate": start.strftime("%d.%m.%Y %H:00:00"),
                                    "EndDate": now.strftime("%d.%m.%Y %H:00:00")})
        try:
            rows = get(BASE + "GetAQIByStationId?" + q) or []
        except RuntimeError as e:
            print(f"ATLANDI {name}: {e}", file=sys.stderr)
            continue
        rows = [r for r in rows if r.get("ReadTime")]
        if not rows:
            continue
        last = max(r["ReadTime"] for r in rows)
        last_t = dt.datetime.fromisoformat(last[:19])
        cut = (last_t - dt.timedelta(hours=24)).isoformat()
        item = {"name": name, "lat": round(lat, 5), "lon": round(lon, 5), "last": last[:16]}
        for p, key in POLLUTANTS.items():
            vals = [r["Concentration"][p] for r in rows
                    if r["ReadTime"][:19] > cut and isinstance((r.get("Concentration") or {}).get(p), (int, float))
                    and 0 <= r["Concentration"][p] <= MAX_VALID]
            item[key] = round(statistics.fmean(vals), 1) if len(vals) >= MIN_HOURS else None
            item[key + "_hours"] = len(vals)
        if item["no2"] is None and item["pm10"] is None:
            continue
        result.append(item)
        newest = max(newest or last, last)
        print(name, item, file=sys.stderr)
    if not result:
        print("hiç istasyon okunamadı; dosya değiştirilmedi", file=sys.stderr)
        return 1
    doc = {"source": "İBB Açık Veri - Hava Kalitesi İstasyonları (api.ibb.gov.tr/havakalitesi), saatlik ölçümlerin "
                     "son 24 saatlik ortalaması, µg/m³",
           "updated": now.strftime("%Y-%m-%dT%H:%M"), "newest": newest[:16], "stations": result}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(f"{len(result)} istasyon yazıldı: {out_path}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
