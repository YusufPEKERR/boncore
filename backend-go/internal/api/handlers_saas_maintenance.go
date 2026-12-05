package api

import (
	"archive/zip"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/boncore/pos-backend/internal/models"
	"github.com/boncore/pos-backend/internal/service"
	"github.com/gofiber/fiber/v2"
)

var (
	maintenanceStartTime = time.Now()
	maintenanceMu        sync.Mutex
)

type maintenanceFileRef struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	SizeMB  float64 `json:"size_mb"`
	SizeB   int64  `json:"size_bytes"`
	ModTime string `json:"modified_at"`
}

func bytesToMB(b int64) float64 {
	return round2(float64(b) / (1024.0 * 1024.0))
}

func bytesToGB(b uint64) float64 {
	return round2(float64(b) / (1024.0 * 1024.0 * 1024.0))
}

// collectServerLogFiles locates active and rotated server/backup log files under backend/data.
func collectServerLogFiles(dataDir string) []maintenanceFileRef {
	candidates := []string{
		filepath.Join(dataDir, "boncore-server.log"),
		filepath.Join(dataDir, "boncore-server.log.old"),
		filepath.Join(dataDir, "boncore-server.err.log"),
		filepath.Join(dataDir, "boncore-server.err.log.old"),
		filepath.Join(dataDir, "backups", "daily_backup.log"),
	}
	// Also pick up any extra *.log or *.log.old directly in dataDir
	if entries, err := os.ReadDir(dataDir); err == nil {
		seen := make(map[string]struct{}, len(candidates))
		for _, c := range candidates {
			seen[strings.ToLower(c)] = struct{}{}
		}
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			low := strings.ToLower(e.Name())
			if strings.HasSuffix(low, ".log") || strings.HasSuffix(low, ".log.old") {
				full := filepath.Join(dataDir, e.Name())
				if _, ok := seen[strings.ToLower(full)]; !ok {
					candidates = append(candidates, full)
				}
			}
		}
	}

	out := make([]maintenanceFileRef, 0, len(candidates))
	for _, p := range candidates {
		fi, err := os.Stat(p)
		if err != nil || fi.IsDir() {
			continue
		}
		out = append(out, maintenanceFileRef{
			Name:    filepath.Base(p),
			Path:    p,
			SizeB:   fi.Size(),
			SizeMB:  bytesToMB(fi.Size()),
			ModTime: fi.ModTime().Format("2006-01-02 15:04"),
		})
	}
	return out
}

// collectPrunableBackups returns manual .bak and daily .zip backups older than `days` while always preserving the newest `keepLatest` files in each folder.
func collectPrunableBackups(dataDir string, days int, keepLatest int) (prunable []maintenanceFileRef, allBackupsCount int, allBackupsBytes int64, latestDaily *maintenanceFileRef) {
	if days < 1 {
		days = 14
	}
	if keepLatest < 1 {
		keepLatest = 3
	}
	cutoff := time.Now().AddDate(0, 0, -days)

	scanDir := func(dir string, ext string, trackLatest bool) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			return
		}
		type fItem struct {
			path string
			info os.FileInfo
		}
		files := make([]fItem, 0, len(entries))
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			if !strings.HasSuffix(strings.ToLower(e.Name()), ext) {
				continue
			}
			fi, err := e.Info()
			if err != nil {
				continue
			}
			files = append(files, fItem{path: filepath.Join(dir, e.Name()), info: fi})
			allBackupsCount++
			allBackupsBytes += fi.Size()
		}
		// Sort newest first so we always keep the latest N backups untouched
		sort.Slice(files, func(i, j int) bool {
			return files[i].info.ModTime().After(files[j].info.ModTime())
		})
		if trackLatest && len(files) > 0 {
			f := files[0]
			latestDaily = &maintenanceFileRef{
				Name:    f.info.Name(),
				Path:    f.path,
				SizeB:   f.info.Size(),
				SizeMB:  bytesToMB(f.info.Size()),
				ModTime: f.info.ModTime().Format("2006-01-02 15:04"),
			}
		}
		for idx, f := range files {
			if idx < keepLatest {
				continue
			}
			if f.info.ModTime().Before(cutoff) {
				prunable = append(prunable, maintenanceFileRef{
					Name:    f.info.Name(),
					Path:    f.path,
					SizeB:   f.info.Size(),
					SizeMB:  bytesToMB(f.info.Size()),
					ModTime: f.info.ModTime().Format("2006-01-02 15:04"),
				})
			}
		}
	}

	scanDir(filepath.Join(dataDir, "backups"), ".bak", false)
	scanDir(filepath.Join(dataDir, "backups", "daily"), ".zip", true)
	return prunable, allBackupsCount, allBackupsBytes, latestDaily
}

