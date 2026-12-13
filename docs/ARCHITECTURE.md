# Own Browser — Mimari Harita

> **Durum:** Sürüm 0.24.0 — 0.6 hata sayfaları + find/zoom/oturum/ayarlar özellikleri, TAILLESS FOX arayüz teması ve gerçek (kuyruksuz) logosu, çok-ajanlı denetim ve session-izolasyon düzeltmeleri dahil (bkz. [Yol Haritası](ROADMAP.md))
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
| Pencere | Frameless, özel titlebar (1440×900; birincil ekran çalışma alanına kıstırılır, min 900×600) | Sekme çubuğu + araç çubuğu kendi UI'ında; içerik alanı `CONTENT_TOP = 128` px altında; kıstırma, ölçekli ekranlarda sağ düğmelerinin taşmasını önler |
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
│  settings.js ─── SettingsStore ────────────────── settings.json                 │
│  session-state.js (saf), crash-recovery.js (saf), shortcuts.js (saf)            │
│  session.json (açık sekmeler) · downloads.json (indirme geçmişi)                │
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
| `src/main/crash-recovery.js` | Üst üste çökme kurtarma politikası (limit 3, üstel backoff) | `planRecovery` | — (saf) |
| `src/main/shortcuts.js` | `before-input-event` → tarayıcı kısayolu eşlemesi | `shortcutForInput` | — (saf) |
| `src/main/session-state.js` | Oturum serileştirme/doğrulama ve zoom sınırı | `serializeTabs`, `parseSession`, `clampZoomLevel` | `url-utils` |
| `src/main/settings.js` | Ayarlar deposu (arama motoru, tema) | `SettingsStore`, `getSearchTemplate`, `normalizeSettings` | `storage.js` |
| `src/main/workspaces.js` | Çalışma alanları (en fazla 8 isimli sekme grubu, `workspaces.json`) | `WorkspaceStore`, `normalizeWorkspaces`, `sanitizeWorkspaceName` | `storage.js`, `session-state.js`, `url-utils.js` |
| `src/main/updater.js` | Otomatik güncelleme politikası (yalnızca paketli Windows sürümünde) | `shouldEnableUpdates`, `initAutoUpdates` | `electron-updater` (tembel) |
| `src/preload/preload.js` | `contextBridge` — `browserAPI` | `ready`, `action`, `onState/onEvent/onHistory/onDownload/onPermissions` | electron |
| `src/renderer/renderer.js` | Shell UI: durum, render, kısayollar, panel focus-trap | — | `window.browserAPI` |
| `src/renderer/index.html` | Shell işaretlemesi + CSP | — | `styles.css`, `renderer.js` |
| `src/renderer/styles.css` | Shell teması — TAILLESS FOX arşiv sitesiyle aynı tasarım token'ları (nötr siyah/beyaz, Inter + JetBrains Mono, her zaman koyu header) | — | — |

## 4. Sekme Yaşam Döngüsü (`tab-manager.js`)

```
create({url}) → WebContentsView (sandbox'lı) → pencereye ekle → loadURL → activate (varsayılan)
   olaylar (generation korumalı):
     did-navigate            → tab.url güncelle, onNavigate (geçmişe yaz)   [own-error:// ise yazma]
     did-navigate-in-page    → yalnızca ana frame'de tab.url güncelle
     page-title-updated      → sanitizeTitle → onTitle (geçmiş başlığı)      [own-error:// ise yazma]
     did-start/stop-loading  → loading bayrağı
     did-fail-load           → 0.6: own-error:// sayfasına yönlendir, errorTarget sakla
     did-update-favicon      → ≤64 KB data:image/(png|jpeg|webp|gif) kabul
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

**Eylemler (29):** `new-tab, close-tab, activate-tab, navigate, go-back, go-forward,
reload, stop, toggle-bookmark, remove-bookmark, clear-history, open-external,
get-history, list-permissions, remove-permission, pause/resume/cancel-download,
window-minimize/maximize/close, reopen-closed-tab, find-in-page, stop-find-in-page,
zoom-in/out/reset, get-settings, update-settings`.
Sekmelerden gelen klavye kısayolları `browser:event` üzerinden `{type:'shortcut'}`
olarak shell'e iletilir; ayar değişiklikleri `{type:'settings:updated'}` olarak yayınlanır.
Smoke-only (`OWN_BROWSER_SMOKE_TEST=1` iken): `smoke-crash-tab`, `smoke-crash-shell`.

## 6. Protokoller

### 6.1 `app://renderer/*`

