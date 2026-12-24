@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==========================================
echo   Strike Tactics - Local Launcher
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js не знайдено в PATH!
    echo Встанови з https://nodejs.org/
    pause
    exit /b 1
)

REM --- Перевірка зайнятих портів ---
netstat -ano | findstr ":8080" >nul
if not errorlevel 1 (
    echo [!] Порт 8080 вже зайнятий - можливо, старий сервер ще працює.
    echo     Якщо виникне помилка - закрий старі вікна з node.
    echo.
)

netstat -ano | findstr ":8000" >nul
if not errorlevel 1 (
    echo [!] Порт 8000 вже зайнятий - можливо, старий сервер ще працює.
    echo.
)

echo Запускаю Mock Server (WebSocket, порт 8080)...
start "ST Mock Server" cmd /k "cd /d %~dp0 && node mock_server.js"

timeout /t 1 /nobreak >nul

echo Запускаю HTTP Server (порт 8000)...
start "ST HTTP Server" cmd /k "cd /d %~dp0 && node serve.js"

timeout /t 2 /nobreak >nul

echo Відкриваю браузер: http://localhost:8000
start "" http://localhost:8000

echo.
echo ==========================================
echo   Обидва сервери запущені.
echo   Щоб зупинити - закрий їхні вікна.
echo ==========================================
timeout /t 3 /nobreak >nul
exit