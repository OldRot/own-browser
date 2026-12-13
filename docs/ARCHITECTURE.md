# Own Browser — Mimari Harita

> **Durum:** Sürüm 0.5.0 (`main`) + 0.6 hata-sayfası çalışması (bkz. [Yol Haritası](ROADMAP.md))
> **Son güncelleme:** 13 Aralık 2026
> **Stack:** Electron 45 + Chromium, Node.js ≥ 22, saf CommonJS JavaScript (build adımı/framework yok)

Bu doküman kodun "neden böyle" sorusunu ve modüllerin birbirine bağımlılıklarını haritalar.
Ürün/genel bakış için [README](../README.md), sürüm planı için [ROADMAP](ROADMAP.md) ve
`plan/` altındaki sürüm planlarına bakın.

---

## 1. Temel Kararlar

| Karar | Seçim | Gerekçe |
|---|---|---|
| Kabuk | Electron (`WebContentsView`) | Gerçek Chromium motoru; sekme başına ayrı view ile izolasyon |
| Dil / modül sistemi | CommonJS, derleme adımı yok | `npm start` = `electron .`; gecikme ve araç zinciri yükü yok |
| Pencere | Frameless, özel titlebar (1440×900, min 900×600) | Sekme çubuğu + araç çubuğu kendi UI'ında; içerik alanı `CONTENT_TOP = 128` px altında |
| Shell sunumu | Özel `app://renderer/` protokolü (dosya yolu değil) | Allowlist'li statik varlık sunumu; `file://` ayrıcalığı yok |
| Kalıcı veri | Atomik JSON dosyaları (`userData`) | SQLite bağımlılığı yok; boyutlar küçük (geçmiş ≤ 1000 kayıt) |
| Arama motoru | Google (sabit) | Kapsam dışı: ayarlanabilir motor 0.8 yol haritasında |

## 2. Sistem Haritası

```
┌────────────────────────────── MAIN PROCESS (Node) ──────────────────────────────┐
│                                                                                  │
│  main.js                                                                         │
│   ├─ app / BrowserWindow (frameless) ──────────────┐                           │
│   ├─ protocol.handle('app')        → app-protocol.js (asset allowlist)          │
│   ├─ protocol.handle('own-error')  → app-protocol.js (0.6, bkz. bölüm 6.3)      │
│   ├─ configureSession()            → permissions.js, download-registry.js       │
│   ├─ certificate-error → dialog                                                    │
│   └─ ipcMain.handle('browser:ready' | 'browser:action')                          │
│                                                                                  │
│  tab-manager.js ── TabManager ── her sekme için bir WebContentsView             │
│        │   create / activate / close / navigate / reload / layout              │
│        │   olaylar: did-navigate, did-fail-load, render-process-gone …         │
│        └─► onNavigate / onTitle / onExternalProtocol (main.js'e callback)       │
│                                                                                  │
│  storage.js ── JsonStore ──┬─ BrowserHistory ──── history.json                  │
│                            ├─ BookmarkStore ───── bookmarks.json                │
│  permissions.js ─ PermissionStore (cache'li) ──── permissions.json              │
│                                                                                  │
│  url-utils.js (normalize/allowlist) · ipc-validation.js · download-utils.js     │
└────────▲───────────────────────────────────────▲────────────────────────────────┘
         │ contextBridge (preload.js)              │ browser:state/event/history/
         │ invoke: browser:ready, browser:action   │ download/permissions (push)
┌────────┴──────────────┐                ┌─────────┴───────────────────────────────┐
│ PRELOAD (sandboxed)   │                │ SHELL RENDERER (app://renderer/)        │
│ browserAPI            │◄──────────────►│ renderer.js: sekme çubuğu, adres çubuğu,│
│  ready/action/on*     │   allowlist'li │ 4 panelli kütüphane, kısayollar        │
└───────────────────────┘                └─────────────────────────────────────────┘
         ┌────────────────────────────────────────────────────────────────────────┐
         │ WEB TAB RENDERER'ları (uzak içerik, nodeIntegration kapalı)            │
         │ her WebContentsView: sandbox + contextIsolation + webSecurity          │
         └────────────────────────────────────────────────────────────────────────┘
```

**Kural:** Uzaktan gelen içerik main process ile asla doğrudan konuşamaz. Tek köprü,
shell renderer'ın preload üzerinden yaptığı doğrulanmış IPC çağrılarıdır.

## 3. Modül Haritası

