---
goal: Chromium Engine Browser MVP
version: 1.0
date_created: 2026-10-12
last_updated: 2026-10-12
owner: Own Browser Team
status: 'Completed'
tags: [feature, browser, electron, chromium, mvp]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Electron üzerinde Chromium motorunu kullanarak güvenli, odaklı ve paketlenebilir bir masaüstü tarayıcı oluşturmak.

## 1. Requirements & Constraints

- **REQ-001**: Uygulama Electron aracılığıyla Chromium motorunu kullanmalıdır.
- **REQ-002**: Uygulama adres çubuğu, sekmeler, geçmiş, ileri/geri, yenileme ve favoriler sunmalıdır.
- **REQ-003**: Favoriler ve geçmiş kalıcı olarak saklanmalıdır.
- **SEC-001**: Renderer sürecinde `nodeIntegration` kapalı ve `contextIsolation` açık olmalıdır.
- **SEC-002**: Renderer yalnızca izin verilen IPC eylemlerini çağırabilmelidir.
- **SEC-003**: `javascript:` ve `file:` gibi tehlikeli URL protokolleri engellenmelidir.
- **CON-001**: Node 20+ ve npm gerektirir; uygulama paketi Electron ile oluşturulur.
- **CON-002**: İlk sürüm eklenti sistemi ve profil senkronizasyonu içermez.
- **GUD-001**: Kod CommonJS, TypeScript yerine sade JavaScript olarak yazılır.
- **PAT-001**: Ana süreç, preload köprüsü ve renderer katmanları ayrı tutulur.

## 2. Implementation Steps

### Implementation Phase 1

- GOAL-001: Uygulama çekirdeğini ve güvenli sınırı oluşturmak.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | `src/main/main.js` içinde BrowserWindow, IPC ve izin handler'larını oluştur | ✅ | 2026-10-12 |
| TASK-002 | `src/main/tab-manager.js` içinde WebContentsView tab yaşam döngüsünü uygula | ✅ | 2026-10-12 |
| TASK-003 | `src/preload/preload.js` içinde contextBridge API'sini ve eylem allowlist'ini uygula | ✅ | 2026-10-12 |

### Implementation Phase 2

- GOAL-002: Kalıcı veri yönetimi ve renderer deneyimini tamamlamak.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-004 | `src/main/storage.js` içinde atomik JSON store, geçmiş ve favori API'lerini uygula | ✅ | 2026-10-12 |
| TASK-005 | `src/renderer/index.html` ve `styles.css` içinde sekme, adres çubuğu ve panel arayüzünü uygula | ✅ | 2026-10-12 |
| TASK-006 | `src/renderer/renderer.js` içinde durum yönetimi, kısayollar ve panel etkileşimlerini uygula | ✅ | 2026-10-12 |
| TASK-007 | Web adresi değişimlerini geçmiş deposuna kaydet | ✅ | 2026-10-12 |
| TASK-008 | `tests/` altında URL ve depolama birim testlerini çalıştırılabilir hâle getir | ✅ | 2026-10-12 |
| TASK-009 | Kullanıcı onayı sonrasında `npm install`, test, smoke test ve paketleme çalıştır | ✅ | 2026-10-12 |

### Implementation Phase 3

- GOAL-003: Kalite kapısını geçmek.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-010 | Node test komutunun tüm testleri geçtiğini doğrula | ✅ | 2026-10-12 |
| TASK-011 | Electron uygulamasını aç, sekme ve gezinme akışlarını smoke test et | ✅ | 2026-10-12 |
| TASK-012 | electron-builder ile Windows dizin paketini üret | ✅ | 2026-10-12 |

## 3. Alternatives

- **ALT-001**: Chromium kaynak kodunu doğrudan derlemek daha özgün olurdu ancak depolama, derleme süresi ve bakım maliyeti MVP için uygunsuzdur.
- **ALT-002**: WebExtension uyumlu tarayıcı geliştirmek dağıtım kapsamını genişletir ve ilk sürüme ertelenmiştir.

## 4. Dependencies

- **DEP-001**: Electron 37.x çalışma zamanı.
- **DEP-002**: electron-builder 26.x Windows paketleme aracı.
- **DEP-003**: Node.js 20+ ve Node'un yerleşik `node:test` modülü.

## 5. Files

- **FILE-001**: `package.json` uygulama komutları ve paketleme ayarları.
- **FILE-002**: `src/main/main.js` ana süreç ve IPC orkestrasyonu.
- **FILE-003**: `src/main/tab-manager.js` sekme ve WebContentsView yönetimi.
- **FILE-004**: `src/main/storage.js` kalıcı veri katmanı.
- **FILE-005**: `src/main/url-utils.js` URL normalizasyonu ve güvenlik kuralları.
- **FILE-006**: `src/preload/preload.js` güvenli renderer köprüsü.
- **FILE-007**: `src/renderer/index.html` uygulama iskeleti.
- **FILE-008**: `src/renderer/styles.css` warm industrial görsel sistem.
- **FILE-009**: `src/renderer/renderer.js` renderer durum yönetimi.
- **FILE-010**: `tests/url-utils.test.js` URL güvenlik testleri.
- **FILE-011**: `tests/storage.test.js` depolama testleri.

## 6. Testing

- **TEST-001**: URL normalizasyonu, arama dönüşümü ve tehlikeli protokol reddi doğrulanır.
- **TEST-002**: JSON fallback, atomik yazma, geçmiş tekilleştirme ve favori toggle doğrulanır.
- **TEST-003**: Electron başlatıldığında ana pencere, yeni sekme ve WebContentsView düzeni gözle doğrulanır.
- **TEST-004**: Kullanıcı onayıyla kurulum ve packaging pipeline doğrulanır.

## 7. Risks & Assumptions

- **RISK-001**: Electron paketinin büyüklüğü dağıtım boyutunu artırır.
- **RISK-002**: `WebContentsView` Electron sürüm davranışı paket öncesi smoke test gerektirir.
- **ASSUMPTION-001**: Hedef işletim sistemi Windows 10/11'dir.
- **ASSUMPTION-002**: Kullanıcı npm bağımlılıklarının indirilmesine ayrıca onay verecektir.

## 8. Related Specifications / Further Reading

- [Electron Security](https://www.electronjs.org/docs/latest/tutorial/security)
- [Electron WebContentsView](https://www.electronjs.org/docs/latest/api/web-contents-view)
- [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window)
