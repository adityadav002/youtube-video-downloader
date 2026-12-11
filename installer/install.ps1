#Requires -Version 5.1
param(
    [string]$ExtensionId = "bcdcjdlfghpoklnkhimikdijbpbokleo"
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$HostDir = Join-Path $RepoRoot "host"
$TemplatePath = Join-Path $ScriptDir "com.vidora.host.json.template"
$VenvDir = Join-Path $HostDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$LauncherPath = Join-Path $HostDir "vidora-host.bat"
$ManifestOut = Join-Path $HostDir "com.vidora.host.json"

Write-Host "=== Vidora Native Host Installer (Windows) ===" -ForegroundColor Cyan

# Check for pre-built PyInstaller binary (onedir or onefile from GitHub Releases)
$BundledExe = @(
    (Join-Path $HostDir "vidora-host\vidora-host.exe"),
    (Join-Path $HostDir "dist\vidora-host\vidora-host.exe"),
    (Join-Path $HostDir "vidora-host.exe"),
    (Join-Path $HostDir "dist\vidora-host.exe")
) | Where-Object { Test-Path $_ } | Select-Object -First 1

# Check FFmpeg & JS runtime
$FfmpegCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $FfmpegCmd) {
    Write-Host "[WARN] FFmpeg not found on PATH. Merging 1080p+/4K MP4 and M4A/MP3 require FFmpeg." -ForegroundColor Yellow
    Write-Host "Fix: Run 'winget install Gyan.FFmpeg' and restart Chrome."
} else {
    Write-Host "[OK] FFmpeg found at $($FfmpegCmd.Source)" -ForegroundColor Green
}

$JsFound = $false
foreach ($rt in @("deno", "node", "qjs", "bun")) {
    if (Get-Command $rt -ErrorAction SilentlyContinue) {
        Write-Host "[OK] JS runtime found: $rt" -ForegroundColor Green
        $JsFound = $true
        break
    }
}
if (-not $JsFound) {
    Write-Host "[WARN] No JS runtime (deno, node, qjs, bun) found on PATH." -ForegroundColor Yellow
    Write-Host "Fix: Run 'winget install DenoLand.Deno' or 'winget install OpenJS.NodeJS.LTS'."
}

if ($BundledExe) {
    Write-Host "[OK] Using bundled host binary: $BundledExe" -ForegroundColor Green
    $HostExecutable = $BundledExe
} else {
    # Source install: require Python 3.12+ and create .venv
    $PythonCmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $PythonCmd) {
        Write-Host "[ERROR] Python is not installed or not on PATH." -ForegroundColor Red
        Write-Host "Fix: Install Python 3.12+ from https://www.python.org/downloads/ (check 'Add Python to PATH') or run: winget install Python.Python.3.12"
        exit 1
    }

    $PyVersion = & python -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
    Write-Host "[OK] Python $PyVersion" -ForegroundColor Green

    if (-not (Test-Path $VenvPython)) {
        Write-Host "Creating Python virtual environment in $VenvDir..."
        & python -m venv $VenvDir
    }

    Write-Host "Installing/updating host Python dependencies (yt-dlp)..."
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -r (Join-Path $HostDir "requirements.txt")

    $BatContent = @"
@echo off
setlocal
set "PYTHONPATH=$HostDir"
"$VenvPython" -m localgrab_host.host %*
"@
    Set-Content -Path $LauncherPath -Value $BatContent -Encoding Ascii
    $HostExecutable = $LauncherPath
}

# Write host manifest JSON
$Template = Get-Content -Path $TemplatePath -Raw
$EscapedHost = $HostExecutable.Replace("\", "\\")
$ManifestJson = $Template.Replace("__HOST_PATH__", $EscapedHost).Replace("__EXTENSION_ID__", $ExtensionId)
Set-Content -Path $ManifestOut -Value $ManifestJson -Encoding Utf8

# Register in HKCU for Google Chrome, Microsoft Edge, and Chromium
$RegistryPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.vidora.host",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.vidora.host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.vidora.host"
)

foreach ($RegPath in $RegistryPaths) {
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestOut
    Write-Host "[OK] Registered $RegPath -> $ManifestOut" -ForegroundColor Green
}

# Remove legacy LocalGrab registry keys if present
foreach ($LegacyKey in @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.localgrab.host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.localgrab.host"
)) {
    if (Test-Path $LegacyKey) {
        Remove-Item -Path $LegacyKey -Recurse -Force
        Write-Host "[OK] Removed legacy key $LegacyKey" -ForegroundColor Yellow
    }
}

Write-Host "`nInstallation complete! Reload Vidora in chrome://extensions." -ForegroundColor Cyan
