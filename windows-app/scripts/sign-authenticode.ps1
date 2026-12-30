# DABERHA AI Desktop — Future Authenticode Code Signing Script (Windows SignTool)
# Usage (when a trusted EV/OV Authenticode certificate from a public CA is configured):
#   $env:AUTHENTICODE_PFX_PATH = "C:\secure\daberha-code-signing.pfx"
#   $env:AUTHENTICODE_PFX_PASSWORD = "<secret>"
#   .\windows-app\scripts\sign-authenticode.ps1 -ArtifactsDir "server-releases\windows"

param(
    [Parameter(Mandatory = $false)]
    [string]$ArtifactsDir = "server-releases\windows",
    [Parameter(Mandatory = $false)]
    [string]$TimestampUrl = "http://timestamp.digicert.com"
)

$ErrorActionPreference = "Stop"

$pfxPath = $env:AUTHENTICODE_PFX_PATH
$pfxPass = $env:AUTHENTICODE_PFX_PASSWORD

if (-not $pfxPath -or -not (Test-Path $pfxPath)) {
    Write-Host "No trusted Authenticode PFX certificate configured (AUTHENTICODE_PFX_PATH)." -ForegroundColor Yellow
    Write-Host "Skipping Authenticode signing cleanly. Never use self-signed or fake certificates for public releases." -ForegroundColor Yellow
    exit 0
}

$signtool = Get-Command signtool.exe -ErrorAction SilentlyContinue
if (-not $signtool) {
    throw "Windows SDK SignTool (signtool.exe) not found in PATH."
}

$targets = @(
    (Join-Path $ArtifactsDir "DABERHA-AI-Setup-1.0.0.exe"),
    (Join-Path $ArtifactsDir "DABERHA-AI-1.0.0.msi")
) | Where-Object { Test-Path $_ }

foreach ($file in $targets) {
    Write-Host "Signing $file with SHA-256 Authenticode..." -ForegroundColor Cyan
    & $signtool.Source sign /fd SHA256 /tr $TimestampUrl /td SHA256 /f $pfxPath /p $pfxPass /d "DABERHA AI Desktop" /du "https://daberha-ai.ai.studio/" $file
    & $signtool.Source verify /pa /v $file
}

Write-Host "Authenticode signing and verification completed successfully." -ForegroundColor Green