// collectOrphanFiles detects 0-byte DB files, stray root tenant_*.db files, and tenants/*.db or *_terminals.json files with no tenant in master DB.
func collectOrphanFiles(dataDir string, activeCodes map[string]struct{}) []maintenanceFileRef {
	out := make([]maintenanceFileRef, 0)

	// 1. Stray root tenant_*.db or 0-byte *.db in backend/data/
	if entries, err := os.ReadDir(dataDir); err == nil {
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			name := e.Name()
			low := strings.ToLower(name)
			if low == "master.db" || low == "master.db-wal" || low == "master.db-shm" {
				continue
			}
			if strings.HasPrefix(low, "tenant_") && strings.HasSuffix(low, ".db") {
				if fi, err := e.Info(); err == nil {
					out = append(out, maintenanceFileRef{
						Name:    name,
						Path:    filepath.Join(dataDir, name),
						SizeB:   fi.Size(),
						SizeMB:  bytesToMB(fi.Size()),
						ModTime: fi.ModTime().Format("2006-01-02 15:04"),
					})
				}
			}
		}
	}

	// 2. Unregistered DB or *_terminals.json files inside backend/data/tenants/
	tenantsDir := filepath.Join(dataDir, "tenants")
	if entries, err := os.ReadDir(tenantsDir); err == nil {
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			name := e.Name()
			low := strings.ToLower(name)
			var code string
			switch {
			case strings.HasSuffix(low, ".db"):
				code = strings.TrimSuffix(low, ".db")
			case strings.HasSuffix(low, ".db-wal"):
				code = strings.TrimSuffix(low, ".db-wal")
			case strings.HasSuffix(low, ".db-shm"):
				code = strings.TrimSuffix(low, ".db-shm")
			case strings.HasSuffix(low, "_terminals.json"):
				code = strings.TrimSuffix(low, "_terminals.json")
			default:
				continue
			}
			fi, err := e.Info()
			if err != nil {
				continue
			}
			_, exists := activeCodes[code]
			if !exists || (strings.HasSuffix(low, ".db") && fi.Size() == 0) {
				out = append(out, maintenanceFileRef{
					Name:    filepath.Join("tenants", name),
					Path:    filepath.Join(tenantsDir, name),
					SizeB:   fi.Size(),
					SizeMB:  bytesToMB(fi.Size()),
					ModTime: fi.ModTime().Format("2006-01-02 15:04"),
				})
			}
		}
	}
	return out
}

// collectStaticCacheFiles finds *.fiber.gz compressed cache files under frontend/dist.
func collectStaticCacheFiles(distDir string) []maintenanceFileRef {
	out := make([]maintenanceFileRef, 0)
	if distDir == "" {
		return out
	}
	absDist, err := filepath.Abs(distDir)
	if err != nil {
		return out
	}
	_ = filepath.WalkDir(absDist, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if strings.HasSuffix(strings.ToLower(d.Name()), ".fiber.gz") {
			if fi, statErr := d.Info(); statErr == nil {
				out = append(out, maintenanceFileRef{
					Name:    d.Name(),
					Path:    path,
					SizeB:   fi.Size(),
					SizeMB:  bytesToMB(fi.Size()),
					ModTime: fi.ModTime().Format("2006-01-02 15:04"),
				})
			}
		}
		return nil
	})
	return out
}

// collectUnusedUploads scans backend/data/uploads for files not referenced in any tenant's products.image_url or restaurant_settings.
func collectUnusedUploads(svc *service.Services, dataDir string, tenants []models.RestaurantTenant) []maintenanceFileRef {
	uploadsDir := filepath.Join(dataDir, "uploads")
	if _, err := os.Stat(uploadsDir); err != nil {
		return []maintenanceFileRef{}
	}

	referenced := make(map[string]struct{})
	for _, t := range tenants {
		tdb, err := svc.DBManager.GetTenantDB(t.Code)
		if err != nil || tdb == nil {
			continue
		}
		var imgURLs []string
		_ = tdb.Model(&models.Product{}).Where("image_url IS NOT NULL AND image_url != ''").Pluck("image_url", &imgURLs).Error
		for _, u := range imgURLs {
			referenced[strings.ToLower(filepath.Base(u))] = struct{}{}
		}
		var settings []models.RestaurantSetting
		_ = tdb.Where("value LIKE ?", "%uploads%").Find(&settings).Error
		for _, s := range settings {
			lowVal := strings.ToLower(s.Value)
			referenced["__raw__"+lowVal] = struct{}{}
		}
	}

	out := make([]maintenanceFileRef, 0)
	_ = filepath.WalkDir(uploadsDir, func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		baseLow := strings.ToLower(d.Name())
		if _, ok := referenced[baseLow]; ok {
			return nil
		}
		for k := range referenced {
			if strings.HasPrefix(k, "__raw__") && strings.Contains(k, baseLow) {
				return nil
			}
		}
		if fi, statErr := d.Info(); statErr == nil {
			out = append(out, maintenanceFileRef{
				Name:    d.Name(),
				Path:    path,
				SizeB:   fi.Size(),
				SizeMB:  bytesToMB(fi.Size()),
				ModTime: fi.ModTime().Format("2006-01-02 15:04"),
			})
		}
		return nil
	})
	return out
}

