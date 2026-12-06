# Çanta, ayakkabı, takı ve kozmetik kalite girdileri

Her kategoride açık lisanslı, gerçek bir kaynak fotoğraf ve aynı kaynaktan dört kontrollü türev var. Toplam 20 JPEG hazırlanır. Bunların 16’sı simülasyondur. Bu set, 20 ayrı ürün, çekim veya prodüksiyona hazır referans reklam anlamına gelmez. Set sonraki kalite değerlendirmesi için girdi sağlar, uygulamada kategori veya şablon açmaz.

| Koşul | Uygulanan değişiklik |
| --- | --- |
| Amatör telefon görünümü | Orijinal fotoğrafta hafif eğim ve asimetrik kırpma, düşük doygunluk, yumuşatma ve JPEG sıkıştırması. Ayrı bir telefon çekimi değildir. |
| Temiz stüdyo | Elle işaretlenmiş ürün sınırı, nötr fon ve yumuşak gölge. Fiziksel stüdyo çekimi değildir. |
| Karmaşık arka plan | Aynı ürün sınırı, programatik üretilmiş desenli ve bindirmeli raf sahnesi. Fiziksel mekân çekimi değildir. |
| Düşük ışık | Pozlama azaltma, sıcak renk kayması, köşe kararması ve sabit tohumlu gürültü. Fiziksel düşük ışık veya sensör testi değildir. |
| Yüksek çözünürlük | Kaynaktan elde edilen JPEG baytları. EXIF yönü de dahil olmak üzere dosya korunur. |

Stüdyo ve karmaşık arka plan varyantlarında elle çizilmiş sınır, test sahnesinin hazırlanmasında kullanılır. Model başarısının veya piksel doğruluğunun ölçümü için referans maske değildir. Ayakkabıda çiftin üstteki profili izole edilir, orijinalde iki görünüş birlikte bulunur. Yüzük, görüntüde destek çubuklarıyla kısmen örtüşür. Görünmeyen ürün bölgesi tamamlanmaz ve sınırda kaynak yansımaları görülebilir. Kozmetik şişesinin saydam kenarları, kaynaktaki arka plan rengini kısmen içerir.

## Kaynak ve türev izinleri

| Kategori | Kaynak ve fotoğrafçı | Lisans | Orijinal gösterim |
| --- | --- | --- | --- |
| Çanta | [Black handbag.jpg — Tahrirchiqiz](https://commons.wikimedia.org/wiki/File:Black_handbag.jpg) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 3060 × 4080 |
| Ayakkabı | [Running shoes.jpg — Kulmalukko](https://commons.wikimedia.org/wiki/File:Running_shoes.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | 3616 × 3304 |
| Takı | [750-white gold ring.jpg — Mauro Cateb](https://commons.wikimedia.org/wiki/File:750-white_gold_ring.jpg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | 4320 × 3240 |
| Kozmetik | [Lipstick, Cosmetics.jpg — Jubair1985](https://commons.wikimedia.org/wiki/File:Lipstick,_Cosmetics.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | 2005 × 3008 |

Her türev kendi kaynak görselinin lisansıyla sunulur. Fotoğraflar şirketten veya markalardan onay alındığını göstermez. Ürünlerdeki markalar ve logolar, kalite denetiminin gözlem noktalarıdır. Türevleri paylaşırken `manifest.json` içindeki atıf, lisans bağlantısı ve uygulanan değişiklik açıklamasını birlikte paylaşın.

## Tekrar üretim

Python 3, Pillow ve NumPy gerekir. Kaynak önbelleği boşsa betik dört resmi Wikimedia üzerinden ücretsiz olarak indirir. Kaynak SHA-256 değerleri sabitlenmiştir. Elinizde orijinal JPEG’ler varsa tablodaki Wikimedia dosya adlarının boşluklarını alt çizgiye çevirip önbellek dizinine koyabilirsiniz.

```sh
python tools/vidora2/secondary_fixtures.py \
  --source-dir /tmp/vidora-secondary-sources \
  --output /workspace/shared/downloads/vidora2/secondary-fixtures
```

Çıktı, kategori başına beş JPEG ve dosya bazında kaynak, lisans, değişiklik, boyut ve SHA-256 içeren bir `manifest.json` dosyasından oluşur. Aynı Pillow/NumPy sürümleri ve orijinal kaynaklarla tekrar üretim hedeflenir. Kaynak dosyaları ve türevler uygulama paketine dahil edilmez.
