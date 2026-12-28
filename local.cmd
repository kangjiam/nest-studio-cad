@echo off
setlocal
cd /d "%~dp0" || exit /b 1
chcp 65001 >nul
set "MODE=--start --open"
if /i "%~1"=="stop" set "MODE=--stop"
if /i "%~1"=="status" set "MODE=--status"
if /i "%~1"=="start-only" set "MODE=--start"
set "NEST_PY="
set "NEST_OPT="
if exist ".venv\Scripts\python.exe" set "NEST_PY=%CD%\.venv\Scripts\python.exe"

if not defined NEST_PY (
    where.exe py.exe >nul 2>nul
    if not errorlevel 1 (
        py.exe -3 -I -B -c "import sys;sys.exit(sys.version_info<(3,9))" >nul 2>nul
        if not errorlevel 1 (
            set "NEST_PY=py.exe"
            set "NEST_OPT=-3"
        )
    )
)
if not defined NEST_PY (
    where.exe python.exe >nul 2>nul
    if not errorlevel 1 set "NEST_PY=python.exe"
)
if not defined NEST_PY goto :missing
"%NEST_PY%" %NEST_OPT% -I -B -c "import sys;sys.exit(sys.version_info<(3,9))" >nul 2>nul
if errorlevel 1 goto :missing
"%NEST_PY%" %NEST_OPT% -I -B -X utf8 server.py %MODE%
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" exit /b 0
if /i "%~1"=="status" exit /b %RC%
if not defined NEST_QUIET pause
exit /b %RC%
:missing
echo 请先安装 Python 3.9 或更高版本，再重新启动。无需安装其他依赖。
if not defined NEST_QUIET pause
exit /b 2
