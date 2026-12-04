"""Yeşil Hat - "soruyu komuta çeviren" model için eğitim verisi üretir.

Model sayı söylemez: kullanıcının Türkçe sorusunu sitenin anlayacağı küçük bir JSON komutuna çevirir.
Hesabı ve cevabı site yapar. Örnekler kalıplardan üretilir (elle yazılmış soru yok).

Kullanım: python -I tools/llm/build_komut.py site/data/routes.json tools/llm/komut
Çıktı: <klasor>/egitim.jsonl, <klasor>/sinama.jsonl, <klasor>/sistem.txt
"""
import json
import random
import sys
from pathlib import Path

SISTEM = (
    "Yeşil Hat haritasının komut çevirmenisin. Kullanıcının sorusunu tek satırlık bir JSON komutuna çevir, başka hiçbir şey yazma. "
    "Sayı hesaplama, yorum yapma. Anahtarlar: "
    "hat (açılacak hattın numarası ya da adından sözcükler), kiyas (karşılaştırılacak ikinci hat), ilce (ilçe adı), "
    "tur (minibus, dolmus ya da hepsi), n (senaryodaki hat sayısı; bütün hatlar için 999), sec (listede kaçıncı hat açılsın; sonuncu için -1), "
    "hava (true ya da false), ayar (değiştirilecek varsayımlar: speed, hours, diesel, kwh, hill, grid, range, power, wait, "
    "dieselPrice, elecPrice, chargerCost, vehicleExtra), sifirla (true). "
    "Soru haritayla ilgili değilse ya da anlaşılmıyorsa {\"anlasilmadi\":true} yaz."
)

# Varsayım kaydırıcıları: (anahtar, değerler, kalıplar). {v} değerin yazılışıdır.
AYAR = [
    ("power", [30, 50, 80, 100, 120, 150], ["şarj gücü {v} kW olsa", "son durak şarjı {v} kilovat olursa", "{v} kW'lık şarj cihazı koysak", "şarj gücünü {v} yap", "şarj cihazları {v} kw olsun"]),
    ("wait", [5, 8, 12, 15, 20, 30], ["son durakta {v} dakika beklese", "bekleme süresi {v} dk olsun", "araçlar durakta {v} dakika dursa", "beklemeyi {v} dakikaya çıkar", "son durakta bekleme {v} dakika"]),
    ("speed", [12, 15, 20, 22, 25, 30], ["ortalama hız {v} olsa", "hızı {v} km/sa yap", "minibüsler saatte {v} km gitse", "ortalama hız {v} km olsun"]),
    ("hours", [6, 8, 12, 14, 16, 18], ["günde {v} saat çalışsalar", "çalışma süresi {v} saat olsun", "araçlar günde {v} saat yolda olsa", "günlük çalışma {v} saat"]),
    ("diesel", [9, 11, 12, 14, 15, 18], ["dizel tüketimi {v} litre olsa", "minibüs 100 kilometrede {v} litre yakıyorsa", "dizel tüketimini {v} yap", "yakıt tüketimi {v} L/100 km olsun", "mazot tüketimi {v} litre"]),
    ("kwh", [0.3, 0.35, 0.45, 0.5, 0.55, 0.6], ["elektrik tüketimi {v} kWh olsa", "elektrikli minibüs km'de {v} kWh harcasa", "elektrikli araç tüketimini {v} yap", "kilometrede {v} kilovatsaat tüketim"]),
    ("grid", [0.1, 0.2, 0.3, 0.36, 0.5, 0.6], ["şebeke karbonu {v} olsa", "elektriğin karbonu {v} kg olursa", "şebeke emisyonunu {v} yap", "elektrik daha temiz olsa, karbonu {v} olsa"]),
    ("range", [150, 180, 250, 300, 350, 400], ["menzil {v} km olsa", "batarya {v} kilometre gitse", "menzili {v} yap", "elektrikli minibüsün menzili {v} km olursa"]),
    ("dieselPrice", [70, 80, 100, 110, 120, 140], ["motorin {v} lira olursa", "mazot {v} TL olsa", "dizel fiyatı {v} lira", "motorin fiyatını {v} yap", "yakıt {v} liraya çıkarsa"]),
    ("elecPrice", [5, 6, 8, 12, 14, 18], ["elektrik fiyatı {v} lira olsa", "elektrik {v} TL olursa", "kilovatsaati {v} liradan alsak", "elektrik fiyatını {v} yap"]),
    ("chargerCost", [0.8, 1, 2, 2.5, 3, 4], ["şarj noktası {v} milyon olsa", "bir şarj cihazı {v} milyon lira tutarsa", "şarj noktası maliyetini {v} milyon yap", "şarj istasyonu fiyatı {v} milyon TL"]),
    ("vehicleExtra", [1, 2, 2.5, 4, 5, 6], ["elektrikli araç {v} milyon daha pahalıysa", "fiyat farkı {v} milyon olsa", "araç fiyat farkını {v} milyon yap", "elektrikli minibüs {v} milyon lira fazlaysa"]),
]
YOKUS = [("yokuş etkisini kapat", 0), ("yokuşları hesaba katma", 0), ("yokuş yokmuş gibi hesapla", 0), ("yokuş etkisini yarıya indir", 50), ("yokuş etkisi yüzde 50 olsun", 50), ("yokuş etkisini tam aç", 100)]

