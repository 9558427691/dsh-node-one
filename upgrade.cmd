@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "ROOT=%USERPROFILE%\Documents\Codex\2026-12-28\new-chat-3\dsh-node-one"
if exist "%~dp0upgrade.mjs" if exist "%~dp0plugin\lab\index.js" set "ROOT=%~dp0."
set "PATH=%LOCALAPPDATA%\Programs\nodejs\node-v26.15.1-win-x64;%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\runtime\cli\bin;%PATH%"
set "LOG=%TEMP%\node-one-180-upgrade.log"
if not exist "%ROOT%\upgrade.mjs" goto missing
if not exist "%ROOT%\plugin\lab\index.js" goto missing
cd /d "%ROOT%" || goto missing
echo Checking Node One 1.8.0 ... Please wait.
node "%ROOT%\upgrade.mjs" > "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
type "%LOG%"
if not "%RC%"=="0" echo Upgrade failed. Log: "%LOG%"
pause
exit /b %RC%
:missing
echo Project missing: "%ROOT%"
pause
exit /b 1
