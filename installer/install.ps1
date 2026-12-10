#Requires -Version 5.1
param(
    [string]$ExtensionId = "bcdcjdlfghpoklnkhimikdijbpbokleo"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$HostDir = Join-Path $RepoRoot "host"
$TemplatePath = Join-Path $ScriptDir "com.localgrab.host.json.template"
$VenvDir = Join-Path $HostDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$LauncherPath = Join-Path $HostDir "localgrab-host.bat"
$ManifestOut = Join-Path $HostDir "com.localgrab.host.json"

Write-Host "=== LocalGrab Native Host Installer (Windows) ===" -ForegroundColor Cyan

# 1. Check Python 3.12+
$PythonCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $PythonCmd) {
    Write-Host "[ERROR] Python is not installed or not on PATH." -ForegroundColor Red
    Write-Host "Fix: Install Python 3.12+ from https://www.python.org/downloads/ (check 'Add Python to PATH') or run: winget install Python.Python.3.12"
    exit 1
}

$PyVersion = & python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
$PyParts = $PyVersion.Split(".")
if ([int]$PyParts[0] -lt 3 -or ([int]$PyParts[0] -eq 3 -and [int]$PyParts[1] -lt 12)) {
    Write-Host "[WARN] Detected Python $PyVersion. Python 3.12+ is recommended." -ForegroundColor Yellow
} else {
    Write-Host "[OK] Python $PyVersion" -ForegroundColor Green
}

# 2. Check FFmpeg
$FfmpegCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $FfmpegCmd) {
    Write-Host "[WARN] FFmpeg was not found on PATH. Merging 1080p+/4K MP4 and M4A/MP3 audio extraction require FFmpeg." -ForegroundColor Yellow
    Write-Host "Fix: Run 'winget install Gyan.FFmpeg' and restart your terminal/browser."
} else {
    Write-Host "[OK] FFmpeg found at $($FfmpegCmd.Source)" -ForegroundColor Green
}

# 3. Check JS runtime (Deno / Node / Bun / QuickJS) for yt-dlp EJS
$JsFound = $false
foreach ($rt in @("deno", "node", "qjs", "bun")) {
    if (Get-Command $rt -ErrorAction SilentlyContinue) {
        Write-Host "[OK] JS runtime found: $rt" -ForegroundColor Green
        $JsFound = $true
        break
    }
}
if (-not $JsFound) {
    Write-Host "[WARN] No JS runtime (deno, node, qjs, bun) found on PATH. Modern yt-dlp requires one for YouTube extraction." -ForegroundColor Yellow
    Write-Host "Fix: Run 'winget install DenoLand.Deno' or 'winget install OpenJS.NodeJS.LTS'."
}

# 4. Create venv & install yt-dlp
if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating Python virtual environment in $VenvDir..."
    & python -m venv $VenvDir
}

Write-Host "Installing/updating host Python dependencies (yt-dlp)..."
& $VenvPython -m pip install --upgrade pip
& $VenvPython -m pip install -r (Join-Path $HostDir "requirements.txt")

# 5. Create .bat launcher (Windows requires an executable path in native messaging manifest)
$BatContent = @"
@echo off
setlocal
set "PYTHONPATH=$HostDir"
"$VenvPython" -m localgrab_host.host %*
"@
Set-Content -Path $LauncherPath -Value $BatContent -Encoding Ascii

# 6. Write host manifest JSON
$Template = Get-Content -Path $TemplatePath -Raw
$EscapedLauncher = $LauncherPath.Replace("\", "\\")
$ManifestJson = $Template.Replace("__HOST_PATH__", $EscapedLauncher).Replace("__EXTENSION_ID__", $ExtensionId)
Set-Content -Path $ManifestOut -Value $ManifestJson -Encoding Utf8

# 7. Register in HKCU for Google Chrome and Chromium
$RegistryPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.localgrab.host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.localgrab.host"
)

foreach ($RegPath in $RegistryPaths) {
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestOut
    Write-Host "[OK] Registered $RegPath -> $ManifestOut" -ForegroundColor Green
}

Write-Host "`nInstallation complete! Reload the extension in chrome://extensions and open LocalGrab." -ForegroundColor Cyan