| Dosya | Sorumluluk | Ana export'lar | Bağımlılıklar |
|---|---|---|---|
| `src/main/main.js` | Uygulama yaşam döngüsü, pencere, session yapılandırması, izin/indirme/sertifika akışı, IPC kayıtları | — (entry) | electron, tüm main modülleri |
| `src/main/tab-manager.js` | Sekme yaşam döngüsü ve crash kurtarma | `TabManager` | electron (`WebContentsView`), `url-utils`, `app-protocol` |
| `src/main/storage.js` | Atomik JSON store + geçmiş/favori | `JsonStore`, `BrowserHistory`, `BookmarkStore` | `node:fs/promises` |
| `src/main/permissions.js` | Origin+izin bazlı kalıcı kararlar, medya ayrışımı | `PermissionStore`, `permissionCheckAllows`, `permissionKeys`, `resolvePermissionOrigin` | `storage.js` |
| `src/main/url-utils.js` | URL allowlist'i, adres/arama normalizasyonu, başlık temizliği | `isAllowedUrl`, `normalizeInput`, `isSafeExternalProtocol`, `sanitizeTitle` | — |
| `src/main/ipc-validation.js` | IPC payload doğrulama (uzunluk/format) | `requireString/Id/Origin/Permission`, `optionalUrl/Title` | — |
| `src/main/app-protocol.js` | `app://` varlık çözümü, shell URL kontrolü, hata sayfası üretimi (0.6) | `resolveRendererAsset`, `isAllowedShellUrl`, `buildErrorPage/Url`, `escapeHtml` | — (saf) |
| `src/main/download-registry.js` | Aktif + son indirmeler (bellek içi, 100+100) | `DownloadRegistry` | — |
| `src/main/download-utils.js` | İndirme durum normalizasyonu | `normalizeDownloadState/Capabilities` | — (saf) |
| `src/preload/preload.js` | `contextBridge` — `browserAPI` | `ready`, `action`, `onState/onEvent/onHistory/onDownload/onPermissions` | electron |
| `src/renderer/renderer.js` | Shell UI: durum, render, kısayollar, panel focus-trap | — | `window.browserAPI` |
| `src/renderer/index.html` | Shell işaretlemesi + CSP | — | `styles.css`, `renderer.js` |
| `src/renderer/styles.css` | Shell teması (koyu, `#141311`) | — | — |

## 4. Sekme Yaşam Döngüsü (`tab-manager.js`)

```
create({url}) → WebContentsView (sandbox'lı) → pencereye ekle → loadURL → activate (varsayılan)
   olaylar (generation korumalı):
     did-navigate            → tab.url güncelle, onNavigate (geçmişe yaz)   [own-error:// ise yazma]
     did-navigate-in-page    → yalnızca ana frame'de tab.url güncelle
     page-title-updated      → sanitizeTitle → onTitle (geçmiş başlığı)      [own-error:// ise yazma]
     did-start/stop-loading  → loading bayrağı
     did-fail-load           → 0.6: own-error:// sayfasına yönlendir, errorTarget sakla
     did-update-favicon      → ≤256 KB data:image/(png|jpeg|webp|gif) kabul
     did-finish-load         → canGoBack/Forward senkronu
     render-process-gone     → 500 ms sonra aynı URL ile YENİ view (kurtarma)
     setWindowOpenHandler    → izinli URL = yeni sekme, değilse dış protokol handler'ı
     will-frame-navigate / will-redirect → izinli değilse engelle (+ ana frame'de dış protokol)
close(id) → view'i kaldır, webContents.close(), aktifse son sekmeyi aktifleştir
reload(id) → 0.6: hata durumunda errorTarget'ı yeniden yükle
```

**Generation koruması:** Sekme kurtarma sonrası eski `webContents`'ten gelen olayların
yeni view'ı bozmasını engellemek için her olay `viewGeneration` + `webContents` kimliğiyle
doğrulanır. Kurtarma `recoveryScheduled` bayrağıyla tek seferlik planlanır.

## 5. IPC Sözleşmesi

### 5.1 Güven sınırı (3 katman)

1. **Preload allowlist:** `allowedActions` kümesinde olmayan işlem reddedilir.
2. **Gönderen kontrolü:** `isTrustedSender` — yalnızca `mainWindow.webContents` kabul edilir.
3. **Main'de yeniden doğrulama:** `ipc-validation.js` ile tip/uzunluk/format denetimi.

### 5.2 Kanallar

| Kanal | Yön | Açıklama |
|---|---|---|
| `browser:ready` | renderer → main (`invoke`) | İlk durum: sekmeler + favoriler + geçmiş + izinler + indirmeler |
| `browser:action` | renderer → main (`invoke`) | Tek dispatch noktası; `action` adına göre switch |
| `browser:state` | main → renderer | Sekme listesi/aktif sekme değişimi |
| `browser:event` | main → renderer | `tab:updated` olayları (sekme başına) |
| `browser:history` | main → renderer | Geçmiş güncellemeleri |
| `browser:download` | main → renderer | İndirme ilerlemesi/durumu |
| `browser:permissions` | main → renderer | İzin listesi güncellemeleri |

