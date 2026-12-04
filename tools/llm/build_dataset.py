"""Yeşil Hat - "hat yorumu" modeli için eğitim verisi üretir.

Kullanım: python -I tools/llm/build_dataset.py tools/llm/hatlar.json tools/llm
Girdi: sitedeki hesabın dökümü (tools/video/dump_lines.mjs üretir).
Çıktı: egitim.jsonl ve sinama.jsonl (her satır: sistem + kullanıcı + asistan mesajı).

Model sayı hesaplamaz: sayılar girdide verilir, model yalnızca Türkçe değerlendirmeyi yazar.
Hedef metinler kurallarla ve çok sayıda cümle kalıbıyla üretilir; bu yüzden içlerindeki her sayı girdiyle aynıdır.
Sınama kümesi, eğitimde hiç görülmeyen hatlardan oluşur.
"""
import json
import random
import sys
from pathlib import Path

SISTEM = ("Sen Yeşil Hat'ın asistanısın. Sana İstanbul'daki bir minibüs ya da dolmuş hattının verileri verilir. "
          "Yalnızca verilen sayıları kullanarak, hattın elektrikliye geçiş önceliğini 4-6 cümleyle Türkçe değerlendir. "
          "Veride olmayan sayı ya da bilgi ekleme.")
SINAMA_HATLARI = {"C50", "A31", "D25", "BL318", "ŞL05", "C83", "A19", "D46", "ÇTC04", "B34", "C127", "A26", "BŞK2", "C310", "A73"}
TUR = {"minibus": "minibüs", "dolmus": "dolmuş"}
MOD = {"full": "son durak şarjı seferi karşılıyor", "day": "batarya günü çıkarıyor, gece şarjı gerekir", "midday": "gün ortasında ek şarj gerekir"}


def sayi(x):
    """Türkçe biçim: 1234.5 -> 1.234,5"""
    if isinstance(x, float) and x != int(x):
        s = f"{x:,.1f}"
    else:
        s = f"{int(x):,}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def para(milyon):
    return f"{sayi(round(milyon / 1000, 1))} milyar TL" if milyon >= 1000 else f"{sayi(milyon)} milyon TL"


def girdi(r):
    satirlar = [
        f"hat: {r['no']} {r['ad']}",
        f"tür: {TUR[r['tur']]}",
        f"ilçeler: {', '.join(r['ilce']) or 'bilinmiyor'}",
        f"öncelik sırası: {r['sira']} / {r['toplam']}",
        f"puan: {r['puan']} / 100",
        f"şarj uyumu puanı: {r['sarj']}",
        f"ortak son durak puanı: {r['ortak']}",
        f"karbon etkisi puanı: {r['karbon']}",
        f"şarj durumu: {MOD[r['mod']]}",
        f"hat uzunluğu: {sayi(r['km'])} km",
        f"araç başına günlük sefer: {r['sefer']}",
        f"tahmini araç: {r['arac']}",
        f"son durağı kullanan başka hat: {r['baskaHat']}",
        f"km başına tırmanış: {sayi(r['tirmanis'])} m",
        f"yılda önlenecek CO2: {sayi(r['co2'])} ton",
        f"şarj noktası (tek başına): {r['sarjNoktasi']}",
        f"tahmini yatırım: {para(r['yatirimMilyon'])}",
        "geri ödeme: " + (f"{sayi(r['geriOdeme'])} yıl" if r["geriOdeme"] is not None else "geri ödemez"),
        "yakındaki NO2 ölçümü: " + (f"{sayi(r['no2'])} µg/m³ ({r['no2Istasyon']} istasyonu)" if r["no2"] is not None else "yok"),
    ]
    return "\n".join(satirlar)


