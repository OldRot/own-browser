---
goal: End-to-End Downloads and Accessible Library Rows
version: 5.0
date_created: 2026-10-12
last_updated: 2026-10-12
owner: Own Browser Team
status: 'Completed'
tags: [feature, browser, downloads, accessibility, smoke, security]
---

# Introduction

![Status: Completed](https://img.shields.io/badge/status-Completed-brightgreen)

Sürüm 0.5'te indirme davranışını yardımcı fonksiyon testlerinden gerçek Chromium indirme akışına taşımak; panel kütüphane satırlarını klavyeyle kullanılabilir yapmak ve shell CSP yüzeyini daraltmak.

## 1. Requirements & Constraints

- **REQ-001**: Yerel HTTP kaynağından indirilen dosya Electron `will-download` üzerinden geçmeli, kaydedilmeli ve `completed` durumuna ulaşmalıdır.
- **REQ-002**: Gerçek indirme renderer indirme panelinde görünmeli ve dosya adı/byte sayısı doğru olmalıdır.
- **REQ-003**: Test-only indirme yolu smoke ortamı dışında etkin olmamalıdır.
- **REQ-004**: Geçmiş/favori satırları Enter ve Space ile etkinleştirilebilmelidir.
- **REQ-005**: Shell CSP yalnızca gerekli yerel ve data image kaynaklarına izin vermelidir.
- **REQ-006**: Shell navigasyon kontrolü Electron 45 güncel event sözleşmesini kullanmalıdır.
- **CON-001**: Runtime bağımlılığı eklenmemeli, kaynak smoke ve packaged smoke korunmalıdır.
- **GUD-001**: CommonJS ve mevcut public API/test düzeni korunmalıdır.

## 2. Implementation Steps

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | Yerel HTTP attachment ve gerçek indirme zinciri | ✅ | 2026-10-12 |
| TASK-002 | Smoke-only indirme yolu izolasyonu | ✅ | 2026-10-12 |
| TASK-003 | Klavye ile panel satırı etkinleştirme | ✅ | 2026-10-12 |
| TASK-004 | Shell CSP ve navigation sözleşmesi sertleştirmesi | ✅ | 2026-10-12 |
| TASK-005 | Tam test, packaged smoke ve installer doğrulaması | ✅ | 2026-10-12 |
| TASK-006 | Sürüm 0.5.0 paketini üretip commit etmek | ✅ | 2026-10-12 |

## 3. Testing

- **TEST-001**: Gerçek dosya `completed` olur ve renderer panelinde görünür.
- **TEST-002**: Smoke dışında indirme kaydı test yolunu değiştirmez.
- **TEST-003**: Klavye ile geçmiş/favori satırı yeni sekme açar.
- **TEST-004**: Packaged uygulama gerçek indirme testini de geçer.
- **TEST-005**: Audit, birim test, UI audit, fuses ve installer kapıları geçer.
