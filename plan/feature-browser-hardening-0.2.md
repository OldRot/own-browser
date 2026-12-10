---
goal: Browser Reliability and Security Hardening
version: 2.0
date_created: 2026-10-12
last_updated: 2026-10-12
owner: Own Browser Team
status: 'Completed'
tags: [feature, browser, security, reliability, downloads, permissions]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Sürüm 0.2'de geçmiş tutarlılığını, site izinlerini, indirme yönetimini, sertifika hatalarını ve renderer kurtarmayı güçlendirmek.

## 1. Requirements & Constraints

- **REQ-001**: Geçmiş aynı URL için yinelenen kayıt oluşturmamalı ve başlık değişimlerini güvenli güncellemeli.
- **REQ-002**: Site izinleri origin ve izin türüne göre kalıcı ve seçici kaldırılabilir olmalı.
- **REQ-003**: Kamera ve mikrofon izinleri video/ses medya türleriyle ayrılmalı.
- **REQ-004**: İndirmeler ilerleme, duraklatma, kesilme, iptal ve tamamlanma durumlarını göstermeli.
- **REQ-005**: HTTPS sertifika hataları yalnızca kullanıcı onayıyla ilgili istek için aşılmalı.
- **REQ-006**: Çöken web renderer'ı aynı URL ile yeni bir WebContentsView içinde kurtarılmalı.
- **SEC-001**: Tehlikeli protokoller engellenmeli ve preload allowlist'i korunmalı.
- **CON-001**: Yeni paket veya çalışma zamanı bağımlılığı eklenmemeli.
- **GUD-001**: Electron 45 yerel API ve tip tanımları sözleşme kaynağı olarak kullanılmalı.

## 2. Implementation Steps

### Implementation Phase 1

- GOAL-001: Veri ve izin temelini düzeltmek.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | BrowserHistory URL tekilleştirme ve başlık güncelleme | ✅ | 2026-10-12 |
| TASK-002 | BrowserHistory eşzamanlı yazma kuyruğu | ✅ | 2026-10-12 |
| TASK-003 | PermissionStore origin ve izin türü anahtarları | ✅ | 2026-10-12 |
| TASK-004 | Seçili izin kaydını kaldırma | ✅ | 2026-10-12 |

### Implementation Phase 2

- GOAL-002: Electron entegrasyonunu tamamlamak.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-005 | Medya izinlerini media:video ve media:audio olarak ayırmak | ✅ | 2026-10-12 |
| TASK-006 | Sertifika hatasında istek bazlı kullanıcı onayı | ✅ | 2026-10-12 |
| TASK-007 | İndirme durumlarını normalize etmek ve iptali bağlamak | ✅ | 2026-10-12 |
| TASK-008 | Çöken web view'ını yeniden oluşturmak | ✅ | 2026-10-12 |

### Implementation Phase 3

- GOAL-003: Kalite ve dağıtım kapısını geçmek.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-009 | Birim testleri ve sözdizimi kontrollerini çalıştırmak | ✅ | 2026-10-12 |
| TASK-010 | Electron shell, panel ve çökme kurtarma smoke testi | ✅ | 2026-10-12 |
| TASK-011 | Code review ve düzeltmeler | ✅ | 2026-10-12 |
| TASK-012 | Sürüm 0.2.0 paketini üretmek | ✅ | 2026-10-12 |
| TASK-013 | Git deposunu başlatıp değişiklikleri commit etmek | ✅ | 2026-10-12 |

## 3. Alternatives

- **ALT-001**: Kamera/mikrofon için setDevicePermissionHandler kullanmak reddedildi; Electron 45 bu API'yi HID/USB/serial cihazları için tanımlar.
- **ALT-002**: İndirme için ayrı showSaveDialog çağırmak reddedildi; Electron'un yerleşik kaydetme penceresi çift pencere oluşturabilir.

## 4. Dependencies

- **DEP-001**: Electron 45.7.0 çalışma zamanı.
- **DEP-002**: Node.js 22+ ve node:test.
- **DEP-003**: electron-builder 26.18.1.

## 5. Files

- **FILE-001**: `src/main/main.js` ana süreç, izin, indirme ve sertifika akışları.
- **FILE-002**: `src/main/permissions.js` kalıcı izin deposu.
- **FILE-003**: `src/main/storage.js` atomik ve sıralı geçmiş yazımı.
- **FILE-004**: `src/main/download-utils.js` indirme durumu normalizasyonu.
- **FILE-005**: `src/main/tab-manager.js` sekme ve çökme kurtarma.
- **FILE-006**: `src/preload/preload.js` IPC allowlist ve olay köprüsü.
- **FILE-007**: `src/renderer/renderer.js` panel davranışları.
- **FILE-008**: `tests/smoke-electron.js` gerçek Electron smoke testi.

## 6. Testing

- **TEST-001**: URL tekilleştirme ve eşzamanlı başlık güncellemesi test edilir.
- **TEST-002**: İzin kapsamı, kalıcılık ve seçici silme test edilir.
- **TEST-003**: İndirme durumları normalize edilir.
- **TEST-004**: Electron shell, paneller ve web renderer kurtarma smoke test ile doğrulanır.
- **TEST-005**: Tüm JavaScript dosyalarında sözdizimi kontrolü yapılır.

## 7. Risks & Assumptions

- **RISK-001**: Electron'un dahili kaydetme penceresi platforma göre davranış gösterebilir.
- **RISK-002**: Renderer çökmesi gerçekçi olarak simüle edilir ancak düşük seviyeli donanım hatalarının tamamını kapsamaz.
- **ASSUMPTION-001**: Hedef işletim sistemi Windows 10/11'dir.
- **ASSUMPTION-002**: Mevcut Electron ve electron-builder kurulumları kullanılabilir durumdadır.

## 8. Related Specifications / Further Reading

- [Electron Session](https://www.electronjs.org/docs/latest/api/session)
- [Electron DownloadItem](https://www.electronjs.org/docs/latest/api/download-item)
- [Electron WebContents](https://www.electronjs.org/docs/latest/api/web-contents)
