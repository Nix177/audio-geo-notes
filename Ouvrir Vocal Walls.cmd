@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\node_modules\express\package.json" (
  echo Installer les dependances avec npm ci --prefix backend --ignore-scripts
  pause
  exit /b 1
)
echo Vocal Walls local : http://127.0.0.1:4173/
echo Laisser cette fenetre ouverte pendant la visite. Ctrl+C pour arreter.
node backend\src\preview.js --open
if errorlevel 1 pause
