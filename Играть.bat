@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Нужен Node.js. Скачайте его с https://nodejs.org, установите и запустите этот файл ещё раз.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Первый запуск: скачиваю библиотеки. Это нужно только один раз.
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
rem Игра уже запущена в другом окне: просто открываем её ещё раз.
curl -s -m 1 http://localhost:4173/ 2>nul | findstr avtodrom-3d >nul
if not errorlevel 1 (
  start "" http://localhost:4173/
  exit /b
)
echo Автодром откроется в браузере. Чтобы закончить, закройте это окно.
call npm start
if errorlevel 1 pause
