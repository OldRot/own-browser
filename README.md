# Own Browser

Own Browser, Electron ve Chromium tabanlı, odaklı ve güvenli masaüstü web tarayıcısıdır. Uygulama CommonJS tabanlı JavaScript ile geliştirilir; ayrı çalışma zamanı paketi veya framework kullanmaz.

## Özellikler

- Sekmeli gezinme, ileri/geri, yenileme ve adres çubuğu
- Kalıcı favoriler, geçmiş ve site izinleri
- Kamera/mikrofon izinlerinin ayrı kaydedilmesi
- İndirme ilerleme, duraklatma, devam ettirme, iptal ve tamamlanma durumları
- Gerçek Chromium indirme akışını dosya baytlarıyla doğrulayan uçtan uca test
- Çöken web renderer'ının aynı URL ile otomatik kurtarılması
- Çöken shell renderer'ının sekme ve açık panel state'iyle yeniden yüklenmesi
- Sertifika hatalarında istek bazlı kullanıcı onayı
- Sıkılaştırılmış CSP, Electron fuses ve preload IPC allowlist'i
- Shell navigasyonu ve pencere açma kilidi
- Klavyeyle kullanılabilir sekmeler ve kütüphane satırları
- Focus yönetimli paneller ve Escape ile panel kapatma
- Sınırlı indirme geçmişi ve doğru pause/resume/interrupted yaşam döngüsü
- Bozuk JSON verisini yedekleyerek çalışmaya devam eden atomik depolama
- Ağ ve HTTP hatalarında güvenli, yeniden denenebilir hata sayfası (`own-error://`)
- Sayfada bul (Ctrl+F) ve sekme başına yakınlaştırma (Ctrl artı/eksi/0)
- Oturum geri yükleme ve kapalı sekmeyi geri açma (Ctrl+Shift+T)
- Kalıcı indirme geçmişi
- Ayarlanabilir arama motoru (Google/Bing/DuckDuckGo) ve koyu/açık tema
- Web içeriği odaklıyken de çalışan tarayıcı kısayolları
- Yeni sekme sayfası (logo, arama ve hızlı bağlantılar)
- Sekme sağ-tık menüsü: sabitleme, çoğaltma, sessize alma, toplu kapatma
- Ana sayfa düğmesi ve ayarlanabilir ana sayfa; ekran görüntüsü alma; iki aşamalı tarama verisi temizleme
- Gizlilik: yerleşik izleyici engelleme, HTTPS-only modu ve pasif sekme uyutma (ayarlanabilir)
- Bölünmüş ekran (sekme menüsünden) ve Ctrl+K komut paleti
- Dikey (yan) sekme düzeni seçeneği
- Chrome/Edge'den yer işaretleri ve geçmiş içe aktarma (Ayarlar)

## Gereksinimler

- Node.js 22 veya üzeri
- npm 10 veya üzeri
- Windows 10/11 (hedef paket platformu)

## Geliştirme

```powershell
npm install
npm start
```

## Testler

```powershell
npm test
npm run smoke
npm run verify:ui
```

`npm test` URL, izin, indirme, IPC doğrulama ve depolama birim testlerini çalıştırır. `npm run smoke` gerçek Electron sürecini başlatarak shell panellerini, shell/web renderer kurtarmayı ve preload izolasyonunu doğrular. `npm run verify:ui` gerçek uygulama ekranını yakalayıp viewport taşması, panel ölçüleri ve focusable kontrolleri denetler.

## Paketleme

```powershell
npm run dist
npm run dist:installer
```

Çıktılar `release/` dizininde oluşur:

- `release/Own Browser Setup <sürüm>.exe`: NSIS kurulum paketi
- `release/win-unpacked/`: Doğrudan çalıştırılabilir uygulama dizini

Windows ikonu `build/icon.ico` olarak tutulur ve `python build/generate-icon.py` komutuyla yeniden üretilebilir.

## Proje dokümantasyonu

- [Mimari Harita](docs/ARCHITECTURE.md) — modül/süreç haritası, IPC sözleşmesi, güvenlik modeli, veri modeli ve test mimarisi
- [Yol Haritası](docs/ROADMAP.md) — yayınlanmış sürümler, 0.6 aktif iş listesi ve sonraki fazlar
- Sürüm planları: [`plan/`](plan) dizini

## Mimari ve güvenlik

- `src/main/main.js`: Ana süreç, IPC, izinler, indirmeler ve sertifika akışı
- `src/main/tab-manager.js`: `WebContentsView` sekmeleri ve renderer kurtarma
- `src/main/storage.js`: Atomik JSON store, geçmiş ve favoriler
- `src/main/permissions.js`: Origin/izin tabanlı kalıcı izin deposu
- `src/main/url-utils.js`: URL allowlist'i ve arama normalizasyonu
- `src/preload/preload.js`: Daraltılmış `contextBridge` API'si
- `src/renderer/`: Shell arayüzü

Uzaktan yüklenen içerik `nodeIntegration: false`, `contextIsolation: true` ve `sandbox: true` ile çalışır. IPC yalnızca ana shell renderer'ından kabul edilir; payload'lar ana süreçte yeniden doğrulanır. `javascript:`, `file:` ve `data:` girdileri çalıştırılmaz veya arama motoruna gönderilmez.

## Kullanıcı verileri

Electron `userData` dizininde aşağıdaki dosyalar tutulur:

- `history.json`
- `bookmarks.json`
- `permissions.json`

JSON yazmaları atomik ve sıralıdır. Bozuk bir dosya okunduğunda `.corrupt-<zaman>` adıyla yedeklenir ve uygulama boş varsayılan veriyle devam eder.