**Eylemler (21):** `new-tab, close-tab, activate-tab, navigate, go-back, go-forward,
reload, stop, toggle-bookmark, remove-bookmark, clear-history, open-external,
get-history, list-permissions, remove-permission, pause/resume/cancel-download,
window-minimize/maximize/close`.
Smoke-only (`OWN_BROWSER_SMOKE_TEST=1` iken): `smoke-crash-tab`, `smoke-crash-shell`.

## 6. Protokoller

### 6.1 `app://renderer/*`

`resolveRendererAsset` yalnızca `index.html | styles.css | renderer.js` sunar;
diğer her şey 404. Görüntülenen dosya adı allowlist'ten geçtiği için yol aşımı (traversal) mümkün değildir.
Shell ayrıca `will-navigate == app://renderer/index.html` dışında her yere kilitlidir.

### 6.2 Shell CSP (`index.html`)

```
default-src 'none'; style-src 'self'; img-src 'self' data:; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'self'
```

### 6.3 `own-error://page?…` (0.6 — geliştirme aşamasında)

Ağ hatalarında boş sayfa yerine, kaçışlanmış hedef URL + açıklama + hata kodu gösteren
statik bir hata sayfası. `buildErrorUrl` yalnızca `http/https` hedef kabul eder;
hata navigasyonu geçmişe yazılmaz; "Tekrar dene" ve shell yenileme gerçek hedefe döner.
**Açık nokta:** `handleHttpError` henüz `session.webRequest`'e bağlı değil — HTTP
durum hataları (404/500) için bağlantı kurulması 0.6 kabul kriteridir (bkz. ROADMAP).

## 7. Güvenlik Modeli

Özet: **uzak içerik asla yetkili değildir; shell daraltılmış köprüyle sınırlıdır; main her girdiyi yeniden doğrular.**

| Katman | Önlem |
|---|---|
| Web tercihleri (shell + sekmeler) | `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true` |
| Electron fuses | `runAsNode: false`, NODE_OPTIONS/CLI-inspect kapalı, cookie şifreleme açık, ASAR bütünlüğü + `onlyLoadAppFromAsar`, `file://` ayrıcalıkları kapalı |
| Pencere açma | Shell: `deny`. Sekme: izinli URL yeni sekme açar, diğerleri dış-protokol süzgecinden geçer |
| Navigasyon kilidi | Shell `will-navigate`; sekmede `will-frame-navigate` + `will-redirect` allowlist'i |
| URL politikası | `http/https/about:blank` dışı engelli; `javascript:`/`file:`/`data:` adres çubuğundan aramaya bile sızmaz (`normalizeInput` → `about:blank`). Dış uygulamalar yalnızca `mailto:`/`tel:` |
| İzinler | İstek anında dialog (izin ver / her zaman izin ver / engelle), kalıcı kararlar origin+izin bazlı, kamera/mikrofon ayrı anahtarlar, sekme-boyutu geçici izinler `WeakMap`'te, check-handler senkron cache |
| Sertifika hatası | İstek bazlı kullanıcı onayı (varsayılan: iptal) |
| Favicon | Boyut + MIME kısıtı |
| Smoke kancaları | Yalnızca env bayrağı ile preload allowlist'ine girer |

## 8. Veri Modeli

`userData` altında üç JSON dosyası; yazmalar sıralı kuyruk + temp dosya + atomik rename ile.

| Dosya | Şema | Not |
|---|---|---|
| `history.json` | `{ entries: [{id, url, title, visitedAt}] }` | En çok 1000 kayıt; aynı URL tekilleştirilir, gerçek başlık korunur |
| `bookmarks.json` | `{ items: [{id, url, title, createdAt}] }` | URL ile toggle |
| `permissions.json` | `{ decisions: [{origin, permission, decision}] }` | `allow/block`; `media:video` / `media:audio` ayrı |

Bozuk bir dosya okunursa `.corrupt-<zaman>` adıyla yedelenir ve boş varsayılanla devam edilir
(çökme yok, veri kaybı sessiz değil — loglanır).
İndirme geçmişi **bellek içindedir** (kalıcı değildir; 0.8 yol haritasında).

## 9. İndirme Akışı

```
session will-download → DownloadRegistry.track(id, item) (UUID)
  ├─ smoke env: sabit indirme yolu │ değilse: save dialog
  ├─ item.updated → normalize (progressing→downloading, paused, interrupted) → renderer
  ├─ item.done    → tamamlandı/iptal/kesildi; registry.finish (active'den düş, geçmişte 100 kayıt)
  └─ renderer eylemleri: pause / resume (canResume ise) / cancel
```

