@echo off
setlocal
set "RUSTUP_HOME=F:\tools\rust\.rustup"
set "CARGO_HOME=F:\tools\rust\.cargo"
set "PATH=F:\tools\rust\.cargo\bin;%PATH%"
if exist "F:\tools\vs-buildtools\VC\Auxiliary\Build\vcvars64.bat" (
  call "F:\tools\vs-buildtools\VC\Auxiliary\Build\vcvars64.bat" >nul
)
cd /d "%~dp0"
npm.cmd run tauri dev
