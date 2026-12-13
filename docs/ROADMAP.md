# Own Browser — Yol Haritası

> **Son güncelleme:** 13 Aralık 2026 · **Şu anki sürüm:** 0.5.0 · **Aktif çalışma:** 0.6.0 (hata sayfaları)
> Mimari detaylar: [ARCHITECTURE.md](ARCHITECTURE.md) · Sürüm planları: [`plan/`](../plan)

## İlkeler

1. **Güvenlik varsayılanı:** Yeni her özellik, mevcut izin/IPC/CSP fuses çerçevesine uymadan kabul edilmez.
2. **Odaklı kapsam:** Tarayıcının çekirdeği (güvenli gezinme, sekmeler, kütüphane, indirmeler) önce derinleşir; yüzeysel özellik şişkinliği yapılmaz.
3. **Doğrulanabilir ilerleme:** Her sürüm; birim testler + gerçek Electron smoke + paketlenmiş uygulama doğrulamasından geçmeden "bitti" sayılmaz.
4. **Şeffaf durum:** Plan dosyalarındaki işaretlemeler kodun gerçek durumuyla eşleşir; yarım iş "bitti" işaretlenmez.

## Yayınlanmış Sürümler

| Sürüm | Kapsam | Durum |
|---|---|---|
| 0.1 | Paketlenmiş başlangıç tabanı (MVP iskeleti) | ✅ Yayınlandı |
| 0.2 | Güvenlik sertleştirme (fuses, CSP, IPC allowlist, navigasyon kilidi) | ✅ Yayınlandı |
| 0.3 | Güvenli tarayıcı teslimi (izinler, çökme kurtarma) | ✅ Yayınlandı |
| 0.4 | Güvenilirlik + erişilebilirlik (klavye, focus yönetimi, atomik depolama) | ✅ Yayınlandı |
| 0.5 | İndirmeler (pause/resume/cancel, bayt doğrulamalı e2e test) + erişilebilir kütüphane satırları | ✅ Yayınlandı |

## 0.6.0 — Kurtarılabilir Navigasyon Hataları (aktif)

**Hedef:** Başarısız ağ/HTTP navigasyonlarında boş içerik yerine güvenli, erişilebilir,
yeniden denenebilir bir hata deneyimi. Plan: `plan/feature-browser-errors-0.6.md`

- [x] Güvenli hata URL'si + HTML kaçış testleri (`tests/app-protocol.test.js`)
- [x] `own-error://` protokolü ve statik, kaçışlanmış hata şablonu
- [x] `TabManager` hata navigasyonu ve retry durumu (`errorTarget`)
- [x] Shell yenilemenin gerçek hedefi yeniden yüklemesi
- [ ] **HTTP durum hatalarını bağlama:** `handleHttpError` şu an ölü kod — `session.webRequest`
      üzerinden ana-frame 404/500'lerin hata sayfasına gitmesi sağlanacak
- [ ] **Savunma derinliği:** `buildErrorPage` içinde hedef şema doğrulaması (http/https dışı reddedilir)
- [ ] **Crash döngüsü sınırı:** Sekme kurtarmaya deneme limiti + üstel backoff
- [ ] Yerel 404 ve bağlantı-hatası smoke senaryoları (gerçek Electron üzerinde)
- [ ] İzin dialogu varsayılanını "Engelle"ye çevirme değerlendirmesi
- [ ] Sürüm `0.6.0`, README güncelleme, packaged smoke + installer doğrulaması
- [ ] Commit + GitHub push

**Kabul kriterleri:** 404 ve bağlantı reddi hata sayfasına gider; hata navigasyonu geçmişe
yazılmaz; "Tekrar dene" gerçek hedefe döner; HTML enjeksiyonu mümkün değildir; 53+ birim testi
ve smoke paketi yeşil.

## 0.7 — Kalite ve Dağıtım Altyapısı

| İş | Kapsam | Kabul kriteri |
|---|---|---|
| CI hattı | GitHub Actions: `npm test`, fuse doğrulama, packaged smoke (Windows runner) | Her PR'da otomatik yeşil/kırmızı |
| Kod imzalama | OV/EV sertifika araştırması + `electron-builder` imza yapılandırması | SmartScreen uyarısız kurulum |
| GitHub Releases | Her sürümde installer + checksum artefaktı | `release/` artefaktları sürüm etiketiyle yayınlanır |
| Bağımlılık güncelliği | Dependabot/Renovate yapılandırması, `overrides` gözden geçirme | Aylık güvenlik güncellemesi akışı |

## 0.8 — Kullanıcı Özellikleri

| İş | Kapsam | Not |
|---|---|---|
| Find-in-page | `webContents.findInPage` + sonuç sayaçlı arama çubuğu | Ctrl+F, Esc ile kapatma |
| Yakınlaştırma | Ctrl artı/eksi/0, sekme başına zoom seviyesi kalıcılığı | `setZoomLevel` |
| Oturum geri yükleme | Açık sekmelerin/pencerelerin yeniden açılması, son kapalı sekmeyi geri açma (Ctrl+Shift+T) | Veri modeli genişlemesi (bkz. ARCHITECTURE §8) |
| Kalıcı indirme geçmişi | İndirme kayıtlarının JSON'a yazılması | Şu an bellek içi (100 kayıt) |
| Arama motoru ayarı | Google/Bing/DuckDuckGo seçimi, ayarlar paneli | `url-utils.js` tek sabitten ayar deposuna |

## 0.9 / 1.0 — Olgunlaşma

| İş | Kapsam | Not |
|---|---|---|
| Otomatik güncelleme | `electron-updater` + imza doğrulamalı kanal | İmzalı sürüm şartına bağlı |
| Yerelleştirme altyapısı | UI metinlerinin kataloglanması (şu an tr gömülü) | Önce altyapı, sonra dil paketleri |
| Platform değerlendirmesi | macOS/Linux hedef fizibilitesi (frameless UI farkları) | Karar dokümanı ile |
| Uzantı fizibilite deneyi | `session.loadExtension` spike + güvenlik risk raporu | **Ürün kararı öncesi araştırma; taahhüt değil** |
| İçerik engelleme değerlendirmesi | `session.webRequest` tabanlı filtre fizibilitesi | Performans/güvenlik etkisi ölçülerek |

## Park Alanı (sırasız, taahhütsüz)

- Gizli mod pencereleri; profil desteği; sekme sabitleme/gruplama; dikey sekme çubuğu
- Senkronizasyon (uçtan uca şifreli, kendi sunucusuz model)
- PDF araç çubuğu özelleştirmeleri; ekran okuyucu denetim turu; tema (açık/koyu) seçimi

## Değişiklik Kayıtları

- **2026-12-13:** Mimari harita ve yol haritası GitHub'a taşındı; `handleHttpError` bağlantı
  eksikliği ve crash-döngü limiti 0.6 kapsamına açıkça yazıldı. 0.6 planındaki erken
  "tamamlandı" işaretleri, kodun gerçek durumuyla hizalandı.