## 10. Shell Arayüzü (`renderer.js`)

- **Durum:** tek `state` nesnesi (`tabs, activeId, bookmarks, history, downloads, permissions`); main'den push olaylarıyla güncellenir, DOM `createElement/textContent` ile üretilir (**XSS yüzeyi yok**).
- **Paneller:** Favoriler / Geçmiş / İndirmeler / Site izinleri; `Escape` ile kapanır, focus trap + tetikleyiciye focus dönüşü.
- **Crash kurtarma:** Panel modu/açıklığı `sessionStorage`'a yazılır; shell çöküp yeniden yüklenince panel aynı durumla açılır.
- **Kısayollar:** `Ctrl+T` yeni sekme, `Ctrl+W` kapat, `Ctrl+R` yenile, `Ctrl+L` adres çubuğu, `Alt+←/→` geri/ileri, sekme çubuğunda ok/Home/End ile roving tabindex.

## 11. Hata ve Kurtarma Matrisi

| Olay | Davranış |
|---|---|
| Sekme renderer çökmesi | Aynı URL, yeni `WebContentsView`, 500 ms gecikme, recovering durumu UI'da |
| Shell renderer çökmesi | 500 ms sonra `webContents.reload()` (sekme/panel durumu main'de korunur) |
| Bozuk JSON verisi | `.corrupt-<zaman>` yedeği + boş varsayılan |
| Ağ navigasyon hatası | (0.6) `own-error://` hata sayfası; retry gerçek hedefe |
| Sertifika hatası | Kullanıcı onay dialogu olmadan sayfa açılmaz |
| Geçersiz IPC payload'ı | Main'de hata fırlatılır, işlem yapılmaz |

## 12. Test Mimarisi

| Komut | Kapsam |
|---|---|
| `npm test` | `node --test tests/*.test.js` — URL, izin, depolama, indirme, IPC doğrulama, protokol birim testleri (53 test) |
| `npm run smoke` | Gerçek Electron + CDP üzerinde: yerel HTTP sunucusu, gerçek indirme (bayt doğrulamalı), sekme/shell crash kurtarma, preload izolasyonu |
| `npm run verify:ui` | Gerçek ekran görüntüsü + viewport taşması, panel ölçüleri, focusable kontrol denetimi |
| `npm run verify:packaged` | Paketlenmiş (`win-unpacked`) uygulamanın smoke'u |
| `npm run verify:fuses` | Dağıtım öncesi Electron fuse denetimi |

## 13. Paketleme

`electron-builder` → NSIS kurulum paketi + `win-unpacked`. Çıktılar `release/` (git dışı).
Sözleşme: `asar: true`, dosyalar yalnızca `src/**/*` + `package.json`, ikon `build/icon.ico`
(`python build/generate-icon.py` ile üretilir). Tedarik zinciri sertleştirmesi:
`overrides` ile `tar`, `glob`, `minimatch`, `rimraf`, `@electron/asar` sürümleri sabitlenir.
**Eksik:** Kod imzalama sertifikası yok (SmartScreen uyarısı beklenir); yol haritasında 0.7.

## 14. Bilinen Sınırlamalar ve Teknik Borç

1. `handleHttpError` bağlı değil → HTTP durum hataları kendi hata sayfasını henüz göstermiyor (0.6).
2. Crash kurtarma sınırsız döngüye girebilir → deneme limiti/backoff gerekli (0.6).
3. `buildErrorPage` hedef şemasını kendi içinde doğrulamıyor; çağırana güveniyor (0.6 savunma derinliği).
4. İzin dialogunda varsayılan buton "İzin ver" → reddetme varsayılanı düşünülmeli.
5. İndirme geçmişi kalıcı değil; JSON dosyaları diskte şifresiz.
6. `CONTENT_TOP = 128` sabiti; yalnızca Windows hedefi; uzantı/find-in-page/yakınlaştırma/gizli mod yok.
7. CI ve kod imzalama yok.

## 15. Karar Kayıtları (özet)

- **ADR-001 WebContentsView:** `BrowserView` yerine yeni API ve view-seviyesi izolasyon; sekme = view eşlemesi basit.
- **ADR-002 `app://` protokolü:** Shell'i `file://`den ayırmak, varlık allowlist'i ve navigasyon kilidi sağlamak.
- **ADR-003 JSON store:** Küçük veri boyutu için atomik dosyalar yeterli; şema büyürse SQLite migrasyonu değerlendirilir.
- **ADR-004 Sertleştirilmiş Electron varsayılanları:** Her sürümde fuses + CSP + IPC allowlist birlikte gözden geçirilir.
