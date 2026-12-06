# Vidora 2.0 ürün araştırması

6 Aralık 2026. Ürün akışları, herkese açık dokümantasyondan ve mağaza sayfalarından incelendi. Örnek medya incelemesinde sağlayıcıların halka açık beş web videosundan birer saniye arayla kareler alındı ve dosyalar FFprobe ile ölçüldü. Bunlar sağlayıcıların seçtiği web demoları. Yeni üretim çalıştırılmadı, aynı girdilerle eşleştirilmiş bir test yapılmadı ve demoların ses kalitesi puanlanmadı.

## Rakip akışları

| Rakip | Pazara sunduğu akış ve güçlü özellik | Vidora için çıkarım |
| --- | --- | --- |
| Instories | Şablonu aç, medyayı yerleştir, kaydet. Product AI Video akışında ürün fotoğrafından sonra avatar, sahne, biçim ve dil seçilebiliyor. [App Store](https://apps.apple.com/us/app/instories-ai-photo-video/id1454762989) | İlk reklamı şablonla başlat. Ürün kadrajı ve ses, ilk üretim için kullanıcının ayarına ihtiyaç duymamalı. |
| Unreels | Fotoğrafı şablona ekleme, AI cutout, katmanlı düzenleme, hareket efektleri ve dışa aktarma seçenekleri. [App Store](https://apps.apple.com/us/app/unreels-ai-reel-video-editor/id1595817335) | Önizlemeden kaydetmeye giden yol kısa olmalı. Katman düzenleme araçları isteğe bağlı ikinci adımda açılabilir. |
| Vibedesign | Moda odaklı akışta ürün fotoğrafı, sanal giydirme ve sahne tasarımıyla kısa tanıtım videosuna dönüşüyor. Kamera ve kumaş hareketi pazarlanıyor. [Ürün videosu](https://vibedesignapp.com/yapay-zeka-video/) | Çanta, takı ve giyim aynı kamera ve kompozisyon ihtiyacına sahip değil. Türkiye’deki bu rakip, kategoriye özgü akışların bir örneği. |
| Photoroom | iOS Product Animator, ürün fotoğrafı ve hareket şablonlarıyla kısa klip üretiyor. Video Ad Maker anlatım seçenekleri sunuyor. Ürün sadakati denetimi, dönüştürülen görsellerde inceleme gerektiren bölgeleri kullanıcıya işaretleyebiliyor. [Product Animator](https://help.photoroom.com/en/articles/12539604-create-a-video-from-a-photo-with-product-animator-ios), [Product Fidelity Check](https://help.photoroom.com/en/articles/16478150-product-fidelity-check) | En yakın doğrudan rakip. Ürün sadakati mevcut bir rekabet alanı. Vidora, kaynak pikselini koruyan cihaz içi dışa aktarımı ve hareket boyunca ölçülen detay sadakatini doğrulamalı. |
| CapCut | Ürün bilgileriyle editable reklam sahneleri oluşturmayı ve sahneleri kontrol etmeyi gösteriyor. [Reklam akışı](https://www.capcut.com/features/ai-video-ad-generator-r3-4-e1-a) | Kullanıcı marka metnini doğrulayabilmeli. Varsayılan akışta tam zaman çizelgesi ihtiyacı oluşmamalı. |
| Higgsfield | Kamera galerisi dolly, truck benzeri yatay hareketler ve orbit örnekleri gösteriyor. Ads Studio ürün reklamı üretimi için birden fazla yaklaşım sunuyor. [Kamera galerisi](https://higgsfield.ai/camera-controls), [Ads Studio](https://higgsfield.ai/blog/higgsfield-ads-studio) | Kamera hareketini adıyla ve gerçek önizlemeyle anlaşılır kıl. Tek fotoğrafta görülmeyen ürün yüzeylerini gerektiren açılardan kaçın. |
| Creatify | Ürün bağlantısından medya ve ürün bilgisi çıkarıp senaryolu, avatar tabanlı reklam varyasyonları üretiyor. [URL-To-Video](https://help.creatify.ai/en/articles/12435455-url-to-video) | Hızlı varyasyon ileride anlamlı. İlk kalite kapısı tek ürünün tek reklamda güvenilir görünmesine odaklanmalı. |
| Arcads | UGC tarzında AI oyuncusuyla kısa reklam ve e-ticaret ürününe dönük video akışları. [UGC](https://help.arcads.ai/en/articles/17349967-ai-ugc-ads), [E-ticaret](https://help.arcads.ai/en/articles/17349990-e-commerce-video-ads) | İnsanlı reklam farklı bir çekim dili ve kalite profili gerektiriyor. İlk sürümde ürün merkezli sahneye odaklan. |
| Canva AI | Canva Grow, yaratıcı komutla görsel ve video reklam hazırlıyor. Canva AI görselden video da üretebiliyor. [Canva Grow](https://www.canva.com/help/create-ads/), [Görselden video](https://www.canva.com/help/image-to-video/) | Markaya ait logo ve yazı katmanı, kullanıcı için tek bir anlaşılır kontrol olabilir. |

## Örnek kare incelemesi

| Yayınlanan örnek | Ölçüm | Görülenler |
| --- | --- | --- |
| Vibedesign ürün demosu | H.264, 720×1080, 24 FPS, 5,04 sn | Yanal kadraj değişiminde modellerin pozu ve çantanın kadraj içindeki konumu birlikte değişiyor. Ürün sahnenin içinde kalıyor fakat logosunu değerlendirecek yakın plan yok. [Demo](https://vibedesignapp.com/images/seo/yapay-zeka-urun-video-sonuc.mp4) |
| Vibedesign moda demosu | H.264, 720×964, 24 FPS, 5,04 sn | Merdivendeki yürüyüşte beden, el ve çanta hareketi izleniyor. Geniş kadraj, kumaş ve dikiş sadakatini değerlendirmek için sınırlı. [Demo](https://vibedesignapp.com/images/seo/yapay-zeka-moda-video-sonuc.mp4) |
| Photoroom şablon montajı | H.264, 1176×882, 30 FPS, 14,20 sn | Birden çok ürün ve kişinin paralel kartlarda yer aldığı bir tanıtım montajı. Yakın takı planı ve tam boy moda planı farklı ölçekler kullanıyor. [Demo](https://storyblok-cdn.photoroom.com/f/191576/x/cfdbb055bc/template-1_1.mp4) |
| Photoroom Ad Maker demosu | H.264, 1176×882, 30 FPS, 9,90 sn | Oyuncu elindeki ürünü kameraya yaklaştırıyor ve boyut değişimi hissediliyor. Arayüz bindirmesi ve altyazılar bazı karelerde ürün yazısının üzerine geliyor. [Demo](https://storyblok-cdn.photoroom.com/f/191576/x/1d14de933c/ad-maker-tool-template-2-1.mp4) |
| Higgsfield kamera demosu | H.264, 600×800, 24 FPS, 5,04 sn | Geniş çevre planı kesintisiz olarak yüz ve göz detayına yaklaşıyor. Çevre kadrajdan kademeli çıkıyor. Ürün sadakati bu örnekten ölçülemez. [Demo](https://cdn.higgsfield.ai/wan2_5_motion/c5736a3e-0a77-45d7-8619-0b2868cb5231.mp4) |

Tablodaki çözünürlük ve kare hızı demo dosyalarına ait. Ürünlerin dışa aktarma ayarları veya tüm üretimlerin kalite dağılımı bu ölçümlerden çıkarılamaz.

## Müşteri yorumlarının gösterdiği sorunlar

- Instories yorumlarında abonelik sonrası şablon erişimi, abonelik geri yüklemesinden sonra kredi görünmemesi ve dışa aktarılan videonun tek karede donması bildiriliyor. Bunlar yayınlanmış kullanıcı deneyimleri. Kapsamlarını veya bugünkü yazılım sürümündeki durumu belirlemek için uygulamayı test etmek gerekir. [ABD App Store yorumları](https://apps.apple.com/us/app/instories-ai-photo-video/id1454762989?platform=iphone&see-all=reviews), [Avustralya App Store yorumları](https://apps.apple.com/au/app/instories-ai-photo-video/id1454762989?platform=iphone&see-all=reviews)
- Photoroom’un App Store sayfasında bir kullanıcı, şablonda görsel değiştirdiğinde eski görselin katmanda kalmasından şikâyet ediyor. Vidora’da ürün değiştirme ve yeniden render senaryolarında eski ürünün projeye ya da MP4’e taşınmadığı kontrol edilmeli. [App Store](https://apps.apple.com/us/app/photoroom-ai-photo-video/id1455009060)
- Arcads ve Creatify yorumlarında başarısız üretimlerde kredi tüketimi, kalite ve destek şikâyetleri bulunuyor. Bu yorumlar hata sıklığını ölçmez. Gelecekte sunulacak üretim katmanında iş durumu, kota ve tekrar deneme davranışı kullanıcıya gösterilmeli. [Arcads yorumları](https://www.trustpilot.com/review/arcads.ai?page=3), [Creatify yorumları](https://www.trustpilot.com/review/creatify.ai)

## Dark Reveal için ürün kararları

“Turn your products into cinematic ads.” vaadi, ilk çıkışta 10 saniyelik dikey bir parfüm reklamıyla doğrulanmalı. İlk akışta ürün fotoğrafı, stil seçimi, üretim, önizleme ve kaydetme/paylaşma yeterli. Kullanıcı stil seçerken gördüğü örnekle aynı renderer’ı kullanarak kendi fotoğrafından dışa aktarabilmeli.

İlk planda silüet ve arka plan hareketi, ikinci planda kontrollü açığa çıkış, üçüncü planda etiketi okutacak aydınlık ve kapanışta sabit bir ürün kadrajı değerlendirilir. Şişe silüetini, cam sınırını ve metal kapağı ilk kareyle ve kaynakla yan yana karşılaştır. Etiket yazısı hero ve kapanış karelerinde tam boyutta ve telefon genişliğinde okunmalı. Sis ile yansıma katmanları ön plan, arka plan ve gölge hareketini ayırırken ürünün kenarını bozmamalı.

Ürün sadakati rakiplerin de ele aldığı bir sorun. Photoroom’un ürün görselleri için yayınladığı benchmark, bu değerlendirmede logo, metin, doku ve şekle bakıyor. Vidora’nın doğrulanacak farkı aynı ölçütleri hareketli görüntüye, düzgün kaydetme davranışına ve cihaz içi üretime bağlamak. [Photoroom araştırması](https://www.photoroom.com/blog/top-editing-image-models-maintain-product-details-only-28-of-the-time)
