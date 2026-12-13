# Satranç Analizi

Tarayıcınızda tamamen yerel olarak (Stockfish WASM ile) çalışan, PGN tabanlı satranç oyun analizi ve hamle inceleme uygulaması.

## Özellikler
- **Tamamen Yerel Analiz:** Oyunlarınız herhangi bir sunucuya gönderilmez; tek iş parçacıklı Stockfish WASM motoru doğrudan tarayıcınızda (Web Worker içinde) çalışır.
- **PGN Yapıştır / Yükle:** Lichess, Chess.com veya herhangi bir standart PGN dosyasını yapıştırabilir veya `.pgn` olarak yükleyebilirsiniz.
- **Hazır Klasik Oyunlar:** Tek tıkla test etmek için Opera Oyunu (Morphy, 1858) ve Kasparov'un Ölümsüzü (Kasparov–Topalov, 1999) yerleşik olarak gelir.
- **Detaylı Değerlendirme:** Her hamle için değerlendirme (cp / mat), Kazanma % grafiği, hamle sınıflandırması (Kitap, En İyi, Mükemmel, İyi, Hata, Büyük Hata, Feci Hata), en iyi hamle önerisi ve Beyaz/Siyah doğruluk yüzdeleri.

## Kurulum ve Çalıştırma

> **Windows PowerShell Notu:** Eğer PowerShell üzerinde `npm.ps1` betik yürütme politikası engelleniyorsa `npm` yerine `npm.cmd` kullanın.

```powershell
cd "C:\Users\benoz\Desktop\satranç analizi"
npm.cmd install
npm.cmd run dev
```

Uygulama varsayılan olarak `http://localhost:5173` adresinde açılır.

## Üretim Derlemesi (Build)

```powershell
npm.cmd run build
npm.cmd run preview
```

## Motor Doğrulama Testi

```powershell
npm.cmd run test:engine
```
