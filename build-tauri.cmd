@echo off
setlocal
set "RUSTUP_HOME=F:\tools\rust\.rustup"
set "CARGO_HOME=F:\tools\rust\.cargo"
set "PATH=F:\tools\rust\.cargo\bin;%PATH%"
set "TEMP=F:\tools\tmp"
set "TMP=F:\tools\tmp"
set "npm_config_cache=F:\tools\npm-cache"
if not exist "%TEMP%\." (
  mkdir "%TEMP%" || exit /b 1
)
call "F:\tools\vs-buildtools\VC\Auxiliary\Build\vcvars64.bat" >nul
if errorlevel 1 exit /b %errorlevel%
cd /d "%~dp0" || exit /b 1
call npm.cmd run tauri build
exit /b %errorlevel%