// createAllTenantsDailyBackup creates a single WAL-safe ZIP snapshot of master.db + all tenant DBs in backend/data/backups/daily/.
func createAllTenantsDailyBackup(svc *service.Services, dataDir string) (zipName string, dbCount int, zipSizeBytes int64, err error) {
	dailyDir := filepath.Join(dataDir, "backups", "daily")
	if mkErr := os.MkdirAll(dailyDir, 0755); mkErr != nil {
		return "", 0, 0, mkErr
	}
	stamp := time.Now().Format("20060102_150405")
	zipName = fmt.Sprintf("boncore_daily_%s.zip", stamp)
	zipPath := filepath.Join(dailyDir, zipName)

	tmpDir, tmpErr := os.MkdirTemp("", "boncore_daily_bak_")
	if tmpErr != nil {
		return "", 0, 0, tmpErr
	}
	defer os.RemoveAll(tmpDir)

	zf, zErr := os.Create(zipPath)
	if zErr != nil {
		return "", 0, 0, zErr
	}
	zw := zip.NewWriter(zf)

	writeEntry := func(srcFile, arcName string) error {
		in, oErr := os.Open(srcFile)
		if oErr != nil {
			return oErr
		}
		defer in.Close()
		w, cErr := zw.Create(arcName)
		if cErr != nil {
			return cErr
		}
		_, cpErr := io.Copy(w, in)
		return cpErr
	}

	// 1. Master DB
	if svc.DBManager.MasterGorm != nil && svc.DBManager.MasterGorm.Dialector.Name() != "postgres" {
		_ = svc.DBManager.MasterGorm.Exec("PRAGMA wal_checkpoint(TRUNCATE);").Error
		tmpMaster := filepath.Join(tmpDir, "master.db")
		esc := strings.ReplaceAll(strings.ReplaceAll(tmpMaster, "\\", "/"), "'", "''")
		if vErr := svc.DBManager.MasterGorm.Exec(fmt.Sprintf("VACUUM INTO '%s';", esc)).Error; vErr != nil {
			_ = copyFile(filepath.Join(dataDir, "master.db"), tmpMaster)
		}
		if fi, sErr := os.Stat(tmpMaster); sErr == nil && fi.Size() > 0 {
			if wErr := writeEntry(tmpMaster, "master.db"); wErr == nil {
				dbCount++
			}
		}
	}

	// 2. All tenant DBs
	var tenants []models.RestaurantTenant
	if svc.DBManager.MasterGorm != nil {
		svc.DBManager.MasterGorm.Find(&tenants)
	}
	for _, t := range tenants {
		tdb, tErr := svc.DBManager.GetTenantDB(t.Code)
		if tErr != nil || tdb == nil || tdb.Dialector.Name() == "postgres" {
			continue
		}
		_ = tdb.Exec("PRAGMA wal_checkpoint(TRUNCATE);").Error
		tmpTenant := filepath.Join(tmpDir, t.Code+".db")
		esc := strings.ReplaceAll(strings.ReplaceAll(tmpTenant, "\\", "/"), "'", "''")
		if vErr := tdb.Exec(fmt.Sprintf("VACUUM INTO '%s';", esc)).Error; vErr != nil {
			_ = copyFile(svc.DBManager.GetTenantDBPath(t.Code), tmpTenant)
		}
		if fi, sErr := os.Stat(tmpTenant); sErr == nil && fi.Size() > 0 {
			if wErr := writeEntry(tmpTenant, filepath.ToSlash(filepath.Join("tenants", t.Code+".db"))); wErr == nil {
				dbCount++
			}
		}
	}

	if closeErr := zw.Close(); closeErr != nil {
		_ = zf.Close()
		return "", dbCount, 0, closeErr
	}
	if closeErr := zf.Close(); closeErr != nil {
		return "", dbCount, 0, closeErr
	}
	if fi, sErr := os.Stat(zipPath); sErr == nil {
		zipSizeBytes = fi.Size()
	}
	return zipName, dbCount, zipSizeBytes, nil
}

