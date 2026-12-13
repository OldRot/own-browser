# Own Browser — Yol Haritası

> **Son güncelleme:** 13 Aralık 2026 · **Şu anki sürüm:** 0.24.0
> Mimari detaylar: [ARCHITECTURE.md](ARCHITECTURE.md) · Sürüm planları: [`plan/`](../plan)

## İlkeler

1. **Güvenlik varsayılanı:** Yeni her özellik, mevcut izin/IPC/CSP fuses çerçevesine uymadan kabul edilmez.
2. **Odaklı kapsam:** Tarayıcının çekirdeği (güvenli gezinme, sekmeler, kütüphane, indirmeler) önce derinleşir; yüzeysel özellik şişkinliği yapılmaz.
3. **Doğrulanabilir ilerleme:** Her sürüm; birim testler + gerçek Electron smoke + UI auditten geçmeden "bitti" sayılmaz.
4. **Şeffaf durum:** Plan dosyalarındaki işaretlemeler kodun gerçek durumuyla eşleşir; yarım iş "bitti" işaretlenmez.

## Yayınlanmış Sürümler

| Sürüm | Kapsam | Durum |
|---|---|---|
| 0.1 | Paketlenmiş başlangıç tabanı (MVP iskeleti) | ✅ Yayınlandı |
| 0.2 | Güvenlik sertleştirme (fuses, CSP, IPC allowlist, navigasyon kilidi) | ✅ Yayınlandı |
| 0.3 | Güvenli tarayıcı teslimi (izinler, çökme kurtarma) | ✅ Yayınlandı |
| 0.4 | Güvenilirlik + erişilebilirlik (klavye, focus yönetimi, atomik depolama) | ✅ Yayınlandı |
| 0.5 | İndirmeler (pause/resume/cancel, bayt doğrulamalı e2e test) + erişilebilir kütüphane satırları | ✅ Yayınlandı |
| 0.6 | Kurtarılabilir navigasyon hata sayfaları (`own-error://`) | ✅ 0.7.0 içinde tamamlandı |
| 0.7 | 0.6 + CI/Dependabot + find-in-page, zoom, oturum geri yükleme, kalıcı indirme geçmişi, arama motoru/tema ayarları | ✅ Kod tamamlandı (bkz. aşağıda kalanlar) |
| 0.7.1 | Arayüz, TAILLESS FOX arşiv sitesinin tasarım diliyle yenilendi (renk token'ları, Inter/JetBrains Mono, tilki amblemi, her zaman koyu header) | ✅ Kod tamamlandı |
| 0.8.0 | 5 ajanlı sorunsuzlaştırma turu: kalıcı permission-block bypass'ı kapatıldı, çökmüş sekmede reload/onarım, kapanışta flush, bozuk oturum kayıtlarının elenmesi, renderer focus/find düzeltmeleri, flaky testlerin giderilmesi (128 birim testi) | ✅ Kod tamamlandı |

> Not: 0.6 ayrı bir installer olarak yayımlanmadı; hata sayfası çalışması, altyapı ve
> özellik paketiyle birlikte doğrudan **0.7.0** sürümüne alındı.

## 0.6.0 — Kurtarılabilir Navigasyon Hataları ✅

**Hedef:** Başarısız ağ/HTTP navigasyonlarında boş içerik yerine güvenli, erişilebilir,
yeniden denenebilir bir hata deneyimi. Plan: `plan/feature-browser-errors-0.6.md`

- [x] Güvenli hata URL'si + HTML kaçış testleri (`tests/app-protocol.test.js`)
- [x] `own-error://` protokolü ve statik, kaçışlanmış hata şablonu
- [x] `TabManager` hata navigasyonu ve retry durumu (`errorTarget`)
- [x] Shell yenilemenin gerçek hedefi yeniden yüklemesi
- [x] **HTTP durum hataları bağlandı:** `onHeadersReceived` işaretlemesi + `onCompleted`
      yönlendirmesi (`markPendingHttpError` / `handleHttpError`); hata navigasyonu geçmişe yazılmaz
- [x] **Savunma derinliği:** `buildErrorPage` içinde `safeErrorHref` şema doğrulaması
      (http/https dışı hedefler `#`e indirgenir)
- [x] **Crash döngüsü sınırı:** Üst üste en fazla 3 kurtarma, üstel backoff (`crash-recovery.js`)
- [x] Yerel 404 (retry ile iyileşme) ve bağlantı-hatası smoke senaryoları
- [x] İzin dialogu varsayılanı "Engelle" oldu
- [ ] Paket denetimi: packaged smoke + imzalı installer doğrulaması — sertifika gerektirir (aşağıda)
- [x] Sürüm 0.7.0, README/doküman güncelleme, birim + smoke + UI audit yeşil

## 0.7 — Kalite ve Dağıtım Altyapısı

- [x] CI hattı: GitHub Actions (`ci.yml`) — Windows/Node 22, `npm ci` + `npm test`
- [x] Manuel paketleme doğrulama akışı (`package.yml`, yalnızca derleme + fuse denetimi)
- [x] Dependabot: npm + GitHub Actions haftalık güncellemeler
- [ ] **Kod imzalama:** OV/EV sertifika gerekli — sertifika sağlanınca `electron-builder`
      ortam değişkenleriyle etkinleştirilecek; o zamana kadar SmartScreen uyarısı beklenir
- [ ] **GitHub Releases:** İmzalı sürüm akışı netleşince installer + checksum yayımlanacak

## 0.8 — Kullanıcı Özellikleri ✅ (0.7.0'a alındı)

- [x] Find-in-page: Ctrl+F, sonuç sayacı, Enter/Shift+Enter gezinme, Esc ile kapatma
- [x] Yakınlaştırma: Ctrl artı/eksi/0, sekme başına seviye + oturumda kalıcılık
- [x] Oturum geri yükleme: Açık sekmeler (en fazla 20) ve aktif sekme `session.json`'da;
      kapalı sekmeyi geri açma (Ctrl+Shift+T, son 10)
- [x] Kalıcı indirme geçmişi: `downloads.json` (geri yüklenen kayıtlar `canResume:false`)
- [x] Arama motoru ayarı: Google/Bing/DuckDuckGo (Ayarlar paneli)
- [x] Tema ayarı: Koyu/açık (CSS değişkenleri, `settings:updated` yayını)
- [x] Web içeriği odaklıyken çalışan kısayollar (`before-input-event` → shell yönlendirmesi)

## 0.9 / 1.0 — Olgunlaşma (bekleyenler ve blokajlar)

| İş | Durum | Blokaj / not |
|---|---|---|
| Otomatik güncelleme (`electron-updater`) | ⬜ Bekliyor | Yeni bağımlılık + imzalı sürüm kanalı gerekli |
| Kod imzalama | ⬜ Bekliyor | OV/EV sertifika satın alma kullanıcıya ait dış süreç |
| Yerelleştirme altyapısı | ⬜ Bekliyor | UI metinleri şu an tr gömülü; katalog (örn. `locales/tr.json`) tasarımı sürüm işi |
| Platform değerlendirmesi (macOS/Linux) | ⬜ Bekliyor | Frameless UI + NSIS dışına çıkma kararı |
| Uzantı fizibilite deneyi | ⬜ Araştırma | `session.loadExtension` spike + güvenlik risk raporu; taahhüt değil |
| İçerik engelleme değerlendirmesi | ⬜ Araştırma | `webRequest` tabanlı filtre; performans/güvenlik ölçümü gerekli |

## Park Alanı (sırasız, taahhütsüz)

- Gizli mod pencereleri; profil desteği; sekme sabitleme/gruplama; dikey sekme çubuğu
- Senkronizasyon (uçtan uca şifreli, kendi sunucusuz model)
- PDF araç çubuğu özelleştirmeleri; ekran okuyucu denetim turu

## Değişiklik Kayıtları

- **2026-12-13 (0.18.0):** Ayarlar dört gruba toplandı (Genel/Görünüm/Gizlilik/Veriler, ipucu metinleriyle); varsayılan arka plan Minimal Tilki oldu (eski castle tercihi taşınır) ve sahne sis/ayla geliştirildi.
- **2026-12-13 (0.24.0):** Ücretsiz Store imzalama hattı — `npm run dist:msix` (AppX) yerelde doğrulandı, `build.appx` yer tutucu kimliği ve Store MSIX CI iş akışı eklendi; kalan tek adım Partner Center'da ücretsiz kayıt + ad rezervasyonu ve kimlik değerlerinin `build.appx`'e işlenmesi (bkz. [FREE_SIGNING](FREE_SIGNING.md)).
- **2026-12-13 (0.23.0):** Dağıtım hattı — `electron-updater` ile sessiz otomatik güncelleme (yalnızca paketli Windows sürümünde), GitHub Actions etiketli sürüm hattı (`.github/workflows/release.yml`); kod imzalama sertifika secret'larıyla (`CSC_LINK`/`CSC_KEY_PASSWORD`) etkinleşir (bkz. [DISTRIBUTION](DISTRIBUTION.md)). Kalan: sertifika temini.
- **2026-12-13 (0.22.0):** Çalışma alanları — sekme şeridindeki çiplerden isimli alanlar arasında geçiş (en fazla 8 alan; oluştur/yeniden adlandır/sil/geçiş), her alan kendi sekmelerini `workspaces.json` içinde saklar, açılışta aktif alan geri yüklenir, eski `session.json` ilk alana taşınır.
- **2026-12-13 (0.21.0):** Hız/kararlılık turu — JsonStore stat-önbelleği, indirme IPC kısmesi (100ms), render birleştirme (setTimeout), sekme DOM imza koruması, shell çökme döngüsü sınırı (60sn'de 3), main-process hata yakalama.
- **2026-12-13 (0.20.0):** Bellek tasarrufu (serbest bellek <%15'te en eski pasif sekmeleri uyutma) ve çoklu monitör pencere konumu (ikincil ekran konumu korunur, ekran kaldırılınca görünür alana kıstırılır).
- **2026-12-13 (0.19.0):** Kararlılık/performans turu — paralel açılış yüklemeleri, layout sınır önbelleği, sekme DOM imza koruması, panel listesi 100 kayıt sınırı, favicon 64KB sınırı, sekme spellcheck kapalı, main-process hata yakalama.
- **2026-12-13 (0.17.2):** Performans — sekme arka plan kısıtlaması kapatıldı, disk önbelleği 256MB'a büyütüldü, GPU blokajı yoksayılıyor.
- **2026-12-13 (0.17.1):** Yeni sekme karoları gerçek site favicon'larını kullanıyor (Google/YouTube/GitHub/Wikipedia/BBC; kaynak: sitelerin kendi favicon.ico dosyaları).
- **2026-12-13 (0.17.0):** Arka planlar ikinci tur detaylandırıldı (iğne dokulu çamlar, taş dokusu, kanopi kümeleri, sis bantları, gren+vinyet) ve rüzgâr animasyonları eklendi (sallanan ön çamlar, uçan yapraklar, esinti modülasyonu).
- **2026-12-13 (0.16.0):** Arka planlar detaylandırıldı ve canlandırıldı — temaya özgü canvas animasyonları (korlar, kar, yapraklar, ateş böcekleri, aurora, akan yıldızlar, deniz feneri hüzmesi, atom elektronları); ayarlanabilir, reduced-motion uyumlu.
- **2026-12-13 (0.15.0):** 10 yeni sekme arka planı (prosedürel üretim, ayarlanabilir).
- **2026-12-13 (0.14.1):** Yeni sekme sayfası düzeltmesi — `about:blank` sekme görünümleri gizleniyor; NTP artık fiziksel olarak görünür ve tıklanabilir.
- **2026-12-13 (0.14.0):** Yeni sekme sayfası yenilendi — üretilmiş gece-kalesi arka planı, beyaz arama hapı, ikon karoları ve kalıcı özel kısayollar (ekle/kaldır).
- **2026-12-13 (0.13.0):** Dikey sekmeler (sol sütun, ayarlanabilir) ve Chrome/Edge içe aktarma (yer işaretleri + geçmiş; BigInt zaman damgası düzeltmesiyle).
- **2026-12-13 (0.12.0):** Günlük kullanım cilası — pencere konumu/boyutu kalıcı; Ctrl+Tab ve Ctrl+1-9 sekme geçişi, orta-tık kapatma; adres çubuğu önerileri (geçmiş/yera işareti, ok tuşları); durdur düğmesi/yakınlaştırma göstergesi; ses çalan sekme göstergesi; sayfa sağ-tık menüsü; reduced-motion desteği.
- **2026-12-13 (0.11.0):** Güç özellikleri — bölünmüş ekran (sekme sağ-tık menüsünden, partner tıklanınca taraf değişimi) ve komut paleti (Ctrl+K; eylemler, sekmeler ve yer işaretlerinde Türkçe filtreleme).
- **2026-12-13 (0.10.0):** Gizlilik paketi — yerleşik izleyici alan adı engelleme (varsayılan açık), HTTPS-only modu (yerel/ağ adresleri hariç), pasif sekme uyutma (5/15/30 dk ayarlanabilir; sabit ve aktif sekmeler hariç).
- **2026-12-13 (0.9.0):** Özellik paketi — yeni sekme sayfası (hızlı bağlantılar + arama), sekme sağ-tık menüsü (sabitle/çoğalt/sessize al/diğerlerini ve sağdakileri kapat), ana sayfa düğmesi ve ayarı, ekran görüntüsü alma, ayarlar içinden iki aşamalı tarama verisi temizleme.
- **2026-12-13 (0.8.7):** Yan panel düzeltmesi — panel açıkken sekme görünümleri panel genişliği kadar daraltılıyor; panel artık sekme içeriğinin altında kalmıyor (görünür ve tıklanabilir).
- **2026-12-13 (0.8.6):** Pencere ikonu proje logosuna ayarlandı — geliştirme çalışmalarında da görev çubuğu Electron atomu yerine logo gösteriyor.
- **2026-12-13 (0.8.5):** Araç çubuğu taşma düzeltmesi — pencere, birincil ekranın çalışma alanına
  kıstırılıyor (1440 DIP, %125 ölçekte sağ düğmeleri ekran dışına itiyordu); toolbar düğmeleri
  flex-shrink dışında tutulup adres çubuğu daralmaya zorlandı.
- **2026-12-13 (0.8.4):** Logo kuyruksuz sürümle değiştirildi (`build/tailless-fox-logo.png` ana kopya; ikon ve arayüz assets'i yenilendi).
- **2026-12-13 (0.8.3):** Titlebar sadeleştirildi — logo ve OWN BROWSER yazısı kaldı.
- **2026-12-13 (0.8.2):** Gerçek TAILLESS FOX logosu (`build/tailless-fox-logo-v2.png`) ikon ve
  arayüzde kullanılıyor: `icon.ico` logodan üretiliyor, titlebar ve hata sayfası gerçek PNG amblemi gösteriyor.
- **2026-12-13 (0.8.1):** Çoklu-site probu bulguları — `app://` protokolü shell'e özel session'a
  taşındı (web içeriği shell kaynağını fetch edemiyor; smoke regresyonu eklendi); şemasız
  `localhost`/`*.localhost`/IP girdileri artık https yerine http ile açılıyor.
- **2026-12-13 (0.8.0):** Beş ajanlı denetim turu — transient izinlerin kalıcı "engelle" kararını
  ezmesi kapatıldı; tek-etiketli host'lar adres çubuğunda ve oturumda eleniyor; çökmüş sekmede
  reload view yeniliyor; session/indirme kayıtları `before-quit`'te flush ediliyor; renderer'da
  find/focus-trap/sekme odağı düzeltmeleri; smoke/UI audit polling'e çevrilerek flake giderildi;
  `@electron/fuses` bildirilen devDependency oldu.
- **2026-12-13 (0.7.2):** Adres çubuğu düzeltmesi — tek kelimelik girdiler (`youtube` gibi) artık
  arama motoruna gidiyor; `localhost:3000` / `host:port` girdileri URL olarak çalışıyor.
- **2026-12-13 (0.7.1):** Shell arayüzü ve hata sayfası, TAILLESS FOX arşiv sitesiyle aynı tasarım
  token'larına, Inter/JetBrains Mono tipografisine, SCP-style panellere ve tilki amblemine çevrildi;
  açık temada da header/nav sitenin yaptığı gibi koyu kalır.
- **2026-12-13:** 0.6 hata sayfaları tamamlandı (HTTP hataları bağlı, crash limiti, izin dialogu varsayılanı).
  0.7 altyapısı (CI, Dependabot, manuel paket akışı) ve 0.8 özellikleri (find, zoom, oturum, kalıcı
  indirmeler, arama motoru/tema ayarları) 0.7.0 sürümüne alındı. Kod imzalama, auto-update ve
  yerelleştirme; sertifika/bağımlılık gerektirdiği için açıkça bekleyen maddeler olarak işaretlendi.
- **2026-12-13:** Mimari harita ve yol haritası GitHub'a taşındı; `handleHttpError` bağlantı
  eksikliği ve crash-döngü limiti 0.6 kapsamına açıkça yazıldı.
