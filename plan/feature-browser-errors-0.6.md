---
goal: Recoverable Navigation Errors and Browser Feedback
version: 6.0
date_created: 2026-10-12
last_updated: 2026-10-12
owner: Own Browser Team
status: 'In progress'
tags: [feature, browser, errors, navigation, ux, recovery]
---

# Introduction

Sürüm 0.6'da başarısız ağ ve HTTP navigasyonlarında boş içerik yerine güvenli, erişilebilir ve yeniden denenebilir bir hata deneyimi sunmak.

## 1. Requirements & Constraints

- **REQ-001**: Ana frame navigasyon hatası açık bir hata sayfası göstermelidir.
- **REQ-002**: Hata sayfası hedef URL ve güvenli hata açıklaması göstermelidir.
- **REQ-003**: Hata sayfasındaki URL veya açıklama HTML enjeksiyonu oluşturmamalıdır.
- **REQ-004**: Hata sayfası gerçek hedef navigasyonu değil, iç hata durumu olarak işlenmelidir.
- **REQ-005**: “Tekrar dene” ve shell “Yenile” gerçek hedef URL'yi yeniden yüklemelidir.
- **REQ-006**: Hata sayfası geçmişe eklenmemeli veya hata navigasyonu olarak history'ye yazılmamalıdır.
- **SEC-001**: Hata sayfası yalnızca paketlenmiş statik template ve escape edilmiş metin kullanmalıdır.
- **CON-001**: Runtime bağımlılığı eklenmemeli, mevcut paketleme ve test araçları korunmalıdır.

## 2. Implementation Steps

| Task | Description | Completed | Date |
|------|-------------|-----------|------|
| TASK-001 | Güvenli hata URL'si ve HTML escape testleri | ✅ | 2026-10-12 |
| TASK-002 | `own-error://` protokolü ve statik hata template'i | ✅ | 2026-10-12 |
| TASK-003 | TabManager hata navigasyonu ve retry durumu | ✅ | 2026-10-12 |
| TASK-004 | Shell reload komutunun gerçek hedefi yeniden yüklemesi | ✅ | 2026-10-12 |
| TASK-005 | Yerel 404 ve bağlantı hatası smoke testleri | ✅ | 2026-12-13 |
| TASK-006 | Tam test, packaged smoke ve installer doğrulaması | ⏳ | — |
| TASK-007 | Sürüm 0.6.0 paketini üretip commit etmek | ⬜ | — |

## 3. Testing

- **TEST-001**: Hata URL'si yalnızca HTTP(S) hedefleri kabul eder.
- **TEST-002**: HTML metni kaçışlı üretir ve script enjeksiyonu çalıştırmaz.
- **TEST-003**: HTTP 404 gerçek hata sayfasına gider ve geçmişe yazılmaz.
- **TEST-004**: Bağlantı reddi gerçek hata sayfasına gider.
- **TEST-005**: Tekrar deneme gerçek hedefe döner.
- **TEST-006**: Packaged uygulama hata akışını doğrular.
