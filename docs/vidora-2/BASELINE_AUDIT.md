# Vidora 2.0 başlangıç denetimi

Başlangıç dalı: `claude/vidora-1.3-final-sprint`, GitHub ile doğrulanan commit `3371e5f7c3e9ace1c5d735a407a94ba379fa4d50`. Uzak varsayılan dal `99f5dc9a` bu commit'in atasıdır. İki ek değişiklik Product DNA kalite kontrolü ve TestFlight/iOS SDK iş akışıyla ilgilidir. Hedef dal uzakta bulunmadı ve bu commit'ten yerel olarak açıldı.

507 izlenen dosyanın envanteri mobil rotaları, TypeScript ürün ve sahne modellerini, yerel iOS modüllerini, medya ve lisans varlıklarını, Maestro senaryolarını, web sayfasını, ortak paketleri, API testlerini, araçları ve sekiz GitHub Actions dosyasını kapsar. Aşağıdaki değerlendirme erişilebilir akış ve doğrulama türünü birlikte ele alır.

| Alan | Sınıf | Kanıt ve sınır |
|---|---:|---|
| Ana ekran ve oluşturma | 4 | Studio ana sayfası ürün seçimi, örnek, galeri ve editoryal girişler içeriyor. `SINGLE_FLOW=true` iken temel şablon kontrolü campaign, discount ve showcase ile sınırlı. Editoryal galeri girişleri temel üçlüden ayrı. |
| Gelişmiş editör | 3 | `editor.tsx` single flow durumunda ana sayfaya yönlendiriyor. `create.tsx` seçili düzenleme araçlarını ve sonuç ekranını içeriyor. |
| Video ve kayıt | 7 | `video.tsx` oynatma ve kayıt akışını, native ProductRenderer MP4 ve ses yazımını içeriyor. Photos izni, fiziksel cihaz ve gerçek çıktı bu Linux ortamında çalıştırılamıyor. |
| Anlık önizleme | 4 | `src/studio` native proxy, poster ve flipbook yollarını barındırıyor. Native proxy ve tam render kare kodunu paylaşıyor. Çözünürlük, kare hızı, renk ve final export eşliği görsel ölçüm bekliyor. |
| Kamera ve tarifler | 4 | `src/recipes` kamera anahtarları, sahne geçişleri, fotoğraf malzemesi azaldığında tarifleri ve editoryal kesimleri tanımlıyor. Derinliğe dayalı veya çok açılı davranış kapsamı ayrıca doğrulanmalı. |
| Yerel render | 7 | Core Graphics, Core Image, iOS ürün/maske modülleri, AVAssetWriter H.264 ve PCM-to-AAC hattı mevcut. Uygulama görsel kalitesi ve GPU performansı cihazda ölçülmedi. |
| AI Studio girişi | 3 | `FEATURES.aiStudio=false`. Rota ve onay akışı kaynakta mevcut. |
| AI Sahne | 7 | `cloud.ts` ve `cloud-rules.ts` fotoğrafı paylaşıp JPEG yanıtını cache'e alıyor. Build-time Worker URL gerekli ve Worker kaynakları envanterde yok. Üretim servisine istek gönderilmedi. |
| Gerçek AI video | 6 | QA deposunda üretim modeli, doğrulanabilir inference servisi veya etkin production provider zinciri yok. |
| Product Lock | 4 | `LOCK_ENABLED=true`, `HERO_LOCK=false`. Native ölçüm, beklenen yerleşim, paste-back ve reddetme akışı mevcut. Saydam cam ve okunabilir etiket cihazda denenmedi. |
| Sahne kalitesi | 4 | `scene-quality.ts` kenar ve yansıma varsayılanları tanımlıyor. Görsel benchmark puanı oluşturacak bir katman bulunmuyor. |
| Ses | 4 | `src/music` prosedürel müzik, WAV ve loudness kodlarını içeriyor. Ticari reklam için sahneye göre miks ve dinleme değerlendirmesi gerekli. |
| Draft, proje ve mağaza | 7 | Veri koruma testleri, proje ve medya akışları, Apple/StoreKit native modülü ve mağaza metadata dosyaları mevcut. İmzalı cihazda satın alma veya proje açma denenmedi. |
| Web ve ortak paketler | 4 | Next.js sayfası, ortak Studio modeli ve workstation varsayımlarına referans veren testler mevcut. Web'de stok doku videosu iOS ürün çıktısı sayılmadı. |
| TestFlight ve iOS QA | 7 | Manuel TestFlight yüklemesi, macOS QA ve Maestro tanımları incelendi. Linux ortamı Xcode ve iOS SDK sağlamıyor. Yeni CI çalışması başlatılmadı. |

Sınıflar: 1 çalışıyor ve doğrulandı, 2 çalışıyor ve kalite yetersiz, 3 kaynakta olup kullanıcıya kapalı, 4 kısmen uygulanmış, 5 bozuk, 6 eksik, 7 harici bağımlılık bekliyor. Görsel kanıt olmadan çıkış kalitesi 1 veya 2 olarak puanlanmadı. Tarihsel test raporları güncel görsel kanıt olarak kullanılmadı.

## Referans ve kalite kapısı

Linux üzerinde FFmpeg mevcut. Xcode ve NVIDIA aracı saptanmadı. Ekli Instories videosu çalışma alanında bulunamadı. Başlangıç iOS videosu veya ekran görüntüsü üretilemedi. Dark Reveal sanat yönetimi kullanıcının yazılı storyboard'undan türetilecek.

Parfüm kapısı için ilk beş girdi farklı çekim koşullarını kapsamalı. Cihazdan aynı renderer ile önizleme ve export alınmalı. 300 kare, 1080×1920, H.264 ve AAC teknik doğrulaması, etiket ve ürün kenarları boyunca görsel inceleme, erken ve geç karelerde güvenli kadraj, efektlerin ayrı hareketi ve ses piki kontrolü kaydedilmeli. Şablon prodüksiyon erişimi ve diğer kategorilerin açılması bu incelemeye bağlı.

## Başlangıç doğrulama kayıtları

- Tam başlangıç commit'ine ait arşiv adımı GitHub'da başarılı. Çalışmada indirilebilir medya artefaktı listelenmedi. [GitHub Actions çalışması](https://github.com/berkdemirokk/vidora-qa/actions/runs/47025053825)
- Önceki `c816157d` Simulator QA çalışmasının `qa-all-q` artefaktı GitHub bağlayıcısıyla alındı. Dört MP4 ve editör, sonuç, kayıt ekranları saklandı. Pop kesiminde bulunan amber şişe Dark Reveal Simulator örneğiyle aynı. Başlangıç commit'inin kendi medya çıktısı bulunmadığından karşılaştırma bu daha eski atayı kullanıyor. [GitHub Actions çalışması](https://github.com/berkdemirokk/vidora-qa/actions/runs/46401081348)
- Temiz başlangıç ağacında cloud ve i18n testlerinin 35 kontrolünden 33'ü geçti. `cloud/worker/src/styles.ts` ve `apps/mobile/store.config.json` kaynakları QA kopyasında olmadığı için iki kontrol başarısız oldu.