def yorum(r, rnd):
    sec = rnd.choice
    hat = f"{r['no']} {r['ad']}"
    c = []

    # 1) Sıra
    oran = r["sira"] / r["toplam"]
    if r["sira"] <= 20:
        konum = sec(["ilk dönüştürülmesi gereken hatlar arasında", "en öncelikli hatlardan biri", "listenin en üst bölümünde"])
    elif oran <= 0.35:
        konum = sec(["üst sıralarda", "öncelikli sayılabilecek bir yerde", "listenin üst yarısının başında"])
    elif oran <= 0.7:
        konum = sec(["orta sıralarda", "ne en öncelikli ne de en son sırada", "listenin ortasında"])
    else:
        konum = sec(["alt sıralarda", "öncelik listesinin sonlarında", "şimdilik bekleyebilecek hatlar arasında"])
    c.append(sec([
        f"{hat} hattı {r['toplam']} hat içinde {r['sira']}. sırada ve {r['puan']} puanla {konum}.",
        f"{hat}, {r['puan']} puanla {r['toplam']} hat arasında {r['sira']}. sırada; yani {konum}.",
        f"{r['toplam']} hattın sıralamasında {hat} {r['sira']}. sırada yer alıyor ({r['puan']} puan); {konum}.",
    ]))

    # 2) Üç ölçüt: güçlü olandan zayıfa
    def sarj():
        if r["mod"] == "full":
            return sec([
                f"{sayi(r['km'])} km'lik hatta araç son durakta beklerken aldığı şarjla bir sonraki seferi çıkarabiliyor (şarj uyumu {r['sarj']})",
                f"hat {sayi(r['km'])} km olduğu için son durak şarjı bir seferin enerjisini karşılıyor (şarj uyumu {r['sarj']})",
            ])
        if r["mod"] == "day":
            return sec([
                f"{sayi(r['km'])} km'lik hatta son durak şarjı tek başına yetmiyor, ama batarya günü tamamlıyor; gece şarjı gerekir (şarj uyumu {r['sarj']})",
                f"son durakta alınan şarj bir seferi tam karşılamıyor; yine de batarya günü çıkarıyor ve gece şarjıyla çalışır (şarj uyumu {r['sarj']})",
            ])
        return sec([
            f"{sayi(r['km'])} km'lik hat uzun; gün ortasında ek şarj molası ya da daha büyük batarya gerekir (şarj uyumu {r['sarj']})",
            f"hat {sayi(r['km'])} km olduğu için batarya günü tamamlayamıyor ve gün içinde ek şarj ister (şarj uyumu {r['sarj']})",
        ])

    def ortak():
        if r["baskaHat"] == 0:
            return sec([
                f"son durağını başka hat kullanmıyor, bu yüzden kurulacak şarj noktası yalnızca bu hatta hizmet eder (ortak son durak {r['ortak']})",
                f"son durağı kimseyle paylaşılmıyor; şarj yatırımı tek hatta kalır (ortak son durak {r['ortak']})",
            ])
        return sec([
            f"son durağını {r['baskaHat']} başka hat da kullanıyor, yani kurulan şarj noktaları paylaşılabilir (ortak son durak {r['ortak']})",
            f"son durağı {r['baskaHat']} başka hatla ortak; aynı şarj altyapısı birden çok hatta yarar (ortak son durak {r['ortak']})",
        ])

    def karbon():
        return sec([
            f"tahmini {r['arac']} araçla yılda yaklaşık {sayi(r['co2'])} ton CO₂ önlenir (karbon etkisi {r['karbon']})",
            f"hat elektrikli olursa tahmini {r['arac']} araç için yılda {sayi(r['co2'])} ton CO₂ önlenir (karbon etkisi {r['karbon']})",
        ])

    olcut = sorted([(r["sarj"], sarj), (r["ortak"], ortak), (r["karbon"], karbon)], key=lambda t: -t[0])
    guclu, orta, zayif = (f() for _, f in olcut)
    c.append(sec([
        f"En güçlü yanı: {guclu}.",
        f"Öne çıkan ölçüt şu: {guclu}.",
        f"Hattı yukarı taşıyan şey: {guclu}.",
    ]))
    c.append(sec([
        f"Buna karşılık {zayif}; ayrıca {orta}.",
        f"Zayıf kaldığı yer: {zayif}. Bunun yanında {orta}.",
        f"Diğer iki ölçütte durum şöyle: {orta}; {zayif}.",
    ]))

    # 3) Maliyet
    yat = para(r["yatirimMilyon"])
    if r["geriOdeme"] is None:
        c.append(sec([
            f"Hat tek başına kurulursa {r['sarjNoktasi']} şarj noktası ve yaklaşık {yat} yatırım gerekir; bu varsayımlarla yakıt tasarrufu yatırımı geri ödemiyor.",
            f"Tek başına kurulum {r['sarjNoktasi']} şarj noktası ve yaklaşık {yat} tutar, ancak yakıt tasarrufu bunu geri ödemeye yetmiyor.",
        ]))
    else:
        c.append(sec([
            f"Hat tek başına kurulursa {r['sarjNoktasi']} şarj noktası ve yaklaşık {yat} yatırım gerekir; yakıt tasarrufuyla {sayi(r['geriOdeme'])} yılda geri döner.",
            f"Tek başına kurulum için {r['sarjNoktasi']} şarj noktası ve yaklaşık {yat} gerekiyor; geri ödeme süresi {sayi(r['geriOdeme'])} yıl.",
            f"Maliyet tarafında {r['sarjNoktasi']} şarj noktası ve yaklaşık {yat} yatırım var; yakıt tasarrufu bunu {sayi(r['geriOdeme'])} yılda karşılar.",
        ]))

    # 4) İsteğe bağlı: yokuş ve hava
    if r["tirmanis"] >= 18:
        c.append(sec([
            f"Güzergâh yokuşlu (km başına {sayi(r['tirmanis'])} m tırmanış); bu hem dizel hem elektrikli araçta tüketimi artırıyor.",
            f"Km başına {sayi(r['tirmanis'])} m tırmanışla yokuşlu bir hat; tüketim düz hatlara göre daha yüksek.",
        ]))
    if r["no2"] is not None and r["no2"] > 40:
        c.append(sec([
            f"Yakındaki {r['no2Istasyon']} istasyonunda yıllık NO₂ ortalaması {sayi(r['no2'])} µg/m³ ile AB'nin 40 µg/m³ sınırının üstünde; bu bölgede elektrikliye geçiş hava kalitesi açısından da anlamlı.",
            f"{r['no2Istasyon']} istasyonunun yıllık NO₂ ortalaması {sayi(r['no2'])} µg/m³; bu, AB'nin 40 µg/m³ sınırını aşıyor ve hattın geçtiği bölgede egzozun azalması ayrıca önem taşıyor.",
        ]))

    # 5) Uyarı
    c.append(sec([
        "Araç sayısı durak sayısından tahmin edildiği için karbon ve maliyet değerleri yaklaşıktır.",
        "Unutmamak gerekir ki araç sayısı yayımlanmıyor; buradaki değer durak sayısına dayanan bir tahmindir.",
        "Bu sonuçlar tahmini araç sayısına dayanıyor; gerçek sayı girilirse değerlendirme değişebilir.",
    ]))
    return " ".join(c)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    rows = json.load(open(sys.argv[1], encoding="utf-8"))
    out = Path(sys.argv[2])
    train, val = [], []
    for r in rows:
        rnd = random.Random(f"{r['no']}-{r['set']}")
        ex = {"messages": [{"role": "system", "content": SISTEM}, {"role": "user", "content": girdi(r)}, {"role": "assistant", "content": yorum(r, rnd)}]}
        (val if r["no"] in SINAMA_HATLARI else train).append(ex)
    random.Random(7).shuffle(train)
    for name, data in (("egitim.jsonl", train), ("sinama.jsonl", val)):
        with open(out / name, "w", encoding="utf-8") as f:
            for ex in data:
                f.write(json.dumps(ex, ensure_ascii=False) + "\n")
    # Modeli kullanan araçlar için: her hattın hazır girdi metni (sitenin varsayılan ayarlarıyla).
    hazir = {"sistem": SISTEM, "hatlar": [{"no": r["no"], "ad": r["ad"], "ilce": r["ilce"], "girdi": girdi(r)} for r in rows if r["set"] == 0]}
    json.dump(hazir, open(out / "girdiler.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("eğitim:", len(train), "sınama:", len(val))
    ornek = next(e for e in val if "C50" in e["messages"][1]["content"])
    print("--- GİRDİ ---\n" + ornek["messages"][1]["content"] + "\n--- HEDEF ---\n" + ornek["messages"][2]["content"])


if __name__ == "__main__":
    main()
