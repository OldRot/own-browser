# Ücretsiz İmzalama: Microsoft Store Yolu

Kod imzalama sertifikası satın almadan SmartScreen uyarısız dağıtımın tek
güvenilir yolu Microsoft Store: paketi Store'a gönderirsin, Microsoft kendi
sertifikasıyla **yeniden imzalar**, kullanıcılar Store'dan uyarısız kurar ve
güncellemeleri Store üzerinden alır.

## Senden Gereken Tek Dış Adım (Ücretsiz)

Kimlik doğrulaması gereken adımları yalnızca sen yapabilirsin:

1. **Windows geliştirici kaydı:** Microsoft Partner Center'da geliştirici
   hesabı aç (kayıt ücretsiz). https://partner.microsoft.com/dashboard
2. **Uygulama adı rezervasyonu:** Partner Center → Uygulamalar → Yeni
   uygulama → "Own Browser" adını rezerve et.
3. **Kimlik değerlerini al:** Rezervasyon sonrası Uygulama kimliği sayfasında
   şu üç değer verilir:
   - `Identity Name` (ör. `12345OldRot.OwnBrowser`)
   - `Publisher` (ör. `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`)
   - `Publisher display name`

## Kod Tarafında Hazır Olanlar

- `npm run dist:msix` → `release/*.appx` paketi üretir (yerelde doğrulandı).
- `package.json` içindeki `build.appx` yer tutucu değerlerle hazırdır:
  `applicationId: "OwnBrowser"`, `identityName: "OldRot.OwnBrowser"`,
  `publisherDisplayName: "OldRot"`. **3. adımdaki gerçek değerler gelince
  `identityName` (ve gerekirse `publisher`) bunlarla değiştirilmeli** —
  paket kimliği Store'un verdiğiyle birebir eşleşmeli.
- GitHub Actions: `.github/workflows/store-msix.yml` elle başlatıldığında
  testleri koşup `.appx` paketini artifact olarak yükler.

## Gönderim Akışı

1. Partner Center değerlerini `build.appx` içine işle.
2. Sürümü artır, GitHub'da `Store MSIX` iş akışını elle başlat
   (veya yerelde `npm run dist:msix` koş).
3. Artifact'taki `.appx` dosyasını Partner Center → Gönderim → Paketler
   alanına yükle.
4. Store sertifikasyonundan geç; Microsoft paketi imzalar ve yayımlar.
   Kullanıcılar kurulumda hiçbir SmartScreen uyarısı görmez.

## Notlar

- Store sürümü kendi güncelleme kanalını kullanır; GitHub Release hattı
  (`docs/DISTRIBUTION.md`) web sitesinden dağıtım için ayrıca çalışmaya
  devam eder (o hat imzasızdır, istersen sonra sertifikayla imzalanır).
- Alternatif ücretsiz yol: SignPath Foundation (açık kaynak projeler için
  ücretsiz kod imzalama; başvuru ve onay süreci gerekir). Onaylanırsa
  `CSC_LINK` hattına entegre edilebilir.
