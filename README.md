# Yeşil Hat

İstanbul'un minibüs ve taksi dolmuş hatlarını elektrikliye geçiş önceliğine göre sıralayan harita.
Canlı site: https://yesilhatsa.github.io/yesil-hat/

Bu bir öğrenci projesidir; sonuçlar tahmindir. Varsayımların ve kaynakların tamamı sitede
"Varsayımlar ve puanlama" bölümünde yazılıdır.

## Klasörler

- `index.html`, `app.js`, `style.css`: site. Bütün hesap `app.js` içindeki `compute()` işlevindedir.
- `data/routes.json`: hatlar, son duraklar, ruhsat sayıları, yokuş ve ilçe bilgisi.
- `data/air.json`: İBB hava kalitesi istasyonlarının yıllık NO₂ ve PM10 ortalaması.
- `data/yorumlar.json`: ince ayarlı dil modelinin her hat için yazdığı kısa değerlendirme.
- `tools/`: veriyi üreten betikler.

## Veriyi yeniden üretmek

Gerekenler: Python 3.11 ya da üstü. Dört veri betiği yalnızca standart kütüphaneyi kullanır.

1. İBB Açık Veri Portalı'ndan (https://data.ibb.gov.tr) şu dosyaları bir klasöre indir, adlarını değiştirme:
   - `minibus-hatlari-verisi.geojson`
   - `minibus-duraklari-verisi.geojson`
   - `taksi-dolmus-hatlari-verisi.geojson`
   - `taksi-dolmus-duraklari-verisi.geojson`
   - `toplu-tasima-araclarina-verilen-calisma-ruhsati-sayilari.csv`
2. İstanbul ilçe sınırlarını GeoJSON olarak indir (OpenStreetMap kaynaklı; her özelliğin `name` alanı ilçe adı olmalı).
3. Betikleri bu sırayla çalıştır:

```
python -I tools/build_data.py <ham_veri_klasoru> data/routes.json
python -I tools/add_districts.py data/routes.json <ilce_sinirlari.geojson>
python -I tools/add_elevation.py data/routes.json
python -I tools/build_air.py data/air.json
```

Dikkat edilecekler:

- `add_districts.py` ve `add_elevation.py`, `routes.json` dosyasının üzerine yazar; önce yedeğini al.
- `add_elevation.py` Open Topo Data (SRTM 30 m) servisini, `build_air.py` İBB hava kalitesi servisini
  canlı olarak sorgular. Servisler değişirse ya da veri güncellenirse çıktı birebir aynı olmaz.
  Sitedeki hava verisi Aralık 2025 - Kasım 2026 dönemine aittir.
- İBB verisi güncellenirse hat ve durak sayıları değişebilir.

## Dil modeli

`tools/llm/` içindeki betikler bir ekran kartı ve Unsloth ortamı ister; siteyi çalıştırmak için gerekmez.

- `build_dataset.py`: sitenin hesap sonuçlarından eğitim ve sınama örnekleri üretir.
- `egit.py`: hazır bir Türkçe modeli (MARS v0.2, Llama 3.1 8B tabanlı) LoRA ile ince ayarlar.
- `sina.py`: eğitimde görülmemiş hatlarda modelin girdide olmayan sayı yazıp yazmadığını denetler.
- `yorum_uret.py`: bütün hatlar için `data/yorumlar.json` dosyasını yazar.

Model sayı hesaplamaz; yalnızca kendisine verilen hat verisini cümleye döker. Betiklerdeki model
yolları bizim bilgisayarımıza göredir, kendi yolunla değiştirmen gerekir.

## Ek özellikler (plan.js)

- **Yıl yıl oynatma:** senaryodaki hatlar 2027-2035 arasına eşit dağıtılıp sırayla gösterilir. Bu bir
  takvim önerisi değil, sıralamanın gösterimidir.
- **Şarj kurulacak son duraklar:** her son durak için şarj noktası sayısı, kurulu güç ve günlük enerji
  tahmini; CSV olarak indirilebilir. Şebeke kapasitesi verisi içermez.
- **Yükseklik profili:** hat kartında ve 9:16 hikâye kartında, 250 m aralıklı SRTM yükseklikleri.
- `tools/insta.mjs` ve `tools/insta_page.js`: sitenin dikey tanıtım videolarını kare kare kaydeder.

## Bilinen sınırlar

- Hat başına araç sayısı yayımlanmıyor; toplam ruhsat sayısı durak sayısına (minibüs) ya da hat
  uzunluğuna (dolmuş) göre dağıtılarak tahmin edildi.
- Dizel ve elektrik tüketimi ölçüme dayanmıyor. CO₂ kazancı bu iki varsayıma çok duyarlıdır;
  site bu yüzden tek sayı yerine aralık da gösterir.
- Geri ödeme yalnızca yakıt farkını sayar; bakım, batarya değişimi, teşvik ve faiz yoktur.
- Motorinin karbonu yalnızca egzozdan çıkanı sayar.

