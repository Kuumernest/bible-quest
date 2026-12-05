@echo off
setlocal
rem Uploads this project to GitHub in small pieces, so a slow or unreliable
rem connection does not time out. Safe to run again: it continues where it stopped.

cd /d "%~dp0"
set "REPO=https://github.com/Kuumernest/bible-quest.git"

where git >nul 2>nul
if errorlevel 1 goto nogit
if not exist "public\index.html" goto wrongfolder

if exist ".git" goto configured
echo Setting up...
git init -q
git symbolic-ref HEAD refs/heads/main
set /p "EMAIL=Your GitHub email address: "
git config user.name "Kuumernest"
git config user.email "%EMAIL%"
git remote add origin %REPO%
:configured
git config core.autocrlf false
git config http.version HTTP/1.1
git config http.postBuffer 524288000

rem Start from what is already on GitHub, so only the changes are uploaded and
rem GitHub accepts them. Only the latest version is fetched, which keeps it quick.
echo Checking what is already on GitHub...
set /a TRIES=0
:fetchloop
git fetch -q --depth=1 origin main 2>nul
if not errorlevel 1 goto fetched
set /a TRIES+=1
if %TRIES% geq 3 goto nothingyet
timeout /t 3 /nobreak >nul
goto fetchloop
:fetched
git merge-base --is-ancestor origin/main HEAD >nul 2>nul
if errorlevel 1 git reset -q origin/main
:nothingyet

echo.
echo Step 1 of 2: app files
git add . ":!public/data"
git diff --cached --quiet
if errorlevel 1 git commit -q -m "Add app files"
call :push
if errorlevel 1 goto failed

echo.
echo Step 2 of 2: data files, one at a time. This can take 30 minutes or more.
for /r "public\data" %%f in (*.json) do call :one "%%f"
call :push
if errorlevel 1 goto failed

git add -A
git diff --cached --quiet
if errorlevel 1 (
  git commit -q -m "Add remaining files"
  call :push
)

echo.
git status --short
echo.
echo Done. Everything is on GitHub.
echo Cloudflare Pages will publish the new version in a few minutes.
echo For Bible Quest, the D1 database and ADMIN_EMAILS must be set once: see README, "Set up the game server".
pause
exit /b 0

:one
git add "%~1"
git diff --cached --quiet
if not errorlevel 1 exit /b 0
git commit -q -m "Add %~nx1"
echo   %~nx1
call :push
exit /b 0

:push
set /a TRIES=0
:pushloop
git push -q -u origin main
if not errorlevel 1 exit /b 0
set /a TRIES+=1
if %TRIES% geq 10 exit /b 1
echo   Upload interrupted, trying again (%TRIES% of 10)...
timeout /t 5 /nobreak >nul
goto pushloop

:failed
echo.
echo Could not reach GitHub after several tries. Check your internet connection,
echo then run this file again. It will continue where it stopped.
pause
exit /b 1

:nogit
echo Git is not installed. Install Git for Windows from https://git-scm.com and run this again.
pause
exit /b 1

:wrongfolder
echo This file must be inside the bible-app folder, next to the "public" folder.
pause
exit /b 1
