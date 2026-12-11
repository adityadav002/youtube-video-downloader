#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir
$HostDir = Join-Path $RepoRoot "host"

$RegistryPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.vidora.host",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.vidora.host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.vidora.host",
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.localgrab.host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.localgrab.host"
)

foreach ($RegPath in $RegistryPaths) {
    if (Test-Path $RegPath) {
        Remove-Item -Path $RegPath -Recurse -Force
        Write-Host "[OK] Removed registry key $RegPath" -ForegroundColor Green
    }
}

foreach ($File in @("vidora-host.bat", "com.vidora.host.json", "localgrab-host.bat", "com.localgrab.host.json")) {
    $Target = Join-Path $HostDir $File
    if (Test-Path $Target) {
        Remove-Item -Path $Target -Force
        Write-Host "[OK] Removed $Target" -ForegroundColor Green
    }
}

Write-Host "Vidora native host uninstalled." -ForegroundColor Cyan
