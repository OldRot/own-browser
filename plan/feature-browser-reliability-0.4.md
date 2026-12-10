---
goal: Browser Reliability, Isolation and Accessibility
version: 4.0
date_created: 2026-10-12
last_updated: 2026-10-12
owner: Own Browser Team
status: 'Completed'
tags: [feature, browser, reliability, isolation, accessibility, history]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Sürüm 0.4'te 0.3'teki güvenlik ve paketleme temelini; doğru geçmiş başlığı, shell navigasyon izolasyonu, medya izin origin doğruluğu, sınırlı indirme yaşam döngüsü ve klavyeyle kullanılabilir panel/sekme davranışı ile tamamlamak.

## 1. Requirements & Constraints

- **REQ-001**: Geçmiş başlığı doğru URL'ye yazılmalı ve kayıt henüz yoksa oluşturulmalıdır.
- **REQ-002**: Shell yalnızca `app://renderer/index.html` yükleyebilmeli; shell navigasyonu ve yeni pencere açma engellenmelidir.
- **REQ-003**: Medya izinleri `securityOrigin`, diğer izinler `requestingUrl` önceliğiyle değerlendirilmelidir.
- **REQ-004**: Aktif ve geçmiş indirme kayıtları sınırlı olmalı, yalnızca devam edilebilir kesilmiş indirmeler aktif kalmalıdır.
- **REQ-005**: Sekmeler klavyeyle seçilebilmeli, panel Escape ile kapanmalı ve odak geri dönmelidir.
- **REQ-006**: Shell renderer çökmesi sonrasında sekme ve panel durumu yeniden kurulmalıdır.
- **CON-001**: Runtime bağımlılığı eklenmemeli, mevcut paketleme ve test araçları korunmalıdır.
- **GUD-001**: CommonJS ve mevcut public API/test düzeni korunmalıdır.

## 2. Implementation Steps

### Implementation Phase 1

- GOAL-001: Geçmiş ve izin doğruluğunu garantilemek.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | Navigasyon öncesi başlık için pending title çözümü | ✅ | 2026-10-12 |
| TASK-002 | BrowserHistory title upsert ve title merge kuralları | ✅ | 2026-10-12 |
| TASK-003 | İzin origin çözümleme fonksiyonu ve testleri | ✅ | 2026-10-12 |

### Implementation Phase 2

- GOAL-002: Shell izolasyonu ve indirme ömrü.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-004 | Shell navigation/window-open kilidi | ✅ | 2026-10-12 |
| TASK-005 | Aktif/geçmiş indirme limitleri ve interrupted cleanup | ✅ | 2026-10-12 |
| TASK-006 | Shell renderer crash sonrası state smoke testi | ✅ | 2026-10-12 |

### Implementation Phase 3

- GOAL-003: Erişilebilir arayüz ve teslim.

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-007 | Klavye ile sekme seçimi | ✅ | 2026-10-12 |
| TASK-008 | Panel focus, Escape ve focus restoration | ✅ | 2026-10-12 |
| TASK-009 | Audit, test, packaged smoke ve installer doğrulaması | ✅ | 2026-10-12 |
| TASK-010 | Sürüm 0.4.0 paketini üretip commit etmek | ✅ | 2026-10-12 |

## 3. Testing

- **TEST-001**: Başlık navigasyon önce gelse bile doğru URL ve başlıkla geçmişte görünür.
- **TEST-002**: Shell dış URL ve yeni pencere istekleri reddedilir.
- **TEST-003**: Medya ve diğer izin origin seçimi doğrudur.
- **TEST-004**: İndirme kayıt limitleri ve interrupted kayıt yaşam döngüsü doğrudur.
- **TEST-005**: Sekme klavye seçimi ve panel Escape/focus davranışı doğrudur.
- **TEST-006**: Gerçek Electron shell, web renderer ve packaged uygulama smoke testleri geçer.

## 4. Risks & Assumptions

- **RISK-001**: Electron'un interrupted download item'ı `done` sonrasında resume edilebilir olmayabilir; kayıt güvenli biçimde temizlenmeli ve gerçek API durumu korunmalıdır.
- **ASSUMPTION-001**: Hedef işletim sistemi Windows 10/11'dir.
