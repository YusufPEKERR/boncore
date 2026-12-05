<#
.SYNOPSIS
    BonCore POS - WAL-Safe Automated Daily SQLite Backup Script
.DESCRIPTION
    Performs atomic online backups of backend/data/master.db and all
    backend/data/tenants/*.db using SQLite's online backup API (safe while
    the production Go Fiber server is running), compresses them into a daily
    ZIP archive under backend/data/backups/daily/, and prunes archives older
    than RetentionDays (default: 14).
#>
param(
    [int]$RetentionDays = 14
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $RootDir "backend\data"
$DailyDir = Join-Path $DataDir "backups\daily"
$LogFile = Join-Path $DataDir "backups\daily_backup.log"

New-Item -ItemType Directory -Path $DailyDir -Force | Out-Null

$PythonExe = @(
    "C:\Program Files\Python312\python.exe",
    (Get-Command python -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

if (-not $PythonExe) {
    throw "Python bulunamadi; SQLite online yedekleme baslatilamadi."
}

$pyScript = @'
import os, sys, sqlite3, zipfile, tempfile, shutil
from datetime import datetime, timedelta

data_dir = sys.argv[1]
daily_dir = sys.argv[2]
retention_days = int(sys.argv[3])

stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
zip_path = os.path.join(daily_dir, f"boncore_daily_{stamp}.zip")

targets = []
master_db = os.path.join(data_dir, "master.db")
if os.path.isfile(master_db) and os.path.getsize(master_db) > 0:
    targets.append((master_db, "master.db"))

tenants_dir = os.path.join(data_dir, "tenants")
if os.path.isdir(tenants_dir):
    for name in sorted(os.listdir(tenants_dir)):
        if name.endswith(".db"):
            full = os.path.join(tenants_dir, name)
            if os.path.isfile(full) and os.path.getsize(full) > 0:
                targets.append((full, os.path.join("tenants", name)))

tmp_dir = tempfile.mkdtemp(prefix="boncore_bak_")
backed_up = 0
try:
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        for src_path, arc_name in targets:
            dst_tmp = os.path.join(tmp_dir, os.path.basename(arc_name))
            src_conn = sqlite3.connect(f"file:{src_path}?mode=ro", uri=True, timeout=30.0)
            dst_conn = sqlite3.connect(dst_tmp)
            try:
                src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()
            zf.write(dst_tmp, arcname=arc_name)
            os.remove(dst_tmp)
            backed_up += 1
finally:
    shutil.rmtree(tmp_dir, ignore_errors=True)

cutoff = datetime.now() - timedelta(days=retention_days)
pruned = 0
for fname in os.listdir(daily_dir):
    if fname.startswith("boncore_daily_") and fname.endswith(".zip"):
        fpath = os.path.join(daily_dir, fname)
        if datetime.fromtimestamp(os.path.getmtime(fpath)) < cutoff:
            try:
                os.remove(fpath)
                pruned += 1
            except OSError:
                pass

size_kb = os.path.getsize(zip_path) / 1024.0
print(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] OK: {backed_up} DB backed up -> {os.path.basename(zip_path)} ({size_kb:.1f} KB), pruned={pruned}")
'@

$out = $pyScript | & $PythonExe - $DataDir $DailyDir $RetentionDays
if ($LASTEXITCODE -ne 0) {
    throw "SQLite backup script failed with exit code $LASTEXITCODE"
}

$out | Tee-Object -FilePath $LogFile -Append