// RegisterSaaSMaintenanceRoutes mounts System Cleanup & Maintenance endpoints under /api/master/maintenance.
func RegisterSaaSMaintenanceRoutes(group fiber.Router, svc *service.Services) {
	// GET /api/master/maintenance/overview
	group.Get("/maintenance/overview", func(c *fiber.Ctx) error {
		if err := requireMasterAdmin(c, svc); err != nil {
			return err
		}

		backupDays := c.QueryInt("backup_days", 14)
		keepLatest := c.QueryInt("keep_latest", 5)
		auditDays := c.QueryInt("audit_days", 90)
		ticketDays := c.QueryInt("ticket_days", 90)
		fleetDays := c.QueryInt("fleet_days", 30)
		if backupDays < 1 {
			backupDays = 14
		}
		if keepLatest < 1 {
			keepLatest = 3
		}
		if auditDays < 7 {
			auditDays = 90
		}
		if ticketDays < 7 {
			ticketDays = 90
		}
		if fleetDays < 1 {
			fleetDays = 30
		}

		dataDir := filepath.Join(svc.DBManager.GetSqliteBaseDir(), "data")
		mdb := svc.DBManager.MasterGorm

		var tenants []models.RestaurantTenant
		mdb.Find(&tenants)
		activeCodes := make(map[string]struct{}, len(tenants))
		for _, t := range tenants {
			activeCodes[strings.ToLower(strings.TrimSpace(t.Code))] = struct{}{}
		}

		// Disk & Runtime Health
		diskTotal, diskFree, diskUsed := getDiskUsage(dataDir)
		diskUsedPct := 0.0
		if diskTotal > 0 {
			diskUsedPct = round2((float64(diskUsed) / float64(diskTotal)) * 100.0)
		}
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)

		// 1. Server Logs
		logFiles := collectServerLogFiles(dataDir)
		var logBytes int64
		logDetails := make([]string, 0, len(logFiles))
		for _, f := range logFiles {
			logBytes += f.SizeB
			logDetails = append(logDetails, fmt.Sprintf("%s (%.2f MB)", f.Name, f.SizeMB))
		}

		// 2. Old Backups
		prunableBackups, totalBackupsCount, totalBackupsBytes, latestDaily := collectPrunableBackups(dataDir, backupDays, keepLatest)
		var prunableBackupBytes int64
		backupDetails := make([]string, 0, len(prunableBackups))
		for _, f := range prunableBackups {
			prunableBackupBytes += f.SizeB
			if len(backupDetails) < 8 {
				backupDetails = append(backupDetails, fmt.Sprintf("%s (%.2f MB, %s)", f.Name, f.SizeMB, f.ModTime))
			}
		}

		// 3. SQLite DB & WAL size
		var sqliteTotalBytes, walTotalBytes int64
		dbFileCount := 0
		dbPaths := []string{filepath.Join(dataDir, "master.db")}
		for _, t := range tenants {
			dbPaths = append(dbPaths, svc.DBManager.GetTenantDBPath(t.Code))
		}
		for _, p := range dbPaths {
			if fi, err := os.Stat(p); err == nil {
				sqliteTotalBytes += fi.Size()
				dbFileCount++
			}
			if fi, err := os.Stat(p + "-wal"); err == nil {
				walTotalBytes += fi.Size()
				sqliteTotalBytes += fi.Size()
			}
			if fi, err := os.Stat(p + "-shm"); err == nil {
				walTotalBytes += fi.Size()
				sqliteTotalBytes += fi.Size()
			}
		}

		// 4. Orphan / 0-byte files
		orphanFiles := collectOrphanFiles(dataDir, activeCodes)
		var orphanBytes int64
		orphanDetails := make([]string, 0, len(orphanFiles))
		for _, f := range orphanFiles {
			orphanBytes += f.SizeB
			orphanDetails = append(orphanDetails, fmt.Sprintf("%s (%.2f MB)", f.Name, f.SizeMB))
		}

		// 5. Old Audit Logs across all tenants
		auditCutoff := time.Now().UTC().AddDate(0, 0, -auditDays)
		var oldAuditCount int64
		auditDetails := make([]string, 0)
		for _, t := range tenants {
			tdb, err := svc.DBManager.GetTenantDB(t.Code)
			if err != nil || tdb == nil {
				continue
			}
			var cnt int64
			if err := tdb.Model(&models.AuditLog{}).Where("timestamp < ?", auditCutoff).Count(&cnt).Error; err == nil && cnt > 0 {
				oldAuditCount += cnt
				if len(auditDetails) < 8 {
					auditDetails = append(auditDetails, fmt.Sprintf("%s: %d kayıt", t.Name, cnt))
				}
			}
		}

		// 6. Expired / Inactive SaaS Announcements
		nowUTC := time.Now().UTC()
		var expiredAnnCount int64
		mdb.Model(&models.BroadcastAnnouncement{}).
			Where("is_active = ? OR (expires_at IS NOT NULL AND expires_at < ?)", false, nowUTC).
			Count(&expiredAnnCount)

		// 7. Old Closed/Resolved Support Tickets
		ticketCutoff := nowUTC.AddDate(0, 0, -ticketDays)
		var oldTicketCount int64
		mdb.Model(&models.SupportTicket{}).
			Where("status IN ? AND updated_at < ?", []string{"resolved", "closed"}, ticketCutoff).
			Count(&oldTicketCount)

		// 8. Stale Offline Fleet Devices
		fleetCutoff := nowUTC.AddDate(0, 0, -fleetDays)
		var staleFleetCount int64
		mdb.Model(&models.FleetHeartbeat{}).
			Where("last_heartbeat_at < ?", fleetCutoff).
			Count(&staleFleetCount)

		// 9. Static Compressed Cache (.fiber.gz)
		staticCacheFiles := collectStaticCacheFiles(svc.Config.FrontendDistDir)
		var staticCacheBytes int64
		for _, f := range staticCacheFiles {
			staticCacheBytes += f.SizeB
		}

		// 10. Unused Upload Images
		unusedUploads := collectUnusedUploads(svc, dataDir, tenants)
		var unusedUploadBytes int64
		uploadDetails := make([]string, 0, len(unusedUploads))
		for _, f := range unusedUploads {
			unusedUploadBytes += f.SizeB
			if len(uploadDetails) < 8 {
				uploadDetails = append(uploadDetails, fmt.Sprintf("%s (%.2f MB)", f.Name, f.SizeMB))
			}
		}

		items := []fiber.Map{
			{
				"id":          "server_logs",
				"title":       "Sunucu Erişim & Hata Logları",
				"description": "boncore-server.log, .err.log, .old arşivleri ve günlük yedekleme logları. Aktif loglar sıfırlanır, .old dosyaları silinir.",
				"count":       len(logFiles),
				"unit":        "dosya",
				"size_bytes":  logBytes,
				"size_mb":     bytesToMB(logBytes),
				"safe_auto":   true,
				"severity":    severityForBytes(logBytes, 10*1024*1024, 50*1024*1024),
				"details":     logDetails,
			},
			{
				"id":          "old_backups",
				"title":       fmt.Sprintf("Eski Yedek Dosyaları (%d+ gün)", backupDays),
				"description": fmt.Sprintf("İşlem öncesi .bak ve günlük .zip yedeklerinden %d günden eski olanları temizler (her klasörde en yeni %d yedek daima korunur).", backupDays, keepLatest),
				"count":       len(prunableBackups),
				"unit":        "yedek",
				"size_bytes":  prunableBackupBytes,
				"size_mb":     bytesToMB(prunableBackupBytes),
				"safe_auto":   true,
				"configurable_days": true,
				"days":        backupDays,
				"keep_latest": keepLatest,
				"severity":    severityForCount(len(prunableBackups), 5, 20),
				"details":     backupDetails,
				"extra":       fmt.Sprintf("Toplam %d yedek (%.2f MB)", totalBackupsCount, bytesToMB(totalBackupsBytes)),
			},
			{
				"id":          "sqlite_optimize",
				"title":       "SQLite Veritabanı Optimizasyonu (WAL & VACUUM)",
				"description": "master.db ve tüm restoran veritabanlarında WAL checkpoint (TRUNCATE) ve VACUUM çalıştırarak silinmiş kayıtlardan kalan boş alanı geri kazanır.",
				"count":       dbFileCount,
				"unit":        "veritabanı",
				"size_bytes":  walTotalBytes,
				"size_mb":     bytesToMB(walTotalBytes),
				"safe_auto":   true,
				"severity":    severityForBytes(walTotalBytes, 5*1024*1024, 25*1024*1024),
				"details":     []string{fmt.Sprintf("Toplam DB+WAL: %.2f MB (WAL/SHM: %.2f MB)", bytesToMB(sqliteTotalBytes), bytesToMB(walTotalBytes))},
			},
			{
				"id":          "orphan_files",
				"title":       "Sahipsiz / 0-Byte Veritabanı & Terminal Artıkları",
				"description": "Master DB'de kaydı bulunmayan sahipsiz tenant_*.db, tenants/*.db, *_terminals.json ve 0 baytlık bozuk dosyaları tespit eder.",
				"count":       len(orphanFiles),
				"unit":        "dosya",
				"size_bytes":  orphanBytes,
				"size_mb":     bytesToMB(orphanBytes),
				"safe_auto":   false,
				"severity":    severityForCount(len(orphanFiles), 1, 5),
				"details":     orphanDetails,
			},
			{
				"id":          "old_audit_logs",
				"title":       fmt.Sprintf("Eski Denetim İzleri / Audit Loglar (%d+ gün)", auditDays),
				"description": fmt.Sprintf("Tüm restoran veritabanlarındaki %d günden eski masa/iptal/ödeme denetim kayıtlarını temizler.", auditDays),
				"count":       oldAuditCount,
				"unit":        "kayıt",
				"size_bytes":  0,
				"size_mb":     0,
				"safe_auto":   false,
				"configurable_days": true,
				"days":        auditDays,
				"severity":    severityForCount(int(oldAuditCount), 500, 5000),
				"details":     auditDetails,
			},
			{
				"id":          "expired_announcements",
				"title":       "Süresi Dolmuş / Pasif SaaS Duyuruları",
				"description": "Yayından kaldırılmış veya bitiş tarihi geçmiş duyuruları ve ilgili okundu kayıtlarını temizler.",
				"count":       expiredAnnCount,
				"unit":        "duyuru",
				"size_bytes":  0,
				"size_mb":     0,
				"safe_auto":   true,
				"severity":    severityForCount(int(expiredAnnCount), 5, 25),
				"details":     []string{},
			},
			{
				"id":          "closed_tickets",
				"title":       fmt.Sprintf("Kapatılmış Eski Destek Talepleri (%d+ gün)", ticketDays),
				"description": fmt.Sprintf("%d günden önce çözülmüş/kapatılmış destek taleplerini ve mesaj geçmişini arşivden temizler.", ticketDays),
				"count":       oldTicketCount,
				"unit":        "talep",
				"size_bytes":  0,
				"size_mb":     0,
				"safe_auto":   false,
				"configurable_days": true,
				"days":        ticketDays,
				"severity":    severityForCount(int(oldTicketCount), 10, 50),
				"details":     []string{},
			},
			{
				"id":          "stale_fleet_devices",
				"title":       fmt.Sprintf("Pasif / Hayalet Filo Cihazları (%d+ gün çevrimdışı)", fleetDays),
				"description": fmt.Sprintf("%d günden uzun süredir sinyal göndermeyen eski kasa/tablet/KDS kayıtlarını canlı filo radarından temizler.", fleetDays),
				"count":       staleFleetCount,
				"unit":        "cihaz",
				"size_bytes":  0,
				"size_mb":     0,
				"safe_auto":   true,
				"configurable_days": true,
				"days":        fleetDays,
				"severity":    severityForCount(int(staleFleetCount), 3, 15),
				"details":     []string{},
			},
			{
				"id":          "static_cache",
				"title":       "Statik Sıkıştırma Önbelleği (.fiber.gz)",
				"description": "Frontend dağıtım klasöründe biriken eski .fiber.gz yan dosyalarını temizler (gerekli olanlar istekte yeniden üretilir).",
				"count":       len(staticCacheFiles),
				"unit":        "dosya",
				"size_bytes":  staticCacheBytes,
				"size_mb":     bytesToMB(staticCacheBytes),
				"safe_auto":   true,
				"severity":    severityForBytes(staticCacheBytes, 5*1024*1024, 20*1024*1024),
				"details":     []string{},
			},
			{
				"id":          "unused_uploads",
				"title":       "Kullanılmayan Yüklenmiş Görseller (Uploads)",
				"description": "Hiçbir ürün veya restoran ayarında referansı kalmamış sahipsiz görsel dosyalarını tespit eder.",
				"count":       len(unusedUploads),
				"unit":        "görsel",
				"size_bytes":  unusedUploadBytes,
				"size_mb":     bytesToMB(unusedUploadBytes),
				"safe_auto":   false,
				"severity":    severityForCount(len(unusedUploads), 5, 30),
				"details":     uploadDetails,
			},
		}

		reclaimableBytes := logBytes + prunableBackupBytes + walTotalBytes + orphanBytes + staticCacheBytes + unusedUploadBytes

		return c.JSON(fiber.Map{
			"scanned_at": time.Now().Format("2006-01-02 15:04:05"),
			"health": fiber.Map{
				"disk_total_gb":        bytesToGB(diskTotal),
				"disk_used_gb":         bytesToGB(diskUsed),
				"disk_free_gb":         bytesToGB(diskFree),
				"disk_used_percent":    diskUsedPct,
				"disk_warning":         diskUsedPct >= 85.0,
				"process_ram_mb":       round2(float64(mem.Alloc) / (1024.0 * 1024.0)),
				"process_sys_mb":       round2(float64(mem.Sys) / (1024.0 * 1024.0)),
				"goroutines":           runtime.NumGoroutine(),
				"uptime_seconds":       int64(time.Since(maintenanceStartTime).Seconds()),
				"tenants_count":        len(tenants),
				"total_backups_count":  totalBackupsCount,
				"total_backups_mb":     bytesToMB(totalBackupsBytes),
				"latest_daily_backup":  latestDaily,
				"reclaimable_mb":       bytesToMB(reclaimableBytes),
			},
			"items": items,
		})
	})

	// POST /api/master/maintenance/cleanup
	group.Post("/maintenance/cleanup", func(c *fiber.Ctx) error {
		if err := requireMasterAdmin(c, svc); err != nil {
			return err
		}

		var payload struct {
			Action     string `json:"action"`
			Days       int    `json:"days"`
			KeepLatest int    `json:"keep_latest"`
		}
		if err := c.BodyParser(&payload); err != nil || strings.TrimSpace(payload.Action) == "" {
			return fiber.NewError(fiber.StatusBadRequest, "Geçerli bir bakım aksiyonu (action) belirtilmelidir.")
		}

		maintenanceMu.Lock()
		defer maintenanceMu.Unlock()

		dataDir := filepath.Join(svc.DBManager.GetSqliteBaseDir(), "data")
		mdb := svc.DBManager.MasterGorm

		var tenants []models.RestaurantTenant
		mdb.Find(&tenants)
		activeCodes := make(map[string]struct{}, len(tenants))
		for _, t := range tenants {
			activeCodes[strings.ToLower(strings.TrimSpace(t.Code))] = struct{}{}
		}

		var totalFreed int64
		var totalAffected int64
		notes := make([]string, 0)

		runAction := func(act string, days int, keepLatest int) error {
			switch act {
			case "server_logs":
				files := collectServerLogFiles(dataDir)
				for _, f := range files {
					if strings.HasSuffix(strings.ToLower(f.Name), ".old") {
						if err := os.Remove(f.Path); err == nil {
							totalFreed += f.SizeB
							totalAffected++
						}
					} else {
						if err := os.Truncate(f.Path, 0); err == nil {
							totalFreed += f.SizeB
							totalAffected++
						}
					}
				}
				notes = append(notes, "Sunucu erişim ve hata logları temizlendi.")

			case "old_backups":
				if days < 1 {
					days = 14
				}
				if keepLatest < 1 {
					keepLatest = 5
				}
				prunable, _, _, _ := collectPrunableBackups(dataDir, days, keepLatest)
				for _, f := range prunable {
					if err := os.Remove(f.Path); err == nil {
						totalFreed += f.SizeB
						totalAffected++
						_ = mdb.Where("file_path = ? OR backup_name = ?", f.Path, f.Name).Delete(&models.TenantBackup{}).Error
					}
				}
				notes = append(notes, fmt.Sprintf("%d günden eski %d yedek dosyası silindi (en yeni %d yedek korundu).", days, len(prunable), keepLatest))

			case "sqlite_optimize":
				optimized := 0
				if mdb != nil && mdb.Dialector.Name() != "postgres" {
					p := filepath.Join(dataDir, "master.db")
					before := fileAndWalSize(p)
					_ = mdb.Exec("PRAGMA wal_checkpoint(TRUNCATE);").Error
					_ = mdb.Exec("VACUUM;").Error
					after := fileAndWalSize(p)
					if before > after {
						totalFreed += (before - after)
					}
					optimized++
				}
				for _, t := range tenants {
					tdb, err := svc.DBManager.GetTenantDB(t.Code)
					if err != nil || tdb == nil || tdb.Dialector.Name() == "postgres" {
						continue
					}
					p := svc.DBManager.GetTenantDBPath(t.Code)
					before := fileAndWalSize(p)
					_ = tdb.Exec("PRAGMA wal_checkpoint(TRUNCATE);").Error
					_ = tdb.Exec("VACUUM;").Error
					after := fileAndWalSize(p)
					if before > after {
						totalFreed += (before - after)
					}
					optimized++
				}
				totalAffected += int64(optimized)
				notes = append(notes, fmt.Sprintf("%d SQLite veritabanı optimize edildi (WAL Checkpoint + VACUUM).", optimized))

			case "orphan_files":
				orphans := collectOrphanFiles(dataDir, activeCodes)
				removed := 0
				for _, f := range orphans {
					if err := os.Remove(f.Path); err == nil {
						totalFreed += f.SizeB
						removed++
					}
				}
				totalAffected += int64(removed)
				notes = append(notes, fmt.Sprintf("%d adet sahipsiz / 0-byte dosya temizlendi.", removed))

			case "old_audit_logs":
				if days < 7 {
					days = 90
				}
				cutoff := time.Now().UTC().AddDate(0, 0, -days)
				var deletedRows int64
				for _, t := range tenants {
					tdb, err := svc.DBManager.GetTenantDB(t.Code)
					if err != nil || tdb == nil {
						continue
					}
					res := tdb.Where("timestamp < ?", cutoff).Delete(&models.AuditLog{})
					if res.Error == nil {
						deletedRows += res.RowsAffected
					}
				}
				totalAffected += deletedRows
				notes = append(notes, fmt.Sprintf("%d günden eski %d denetim izi (audit log) silindi.", days, deletedRows))

			case "expired_announcements":
				nowUTC := time.Now().UTC()
				var expiredIDs []int
				mdb.Model(&models.BroadcastAnnouncement{}).
					Where("is_active = ? OR (expires_at IS NOT NULL AND expires_at < ?)", false, nowUTC).
					Pluck("id", &expiredIDs)
				if len(expiredIDs) > 0 {
					mdb.Where("announcement_id IN ?", expiredIDs).Delete(&models.AnnouncementReceipt{})
					res := mdb.Where("id IN ?", expiredIDs).Delete(&models.BroadcastAnnouncement{})
					totalAffected += res.RowsAffected
				}
				notes = append(notes, fmt.Sprintf("%d adet süresi dolmuş/pasif duyuru temizlendi.", len(expiredIDs)))

			case "closed_tickets":
				if days < 7 {
					days = 90
				}
				cutoff := time.Now().UTC().AddDate(0, 0, -days)
				var ticketIDs []int
				mdb.Model(&models.SupportTicket{}).
					Where("status IN ? AND updated_at < ?", []string{"resolved", "closed"}, cutoff).
					Pluck("id", &ticketIDs)
				if len(ticketIDs) > 0 {
					mdb.Where("ticket_id IN ?", ticketIDs).Delete(&models.SupportTicketMessage{})
					mdb.Where("ticket_id IN ?", ticketIDs).Delete(&models.SupportTicketAuditLog{})
					res := mdb.Where("id IN ?", ticketIDs).Delete(&models.SupportTicket{})
					totalAffected += res.RowsAffected
				}
				notes = append(notes, fmt.Sprintf("%d günden eski %d kapatılmış destek talebi temizlendi.", days, len(ticketIDs)))

			case "stale_fleet_devices":
				if days < 1 {
					days = 30
				}
				cutoff := time.Now().UTC().AddDate(0, 0, -days)
				res := mdb.Where("last_heartbeat_at < ?", cutoff).Delete(&models.FleetHeartbeat{})
				totalAffected += res.RowsAffected
				notes = append(notes, fmt.Sprintf("%d+ gündür çevrimdışı %d pasif filo cihaz kaydı silindi.", days, res.RowsAffected))

			case "static_cache":
				cacheFiles := collectStaticCacheFiles(svc.Config.FrontendDistDir)
				removed := 0
				for _, f := range cacheFiles {
					if err := os.Remove(f.Path); err == nil {
						totalFreed += f.SizeB
						removed++
					}
				}
				totalAffected += int64(removed)
				notes = append(notes, fmt.Sprintf("%d adet .fiber.gz önbellek dosyası temizlendi.", removed))

			case "unused_uploads":
				unused := collectUnusedUploads(svc, dataDir, tenants)
				removed := 0
				for _, f := range unused {
					if err := os.Remove(f.Path); err == nil {
						totalFreed += f.SizeB
						removed++
					}
				}
				totalAffected += int64(removed)
				notes = append(notes, fmt.Sprintf("%d adet kullanılmayan görsel dosyası silindi.", removed))

			case "run_daily_backup":
				zName, dbCnt, zSize, bErr := createAllTenantsDailyBackup(svc, dataDir)
				if bErr != nil {
					return fiber.NewError(fiber.StatusInternalServerError, "Günlük yedek oluşturulamadı: "+bErr.Error())
				}
				totalAffected += int64(dbCnt)
				notes = append(notes, fmt.Sprintf("Tam sistem yedeği alındı: %s (%d veritabanı, %.2f MB).", zName, dbCnt, bytesToMB(zSize)))

			default:
				return fiber.NewError(fiber.StatusBadRequest, "Bilinmeyen bakım aksiyonu: "+act)
			}
			return nil
		}

		if payload.Action == "run_all_safe" {
			safeActions := []struct {
				act  string
				days int
			}{
				{"server_logs", 0},
				{"old_backups", maxInt(payload.Days, 14)},
				{"sqlite_optimize", 0},
				{"expired_announcements", 0},
				{"stale_fleet_devices", 30},
				{"static_cache", 0},
			}
			for _, sa := range safeActions {
				if err := runAction(sa.act, sa.days, maxInt(payload.KeepLatest, 5)); err != nil {
					return err
				}
			}
		} else {
			if err := runAction(payload.Action, payload.Days, payload.KeepLatest); err != nil {
				return err
			}
		}

		return c.JSON(fiber.Map{
			"status":         "ok",
			"action":         payload.Action,
			"affected_count": totalAffected,
			"freed_bytes":    totalFreed,
			"freed_mb":       bytesToMB(totalFreed),
			"message":        strings.Join(notes, " "),
			"completed_at":   time.Now().Format("2006-01-02 15:04:05"),
		})
	})
}

func fileAndWalSize(dbPath string) int64 {
	var total int64
	for _, p := range []string{dbPath, dbPath + "-wal", dbPath + "-shm"} {
		if fi, err := os.Stat(p); err == nil {
			total += fi.Size()
		}
	}
	return total
}

func severityForBytes(b, warnThreshold, critThreshold int64) string {
	if b >= critThreshold {
		return "high"
	}
	if b >= warnThreshold {
		return "medium"
	}
	if b > 0 {
		return "low"
	}
	return "clean"
}

func severityForCount(n, warnThreshold, critThreshold int) string {
	if n >= critThreshold {
		return "high"
	}
	if n >= warnThreshold {
		return "medium"
	}
	if n > 0 {
		return "low"
	}
	return "clean"
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
