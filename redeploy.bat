@echo off
setlocal
rem Asks Cloudflare to build and publish the newest version on GitHub.
rem It sends an empty update; no files change.

cd /d "%~dp0"
where git >/dev/null 2>nul
if errorlevel 1 (echo Git is not installed. & pause & exit /b 1)
if not exist ".git" (echo Run upload-to-github.bat first. & pause & exit /b 1)

git commit -q --allow-empty -m "Redeploy"
set /a TRIES=0
:pushloop
git push -q origin main
if not errorlevel 1 goto done
set /a TRIES+=1
if %TRIES% geq 10 goto failed
echo   Upload interrupted, trying again (%TRIES% of 10)...
timeout /t 5 /nobreak >nul
goto pushloop

:done
echo.
echo Sent. Cloudflare will build and publish the newest version in a few minutes.
pause
exit /b 0

:failed
echo.
echo Could not reach GitHub. Check your internet connection and run this again.
pause
exit /b 1
