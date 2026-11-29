<#
.SYNOPSIS
    BonCore POS Server - Windows Defender Firewall Hardening Script
.DESCRIPTION
    Locks down inbound network access:
      - Keeps RDP (TCP 3389) open so admin access is preserved.
      - Allows HTTP (TCP 80) ONLY from official Cloudflare IPv4/IPv6 edge ranges + localhost.
      - Explicitly blocks SSH (22), SMB/RPC/WinRM (135,139,445,5985), xray/lanet-server (443,2053,4443,8080,8443), and backend direct port (8000).
      - Sets DefaultInboundAction = Block across Domain, Private, and Public profiles.
#>

$ErrorActionPreference = "Stop"

Write-Host "[1/5] Fetching official Cloudflare IP ranges..." -ForegroundColor Cyan
$fallbackV4 = @(
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
    "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22"
)
$fallbackV6 = @(
    "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
    "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32"
)

try {
    $cfV4 = ((Invoke-WebRequest -UseBasicParsing -Uri "https://www.cloudflare.com/ips-v4" -TimeoutSec 5).Content -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
    $cfV6 = ((Invoke-WebRequest -UseBasicParsing -Uri "https://www.cloudflare.com/ips-v6" -TimeoutSec 5).Content -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" })
    if ($cfV4.Count -lt 5 -or $cfV6.Count -lt 3) { throw "Incomplete Cloudflare IP list" }
} catch {
    Write-Warning "Using verified fallback Cloudflare IP ranges: $_"
    $cfV4 = $fallbackV4
    $cfV6 = $fallbackV6
}

Write-Host "[2/5] Removing previous BonCore firewall rules (idempotent reset)..." -ForegroundColor Cyan
Get-NetFirewallRule -DisplayName "BonCore-*" -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue

Write-Host "[3/5] Allowing RDP (3389) and Cloudflare-only Port 80..." -ForegroundColor Cyan
New-NetFirewallRule `
    -DisplayName "BonCore-Allow-RDP-3389" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 3389 `
    -Action Allow `
    -Profile Any `
    -Enabled True | Out-Null

New-NetFirewallRule `
    -DisplayName "BonCore-Allow-Web-80-Cloudflare-V4" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 80 `
    -RemoteAddress $cfV4 `
    -Action Allow `
    -Profile Any `
    -Enabled True | Out-Null

New-NetFirewallRule `
    -DisplayName "BonCore-Allow-Web-80-Cloudflare-V6" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 80 `
    -RemoteAddress $cfV6 `
    -Action Allow `
    -Profile Any `
    -Enabled True | Out-Null

# Disable any generic pre-existing Node.js / port-80 allow rules that bypass Cloudflare
Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow -ErrorAction SilentlyContinue | ForEach-Object {
    $r = $_
    if ($r.DisplayName -like "BonCore-*") { return }
    $pf = $r | Get-NetFirewallPortFilter -ErrorAction SilentlyContinue
    $app = $r | Get-NetFirewallApplicationFilter -ErrorAction SilentlyContinue
    if (($pf.LocalPort -contains "80") -or ($app.Program -like "*node.exe*")) {
        Write-Host "  -> Disabling bypass-prone rule: $($r.DisplayName)" -ForegroundColor Yellow
        Disable-NetFirewallRule -Name $r.Name -ErrorAction SilentlyContinue
    }
}

Write-Host "[4/5] Blocking SSH (22), backend (8000), xray/lanet (443,2053,4443,8080,8443), and Windows admin ports (135,139,445,5985)..." -ForegroundColor Cyan
New-NetFirewallRule `
    -DisplayName "BonCore-Block-SSH-22" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 22 `
    -Action Block `
    -Profile Any `
    -Enabled True | Out-Null

New-NetFirewallRule `
    -DisplayName "BonCore-Block-Legacy-Tunnels" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 443,2053,4443,8080,8443 `
    -Action Block `
    -Profile Any `
    -Enabled True | Out-Null

New-NetFirewallRule `
    -DisplayName "BonCore-Block-Backend-8000" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 8000 `
    -Action Block `
    -Profile Any `
    -Enabled True | Out-Null

New-NetFirewallRule `
    -DisplayName "BonCore-Block-Windows-SMB-RPC" `
    -Direction Inbound `
    -Protocol TCP `
    -LocalPort 135,139,445,5985 `
    -Action Block `
    -Profile Any `
    -Enabled True | Out-Null

Write-Host "[5/5] Enabling DefaultInboundAction=Block across Domain, Private, Public..." -ForegroundColor Cyan
Set-NetFirewallProfile -Profile Domain,Private,Public -Enabled True -DefaultInboundAction Block -DefaultOutboundAction Allow

Write-Host "`nFirewall hardening complete!" -ForegroundColor Green
Get-NetFirewallProfile | Select-Object Name,Enabled,DefaultInboundAction,DefaultOutboundAction | Format-Table -AutoSize
Get-NetFirewallRule -DisplayName "BonCore-*" | Select-Object DisplayName,Enabled,Direction,Action | Format-Table -AutoSize
