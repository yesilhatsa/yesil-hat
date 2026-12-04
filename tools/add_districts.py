"""Yeşil Hat - her hatta geçtiği ilçeleri ekler.

Kullanım: python -I tools/add_districts.py <routes.json> <ilce_sinirlari.geojson>
İlçe sınırları: OpenStreetMap kaynaklı GeoJSON (özelliklerde "name" alanı).
Ana güzergâhın noktaları ilçe sınırlarıyla karşılaştırılır; güzergâhın en az %10'unun
geçtiği ilçeler, payı büyük olandan küçüğe doğru "ilce" alanına yazılır.
"""
import json
import sys
from collections import Counter


def rings(geom):
    """Geometrideki dış halkalar (delikler ihmal edilir): [(bbox, [[lon, lat], ...]), ...]"""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    out = []
    for poly in polys:
        ring = poly[0]
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        out.append(((min(xs), min(ys), max(xs), max(ys)), ring))
    return out


def inside(lon, lat, ring):
    hit = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


def main():
    routes_path, districts_path = sys.argv[1], sys.argv[2]
    data = json.load(open(routes_path, encoding="utf-8"))
    districts = [(f["properties"]["name"], rings(f["geometry"])) for f in json.load(open(districts_path, encoding="utf-8"))["features"]]

    def find(lat, lon):
        for name, rs in districts:
            for (x0, y0, x1, y1), ring in rs:
                if x0 <= lon <= x1 and y0 <= lat <= y1 and inside(lon, lat, ring):
                    return name
        return None

    missing = 0
    for line in data["lines"]:
        main_v = next((v for v in line["variants"] if v.get("main")), line["variants"][0])
        pts = [p for seg in main_v["paths"] for p in seg]
        step = max(1, len(pts) // 200)
        hits = Counter(filter(None, (find(p[0], p[1]) for p in pts[::step])))
        total = sum(hits.values())
        line["ilce"] = [n for n, c in hits.most_common() if c / total >= 0.1] if total else []
        missing += not line["ilce"]
    data["district_source"] = "OpenStreetMap ilçe sınırları"
    json.dump(data, open(routes_path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    count = Counter(n for l in data["lines"] for n in l["ilce"])
    print("ilçe sayısı:", len(count), "| ilçesi bulunamayan hat:", missing)
    print(", ".join(f"{n} {c}" for n, c in count.most_common()))


if __name__ == "__main__":
    main()
