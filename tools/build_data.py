"""Yeşil Hat - veri hazırlama.

İBB Açık Veri Portalı'ndaki minibüs ve taksi dolmuş hat verilerini okur,
hat uzunluklarını ve ortak son durakları hesaplar, haritada kullanılacak
küçültülmüş data/routes.json dosyasını üretir.

Kullanım: python -I tools/build_data.py <ham_veri_klasoru> <cikti_json>
"""
import csv
import json
import math
import sys
from pathlib import Path

TERMINAL_RADIUS_M = 300   # bu mesafeden yakın hat uçları aynı son durak sayılır
SIMPLIFY_M = 12           # harita çizgisini sadeleştirme toleransı


def haversine(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def to_xy(p, lat0):
    return (math.radians(p[0]) * 6371000 * math.cos(math.radians(lat0)), math.radians(p[1]) * 6371000)


def simplify(points, tol):
    """Douglas-Peucker (yinelemeli)."""
    if len(points) < 3:
        return points
    lat0 = points[0][1]
    xy = [to_xy(p, lat0) for p in points]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        ax, ay = xy[i]
        bx, by = xy[j]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        best, idx = -1.0, -1
        for k in range(i + 1, j):
            px, py = xy[k]
            d = abs(dx * (ay - py) - (ax - px) * dy) / norm if norm else math.hypot(px - ax, py - ay)
            if d > best:
                best, idx = d, k
        if best > tol:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [p for p, k in zip(points, keep) if k]


def parts_of(geometry):
    if geometry["type"] == "LineString":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiLineString":
        return geometry["coordinates"]
    return []


def load(path, kind, no_key):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    lines = {}
    for f in data["features"]:
        props = f["properties"]
        no = str(props.get(no_key) or "").strip()
        parts = [[(float(c[0]), float(c[1])) for c in part] for part in parts_of(f["geometry"]) if len(part) >= 2]
        if not no or not parts:
            continue
        meters = sum(haversine(a, b) for part in parts for a, b in zip(part, part[1:]))
        variant = {
            "name": str(props.get("GUZERGAH") or "").strip(),
            "km": round(meters / 1000, 2),
            "raw": parts,
            "start": parts[0][0],
            "end": parts[-1][-1],
            "paths": [[[round(lat, 5), round(lon, 5)] for lon, lat in simplify(part, SIMPLIFY_M)] for part in parts],
        }
        line = lines.setdefault((kind, no), {"id": f"{kind[0]}-{no}", "no": no, "type": kind,
                                             "name": str(props.get("HAT_ADI") or "").strip(), "variants": []})
        line["variants"].append(variant)
    return list(lines.values())


def cluster_terminals(lines):
    """Hat uçlarını son duraklara kümeler; her son durağı kaç hattın kullandığını sayar."""
    terminals = []  # {lon, lat, n, lines:set}
    for line in lines:
        main = line["main"]
        ids = []
        for point in (main["start"], main["end"]):
            found = None
            for i, t in enumerate(terminals):
                if haversine(point, (t["lon"], t["lat"])) <= TERMINAL_RADIUS_M:
                    found = i
                    break
            if found is None:
                terminals.append({"lon": point[0], "lat": point[1], "n": 1, "lines": {line["id"]}})
                found = len(terminals) - 1
            else:
                t = terminals[found]
                t["lon"] = (t["lon"] * t["n"] + point[0]) / (t["n"] + 1)
                t["lat"] = (t["lat"] * t["n"] + point[1]) / (t["n"] + 1)
                t["n"] += 1
                t["lines"].add(line["id"])
            ids.append(found)
        line["terminals"] = sorted(set(ids))
    return terminals


def count_stops(lines, stops_path, radius_m=70, cell=0.001):
    """Her hattın ana güzergâhına radius_m'den yakın minibüs duraklarını sayar (talep göstergesi)."""
    data = json.loads(Path(stops_path).read_text(encoding="utf-8"))
    stops = [(float(f["geometry"]["coordinates"][0]), float(f["geometry"]["coordinates"][1])) for f in data["features"]]
    grid = {}
    for i, (lon, lat) in enumerate(stops):
        grid.setdefault((int(lon / cell), int(lat / cell)), []).append(i)
    for line in lines:
        seen = set()
        for part in line["main"]["raw"]:
            for a, b in zip(part, part[1:]):
                steps = max(1, int(haversine(a, b) // 40))
                for s in range(steps + 1):
                    lon = a[0] + (b[0] - a[0]) * s / steps
                    lat = a[1] + (b[1] - a[1]) * s / steps
                    cx, cy = int(lon / cell), int(lat / cell)
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            for i in grid.get((cx + dx, cy + dy), ()):
                                if i not in seen and haversine((lon, lat), stops[i]) <= radius_m:
                                    seen.add(i)
        line["stops"] = len(seen)
    return len(stops)


def latest_fleet(raw_dir):
    path = Path(raw_dir) / "toplu-tasima-araclarina-verilen-calisma-ruhsati-sayilari.csv"
    fleet = {}
    if not path.exists():
        return fleet
    with path.open(encoding="utf-8-sig", newline="") as fh:
        rows = list(csv.reader(fh, delimiter=";"))[1:]
    for year, kind, count in rows:
        fleet.setdefault(kind.strip(), {})[int(year)] = int(count.replace(".", "").strip())
    return {k: {"year": max(v), "count": v[max(v)]} for k, v in fleet.items()}


def main():
    raw_dir, out_path = sys.argv[1], sys.argv[2]
    lines = load(Path(raw_dir) / "minibus-hatlari-verisi.geojson", "minibus", "HATNO")
    lines += load(Path(raw_dir) / "taksi-dolmus-hatlari-verisi.geojson", "dolmus", "HAT_NO")
    for line in lines:
        line["main"] = max(line["variants"], key=lambda v: v["km"])
        line["km"] = line["main"]["km"]
    terminals = cluster_terminals(lines)
    total_stops = count_stops(lines, Path(raw_dir) / "minibus-duraklari-verisi.geojson")
    out_lines = []
    for line in sorted(lines, key=lambda l: (l["type"], l["no"])):
        out_lines.append({
            "id": line["id"], "no": line["no"], "type": line["type"], "name": line["name"], "km": line["km"],
            "terminals": line["terminals"], "stops": line["stops"],
            "variants": [{"name": v["name"], "km": v["km"], "main": v is line["main"], "paths": v["paths"]}
                         for v in line["variants"]],
        })
    out = {
        "source": "İBB Açık Veri Portalı (data.ibb.gov.tr): Minibüs Hatları Verisi, Taksi Dolmuş Hatları Verisi, "
                  "Toplu Taşıma Araçlarına Verilen Çalışma Ruhsatı Sayıları",
        "fleet": latest_fleet(raw_dir),
        "terminals": [{"lat": round(t["lat"], 5), "lon": round(t["lon"], 5), "lines": len(t["lines"])} for t in terminals],
        "lines": out_lines,
    }
    Path(out_path).parent.mkdir(parents=True, exist_ok=True)
    Path(out_path).write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    kms = sorted(l["km"] for l in out_lines)
    print("lines", len(out_lines), {k: sum(1 for l in out_lines if l["type"] == k) for k in ("minibus", "dolmus")})
    print("variants", sum(len(l["variants"]) for l in out_lines))
    print("km min/median/max/total", kms[0], kms[len(kms) // 2], kms[-1], round(sum(kms), 1))
    print("terminals", len(terminals), "shared(>=3 lines)", sum(1 for t in terminals if len(t["lines"]) >= 3),
          "max lines at one", max(len(t["lines"]) for t in terminals))
    st = sorted(l["stops"] for l in out_lines if l["type"] == "minibus")
    print("stops total", total_stops, "per minibus line min/median/max", st[0], st[len(st) // 2], st[-1],
          "zero", sum(1 for s in st if s == 0))
    print("fleet", out["fleet"])
    print("sample coord", out_lines[0]["variants"][0]["paths"][0][0], "| out KB", round(Path(out_path).stat().st_size / 1024))
    print("longest", [(l["no"], l["name"], l["km"]) for l in sorted(out_lines, key=lambda l: -l["km"])[:3]])
    print("shortest", [(l["no"], l["name"], l["km"]) for l in sorted(out_lines, key=lambda l: l["km"])[:3]])


if __name__ == "__main__":
    main()
