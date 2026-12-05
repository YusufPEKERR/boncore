<#
.SYNOPSIS
    BonCore POS Production Server Runner (Single-Binary Go Fiber on Port 80)
.DESCRIPTION
    Loads production secrets from environment variables (or persisted backend/.auth_secret
    and backend/.master_password files) and runs boncore-pos-server.exe with
    BONCORE_ENV=production, SERVE_FRONTEND=true, and strict CORS on Port 80.
#>
$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$BackendGoDir = Join-Path $RootDir "backend-go"
$BackendDir = Join-Path $RootDir "backend"
$FrontendDistDir = Join-Path $RootDir "frontend\dist"
$GoExe = Join-Path $BackendGoDir "boncore-pos-server.exe"
$OutLog = Join-Path $BackendDir "data\boncore-server.log"
$ErrLog = Join-Path $BackendDir "data\boncore-server.err.log"

if (-not (Test-Path $GoExe)) {
    throw "boncore-pos-server.exe bulunamadi: $GoExe"
}

foreach ($lf in @($OutLog, $ErrLog)) {
    if ((Test-Path $lf) -and ((Get-Item $lf).Length -gt 20MB)) {
        $prev = "$lf.old"
        if (Test-Path $prev) { Remove-Item $prev -Force }
        Move-Item $lf $prev -Force
    }
}

if (-not $env:BONCORE_SECRET_KEY) {
    $secFile = Join-Path $BackendDir ".auth_secret"
    if (Test-Path $secFile) {
        $env:BONCORE_SECRET_KEY = (Get-Content $secFile -Raw).Trim()
    }
}

if (-not $env:BONCORE_MASTER_PASSWORD) {
    $pwdFile = Join-Path $BackendDir ".master_password"
    if (Test-Path $pwdFile) {
        $env:BONCORE_MASTER_PASSWORD = (Get-Content $pwdFile -Raw).Trim()
    }
}

$env:BONCORE_ENV = "production"
$env:HOST = "0.0.0.0"
$env:PORT = "80"
$env:PUBLIC_BASE_URL = "https://boncoreapp.me"
$env:CORS_ALLOW_ORIGINS = "https://boncoreapp.me,https://www.boncoreapp.me,http://localhost,http://127.0.0.1"
$env:SERVE_FRONTEND = "true"
$env:FRONTEND_DIST_DIR = $FrontendDistDir

$ErrorActionPreference = "Continue"
$proc = Start-Process `
    -FilePath $GoExe `
    -WorkingDirectory $BackendGoDir `
    -RedirectStandardOutput $OutLog `
    -RedirectStandardError $ErrLog `
    -NoNewWindow `
    -PassThru

$proc.WaitForExit()
exit $proc.ExitCode