## Veri kaynakları

İBB Açık Veri Portalı, OpenStreetMap katkıcıları, Open Topo Data (SRTM), T.C. Enerji ve Tabii
Kaynaklar Bakanlığı, TÜİK, EPA. Ayrıntılı liste sitededir.

## Grafikler ve çoklu karşılaştırma (charts.js)

- **Grafikler kartı:** senaryo kartındaki altı sayının (CO₂, dizel, araç, şarj noktası, yatırım, geri ödeme) hat sayısına göre eğrisi; seçilen göstergede en yüksek 10 hat; ilçelere göre önlenecek CO₂. Grafiğe tıklayınca senaryo o hat sayısına geçer. Kart açık gelir. Her grafiğin tablo karşılığı vardır.
- **Çoklu karşılaştırma:** hat kartındaki "Karşılaştırmaya ekle" ile en çok 4 hat sabitlenir; seçili hat beşinci sütun olur. Tablo ve çubuk grafik birlikte gösterilir. Bağlantı: `?hat=C50&kiyas=A31,D11`.

## Basit ve Ayrıntılı görünüm

Site **Basit** görünümde açılır: arama kutusu, harita, hat sonucu (sıra, tek cümle, otomobil karşılığı, WhatsApp'ta paylaş) ve ilk 10 hat. **Ayrıntılı** görünümde bütün kartlar (senaryo, grafikler, karşılaştırma, ilçeler, son duraklar, varsayımlar, tur) vardır. Üstteki düğme görünümü değiştirir; seçim tarayıcıda hatırlanır.

- `?mod=ayrinti` Ayrıntılı, `?mod=basit` Basit açar. `kiyas`, `n`, `ilce`, `grafik=1`, `tur=1`, `hava=1` içeren bağlantılar da Ayrıntılı açılır.
- Görünüm sınıfını (`mod-basit` / `mod-ayrinti`) `index.html` başındaki küçük betik koyar; gizleme kuralları `extras.css` içindedir.

## Açılış gösterisi (show.js) ve harita animasyonu (mapanim.js)

İlk girişte haritada hatlar öncelik sırasıyla yeşile döner, sayaç akar (yaklaşık 8 saniye), sonra senaryo eski hat sayısına döner. Bir kez oynar; dokununca geçilir. `?show=1` her zaman oynatır, `?show=0` kapatır. "Hareketi azalt" ayarı açıkken, bir hat bağlantısıyla gelindiğinde ve otomatik tarayıcılarda kendiliğinden oynamaz.

`mapanim.js` senaryodaki hatların üzerinde gidip gelen noktaları çizer (süs amaçlıdır, gerçek araç konumu değildir); `?anim=0` kapatır. 3B görünüm kaldırılmıştır.

Denemeler: `tools/chk_basit.mjs` (görünümler ve gösteri), `tools/chk_grafik.mjs` (grafikler ve karşılaştırma), `tools/chk_halk.mjs` (telefonda sayfa uzunluğu, yazı boyu, dokunma hedefleri).

## Sunum modu (sunum.js)

`?sunum=1` haritayı tam ekran yapar ve solda büyük yazılı bir sahne kartı açar. On sahne vardır ve akış Sorun → Çözüm → Kullanıcı düzenindedir: kapak; sorun (halk: NO₂ ve gürültü), sorun (devlet ve belediye: ithal dizel, karbon); çözüm (hepsi elektrikli olsa, önce hangisi, nasıl sıraladık, birinci hat, yıl yıl); kullanıcı (halk, belediye, elektrik dağıtım şirketi); QR kod. Sayılar sitenin hesabından canlı okunur. Dışarıdan alınan iki sayı: elektrikli otobüsün 10 km/sa'te yaklaşık 8 dB daha sessiz olması (NZ Transport Agency Waka Kotahi, Research Report 703, 2022; 30 km/sa'te fark yok) ve Türkiye'nin ham petrolde %83 dışa bağımlılığı (Ember, "Hürmüz krizi Türkiye'ye 14 milyar dolara mal olacak", 12 Haziran 2026).

Kapak sahnesinin arka planında 4 saniyelik sessiz bir döngü oynar (`media/yesilhat-dongu.mp4`): ekibin Blender'da hazırladığı elektrikli minibüs animasyonu. Dokular ve gökyüzü Poly Haven'dan (CC0), geri kalanı özgün. Dosya açılamazsa kapakta harita görünür.

Tuşlar: sağ ok / boşluk / PageDown ileri, sol ok / PageUp geri, 1-9 ve 0 sahneye git, F tam ekran, Esc çıkış. Harita karoları internet ister; internet yoksa hatlar yine çizilir ama altlık harita gelmez.

`qr.svg` sitenin QR kodudur; `tools/make_qr.py` üretir ve okutarak denetler (bu depoda yalnızca çıktısı vardır). Deneme: `tools/chk_sunum.mjs`.
