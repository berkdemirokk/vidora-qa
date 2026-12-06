# Dark Reveal kalite kapısı

Kapı iki ayrı kanıtı değerlendirir. Masaüstü sanat yönetimi videosu kompozisyonu, hareket ritmini ve ses tasarımını gösterir. iOS sürüm kararı için aynı beş girdiyle uygulamadan alınmış videolar gerekir. Her girdinin sonucu ve çıktıyı üreten commit kaydedilir.

## Kabul ölçütleri

| Alan | Ölçüm veya inceleme | Kabul koşulu |
|---|---|---|
| Dosya | `tools/vidora2/verify_video.py` | 300 decoded kare, 30 FPS, 10 saniye, 1080×1920, H.264 MP4 ve AAC. |
| Ses | FFmpeg EBU R128 ve kulaklıkla dinleme | -25 ile -10 LUFS, tepe en fazla -1 dBTP, kesik kapanış veya duyulur clipping yok. Giriş, açılma, detay ve kapanış zamanları kontrol edilir. |
| Sahne | 0,6 / 2,3 / 4,5 / 6,8 / 8,9 / 9,8 sn kareleri ve tam hız oynatma | Arka ışık, ön/arka atmosfer ve kamera ayrı hareket eder. Kesik, sıçrama ve bir karelik geri dönüş görülmez. |
| Ürün kimliği | Girdi fotoğrafı ve 4,5 / 6,8 / 8,9 sn kareleri yan yana | Etiket, yazım, oran, renk ve yüzey detayı korunur. Ürün ölçeği ve yerleşimi amaçlıdır. Macrodaki kontrollü kırpma yalnızca detay planına aittir. |
| Maske | Silüet, şişe kapağı, yarı saydam cam ve etiket konturunda %100 inceleme | Arka plan kalıntısı ve çevrede görünür kontur halesi yok. Güvenilir maske elde edilemezse açık hata gösterilir. |
| Kompozisyon | Son iki saniyede güvenli alan ve telefon ekranında okunabilirlik | CTA/metin ürün etiketine taşmaz. Sosyal uygulama kaplamaları altında ana ürün ve marka okunabilir. |
| Uygulama akışı | Fotoğraf izinleri, art arda render, iptal veya arka plan, kayıt ve paylaşım | Hata kullanıcıya gösterilir, yarım dosya başarılı sonuç olarak görünmez, kütüphanedeki önceki projeler açılır. |
| Cihaz performansı | Fiziksel iPhone üzerinde performans kaydı | Export süresi, tepe bellek, iptal gecikmesi ve termal durum cihaz modeliyle birlikte kaydedilir. Yavaş cihazda donma veya terminate görülmez. |

Ürün sadakati için sayısal rapor eklenecekse ürünün sabit landmark'ları ile etiketi kullanılır. Kamera dönüşümü telafi edildikten sonra silüet IoU ve aydınlatma telafili renk farkı raporlanır. Cam için bir alfa hatasını yalnızca ortalama renge bakarak geçirme. Ana açılma ve final karelerinde insan incelemesi gerekir.

Simulator derlemesi Swift ve JavaScript entegrasyonunu doğrular. Simulator çıktısı da dosya ve UI regresyonları için değerlidir. Gerçek cihaz kalitesi veya performansı için cihaz kaydı gerekir. Geçerli cihaz kanıtı elde edildiğinde Liquid Gold, Frozen Luxury, Gravity ve Water Splash sırasıyla aynı kapıdan değerlendirilir.

## Kanıt dosyaları

Her kaynak için fotoğrafın kökeni, koşul adı ve render'ın commit'i ile video saklanır. Teknik rapor için:

```sh
python tools/vidora2/verify_video.py dark-reveal.mp4 evidence/dark-reveal
```

Bu komut kareleri ve makine tarafından değerlendirilen raporu kaydeder. Sahne, ürün ve uygulama kabulü incelemeci tarafından ayrıca işaretlenir.

## FORM 07 referans ölçümü

Masaüstü referansı 1080×1920 H.264 MP4, 30 FPS ve 300 dekode kare içeriyor. Video ve iki kanallı AAC ses 10,000 saniye. Ses seviyesi −18,0 LUFS, gerçek tepe −5,9 dBTP. Altı dekode karede kapak ve etiket, ana pozdan detay ve kapanışa kadar tutarlı göründü. İlk kareler silüet olarak tasarlandı. Yansıma ve sis katmanlı simülasyonlar. Render, Blender ile üretilen FORM 07 şişesinin bilinen matını kullanıyor. Bu ölçüm iOS Vision segmentasyonu, cam geçirgenliği veya fiziksel cihaz performansı için kanıt sayılmıyor.

