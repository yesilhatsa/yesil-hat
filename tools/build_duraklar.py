"""Yeşil Hat - durak dosyası ("Buradan nereye?" ve "Önümden geçenler" için).

İBB Açık Veri'deki minibüs ve taksi dolmuş duraklarını okur; her durak için o durağa 70 m'den yakın geçen
hatları (data/routes.json'daki bütün güzergâh seçenekleri) bulur ve küçük bir data/duraklar.json yazar.

Kullanım: python -I tools/build_duraklar.py <ham_veri_klasoru> data/routes.json data/duraklar.json

Çıktı: {"names": [ad...], "stops": [[enlem, boylam, ad sırası, [hat sırası...]], ...]}
Hat sırası, routes.json'daki "lines" dizisindeki sıradır. Durağın hangi hatta ait olduğu İBB verisinde yazmaz;
buradaki eşleme yalnızca yakınlığa dayanır (tahmin).
"""
import json
import math
import re
import sys
from pathlib import Path

NEAR_M = 70
CELL = 0.001  # yaklaşık 100 m


def dist_m(lat1, lon1, lat2, lon2):
    r = math.pi / 180
    x = (lon2 - lon1) * r * math.cos((lat1 + lat2) / 2 * r)
    y = (lat2 - lat1) * r
    return math.hypot(x, y) * 6371000


def clean(name, fallback):
    name = " ".join(str(name or "").split())
    name = re.sub(r"\s*\(\s*\d+\s*ara[çc][^)]*\)", "", name, flags=re.I).strip()  # "(2 araçlık cep)" gibi notlar ada ait değil
    if name and name == name.upper() and any(c.isalpha() for c in name):  # "FATİH MAHALLESİ" -> "Fatih Mahallesi"
        low = name.replace("I", "ı").replace("İ", "i").lower()
        name = re.sub(r"(^|[\s\-.(/])([a-zçğıöşü])", lambda m: m.group(1) + {"i": "İ", "ı": "I"}.get(m.group(2), m.group(2).upper()), low)
    if not name or name.lower() in ("minibüs durağı", "minibus duragi"):
        return fallback
    return name


def main(raw_dir, routes_path, out_path):
    raw = Path(raw_dir)
    lines = json.loads(Path(routes_path).read_text(encoding="utf-8"))["lines"]
    stops = []
    for fname, fallback in (("minibus-duraklari-verisi.geojson", "Minibüs durağı"), ("taksi-dolmus-duraklari-verisi.geojson", "Dolmuş durağı")):
        for f in json.loads((raw / fname).read_text(encoding="utf-8"))["features"]:
            lon, lat = f["geometry"]["coordinates"][:2]
            stops.append([float(lat), float(lon), clean(f["properties"].get("DURAK_ADI"), fallback), set()])

    grid = {}
    for i, s in enumerate(stops):
        grid.setdefault((int(s[0] / CELL), int(s[1] / CELL)), []).append(i)
    for li, line in enumerate(lines):
        for v in line["variants"]:
            for path in v["paths"]:
                for a, b in zip(path, path[1:]):
                    steps = max(1, int(dist_m(a[0], a[1], b[0], b[1]) // 30))
                    for k in range(steps + 1):
                        lat = a[0] + (b[0] - a[0]) * k / steps
                        lon = a[1] + (b[1] - a[1]) * k / steps
                        cx, cy = int(lat / CELL), int(lon / CELL)
                        for dx in (-1, 0, 1):
                            for dy in (-1, 0, 1):
                                for i in grid.get((cx + dx, cy + dy), ()):
                                    if li not in stops[i][3] and dist_m(lat, lon, stops[i][0], stops[i][1]) <= NEAR_M:
                                        stops[i][3].add(li)

    names, index = [], {}
    out = []
    for lat, lon, name, ls in stops:
        if name not in index:
            index[name] = len(names)
            names.append(name)
        out.append([round(lat, 5), round(lon, 5), index[name], sorted(ls)])
    doc = {"source": "İBB Açık Veri Portalı (data.ibb.gov.tr): Minibüs Durakları Verisi, Taksi Dolmuş Durakları Verisi. "
                     "Durak-hat eşlemesi yakınlığa (70 m) dayanır.",
           "names": names, "stops": out}
    Path(out_path).write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_line = sum(1 for s in out if s[3])
    print("durak", len(out), "| hat eşleşen", with_line, "| ad", len(names), "| KB", round(Path(out_path).stat().st_size / 1024))
    print("hat başına durak (ortanca)", sorted(sum(1 for s in out if i in s[3]) for i in range(len(lines)))[len(lines) // 2])


if __name__ == "__main__":
    main(*sys.argv[1:4])