`resolveRendererAsset` yalnızca `index.html | styles.css | renderer.js` sunar;
diğer her şey 404. Görüntülenen dosya adı allowlist'ten geçtiği için yol aşımı (traversal) mümkün değildir.
Shell ayrıca `will-navigate == app://renderer/index.html` dışında her yere kilitlidir.
**Session izolasyonu (0.8.1):** `app://` handler'ı yalnızca shell'in özel session'ında
(`own-browser-shell` partition) kayıtlıdır; web sekmelerinin `defaultSession`'ında bu protokol
handler'ı yoktur, bu yüzden web içeriği `fetch('app://...')` ile shell kaynağını okuyamaz.
`own-error://` ise tersine yalnızca `defaultSession`'da kayıtlıdır.

### 6.2 Shell CSP (`index.html`)

```
default-src 'none'; style-src 'self'; img-src 'self' data:; script-src 'self';
object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'self'
```

### 6.3 `own-error://page?…` (0.6 → 0.7'de yayınlandı)

Ağ hatalarında boş sayfa yerine, kaçışlanmış hedef URL + açıklama + hata kodu gösteren
statik bir hata sayfası. `buildErrorUrl` yalnızca `http/https` hedef kabul eder ve
`buildErrorPage` içindeki `safeErrorHref` şema dışı hedefleri `#`e indirger;
hata navigasyonu geçmişe yazılmaz; "Tekrar dene" ve shell yenileme gerçek hedefe döner.

HTTP durum hataları iki aşamalı yakalanır (yarış koşulunu önlemek için):

1. `webRequest.onHeadersReceived` → `markPendingHttpError`: hata işaretlenir;
   `did-navigate` ve `page-title-updated` bu sekmeyi geçmişe yazmaz.
2. `webRequest.onCompleted` → `handleHttpError`: hata sayfasına yönlendirir
   (`pendingHttpError.handled` ile çift yönlendirme engellenir).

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
| `settings.json` | `{ version, searchEngine, theme }` | `google/bing/duckduckgo`, `dark/light`; geçersiz değerler varsayılana düşer |
| `session.json` | `{ version:1, tabs:[{url,title,zoomLevel}], activeIndex }` | En çok 20 sekme; hata sayfası açıksa gerçek hedef yazılır; startup'ta geri yüklenir |
| `downloads.json` | `{ items: [{id,filename,receivedBytes,totalBytes,state,canResume}] }` | İndirme geçmişi (son 100); geri yüklenen kayıtlar yeniden başlatılamaz (`canResume:false`) |

Bozuk bir dosya okunursa `.corrupt-<zaman>` adıyla yedelenir ve boş varsayılanla devam edilir
(çökme yok, veri kaybı sessiz değil — loglanır).
İndirme durumu da `downloads.json`'a kalıcıdır; yazmalar ilerleme olaylarında
debounce'lu, terminal durumlarda anlıktır.

## 9. İndirme Akışı

```
session will-download → DownloadRegistry.track(id, item) (UUID)
  ├─ smoke env: sabit indirme yolu │ değilse: save dialog
  ├─ item.updated → normalize (progressing→downloading, paused, interrupted) → renderer
  ├─ item.done    → tamamlandı/iptal/kesildi; registry.finish (active'den düş, geçmişte 100 kayıt)
  └─ renderer eylemleri: pause / resume (canResume ise) / cancel
Kayıtlar `downloads.json`'a yazılır; açılışta `DownloadRegistry.restore` ile geri yüklenir.
```

## 10. Shell Arayüzü (`renderer.js`)

