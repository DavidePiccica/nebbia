@echo off
title LOTM - hub di campagna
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
echo  Avvio l'hub della campagna...
echo  NEBBIA e The Mysteries, un solo indirizzo: http://127.0.0.1:8765
echo  Lascia questa finestra aperta mentre giochi. Ctrl+C per chiudere.
echo.

python server.py
pause
