<#
.SYNOPSIS
    Installs the BonCore-POS-Server Windows Scheduled Task for automatic startup & crash recovery.
.DESCRIPTION
    Registers a SYSTEM startup task that runs BonCore POS in production mode (Port 80)
    automatically whenever Windows boots, without requiring an interactive user login.
#>
$ErrorActionPreference = "Stop"

$TaskName = "BonCore-POS-Server"
$RunnerScript = Join-Path $PSScriptRoot "run_production.ps1"

if (-not (Test-Path $RunnerScript)) {
    throw "Runner script not found: $RunnerScript"
}

Write-Host "[1/3] Removing existing $TaskName task (if any)..." -ForegroundColor Cyan
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

Write-Host "[2/3] Registering $TaskName (AtStartup, SYSTEM, auto-restart on failure)..." -ForegroundColor Cyan
$Action = New-ScheduledTaskAction `
    -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$RunnerScript`""

$Trigger = New-ScheduledTaskTrigger -AtStartup

$Principal = New-ScheduledTaskPrincipal `
    -UserId "NT AUTHORITY\SYSTEM" `
    -LogonType ServiceAccount `
    -RunLevel Highest

$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $Action `
    -Trigger $Trigger `
    -Principal $Principal `
    -Settings $Settings `
    -Description "BonCore POS Production Go Fiber Server (Port 80, auto-starts on boot)" | Out-Null

Write-Host "[3/3] Task registered successfully!" -ForegroundColor Green
Get-ScheduledTask -TaskName $TaskName | Select-Object TaskName,State | Format-Table -AutoSize