HAT_AC = ["{h} hattını aç", "{h} kaçıncı sırada", "{h} nasıl", "{h} hattı elektrikli olmaya uygun mu", "{h} hattını göster", "{h}", "{h} hattının puanı kaç",
          "ben {h} hattına biniyorum", "{h} minibüsü ne durumda", "{h} hattı hakkında bilgi ver", "{h} elektrikli olursa ne kadar karbon önlenir", "{h} hattına bak"]
AD_AC = ["{a} hattını aç", "{a} minibüsü kaçıncı sırada", "{a} hattı nasıl", "{a} arası çalışan hat", "{a} hattını göster", "{a} dolmuşu ne durumda", "{a} hattı elektrikli olur mu"]
KIYAS = ["{h} ile {k} hatlarını karşılaştır", "{h} mi {k} mi daha uygun", "{h} ve {k} arasındaki fark ne", "{h} ile {k} hangisi önce elektriklensin",
         "{h} hattını {k} ile kıyasla", "{h} {k} karşılaştırması", "{h} ile {k} hangisinin yatırımı daha çabuk geri dönüyor"]
ILCE = ["{i}{deki} hatları göster", "{i}{den} geçen hatlar", "{i} hatları", "{i}{de} hangi hatlar var", "{i} ilçesindeki hatları listele", "{i}{deki} minibüs hatları hangileri"]
ILCE_ILK = ["{i}{de} en uygun hat hangisi", "{i}{deki} en iyi hat", "{i}{den} geçen hatlardan hangisi önce elektriklenmeli", "{i}{de} ilk hangi hat elektrikli olmalı", "{i} için en öncelikli hat"]
ILCE_TUR = [("{i}{deki} dolmuşlar", "dolmus"), ("{i}{den} geçen dolmuş hatları", "dolmus"), ("{i}{deki} minibüsleri göster", "minibus"), ("{i} minibüs hatları", "minibus")]
SENARYO = ["en uygun {n} hat elektrikli olursa ne olur", "ilk {n} hat", "senaryoyu {n} hat yap", "{n} hat elektrikli olsa ne kadar karbon önlenir", "en iyi {n} hattı göster",
           "{n} hat için kaç şarj noktası gerekir", "{n} hatlık yatırım ne kadar", "senaryodaki hat sayısı {n} olsun"]
