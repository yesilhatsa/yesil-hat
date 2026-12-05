"""Yeşil Hat - her hattın ana güzergâhına yokuş bilgisini (km başına tırmanış, metre) ve yükseklik profilini ekler.

Kullanım: python -I tools/add_elevation.py <routes.json>
Yükseklik verisi: Open Topo Data (SRTM 30 m), anahtar gerektirmez; saniyede en çok 1 istek.
Güzergâh 250 m aralıklarla örneklenir; 3 m'den küçük iniş çıkışlar gürültü sayılıp atılır.
"""
import json
import math
import sys
import time
import urllib.request

STEP_M = 250
NOISE_M = 3
API = "https://api.opentopodata.org/v1/srtm30m?locations={}"


def dist(a, b):
    r = 6371000
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def resample(path):
    """Yol boyunca STEP_M aralıklı noktalar (ilk ve son dahil)."""
    out = [path[0]]
    carry = 0.0
    for a, b in zip(path, path[1:]):
        d = dist(a, b)
        if d == 0:
            continue
        pos = STEP_M - carry
        while pos <= d:
            t = pos / d
            out.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
            pos += STEP_M
        carry = (carry + d) % STEP_M
    if out[-1] != path[-1]:
        out.append(path[-1])
    return out


def fetch(points):
    elev = []
    for i in range(0, len(points), 100):
        chunk = points[i:i + 100]
        url = API.format("|".join(f"{p[0]:.5f},{p[1]:.5f}" for p in chunk))
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "elevation-sampler"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    elev += [x["elevation"] or 0 for x in json.load(r)["results"]]
                break
            except Exception as e:  # ağ hatasında bekleyip yeniden dene
                if attempt == 3:
                    raise
                time.sleep(5 * (attempt + 1))
        time.sleep(1.1)
    return elev


def up_down(elev):
    """Gürültü eşiğiyle toplam tırmanış ve iniş (metre)."""
    up = down = 0.0
    ref = elev[0]
    for e in elev[1:]:
        if e - ref >= NOISE_M:
            up += e - ref
            ref = e
        elif ref - e >= NOISE_M:
            down += ref - e
            ref = e
    return up, down


def main():
    path = sys.argv[1]
    data = json.load(open(path, encoding="utf-8"))
    jobs = []  # (hat, nokta sayıları)
    points = []
    for line in data["lines"]:
        main_v = next((v for v in line["variants"] if v.get("main")), line["variants"][0])
        counts = []
        for seg in main_v["paths"]:
            if len(seg) < 2:
                continue
            pts = resample(seg)
            counts.append(len(pts))
            points += pts
        jobs.append((line, counts))
    print("nokta:", len(points), "istek:", math.ceil(len(points) / 100))
    elev = fetch(points)
    i = 0
    for line, counts in jobs:
        up = down = 0.0
        best = []
        for n in counts:
            if n > len(best):
                best = elev[i:i + n]
            u, d = up_down(elev[i:i + n])
            up += u
            down += d
            i += n
        # Gidiş-dönüşte inilen yer geri tırmanılır: km başına ortalama tırmanış.
        line["climb"] = round((up + down) / 2 / line["km"], 1) if line["km"] else 0
        # Yükseklik profili: en uzun parçanın 250 m aralıklı yükseklikleri (metre, tam sayı).
        line["elev"] = [round(e) for e in best]
    data["elevation_source"] = "Open Topo Data (SRTM 30 m)"
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    vals = sorted(l["climb"] for l in data["lines"])
    print("tırmanış m/km: en az", vals[0], "ortanca", vals[len(vals) // 2], "en çok", vals[-1])


if __name__ == "__main__":
    main()
