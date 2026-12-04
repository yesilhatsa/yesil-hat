"""Yeşil Hat - İBB hava kalitesi istasyonları için son 12 ayın ortalama NO2 ve PM10 değerleri.

Kullanım: python -I tools/build_air.py <air.json>
Veri: İBB Açık Veri, api.ibb.gov.tr/havakalitesi (anahtar gerektirmez).
İstasyon başına ay ay saatlik ölçüm çekilir; "Concentration" alanı (µg/m³) kullanılır, AQI indeksi değil.
Negatif ya da 2000'den büyük değerler geçersiz sayılır; 60 günden az verisi olan kirletici null yazılır.
"""
import datetime as dt
import json
import statistics
import sys
import time
import urllib.parse
import urllib.request

BASE = "https://api.ibb.gov.tr/havakalitesi/OpenDataPortalHandler/"
UA = "Mozilla/5.0 (yesil-hat student project)"
MIN_DAYS = 60
MAX_VALID = 2000
END = dt.date(2026, 11, 30)          # dahil
START = dt.date(2025, 12, 1)
POLLUTANTS = {"NO2": "no2", "PM10": "pm10"}


def get(url):
    """Kibar istek: 0.5 s bekleme, hata olursa artan beklemeyle 6 deneme (2..64 s)."""
    for attempt in range(6):
        time.sleep(0.5)
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            wait = 2 ** (attempt + 1)
            print(f"  hata ({e}), {wait} s sonra tekrar", file=sys.stderr)
            time.sleep(wait)
    raise RuntimeError("istek başarısız: " + url)


def months():
    """[START, END] aralığını ay dilimlerine böler: (ilk gün, son gün)."""
    d = START
    while d <= END:
        nxt = (d.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
        yield d, min(nxt - dt.timedelta(days=1), END)
        d = nxt


def district(adress):
    """'İstanbul / Sarıyer - Turkey' ya da 'İstanbul - Beylikdüzü' biçiminden ilçe adı."""
    s = (adress or "").replace("- Turkey", "").strip()
    for sep in ("/", "-"):
        if sep in s:
            name = s.split(sep, 1)[1].strip(" -/")
            return name or None
    return None


def station_means(sid):
    vals = {p: [] for p in POLLUTANTS}
    days = {p: set() for p in POLLUTANTS}
    all_days = set()
    for a, b in months():
        q = urllib.parse.urlencode({
            "StationId": sid,
            "StartDate": a.strftime("%d.%m.%Y 00:00:00"),
            "EndDate": b.strftime("%d.%m.%Y 23:00:00"),
        })
        try:
            rows = get(BASE + "GetAQIByStationId?" + q) or []
        except RuntimeError as e:
            # Sunucu bu ayı vermiyorsa ay atlanır; gün sayısına yansır.
            print(f"  ATLANDI {a:%Y-%m}: {e}", file=sys.stderr)
            continue
        for row in rows:
            conc = row.get("Concentration") or {}
            day = row["ReadTime"][:10]
            for p in POLLUTANTS:
                v = conc.get(p)
                if isinstance(v, (int, float)) and 0 <= v <= MAX_VALID:
                    vals[p].append(v)
                    days[p].add(day)
                    all_days.add(day)
    out = {"days": len(all_days)}
    for p, key in POLLUTANTS.items():
        ok = len(days[p]) >= MIN_DAYS
        out[key] = round(statistics.fmean(vals[p]), 1) if ok else None
        out[key + "_days"] = len(days[p])
    return out


def main(out_path):
    stations = get(BASE + "GetAQIStations")
    result = []
    for s in stations:
        lon, lat = (float(x) for x in s["Location"].split("(")[1].rstrip(")").split())
        print(s["Name"], file=sys.stderr)
        m = station_means(s["Id"])
        print(f"  {m}", file=sys.stderr)
        result.append({"name": s["Name"], "district": district(s.get("Adress")),
                       "lat": round(lat, 5), "lon": round(lon, 5),
                       "no2": m["no2"], "pm10": m["pm10"], "days": m["days"]})
    doc = {"source": "İBB Açık Veri - Hava Kalitesi İstasyonları (api.ibb.gov.tr/havakalitesi), "
                     "saatlik konsantrasyonların ortalaması, µg/m³",
           "period": f"{START.isoformat()} - {END.isoformat()}",
           "stations": result}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    print(f"{len(result)} istasyon yazıldı: {out_path}", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