HEPSI = ["bütün hatlar elektrikli olursa ne olur", "hepsi elektrikli olsa", "tüm hatları elektrikli yap", "174 hattın hepsi dönüşse", "hatların tamamı elektrikli olursa kaç ton karbon önlenir"]
TUR = [("sadece dolmuşları göster", "dolmus"), ("yalnızca dolmuş hatları", "dolmus"), ("dolmuşları listele", "dolmus"), ("sadece minibüsleri göster", "minibus"),
       ("yalnızca minibüs hatları", "minibus"), ("minibüsleri listele", "minibus"), ("bütün türleri göster", "hepsi"), ("tür filtresini kaldır", "hepsi"), ("hem minibüs hem dolmuş", "hepsi")]
HAVA = [("hava kalitesini göster", True), ("NO2 haritasını aç", True), ("hava kirliliği katmanını aç", True), ("hava ölçüm istasyonlarını göster", True), ("hava nerede kirli", True),
        ("hava kalitesini kapat", False), ("hava katmanını gizle", False), ("NO2 noktalarını kaldır", False)]
SIFIRLA = ["ayarları sıfırla", "varsayılana dön", "her şeyi eski haline getir", "varsayımları sıfırla", "ayarları ilk haline döndür", "baştan başla"]
SEC = [("en uygun hat hangisi", 1), ("birinci sıradaki hat", 1), ("ilk sıradaki hattı aç", 1), ("en öncelikli hat", 1), ("en iyi hat hangisi", 1),
       ("en son sıradaki hat", -1), ("en az uygun hat hangisi", -1), ("sonuncu hat", -1), ("en kötü hat hangisi", -1)]
SEC_N = ["{s}. sıradaki hat", "{s}. hattı aç", "{s}. sırada hangi hat var", "sıralamada {s}. olan hat"]
TUR_ILK = [("en uygun dolmuş hattı hangisi", "dolmus"), ("en iyi dolmuş", "dolmus"), ("birinci sıradaki minibüs hattı", "minibus"), ("dolmuşlardan hangisi önce elektriklenmeli", "dolmus")]
DISI = ["merhaba", "nasılsın", "bugün hava nasıl olacak", "bana bir şiir yaz", "minibüs bileti kaç lira", "en yakın durak nerede", "otobüs saatleri", "kimsin sen", "metrobüs hatlarını göster",
        "ankara hatları", "teşekkürler", "akbil nasıl doldurulur", "trafik var mı şu an", "sen hangi modelsin", "2 kere 2 kaç eder", "izmir'de dolmuş var mı", "taksi çağır", "marmaray saat kaçta",
        "bu proje kimin", "şaka yap", "asdfgh", "tamam", "elektrikli otomobil almalı mıyım", "benzin fiyatı ne kadar", "yarın okul var mı", "futbol maçı kaç kaç bitti", "evet", "hayır", "???"]

ON = ["", "", "", "", "ya ", "bana ", "lütfen ", "peki ", "bir de ", "şimdi "]
SON = ["", "", "", "?", "?", " acaba", " lütfen", " ya"]
KALIN, INCE, SERT = set("aıou"), set("eiöü"), set("fstkçşhp")
FOLD = str.maketrans("çğıöşüÇĞİÖŞÜâ", "cgiosuCGIOSUa")


def ek(ad):
    """Bulunma ve ayrılma ekleri: Kadıköy -> 'de, 'deki, 'den; Kartal -> 'da; Sarıyer -> 'de; Beşiktaş -> 'ta."""
    harf = ad.replace("İ", "i").replace("I", "ı").lower()
    unlu = next(c for c in reversed(harf) if c in KALIN | INCE)
    d = "t" if harf[-1] in SERT else "d"
    v = "a" if unlu in KALIN else "e"
    return {"de": f"'{d}{v}", "deki": f"'{d}{v}ki", "den": f"'{d}{v}n"}


def tr_lower(s):
    return s.replace("İ", "i").replace("I", "ı").lower()


def sayi(v):
    return str(v).replace(".", ",") if isinstance(v, float) else str(v)


