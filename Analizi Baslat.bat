@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Satranc Analizi baslatiliyor...
echo Tarayici otomatik acilmazsa su adresi acin: http://localhost:5173
echo Kapatmak icin bu pencereyi kapatabilirsiniz.
echo.
npm.cmd run dev -- --port 5173 --open
pause
