# Dağıtım Hattı

Own Browser'ın kullanıcıya ulaşma hattı: kaynaktan imzalı kurulum dosyasına
ve otomatik güncellemeye.

## Nasıl Çalışır

1. **Sürüm etiketi:** `vX.Y.Z` etiketi itildiğinde GitHub Actions
   (`.github/workflows/release.yml`) Windows runner'da devreye girer.
2. **Test + derleme:** Bağımlılıklar kurulur, birim testler koşulur,
   `electron-builder` NSIS kurulum dosyasını derler.
3. **Yayın:** Kurulum dosyası ve `latest.yml` güncelleme bildirimi
   GitHub Release olarak yayımlanır (`publish` yapılandırması
   `package.json` içindedir).
4. **Otomatik güncelleme:** Kurulmuş uygulama açılıştan 5 saniye sonra
   güncellemeyi sessizce kontrol eder; varsa arka planda indirir ve
   uygulamadan çıkarken kurar. Politika `src/main/updater.js` içindedir:
   yalnızca paketli Windows sürümlerinde etkin, geliştirme
   çalıştırmalarında kapalı.

## Ücretsiz İmzalama (Microsoft Store)

Sertifika satın almadan imzalamanın yolu Store: `npm run dist:msix` ile
imzasız `.appx` paketi üretilir, Microsoft Store paketi kendi
sertifikasıyla yeniden imzalar. Partner Center kaydı adımları ve gönderim
akışı [FREE_SIGNING](FREE_SIGNING.md) belgesindedir; CI hattı
`.github/workflows/store-msix.yml` içindedir.

## Kod İmzalama (Sertifika Gelince)

Şu an derlemeler **imzasızdır**; Windows SmartScreen ilk açılışta
"bilinmeyen yayıncı" uyarısı gösterir. İmzalamayı etkinleştirmek için:

1. OV/EV kod imzalama sertifikası temin edin (veya Azure Trusted Signing).
2. Sertifikayı (`.pfx`) ve parolasını GitHub repo secret'ları olarak ekleyin:
   - `CSC_LINK` — sertifikanın base64 hâli ya da erişilebilir bağlantısı
   - `CSC_KEY_PASSWORD` — sertifika parolası
3. Sonraki etiket derlemesi kurulum dosyasını otomatik imzalar.

Sertifika yokken hat yine çalışır; yalnızca imza atılmaz.

## Yerel Derleme

```bash
npm run dist:installer   # release/ altına kurulum dosyası (imzasız)
npm run dist             # release/win-unpacked/ (paketlenmiş uygulama)
```

## Sürüm Çıkarma

1. `package.json` (ve `package-lock.json`) sürümünü artırın.
2. Testler + smoke + UI audit yeşil olmalı.
3. `vX.Y.Z` etiketini itip Release'i başlatın:
   `git tag v0.24.0 && git push origin v0.24.0`
