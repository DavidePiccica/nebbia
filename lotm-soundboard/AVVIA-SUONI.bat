@echo off
title The Mysteries - soundboard LOTM
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Python non trovato.
  echo  Installa Python 3.10+ da python.org e riprova.
  echo.
  pause
  exit /b 1
)

echo.
echo  Avvio "The Mysteries"...
echo  Il browser si aprira da solo su http://127.0.0.1:8766
echo  Lascia questa finestra aperta mentre giochi. Ctrl+C per chiudere.
echo.

python servi.py
pause