def boz(rnd, s):
    """Gerçek kullanıcı yazımına yaklaştırır: küçük harf, Türkçe karaktersiz, kesme işaretsiz, önek ve sonek."""
    s = rnd.choice(ON) + s + rnd.choice(SON)
    r = rnd.random()
    if r < 0.45:
        s = tr_lower(s)
    if rnd.random() < 0.3:
        s = s.translate(FOLD)
    if rnd.random() < 0.35:
        s = s.replace("'", "")
    if rnd.random() < 0.08:
        s = s.upper() if rnd.random() < 0.3 else s.replace(" ", "  ", 1)
    return s.strip()


def komut(**k):
    sira = ["hat", "kiyas", "ilce", "tur", "n", "sec", "hava", "ayar", "sifirla", "anlasilmadi"]
    # Hat numarası ve adı Türkçe karaktersiz yazılır (site aramada zaten yok sayıyor); model harf tahmin etmek zorunda kalmaz.
    for a in ("hat", "kiyas"):
        if a in k:
            k[a] = k[a].translate(FOLD).upper() if " " not in k[a] else k[a].translate(FOLD)
    return json.dumps({a: k[a] for a in sira if a in k}, ensure_ascii=False, separators=(",", ":"))


def ad_parcasi(rnd, name):
    """Hat adından kullanıcının yazacağı iki sözcük: 'KADIKÖY - PENDİK' -> 'kadıköy pendik'."""
    w = [x for x in tr_lower(name).replace("-", " ").replace(".", " ").replace("(", " ").replace(")", " ").replace("?", " ").split() if len(x) > 2]
    if len(w) < 2:
        return None
    i = rnd.randrange(len(w) - 1)
    return w[i] + " " + w[i + 1]


def uret(rnd, lines, ilceler, adet):
    nos = [l["no"] for l in lines]
    out = []

    def bir_ayar():
        if rnd.random() < 0.1:
            t, v = rnd.choice(YOKUS)
            return t, {"hill": v}
        key, vals, kal = rnd.choice(AYAR)
        v = rnd.choice(vals)
        return rnd.choice(kal).format(v=sayi(v)), {key: v}

    def ilce_bic(kalip, i):
        return kalip.format(i=i, **ek(i))

    for _ in range(adet):
        r = rnd.random()
        if r < 0.13:
            h = rnd.choice(nos)
            q, c = rnd.choice(HAT_AC).format(h=h if rnd.random() < 0.6 else tr_lower(h)), komut(hat=h)
        elif r < 0.20:
            l = rnd.choice(lines)
            a = ad_parcasi(rnd, l["name"])
            if not a:
                continue
            q, c = rnd.choice(AD_AC).format(a=a), komut(hat=a)
        elif r < 0.30:
            h, k = rnd.sample(nos, 2)
            q, c = rnd.choice(KIYAS).format(h=h, k=k), komut(hat=h, kiyas=k)
        elif r < 0.39:
            i = rnd.choice(ilceler)
            q, c = ilce_bic(rnd.choice(ILCE), i), komut(ilce=i)
        elif r < 0.46:
            i = rnd.choice(ilceler)
            q, c = ilce_bic(rnd.choice(ILCE_ILK), i), komut(ilce=i, sec=1)
        elif r < 0.50:
            i = rnd.choice(ilceler)
            kal, t = rnd.choice(ILCE_TUR)
            q, c = ilce_bic(kal, i), komut(ilce=i, tur=t)
        elif r < 0.58:
            n = rnd.choice([5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 100, 120, 150])
            q, c = rnd.choice(SENARYO).format(n=n), komut(n=n)
        elif r < 0.61:
            q, c = rnd.choice(HEPSI), komut(n=999)
        elif r < 0.73:
            q, a = bir_ayar()
            c = komut(ayar=a)
        elif r < 0.77:  # iki ayar birden
            (q1, a1), (q2, a2) = bir_ayar(), bir_ayar()
            if set(a1) & set(a2):
                continue
            q, c = q1 + rnd.choice([" ve ", ", ", " ayrıca "]) + q2, komut(ayar={**a1, **a2})
        elif r < 0.81:  # senaryo + ayar
            n = rnd.choice([10, 20, 30, 50, 100])
            qa, a = bir_ayar()
            q, c = rnd.choice([f"{qa} ilk {n} hat için ne olur", f"en uygun {n} hat, {qa}", f"{n} hat elektrikli olsun ve {qa}"]), komut(n=n, ayar=a)
        elif r < 0.84:  # hat + ayar
            h = rnd.choice(nos)
            qa, a = bir_ayar()
            q, c = rnd.choice([f"{qa} {h} hattı nasıl olur", f"{h} hattını aç, {qa}", f"{h} için {qa}"]), komut(hat=h, ayar=a)
        elif r < 0.86:  # ilçe + ayar
            i = rnd.choice(ilceler)
            qa, a = bir_ayar()
            q, c = ilce_bic("{i}{deki} hatlar, ", i) + qa, komut(ilce=i, ayar=a)
        elif r < 0.89:
            kal, t = rnd.choice(TUR)
            q, c = kal, komut(tur=t)
        elif r < 0.92:
            kal, v = rnd.choice(HAVA)
            q, c = kal, komut(hava=v)
        elif r < 0.94:
            q, c = rnd.choice(SIFIRLA), komut(sifirla=True)
        elif r < 0.965:
            if rnd.random() < 0.6:
                kal, v = rnd.choice(SEC)
                q, c = kal, komut(sec=v)
            elif rnd.random() < 0.5:
                kal, t = rnd.choice(TUR_ILK)
                q, c = kal, komut(tur=t, sec=1)
            else:
                s = rnd.choice([2, 3, 4, 5, 7, 10, 12, 20, 50, 100])
                q, c = rnd.choice(SEC_N).format(s=s), komut(sec=s)
        else:
            q, c = rnd.choice(DISI), komut(anlasilmadi=True)
        out.append((boz(rnd, q), c))
    return out


