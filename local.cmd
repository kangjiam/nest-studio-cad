@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
chcp 65001 >nul
set "ACTION=start"
for %%A in (stop status start-only setup browser) do if /i "%~1"=="%%A" set "ACTION=%%A"
set "BASE="
set "SW="
if exist ".runtime\python\python.exe" set "BASE=.runtime\python\python.exe"
if defined BASE goto launch
where.exe py.exe >nul 2>nul
if not errorlevel 1 (
    for %%V in (3.13 3.12) do (
        py.exe -%%V -I -B -c "import sys,struct;sys.exit(struct.calcsize('P')!=8 or hasattr(sys,'_is_gil_enabled') and not sys._is_gil_enabled())" >nul 2>nul
        if not errorlevel 1 (
            set "BASE=py.exe"
            set "SW=-%%V"
            goto launch
        )
    )
)
for /f "delims=" %%P in ('where.exe python.exe 2^>nul ^| %SystemRoot%\System32\findstr.exe /i /v /c:"WindowsApps"') do (
    "%%P" -I -B -c "import sys,struct;sys.exit(sys.version_info[:2] not in [(3,12),(3,13)] or struct.calcsize('P')!=8 or hasattr(sys,'_is_gil_enabled') and not sys._is_gil_enabled())" >nul 2>nul
    if not errorlevel 1 (
        set "BASE=%%P"
        goto launch
    )
)
if "%ACTION%"=="stop" exit /b 0
if "%ACTION%"=="status" exit /b 3
echo 首次运行，正在从 python.org 获取 Windows x64 独立运行环境，请稍候…
if not exist ".runtime" mkdir ".runtime"
if not exist ".runtime" goto fail
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; function Get-NestFileDigest([string]$file) { $alg=[Security.Cryptography.SHA256]::Create(); try { [BitConverter]::ToString($alg.ComputeHash([IO.File]::ReadAllBytes($file))).Replace('-','') } finally { $alg.Dispose() } }; $root=(Get-Item -LiteralPath '.runtime' -Force); if($root.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Invalid runtime directory'}; $dest=Join-Path $root.FullName 'python'; $zip=Join-Path $root.FullName 'python-3.13.17-embed-amd64.zip'; $hash='9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38'; $temp=Join-Path $root.FullName ([Guid]::NewGuid().ToString('N')); if(!(Test-Path -LiteralPath $zip) -or (Get-NestFileDigest $zip) -ne $hash){ [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $client=New-Object Net.WebClient; try { $client.DownloadFile('https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip',$temp+'.zip') } finally { $client.Dispose() }; $zip=$temp+'.zip' }; if((Get-NestFileDigest $zip) -ne $hash){throw 'Python SHA-256 mismatch'}; [void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem'); [IO.Compression.ZipFile]::ExtractToDirectory($zip,$temp); if(!(Test-Path -LiteralPath $dest)){[IO.Directory]::Move($temp,$dest)}; if(!(Test-Path -LiteralPath (Join-Path $dest 'python.exe'))){throw 'Python runtime is incomplete'}"
if errorlevel 1 goto fail
set "BASE=.runtime\python\python.exe"
:launch
"%BASE%" %SW% -I -B -X utf8 "scripts\bootstrap.py" %ACTION%
set "RC=%errorlevel%"
if "%RC%"=="0" exit /b 0
if "%ACTION%"=="status" exit /b %RC%
:fail
echo 启动未完成。请确认 ZIP 已完整解压、目录可写且首次启动可以联网。
if not defined NEST_QUIET pause
exit /b 1