25 girdilik paket iki kaynak manifesti içerir. Parfümde beş sentetik koşul var. Çanta, ayakkabı, takı ve kozmetikte her kategori için bir lisanslı gerçek kaynak ve dört kontrollü türev var. [Referansı yeniden üretme](../../tools/vidora2/README.md) · [Kaynak ve lisans ayrıntıları](SECONDARY_FIXTURES.md)

## iOS Simulator doğrulaması

`a3ee0ea` macOS koşusunda Swift ve iOS uygulaması derlendi. Maestro hazır amber şişe maskesini kullanarak Studio'dan Dark Reveal'e girdi, videoyu oynattı ve Fotoğraflar'a kaydetti. GitHub artefaktındaki uygulama MP4'ü çalışma alanında yeniden ölçüldü. On teknik kontrol geçti. Çıktı 1080×1920 H.264 MP4, 30 FPS ve 300 kare. Video ve AAC ses 10 saniye. Ses −18,0 LUFS ve −5,8 dBTP. [Simulator koşusu ve artefaktı](https://github.com/berkdemirokk/vidora-qa/actions/runs/47647962512)

Altı dekode kare sis ve zemin yansıması hareketini, ana kadrajı ve detay kesmesini gösteriyor. Hazır örnek şişede etiket yok. Cam kenarı, etiket okunabilirliği ve gerçek girdilerde Vision maskesi için beş parfüm dosyasının cihaz çıktısı gerekli. Tarihsel `c816157d` Pop kesimi ve Dark Reveal aynı amber şişeyi kullanıyor. Kare karşılaştırmasında Pop 720p fiyat kompozisyonunu, Dark Reveal 1080p katmanlı ışık ve sis kompozisyonunu gösteriyor. Şablon ve çözünürlük farkı nedeniyle bu inceleme sayısal regresyon ölçümü olarak kullanılmadı.

Son tam JavaScript koşusunda 1.233 kontrolden 1.229'u geçti. Dört hata, temiz başlangıç ağacında da görülen QA kopyası eksiklerinden geliyor. Worker kaynakları ve `apps/mobile/store.config.json` depoda mevcut değil. Mobil ve web typecheck ile iOS JavaScript paket dışa aktarımı geçti.

## Referansın karelerinden çıkarılan Dark Reveal revizyonu

FORM 07 ve ilk iOS dışa aktarımının 0,6 / 2,3 / 4,5 / 6,8 / 8,9 saniye kareleri incelendi. FORM 07'de ana ürün, zemine oturan bir silüetle açılıyor. Detay planı boyun ve etikete geçtiğinde alt gövde kadraj dışına çıkıyor. Son plan, ana kadrajı geri getiriyor. İlk iOS çıktısında sis ürün çevresinde daha geniş bir alana yayılıyor ve 6,8 saniye karesi şişenin tamamını göstererek ana planla benzer bir kompozisyon üretiyordu.

Revizyon sis, yer yansıması ve parçacık seviyelerini düşürüyor. Ana planlarda şişe tabanı aynı konumda kalıyor. Dar şişelerde detay kesmesi 2,08× büyütmeyle şişenin üst kısmına yöneliyor. Geniş şişelerde büyütme yan boşluğu koruyacak şekilde azalıyor. Kapanış ana kadraja dönüyor. Bu kararlar eldeki Vidora MP4'lerinden çıkarıldı. Kullanıcının sözünü ettiği Instories videosu çalışma alanında bulunmadı.

### Dark Reveal revizyonunun Simulator sonucu

`81e1dfc` koşusunda Studio üzerinden örnek fotoğraf seçildi. Ana ürün, detay ve kapanış kareleri native still API’siyle çizildi. Maestro üç kareyi, ardından video üretimini ve Photos kaydını doğruladı. İndirilen MP4 çalışma alanında tekrar ölçüldü. 1080×1920 H.264 MP4, 30 FPS, 300 kare, 10 saniye ve AAC koşulları sağlandı. 6,8 saniye karesi önceki iOS çıktısıyla yan yana incelendi. Yeni kompozisyonda kapak ve omuz belirgin biçimde kadraja giriyor, 8,9 saniyede tam şişe geri dönüyor. Bu koşu mevcut hazır amber şişe maskesini kullandı. [Simulator koşusu](https://github.com/berkdemirokk/vidora-qa/actions/runs/47683433622)