def main():
    routes, out_dir = sys.argv[1], Path(sys.argv[2])
    data = json.load(open(routes, encoding="utf-8"))
    lines = data["lines"]
    ilceler = sorted({x for l in lines for x in l.get("ilce", [])})
    rnd = random.Random(20261204)
    # Sınama: eğitimde hiç geçmeyen hat numaraları ve ilçeler de olsun diye bir kısmı ayrılır.
    ayri_hat = set(rnd.sample([l["no"] for l in lines], 20))
    ayri_ilce = set(rnd.sample(ilceler, 5))
    egitim = uret(rnd, [l for l in lines if l["no"] not in ayri_hat], [i for i in ilceler if i not in ayri_ilce], 3600)
    sinama = uret(rnd, [l for l in lines if l["no"] in ayri_hat], sorted(ayri_ilce), 400)
    gorulen = set()
    egitim = [x for x in egitim if not (x in gorulen or gorulen.add(x))]
    soru_e = {q for q, _ in egitim}
    sinama = [x for x in dict.fromkeys(sinama) if x[0] not in soru_e][:200]
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, rows in (("egitim", egitim), ("sinama", sinama)):
        with open(out_dir / f"{name}.jsonl", "w", encoding="utf-8", newline="\n") as f:
            for q, c in rows:
                f.write(json.dumps({"messages": [{"role": "system", "content": SISTEM}, {"role": "user", "content": q}, {"role": "assistant", "content": c}]}, ensure_ascii=False) + "\n")
    (out_dir / "sistem.txt").write_text(SISTEM, encoding="utf-8")
    print("eğitim:", len(egitim), "| sınama:", len(sinama), "| ayrılan hat:", len(ayri_hat), "| ayrılan ilçe:", sorted(ayri_ilce))
    for q, c in rnd.sample(egitim, 14):
        print("  ", q, "->", c)


if __name__ == "__main__":
    main()