- **Durum:** tek `state` nesnesi (`tabs, activeId, bookmarks, history, downloads, permissions`); main'den push olaylarıyla güncellenir, DOM `createElement/textContent` ile üretilir (**XSS yüzeyi yok**).
- **Paneller:** Favoriler / Geçmiş / İndirmeler / Site izinleri / Ayarlar; `Escape` ile kapanır, focus trap + tetikleyiciye focus dönüşü. Panel açıkken `set-panel-open` IPC'si sekmeleri panel genişliği kadar daraltır; aksi hâlde native sekme görünümleri paneli örterdi.
- **Sayfada bul:** Find çubuğu (Ctrl+F), `found-in-page` sonuç sayacı, Enter/Shift+Enter ile gezinme.
- **Adres önerileri:** Yazarken geçmiş/yera işareti önerileri (ok tuşları + Enter); öneriler açıkken sekme görünümleri geçici gizlenir (`set-tabs-hidden`). Sekmelerde ses göstergesi (`media-started-playing`), adres çubuğunda yakınlaştırma göstergesi ve yükleme sırasında Durdur düğmesi bulunur. Sayfa sağ-tık menüsü (main, native `Menu`) bağlantı/görsel/seçim/düzenlenebilir alan öğelerini içerir.
- **Ayarlar:** Arama motoru seçimi (Google/Bing/DuckDuckGo) ve koyu/açık tema; tema CSS değişkenleriyle anında uygulanır ve `settings:updated` olayıyla senkron tutulur.
- **Crash kurtarma:** Panel modu/açıklığı `sessionStorage`'a yazılır; shell çöküp yeniden yüklenince panel aynı durumla açılır.
- **Kısayollar:** `Ctrl+T` yeni sekme, `Ctrl+Shift+T` kapalı sekmeyi aç, `Ctrl+W` kapat, `Ctrl+R` yenile, `Ctrl+L` adres çubuğu, `Ctrl+F` sayfada bul, `Ctrl+K` komut paleti, `Ctrl+Tab`/`Ctrl+Shift+Tab` ve `Ctrl+1-9` sekme geçişi, `Ctrl artı/eksi/0` yakınlaştırma, `Alt+←/→` geri/ileri, sekme çubuğunda ok/Home/End ile roving tabindex, orta-tık ile sekme kapatma. Web içeriği odaklıyken kısayollar `before-input-event` ile yakalanıp shell'e iletilir (`shortcuts.js`).

## 11. Hata ve Kurtarma Matrisi

| Olay | Davranış |
|---|---|
| Sekme renderer çökmesi | Aynı URL, yeni `WebContentsView`, üstel backoff (500/1000/2000 ms); üst üste 3 kurtarma başarısız olursa durur, başarılı yükleme sayacı sıfırlar |
| Shell renderer çökmesi | 500 ms sonra `webContents.reload()` (sekme/panel durumu main'de korunur) |
| Bozuk JSON verisi | `.corrupt-<zaman>` yedeği + boş varsayılan |
| Ağ navigasyon hatası | `own-error://` hata sayfası (`did-fail-load`); retry gerçek hedefe |
| HTTP durum hatası (≥400) | Headers'ta işaretleme + completed'da yönlendirme; geçmişe yazılmaz |
| Sertifika hatası | Kullanıcı onay dialogu olmadan sayfa açılmaz |
| Geçersiz IPC payload'ı | Main'de hata fırlatılır, işlem yapılmaz |

## 12. Test Mimarisi

| Komut | Kapsam |
|---|---|
| `npm test` | `node --test tests/*.test.js` — URL, izin, depolama, indirme, IPC doğrulama, protokol, crash-recovery, kısayol, oturum, ayar, çalışma alanı, güncelleme politikası ve dağıtım yapılandırması birim testleri (167 test) |
| GitHub Actions CI | Windows runner'da Node 22 ile `npm ci` + `npm test` (`.github/workflows/ci.yml`); ayrıca manuel paketleme doğrulama akışı (`package.yml`) |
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

1. **Kalan (0.7 sonrası):** Kod imzalama sertifikası yok (SmartScreen uyarısı); auto-update yok
   (yeni bağımlılık + imzalı sürüm kanalı gerektirir); yerelleştirme altyapısı yok (UI tr gömülü).
2. JSON dosyaları diskte şifresizdir (cookie şifreleme fuses ile açık; kullanıcı verisi düz metindir).
3. `CONTENT_TOP = 128` sabiti; yalnızca Windows hedefi; uzantı, gizli mod, profil ve senkronizasyon yok.
4. Oturum geri yükleme indirme/zoom durumunu sekme bazında korur ancak form verisi/yerel depo silinmez;
   geri yüklenen indirme kayıtları yeniden başlatılamaz.

## 15. Karar Kayıtları (özet)

- **ADR-001 WebContentsView:** `BrowserView` yerine yeni API ve view-seviyesi izolasyon; sekme = view eşlemesi basit.
- **ADR-002 `app://` protokolü:** Shell'i `file://`den ayırmak, varlık allowlist'i ve navigasyon kilidi sağlamak.
- **ADR-003 JSON store:** Küçük veri boyutu için atomik dosyalar yeterli; şema büyürse SQLite migrasyonu değerlendirilir.
- **ADR-004 Sertleştirilmiş Electron varsayılanları:** Her sürümde fuses + CSP + IPC allowlist birlikte gözden geçirilir.
