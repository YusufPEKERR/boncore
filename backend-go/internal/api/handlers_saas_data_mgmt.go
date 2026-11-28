package api

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/boncore/pos-backend/internal/models"
	"github.com/boncore/pos-backend/internal/service"
	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

// TenantDataResetOptions describes modular cleanup/reset flags for a tenant database.
type TenantDataResetOptions struct {
	Preset                      string `json:"preset"`
	ResetReportsAndOrders       bool   `json:"reset_reports_and_orders"`
	ResetProductsOnly           bool   `json:"reset_products_only"`
	ResetCategoriesAndMenu      bool   `json:"reset_categories_and_menu"`
	CategoryIDs                 []int  `json:"category_ids"`
	ResetStockMovements         bool   `json:"reset_stock_movements"`
	ResetIngredientsFull        bool   `json:"reset_ingredients_full"`
	ClearOpenTablesState        bool   `json:"clear_open_tables_state"`
	ResetTablesAndAreas         bool   `json:"reset_tables_and_areas"`
	ResetCustomersAndRes        bool   `json:"reset_customers_and_reservations"`
	ResetAuditLogs              bool   `json:"reset_audit_logs"`
	ResetStaffNonAdmin          bool   `json:"reset_staff_non_admin"`
	StartDate                   string `json:"start_date"`
	EndDate                     string `json:"end_date"`
	ConfirmCode                 string `json:"confirm_code"`
	AutoBackup                  *bool  `json:"auto_backup"`
}

func resolveTenantContextForMaster(c *fiber.Ctx, svc *service.Services) (*models.RestaurantTenant, *gorm.DB, error) {
	if err := requireMasterAdmin(c, svc); err != nil {
		return nil, nil, err
	}
	mdb := svc.DBManager.MasterGorm
	tenant, err := findTenantByIDOrCode(mdb, c.Params("id"))
	if err != nil {
		return nil, nil, err
	}
	tdb, err := svc.DBManager.GetTenantDB(tenant.Code)
	if err != nil || tdb == nil {
		return nil, nil, fiber.NewError(fiber.StatusServiceUnavailable, "İşletme veritabanına bağlanılamadı.")
	}
	return tenant, tdb, nil
}

func applyResetPreset(opts *TenantDataResetOptions) {
	switch strings.ToLower(strings.TrimSpace(opts.Preset)) {
	case "live_readiness":
		// Canlıya Hazırlık Paketi: Menü, masalar, ayarlar ve personel korunur;
		// test satışları, Z-raporları, kasa hareketleri, stok hareketleri, cari/rezervasyon ve audit log temizlenir.
		opts.ResetReportsAndOrders = true
		opts.ClearOpenTablesState = true
		opts.ResetStockMovements = true
		opts.ResetCustomersAndRes = true
		opts.ResetAuditLogs = true
	case "reports_only":
		opts.ResetReportsAndOrders = true
		opts.ClearOpenTablesState = true
	case "products_only":
		opts.ResetProductsOnly = true
	case "menu_full":
		opts.ResetCategoriesAndMenu = true
	}
	if opts.ResetCategoriesAndMenu {
		opts.ResetProductsOnly = false
	}
	if opts.ResetIngredientsFull {
		opts.ResetStockMovements = false
	}
	if opts.ResetTablesAndAreas {
		opts.ClearOpenTablesState = false
	}
}

func parseDateRangeBounds(startStr, endStr string) (*time.Time, *time.Time, error) {
	loc := service.TurkeyLoc()
	var startPtr, endPtr *time.Time
	if s := strings.TrimSpace(startStr); s != "" {
		parsed, err := time.ParseInLocation("2006-01-02", s, loc)
		if err != nil {
			return nil, nil, fiber.NewError(fiber.StatusBadRequest, "Geçersiz başlangıç tarihi (YYYY-AA-GG).")
		}
		startPtr = &parsed
	}
	if e := strings.TrimSpace(endStr); e != "" {
		parsed, err := time.ParseInLocation("2006-01-02", e, loc)
		if err != nil {
			return nil, nil, fiber.NewError(fiber.StatusBadRequest, "Geçersiz bitiş tarihi (YYYY-AA-GG).")
		}
		endInclusive := parsed.Add(24*time.Hour - time.Nanosecond)
		endPtr = &endInclusive
	}
	if startPtr != nil && endPtr != nil && startPtr.After(*endPtr) {
		return nil, nil, fiber.NewError(fiber.StatusBadRequest, "Başlangıç tarihi bitiş tarihinden büyük olamaz.")
	}
	return startPtr, endPtr, nil
}

func tryAutoPreResetBackup(svc *service.Services, tenant *models.RestaurantTenant, autoBackup *bool, backupTag string) (*models.TenantBackup, string) {
	if autoBackup != nil && !*autoBackup {
		return nil, ""
	}
	rec, err := CreateTenantBackupSnapshot(svc, tenant, backupTag)
	if err != nil {
		return nil, err.Error()
	}
	return rec, ""
}

func broadcastMasterTenantSync(svc *service.Services, tenantCode, reason string) {
	if svc == nil || svc.Broadcaster == nil {
		return
	}
	_ = svc.Broadcaster.BroadcastAll(tenantCode, "DATA_RESET", fiber.Map{"reason": reason})
	_ = svc.Broadcaster.BroadcastAll(tenantCode, "ORDER_UPDATED", fiber.Map{"source": "master_admin", "reason": reason})
	_ = svc.Broadcaster.BroadcastAll(tenantCode, "Z_REPORT_GENERATED", fiber.Map{"source": "master_admin", "reason": reason})
	_ = svc.Broadcaster.BroadcastAll(tenantCode, "MENU_UPDATED", fiber.Map{"source": "master_admin", "reason": reason})
	_ = svc.Broadcaster.BroadcastAll(tenantCode, "TABLES_UPDATED", fiber.Map{"source": "master_admin", "reason": reason})
}

func resetOpenTableStatuses(tx *gorm.DB, orderIDs []int) error {
	q := tx.Model(&models.Table{})
	if len(orderIDs) > 0 {
		q = q.Where("current_order_id IN ?", orderIDs)
	} else {
		q = q.Where("1 = 1")
	}
	return q.Updates(map[string]interface{}{
		"status":             "empty",
		"current_order_id":   nil,
		"opened_at":          nil,
		"kuver_count":        0,
		"waiter_name":        nil,
		"waiter_call_reason": nil,
		"is_merged_to":       nil,
	}).Error
}

func deleteOrdersAndChildren(tx *gorm.DB, orderIDs []int) error {
	if len(orderIDs) == 0 {
		return nil
	}
	if err := resetOpenTableStatuses(tx, orderIDs); err != nil {
		return err
	}
	if err := tx.Where("order_id IN ?", orderIDs).Delete(&models.Payment{}).Error; err != nil {
		return err
	}
	if err := tx.Where("order_id IN ?", orderIDs).Delete(&models.OrderItem{}).Error; err != nil {
		return err
	}
	_ = tx.Where("order_id IN ?", orderIDs).Delete(&models.DeliveryOrder{}).Error
	if err := tx.Where("id IN ?", orderIDs).Delete(&models.Order{}).Error; err != nil {
		return err
	}
	return nil
}

func deleteMenuForCategories(tx *gorm.DB, categoryIDs []int, deleteCategories bool) (int64, int64, error) {
	var prodIDs []int
	q := tx.Model(&models.Product{})
	if len(categoryIDs) > 0 {
		q = q.Where("category_id IN ?", categoryIDs)
	}
	_ = q.Pluck("id", &prodIDs).Error

	var deletedProds int64
	if len(prodIDs) > 0 {
		var groupIDs []int
		_ = tx.Model(&models.ModifierGroup{}).Where("product_id IN ?", prodIDs).Pluck("id", &groupIDs).Error
		if len(groupIDs) > 0 {
			_ = tx.Where("group_id IN ?", groupIDs).Delete(&models.ModifierOption{}).Error
		}
		_ = tx.Where("product_id IN ?", prodIDs).Delete(&models.ModifierGroup{}).Error
		_ = tx.Where("product_id IN ?", prodIDs).Delete(&models.ProductVariant{}).Error
		_ = tx.Where("product_id IN ?", prodIDs).Delete(&models.Recipe{}).Error
		res := tx.Where("id IN ?", prodIDs).Delete(&models.Product{})
		if res.Error != nil {
			return 0, 0, res.Error
		}
		deletedProds = res.RowsAffected
	}

	var deletedCats int64
	if deleteCategories {
		catQ := tx.Model(&models.Category{})
		if len(categoryIDs) > 0 {
			res := catQ.Where("id IN ?", categoryIDs).Delete(&models.Category{})
			if res.Error != nil {
				return deletedProds, 0, res.Error
			}
			deletedCats = res.RowsAffected
		} else {
			res := tx.Where("1 = 1").Delete(&models.Category{})
			if res.Error != nil {
				return deletedProds, 0, res.Error
			}
			deletedCats = res.RowsAffected
		}
	}
	return deletedProds, deletedCats, nil
}

func parseOptionalFloat(v interface{}) *float64 {
	if v == nil {
		return nil
	}
	switch val := v.(type) {
	case float64:
		if math.IsNaN(val) || math.IsInf(val, 0) {
			return nil
		}
		return &val
	case int:
		f := float64(val)
		return &f
	case string:
		if s := strings.TrimSpace(val); s != "" {
			if f, err := strconv.ParseFloat(strings.ReplaceAll(s, ",", "."), 64); err == nil {
				return &f
			}
		}
	}
	return nil
}

func parseFlexibleTimestamp(raw string) (*time.Time, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return nil, nil
	}
	loc := service.TurkeyLoc()
	layouts := []string{
		time.RFC3339,
		"2006-01-02T15:04:05",
		"2006-01-02T15:04",
		"2006-01-02 15:04:05",
		"2006-01-02 15:04",
		"2006-01-02",
	}
	for _, layout := range layouts {
		if t, err := time.ParseInLocation(layout, s, loc); err == nil {
			return &t, nil
		}
	}
	return nil, fiber.NewError(fiber.StatusBadRequest, "Geçersiz tarih formatı: "+s)
}

// RegisterSaaSDataMgmtRoutes mounts Master Admin Tenant Data, Reports & Reset Center routes.
func RegisterSaaSDataMgmtRoutes(group fiber.Router, svc *service.Services) {
	// 1. GET /api/master/tenants/:id/data-summary
	group.Get("/tenants/:id/data-summary", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}

		var (
			ordersCount, paidOrdersCount, openOrdersCount, cancelledOrdersCount int64
			orderItemsCount, paymentsCount, cashRegistersCount, closedZCount    int64
			cashExpensesCount, deliveryOrdersCount                                int64
			categoriesCount, productsCount, variantsCount, modifierGroupsCount    int64
			recipesCount, ingredientsCount, stockMovementsCount                   int64
			areasCount, tablesCount, staffCount, nonAdminStaffCount               int64
			auditLogsCount                                                        int64
		)

		tdb.Model(&models.Order{}).Count(&ordersCount)
		tdb.Model(&models.Order{}).Where("status = ?", "paid").Count(&paidOrdersCount)
		tdb.Model(&models.Order{}).Where("status NOT IN ?", []string{"paid", "cancelled"}).Count(&openOrdersCount)
		tdb.Model(&models.Order{}).Where("status = ?", "cancelled").Count(&cancelledOrdersCount)
		tdb.Model(&models.OrderItem{}).Count(&orderItemsCount)
		tdb.Model(&models.Payment{}).Count(&paymentsCount)
		tdb.Model(&models.CashRegister{}).Count(&cashRegistersCount)
		tdb.Model(&models.CashRegister{}).Where("status = ?", "closed").Count(&closedZCount)
		tdb.Model(&models.CashExpense{}).Count(&cashExpensesCount)
		tdb.Model(&models.DeliveryOrder{}).Count(&deliveryOrdersCount)
		tdb.Model(&models.Category{}).Count(&categoriesCount)
		tdb.Model(&models.Product{}).Count(&productsCount)
		tdb.Model(&models.ProductVariant{}).Count(&variantsCount)
		tdb.Model(&models.ModifierGroup{}).Count(&modifierGroupsCount)
		tdb.Model(&models.Recipe{}).Count(&recipesCount)
		tdb.Model(&models.Ingredient{}).Count(&ingredientsCount)
		tdb.Model(&models.StockMovement{}).Count(&stockMovementsCount)
		tdb.Model(&models.Area{}).Count(&areasCount)
		tdb.Model(&models.Table{}).Count(&tablesCount)
		tdb.Model(&models.StaffUser{}).Count(&staffCount)
		tdb.Model(&models.StaffUser{}).Where("LOWER(role) NOT IN ?", []string{"manager", "admin", "master_admin", "superadmin"}).Count(&nonAdminStaffCount)
		tdb.Model(&models.AuditLog{}).Count(&auditLogsCount)

		var totalGrossTurnover, totalZRevenue float64
		_ = tdb.Model(&models.Order{}).Where("status = ?", "paid").Select("COALESCE(SUM(grand_total), 0)").Scan(&totalGrossTurnover).Error
		_ = tdb.Model(&models.CashRegister{}).Where("status = ?", "closed").Select("COALESCE(SUM(total_revenue), 0)").Scan(&totalZRevenue).Error

		var custCount, resCount, campCount int
		_ = withTenantModulesStore(tdb, tenant.Code, false, func(store map[string]interface{}) error {
			custCount = len(toMapSlice(store["customers"]))
			resCount = len(toMapSlice(store["reservations"]))
			campCount = len(toMapSlice(store["campaigns"]))
			return nil
		})

		// Category breakdown for selective menu deletion
		var cats []models.Category
		tdb.Order("order_index asc, id asc").Find(&cats)
		type catCountRow struct {
			CategoryID int
			Cnt        int64
		}
		var ccRows []catCountRow
		_ = tdb.Model(&models.Product{}).Select("category_id, COUNT(*) as cnt").Group("category_id").Scan(&ccRows).Error
		prodByCat := make(map[int]int64, len(ccRows))
		for _, r := range ccRows {
			prodByCat[r.CategoryID] = r.Cnt
		}
		catSummaries := make([]fiber.Map, 0, len(cats))
		for _, cat := range cats {
			catSummaries = append(catSummaries, fiber.Map{
				"id":             cat.ID,
				"name":           cat.Name,
				"target_station": cat.TargetStation,
				"product_count":  prodByCat[cat.ID],
			})
		}

		return c.JSON(fiber.Map{
			"tenant": fiber.Map{
				"id":   tenant.ID,
				"code": tenant.Code,
				"name": tenant.Name,
			},
			"counts": fiber.Map{
				"orders":            ordersCount,
				"paid_orders":       paidOrdersCount,
				"open_orders":       openOrdersCount,
				"cancelled_orders":  cancelledOrdersCount,
				"order_items":       orderItemsCount,
				"payments":          paymentsCount,
				"cash_registers":    cashRegistersCount,
				"closed_z_reports":  closedZCount,
				"cash_expenses":     cashExpensesCount,
				"delivery_orders":   deliveryOrdersCount,
				"categories":        categoriesCount,
				"products":          productsCount,
				"variants":          variantsCount,
				"modifier_groups":   modifierGroupsCount,
				"recipes":           recipesCount,
				"ingredients":       ingredientsCount,
				"stock_movements":   stockMovementsCount,
				"areas":             areasCount,
				"tables":            tablesCount,
				"staff":             staffCount,
				"non_admin_staff":   nonAdminStaffCount,
				"audit_logs":        auditLogsCount,
				"customers":         custCount,
				"reservations":      resCount,
				"campaigns":         campCount,
			},
			"financials": fiber.Map{
				"total_paid_turnover": round2(totalGrossTurnover),
				"total_z_revenue":     round2(totalZRevenue),
			},
			"categories": catSummaries,
		})
	})

	// 2. Z-Reports (cash_registers): List, Update, Delete
	group.Get("/tenants/:id/reports/z-reports", func(c *fiber.Ctx) error {
		_, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var registers []models.CashRegister
		q := tdb.Order("id desc")
		if status := strings.TrimSpace(c.Query("status")); status != "" && status != "all" {
			q = q.Where("status = ?", status)
		}
		startPtr, endPtr, pErr := parseDateRangeBounds(c.Query("start_date"), c.Query("end_date"))
		if pErr != nil {
			return pErr
		}
		if startPtr != nil {
			q = q.Where("opened_at >= ?", *startPtr)
		}
		if endPtr != nil {
			q = q.Where("opened_at <= ?", *endPtr)
		}
		if err := q.Limit(200).Find(&registers).Error; err != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Z-Raporları listelenemedi: "+err.Error())
		}

		loc := service.TurkeyLoc()
		items := make([]fiber.Map, 0, len(registers))
		for _, reg := range registers {
			var closedAtISO, closedAtFmt interface{}
			if reg.ClosedAt != nil {
				closedAtISO = reg.ClosedAt.In(loc).Format("2006-01-02T15:04")
				closedAtFmt = reg.ClosedAt.In(loc).Format("02.01.2006 15:04")
			}
			items = append(items, fiber.Map{
				"id":              reg.ID,
				"status":          reg.Status,
				"z_report_no":     reg.ZReportNo,
				"opening_float":   round2(reg.OpeningFloat),
				"total_cash":      round2(reg.TotalCash),
				"total_card":      round2(reg.TotalCard),
				"total_sodexo":    round2(reg.TotalSodexo),
				"total_multinet":  round2(reg.TotalMultinet),
				"total_ticket":    round2(reg.TotalTicket),
				"total_other":     round2(reg.TotalOther),
				"total_expenses":  round2(reg.TotalExpenses),
				"total_discounts": round2(reg.TotalDiscounts),
				"total_treats":    round2(reg.TotalTreats),
				"total_vat_1":     round2(reg.TotalVat1),
				"total_vat_10":    round2(reg.TotalVat10),
				"total_vat_20":    round2(reg.TotalVat20),
				"total_revenue":   round2(reg.TotalRevenue),
				"opened_by":       reg.OpenedBy,
				"closed_by":       reg.ClosedBy,
				"opened_at":       reg.OpenedAt.In(loc).Format("2006-01-02T15:04"),
				"opened_at_fmt":   reg.OpenedAt.In(loc).Format("02.01.2006 15:04"),
				"closed_at":       closedAtISO,
				"closed_at_fmt":   closedAtFmt,
			})
		}
		return c.JSON(fiber.Map{"items": items, "count": len(items)})
	})

	group.Put("/tenants/:id/reports/z-reports/:register_id", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		regID, convErr := strconv.Atoi(c.Params("register_id"))
		if convErr != nil || regID <= 0 {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz Z-Raporu ID.")
		}
		var reg models.CashRegister
		if err := tdb.First(&reg, regID).Error; err != nil {
			return fiber.NewError(fiber.StatusNotFound, "Z-Raporu bulunamadı.")
		}

		var body map[string]interface{}
		if err := c.BodyParser(&body); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz veri formatı.")
		}

		applyFloat := func(key string, target *float64) {
			if f := parseOptionalFloat(body[key]); f != nil && *f >= 0 {
				*target = round2(*f)
			}
		}
		applyFloat("opening_float", &reg.OpeningFloat)
		applyFloat("total_cash", &reg.TotalCash)
		applyFloat("total_card", &reg.TotalCard)
		applyFloat("total_sodexo", &reg.TotalSodexo)
		applyFloat("total_multinet", &reg.TotalMultinet)
		applyFloat("total_ticket", &reg.TotalTicket)
		applyFloat("total_other", &reg.TotalOther)
		applyFloat("total_expenses", &reg.TotalExpenses)
		applyFloat("total_discounts", &reg.TotalDiscounts)
		applyFloat("total_treats", &reg.TotalTreats)
		applyFloat("total_vat_1", &reg.TotalVat1)
		applyFloat("total_vat_10", &reg.TotalVat10)
		applyFloat("total_vat_20", &reg.TotalVat20)

		if autoRecalc, ok := body["auto_recalc_total"].(bool); ok && autoRecalc {
			reg.TotalRevenue = round2(reg.TotalCash + reg.TotalCard + reg.TotalSodexo + reg.TotalMultinet + reg.TotalTicket + reg.TotalOther)
		} else {
			applyFloat("total_revenue", &reg.TotalRevenue)
		}

		if v, ok := body["z_report_no"].(string); ok {
			trimmed := strings.TrimSpace(v)
			if trimmed == "" {
				reg.ZReportNo = nil
			} else {
				reg.ZReportNo = &trimmed
			}
		}
		if v, ok := body["opened_by"].(string); ok && strings.TrimSpace(v) != "" {
			reg.OpenedBy = strings.TrimSpace(v)
		}
		if v, ok := body["closed_by"].(string); ok {
			trimmed := strings.TrimSpace(v)
			if trimmed == "" {
				reg.ClosedBy = nil
			} else {
				reg.ClosedBy = &trimmed
			}
		}
		if v, ok := body["status"].(string); ok {
			st := strings.ToLower(strings.TrimSpace(v))
			if st == "open" || st == "closed" {
				reg.Status = st
			}
		}
		if v, ok := body["opened_at"].(string); ok && strings.TrimSpace(v) != "" {
			parsed, pErr := parseFlexibleTimestamp(v)
			if pErr != nil {
				return pErr
			}
			if parsed != nil {
				reg.OpenedAt = *parsed
			}
		}
		if v, ok := body["closed_at"].(string); ok {
			if strings.TrimSpace(v) == "" {
				reg.ClosedAt = nil
			} else {
				parsed, pErr := parseFlexibleTimestamp(v)
				if pErr != nil {
					return pErr
				}
				reg.ClosedAt = parsed
			}
		}

		if err := tdb.Save(&reg).Error; err != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Z-Raporu güncellenemedi: "+err.Error())
		}
		broadcastMasterTenantSync(svc, tenant.Code, "z_report_updated")
		return c.JSON(fiber.Map{"success": true, "message": "Z-Raporu başarıyla güncellendi.", "item": reg})
	})

	deleteZHandler := func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var body struct {
			IDs        []int `json:"ids"`
			AutoBackup *bool `json:"auto_backup"`
		}
		_ = c.BodyParser(&body)
		if paramID := strings.TrimSpace(c.Params("register_id")); paramID != "" {
			if id, convErr := strconv.Atoi(paramID); convErr == nil && id > 0 {
				body.IDs = append(body.IDs, id)
			}
		}
		if len(body.IDs) == 0 {
			return fiber.NewError(fiber.StatusBadRequest, "Silinecek Z-Raporu seçilmedi.")
		}
		backup, backupWarn := tryAutoPreResetBackup(svc, tenant, body.AutoBackup, "pre_zdelete")
		res := tdb.Where("id IN ?", body.IDs).Delete(&models.CashRegister{})
		if res.Error != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Z-Raporları silinemedi: "+res.Error.Error())
		}
		broadcastMasterTenantSync(svc, tenant.Code, "z_report_deleted")
		return c.JSON(fiber.Map{
			"success":        true,
			"deleted_count":  res.RowsAffected,
			"backup":         backup,
			"backup_warning": backupWarn,
			"message":        fmt.Sprintf("%d Z-Raporu kaydı silindi.", res.RowsAffected),
		})
	}
	group.Delete("/tenants/:id/reports/z-reports", deleteZHandler)
	group.Delete("/tenants/:id/reports/z-reports/:register_id", deleteZHandler)

	// 3. Orders & Sales Reports: List, Update, Bulk/Date-Range Delete
	group.Get("/tenants/:id/reports/orders", func(c *fiber.Ctx) error {
		_, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		q := tdb.Preload("Table").Preload("Payments").Preload("Items").Order("id desc")
		if status := strings.TrimSpace(c.Query("status")); status != "" && status != "all" {
			q = q.Where("status = ?", status)
		}
		startPtr, endPtr, pErr := parseDateRangeBounds(c.Query("start_date"), c.Query("end_date"))
		if pErr != nil {
			return pErr
		}
		if startPtr != nil {
			q = q.Where("created_at >= ?", *startPtr)
		}
		if endPtr != nil {
			q = q.Where("created_at <= ?", *endPtr)
		}
		if search := strings.TrimSpace(c.Query("search")); search != "" {
			like := "%" + search + "%"
			q = q.Where("order_no LIKE ? OR waiter_name LIKE ? OR COALESCE(cashier_name, '') LIKE ?", like, like, like)
		}

		limit := 150
		if l, lErr := strconv.Atoi(c.Query("limit")); lErr == nil && l > 0 && l <= 500 {
			limit = l
		}

		var orders []models.Order
		if err := q.Limit(limit).Find(&orders).Error; err != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Adisyon kayıtları listelenemedi: "+err.Error())
		}

		loc := service.TurkeyLoc()
		items := make([]fiber.Map, 0, len(orders))
		for _, o := range orders {
			tableName := "Paket / Hızlı"
			if o.Table != nil && o.Table.Name != "" {
				tableName = o.Table.Name
			} else if o.OrderType == "delivery" {
				tableName = "Paket Servis"
			} else if o.OrderType == "takeaway" || o.OrderType == "fast_pos" {
				tableName = "Hızlı Satış / Gel-Al"
			}
			payMethod := ""
			if len(o.Payments) > 0 {
				payMethod = o.Payments[0].PaymentMethod
			}
			var closedAtISO, closedAtFmt interface{}
			if o.ClosedAt != nil {
				closedAtISO = o.ClosedAt.In(loc).Format("2006-01-02T15:04")
				closedAtFmt = o.ClosedAt.In(loc).Format("02.01.2006 15:04")
			}
			items = append(items, fiber.Map{
				"id":              o.ID,
				"order_no":        o.OrderNo,
				"table_name":      tableName,
				"order_type":      o.OrderType,
				"status":          o.Status,
				"subtotal":        round2(o.Subtotal),
				"discount_amount": round2(o.DiscountAmount),
				"treat_amount":    round2(o.TreatAmount),
				"kuver_total":     round2(o.KuverTotal),
				"service_charge":  round2(o.ServiceCharge),
				"grand_total":     round2(o.GrandTotal),
				"paid_total":      round2(o.PaidTotal),
				"remaining_total": round2(o.RemainingTotal),
				"waiter_name":     o.WaiterName,
				"cashier_name":    o.CashierName,
				"notes":           o.Notes,
				"items_count":     len(o.Items),
				"payment_method":  payMethod,
				"payments":        o.Payments,
				"created_at":      o.CreatedAt.In(loc).Format("2006-01-02T15:04"),
				"created_at_fmt":  o.CreatedAt.In(loc).Format("02.01.2006 15:04"),
				"closed_at":       closedAtISO,
				"closed_at_fmt":   closedAtFmt,
			})
		}
		return c.JSON(fiber.Map{"items": items, "count": len(items)})
	})

	group.Put("/tenants/:id/reports/orders/:order_id", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		orderID, convErr := strconv.Atoi(c.Params("order_id"))
		if convErr != nil || orderID <= 0 {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz adisyon ID.")
		}
		var order models.Order
		if err := tdb.First(&order, orderID).Error; err != nil {
			return fiber.NewError(fiber.StatusNotFound, "Adisyon bulunamadı.")
		}

		var body map[string]interface{}
		if err := c.BodyParser(&body); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz veri formatı.")
		}

		if f := parseOptionalFloat(body["subtotal"]); f != nil && *f >= 0 {
			order.Subtotal = round2(*f)
		}
		if f := parseOptionalFloat(body["discount_amount"]); f != nil && *f >= 0 {
			order.DiscountAmount = round2(*f)
		}
		if f := parseOptionalFloat(body["treat_amount"]); f != nil && *f >= 0 {
			order.TreatAmount = round2(*f)
		}
		if f := parseOptionalFloat(body["kuver_total"]); f != nil && *f >= 0 {
			order.KuverTotal = round2(*f)
		}
		if f := parseOptionalFloat(body["service_charge"]); f != nil && *f >= 0 {
			order.ServiceCharge = round2(*f)
		}
		if f := parseOptionalFloat(body["grand_total"]); f != nil && *f >= 0 {
			order.GrandTotal = round2(*f)
		}
		if f := parseOptionalFloat(body["paid_total"]); f != nil && *f >= 0 {
			order.PaidTotal = round2(*f)
		} else {
			order.PaidTotal = order.GrandTotal
		}
		if order.Status == "paid" {
			order.RemainingTotal = math.Max(0, round2(order.GrandTotal-order.PaidTotal))
		}
		if v, ok := body["status"].(string); ok {
			st := strings.ToLower(strings.TrimSpace(v))
			if st == "paid" || st == "cancelled" || st == "open" {
				order.Status = st
			}
		}
		if v, ok := body["waiter_name"].(string); ok && strings.TrimSpace(v) != "" {
			order.WaiterName = strings.TrimSpace(v)
		}
		if v, ok := body["cashier_name"].(string); ok {
			trimmed := strings.TrimSpace(v)
			if trimmed == "" {
				order.CashierName = nil
			} else {
				order.CashierName = &trimmed
			}
		}
		if v, ok := body["notes"].(string); ok {
			trimmed := strings.TrimSpace(v)
			if trimmed == "" {
				order.Notes = nil
			} else {
				order.Notes = &trimmed
			}
		}
		if v, ok := body["created_at"].(string); ok && strings.TrimSpace(v) != "" {
			parsed, pErr := parseFlexibleTimestamp(v)
			if pErr != nil {
				return pErr
			}
			if parsed != nil {
				order.CreatedAt = *parsed
			}
		}
		if v, ok := body["closed_at"].(string); ok {
			if strings.TrimSpace(v) == "" {
				order.ClosedAt = nil
			} else {
				parsed, pErr := parseFlexibleTimestamp(v)
				if pErr != nil {
					return pErr
				}
				order.ClosedAt = parsed
			}
		}

		payMethod, hasPayMethod := body["payment_method"].(string)
		payMethod = strings.TrimSpace(payMethod)

		txErr := tdb.Transaction(func(tx *gorm.DB) error {
			if err := tx.Save(&order).Error; err != nil {
				return err
			}
			if hasPayMethod && payMethod != "" {
				var payments []models.Payment
				tx.Where("order_id = ?", order.ID).Order("id asc").Find(&payments)
				if len(payments) == 1 {
					payments[0].PaymentMethod = payMethod
					payments[0].Amount = order.PaidTotal
					if err := tx.Save(&payments[0]).Error; err != nil {
						return err
					}
				} else if len(payments) == 0 && order.PaidTotal > 0 {
					cashier := "Master Admin"
					if order.CashierName != nil && *order.CashierName != "" {
						cashier = *order.CashierName
					}
					if err := tx.Create(&models.Payment{
						OrderID:       order.ID,
						Amount:        order.PaidTotal,
						PaymentMethod: payMethod,
						CashierName:   cashier,
					}).Error; err != nil {
						return err
					}
				}
			}
			return nil
		})
		if txErr != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Adisyon güncellenemedi: "+txErr.Error())
		}

		broadcastMasterTenantSync(svc, tenant.Code, "order_updated")
		return c.JSON(fiber.Map{"success": true, "message": "Adisyon kaydı güncellendi."})
	})

	deleteOrdersHandler := func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var body struct {
			IDs              []int  `json:"ids"`
			StartDate        string `json:"start_date"`
			EndDate          string `json:"end_date"`
			IncludeZReports  bool   `json:"include_z_reports"`
			IncludeExpenses  bool   `json:"include_expenses"`
			AutoBackup       *bool  `json:"auto_backup"`
		}
		_ = c.BodyParser(&body)
		if paramID := strings.TrimSpace(c.Params("order_id")); paramID != "" {
			if id, convErr := strconv.Atoi(paramID); convErr == nil && id > 0 {
				body.IDs = append(body.IDs, id)
			}
		}

		var targetIDs []int
		var startPtr, endPtr *time.Time
		if len(body.IDs) > 0 {
			targetIDs = body.IDs
		} else if strings.TrimSpace(body.StartDate) != "" || strings.TrimSpace(body.EndDate) != "" {
			var pErr error
			startPtr, endPtr, pErr = parseDateRangeBounds(body.StartDate, body.EndDate)
			if pErr != nil {
				return pErr
			}
			oq := tdb.Model(&models.Order{})
			if startPtr != nil {
				oq = oq.Where("created_at >= ?", *startPtr)
			}
			if endPtr != nil {
				oq = oq.Where("created_at <= ?", *endPtr)
			}
			_ = oq.Pluck("id", &targetIDs).Error
		} else {
			return fiber.NewError(fiber.StatusBadRequest, "Silinecek adisyon ID listesi veya tarih aralığı belirtilmelidir.")
		}

		backup, backupWarn := tryAutoPreResetBackup(svc, tenant, body.AutoBackup, "pre_orders_delete")

		var deletedZ, deletedExpenses int64
		txErr := tdb.Transaction(func(tx *gorm.DB) error {
			if err := deleteOrdersAndChildren(tx, targetIDs); err != nil {
				return err
			}
			if body.IncludeZReports && (startPtr != nil || endPtr != nil) {
				zq := tx.Model(&models.CashRegister{})
				if startPtr != nil {
					zq = zq.Where("opened_at >= ?", *startPtr)
				}
				if endPtr != nil {
					zq = zq.Where("opened_at <= ?", *endPtr)
				}
				res := zq.Delete(&models.CashRegister{})
				if res.Error != nil {
					return res.Error
				}
				deletedZ = res.RowsAffected
			}
			if body.IncludeExpenses && (startPtr != nil || endPtr != nil) {
				eq := tx.Model(&models.CashExpense{})
				if startPtr != nil {
					eq = eq.Where("created_at >= ?", *startPtr)
				}
				if endPtr != nil {
					eq = eq.Where("created_at <= ?", *endPtr)
				}
				res := eq.Delete(&models.CashExpense{})
				if res.Error != nil {
					return res.Error
				}
				deletedExpenses = res.RowsAffected
			}
			return nil
		})
		if txErr != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Rapor/adisyon kayıtları silinemedi: "+txErr.Error())
		}

		broadcastMasterTenantSync(svc, tenant.Code, "orders_deleted")
		return c.JSON(fiber.Map{
			"success":          true,
			"deleted_orders":   len(targetIDs),
			"deleted_z":        deletedZ,
			"deleted_expenses": deletedExpenses,
			"backup":           backup,
			"backup_warning":   backupWarn,
			"message":          fmt.Sprintf("%d adisyon kaydı temizlendi.", len(targetIDs)),
		})
	}
	group.Delete("/tenants/:id/reports/orders", deleteOrdersHandler)
	group.Delete("/tenants/:id/reports/orders/:order_id", deleteOrdersHandler)

	// 4. Cash Expenses: List, Update, Delete
	group.Get("/tenants/:id/reports/expenses", func(c *fiber.Ctx) error {
		_, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var expenses []models.CashExpense
		if err := tdb.Order("id desc").Limit(200).Find(&expenses).Error; err != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Kasa hareketleri listelenemedi: "+err.Error())
		}
		loc := service.TurkeyLoc()
		items := make([]fiber.Map, 0, len(expenses))
		for _, exp := range expenses {
			items = append(items, fiber.Map{
				"id":             exp.ID,
				"category":       exp.Category,
				"amount":         round2(exp.Amount),
				"expense_type":   exp.ExpenseType,
				"description":    exp.Description,
				"created_by":     exp.CreatedBy,
				"created_at":     exp.CreatedAt.In(loc).Format("2006-01-02T15:04"),
				"created_at_fmt": exp.CreatedAt.In(loc).Format("02.01.2006 15:04"),
			})
		}
		return c.JSON(fiber.Map{"items": items, "count": len(items)})
	})

	group.Put("/tenants/:id/reports/expenses/:expense_id", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		expID, convErr := strconv.Atoi(c.Params("expense_id"))
		if convErr != nil || expID <= 0 {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz kasa hareket ID.")
		}
		var exp models.CashExpense
		if err := tdb.First(&exp, expID).Error; err != nil {
			return fiber.NewError(fiber.StatusNotFound, "Kasa hareketi bulunamadı.")
		}
		var body map[string]interface{}
		if err := c.BodyParser(&body); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz veri formatı.")
		}
		if v, ok := body["category"].(string); ok && strings.TrimSpace(v) != "" {
			exp.Category = strings.TrimSpace(v)
		}
		if f := parseOptionalFloat(body["amount"]); f != nil && *f >= 0 {
			exp.Amount = round2(*f)
		}
		if v, ok := body["expense_type"].(string); ok {
			et := strings.ToLower(strings.TrimSpace(v))
			if et == "in" || et == "out" {
				exp.ExpenseType = et
			}
		}
		if v, ok := body["description"].(string); ok {
			exp.Description = strings.TrimSpace(v)
		}
		if v, ok := body["created_by"].(string); ok && strings.TrimSpace(v) != "" {
			exp.CreatedBy = strings.TrimSpace(v)
		}
		if v, ok := body["created_at"].(string); ok && strings.TrimSpace(v) != "" {
			parsed, pErr := parseFlexibleTimestamp(v)
			if pErr != nil {
				return pErr
			}
			if parsed != nil {
				exp.CreatedAt = *parsed
			}
		}
		if err := tdb.Save(&exp).Error; err != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Kasa hareketi güncellenemedi: "+err.Error())
		}
		broadcastMasterTenantSync(svc, tenant.Code, "expense_updated")
		return c.JSON(fiber.Map{"success": true, "message": "Kasa hareketi güncellendi.", "item": exp})
	})

	deleteExpensesHandler := func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var body struct {
			IDs        []int `json:"ids"`
			AutoBackup *bool `json:"auto_backup"`
		}
		_ = c.BodyParser(&body)
		if paramID := strings.TrimSpace(c.Params("expense_id")); paramID != "" {
			if id, convErr := strconv.Atoi(paramID); convErr == nil && id > 0 {
				body.IDs = append(body.IDs, id)
			}
		}
		if len(body.IDs) == 0 {
			return fiber.NewError(fiber.StatusBadRequest, "Silinecek kasa hareketi seçilmedi.")
		}
		backup, backupWarn := tryAutoPreResetBackup(svc, tenant, body.AutoBackup, "pre_expense_delete")
		res := tdb.Where("id IN ?", body.IDs).Delete(&models.CashExpense{})
		if res.Error != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Kasa hareketleri silinemedi: "+res.Error.Error())
		}
		broadcastMasterTenantSync(svc, tenant.Code, "expense_deleted")
		return c.JSON(fiber.Map{
			"success":        true,
			"deleted_count":  res.RowsAffected,
			"backup":         backup,
			"backup_warning": backupWarn,
			"message":        fmt.Sprintf("%d kasa hareketi silindi.", res.RowsAffected),
		})
	}
	group.Delete("/tenants/:id/reports/expenses", deleteExpensesHandler)
	group.Delete("/tenants/:id/reports/expenses/:expense_id", deleteExpensesHandler)

	// 5. POST /api/master/tenants/:id/data-reset/preview (Dry-Run Impact Summary)
	group.Post("/tenants/:id/data-reset/preview", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var opts TenantDataResetOptions
		if err := c.BodyParser(&opts); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz sıfırlama seçenekleri.")
		}
		applyResetPreset(&opts)

		startPtr, endPtr, pErr := parseDateRangeBounds(opts.StartDate, opts.EndDate)
		if pErr != nil {
			return pErr
		}

		affected := make(map[string]int64)
		warnings := []string{}

		if opts.ResetReportsAndOrders {
			var ordCnt, itemCnt, payCnt, regCnt, expCnt, delivCnt int64
			oq := tdb.Model(&models.Order{})
			rq := tdb.Model(&models.CashRegister{})
			eq := tdb.Model(&models.CashExpense{})
			if startPtr != nil {
				oq = oq.Where("created_at >= ?", *startPtr)
				rq = rq.Where("opened_at >= ?", *startPtr)
				eq = eq.Where("created_at >= ?", *startPtr)
			}
			if endPtr != nil {
				oq = oq.Where("created_at <= ?", *endPtr)
				rq = rq.Where("opened_at <= ?", *endPtr)
				eq = eq.Where("created_at <= ?", *endPtr)
			}
			oq.Count(&ordCnt)
			rq.Count(&regCnt)
			eq.Count(&expCnt)
			if startPtr == nil && endPtr == nil {
				tdb.Model(&models.OrderItem{}).Count(&itemCnt)
				tdb.Model(&models.Payment{}).Count(&payCnt)
				tdb.Model(&models.DeliveryOrder{}).Count(&delivCnt)
			} else {
				var ids []int
				oq.Pluck("id", &ids)
				if len(ids) > 0 {
					tdb.Model(&models.OrderItem{}).Where("order_id IN ?", ids).Count(&itemCnt)
					tdb.Model(&models.Payment{}).Where("order_id IN ?", ids).Count(&payCnt)
					tdb.Model(&models.DeliveryOrder{}).Where("order_id IN ?", ids).Count(&delivCnt)
				}
			}
			affected["orders"] = ordCnt
			affected["order_items"] = itemCnt
			affected["payments"] = payCnt
			affected["cash_registers"] = regCnt
			affected["cash_expenses"] = expCnt
			affected["delivery_orders"] = delivCnt
		}

		if opts.ResetCategoriesAndMenu || opts.ResetProductsOnly || len(opts.CategoryIDs) > 0 {
			var prodCnt, catCnt, recipeCnt, varCnt, modCnt int64
			if opts.ResetCategoriesAndMenu {
				tdb.Model(&models.Category{}).Count(&catCnt)
				tdb.Model(&models.Product{}).Count(&prodCnt)
				tdb.Model(&models.ProductVariant{}).Count(&varCnt)
				tdb.Model(&models.ModifierGroup{}).Count(&modCnt)
				tdb.Model(&models.Recipe{}).Count(&recipeCnt)
			} else if len(opts.CategoryIDs) > 0 {
				catCnt = int64(len(opts.CategoryIDs))
				var pIDs []int
				tdb.Model(&models.Product{}).Where("category_id IN ?", opts.CategoryIDs).Pluck("id", &pIDs)
				prodCnt = int64(len(pIDs))
				if len(pIDs) > 0 {
					tdb.Model(&models.ProductVariant{}).Where("product_id IN ?", pIDs).Count(&varCnt)
					tdb.Model(&models.ModifierGroup{}).Where("product_id IN ?", pIDs).Count(&modCnt)
					tdb.Model(&models.Recipe{}).Where("product_id IN ?", pIDs).Count(&recipeCnt)
				}
			} else if opts.ResetProductsOnly {
				tdb.Model(&models.Product{}).Count(&prodCnt)
				tdb.Model(&models.ProductVariant{}).Count(&varCnt)
				tdb.Model(&models.ModifierGroup{}).Count(&modCnt)
				tdb.Model(&models.Recipe{}).Count(&recipeCnt)
			}
			affected["categories"] = catCnt
			affected["products"] = prodCnt
			affected["variants"] = varCnt
			affected["modifier_groups"] = modCnt
			affected["recipes"] = recipeCnt
		}

		if opts.ResetStockMovements {
			var movCnt, ingCnt int64
			tdb.Model(&models.StockMovement{}).Count(&movCnt)
			tdb.Model(&models.Ingredient{}).Count(&ingCnt)
			affected["stock_movements"] = movCnt
			affected["ingredients_zeroed"] = ingCnt
		}
		if opts.ResetIngredientsFull {
			var ingCnt, movCnt, recCnt int64
			tdb.Model(&models.Ingredient{}).Count(&ingCnt)
			tdb.Model(&models.StockMovement{}).Count(&movCnt)
			tdb.Model(&models.Recipe{}).Count(&recCnt)
			affected["ingredients"] = ingCnt
			affected["stock_movements"] = movCnt
			affected["recipes_deleted"] = recCnt
		}
		if opts.ClearOpenTablesState {
			var busyCnt int64
			tdb.Model(&models.Table{}).Where("status != ? OR current_order_id IS NOT NULL", "empty").Count(&busyCnt)
			affected["tables_cleared"] = busyCnt
		}
		if opts.ResetTablesAndAreas {
			var tblCnt, areaCnt int64
			tdb.Model(&models.Table{}).Count(&tblCnt)
			tdb.Model(&models.Area{}).Count(&areaCnt)
			affected["tables"] = tblCnt
			affected["areas"] = areaCnt
		}
		if opts.ResetCustomersAndRes {
			_ = withTenantModulesStore(tdb, tenant.Code, false, func(store map[string]interface{}) error {
				affected["customers"] = int64(len(toMapSlice(store["customers"])))
				affected["reservations"] = int64(len(toMapSlice(store["reservations"])))
				affected["campaigns"] = int64(len(toMapSlice(store["campaigns"])))
				return nil
			})
		}
		if opts.ResetAuditLogs {
			var logCnt int64
			tdb.Model(&models.AuditLog{}).Count(&logCnt)
			affected["audit_logs"] = logCnt
		}
		if opts.ResetStaffNonAdmin {
			var stCnt int64
			tdb.Model(&models.StaffUser{}).Where("LOWER(role) NOT IN ?", []string{"manager", "admin", "master_admin", "superadmin"}).Count(&stCnt)
			affected["non_admin_staff"] = stCnt
		}

		var totalAffected int64
		for _, v := range affected {
			totalAffected += v
		}
		if totalAffected == 0 {
			warnings = append(warnings, "Seçili kriterlere göre silinecek veya sıfırlanacak aktif kayıt bulunamadı.")
		} else {
			warnings = append(warnings, "İşlem başlatılmadan önce işletme veritabanının otomatik yedeği (pre_reset) alınacaktır.")
		}

		return c.JSON(fiber.Map{
			"tenant_code":    tenant.Code,
			"affected":       affected,
			"total_affected": totalAffected,
			"warnings":       warnings,
		})
	})

	// 6. POST /api/master/tenants/:id/data-reset/execute
	group.Post("/tenants/:id/data-reset/execute", func(c *fiber.Ctx) error {
		tenant, tdb, err := resolveTenantContextForMaster(c, svc)
		if err != nil {
			return err
		}
		var opts TenantDataResetOptions
		if err := c.BodyParser(&opts); err != nil {
			return fiber.NewError(fiber.StatusBadRequest, "Geçersiz sıfırlama parametreleri.")
		}
		applyResetPreset(&opts)

		if strings.TrimSpace(opts.ConfirmCode) != "" && !strings.EqualFold(strings.TrimSpace(opts.ConfirmCode), tenant.Code) {
			return fiber.NewError(fiber.StatusBadRequest, fmt.Sprintf("Onay için restoran kodu (@%s) tam olarak girilmelidir.", tenant.Code))
		}

		startPtr, endPtr, pErr := parseDateRangeBounds(opts.StartDate, opts.EndDate)
		if pErr != nil {
			return pErr
		}

		if !opts.ResetReportsAndOrders && !opts.ResetProductsOnly && !opts.ResetCategoriesAndMenu &&
			len(opts.CategoryIDs) == 0 && !opts.ResetStockMovements && !opts.ResetIngredientsFull &&
			!opts.ClearOpenTablesState && !opts.ResetTablesAndAreas && !opts.ResetCustomersAndRes &&
			!opts.ResetAuditLogs && !opts.ResetStaffNonAdmin {
			return fiber.NewError(fiber.StatusBadRequest, "Lütfen en az bir sıfırlama işlemi seçiniz.")
		}

		backup, backupWarn := tryAutoPreResetBackup(svc, tenant, opts.AutoBackup, "pre_reset")

		summary := make(map[string]int64)
		txErr := tdb.Transaction(func(tx *gorm.DB) error {
			// A. Orders & Reports
			if opts.ResetReportsAndOrders {
				if startPtr == nil && endPtr == nil {
					if err := resetOpenTableStatuses(tx, nil); err != nil {
						return err
					}
					resPay := tx.Where("1 = 1").Delete(&models.Payment{})
					resItems := tx.Where("1 = 1").Delete(&models.OrderItem{})
					resDeliv := tx.Where("1 = 1").Delete(&models.DeliveryOrder{})
					resOrd := tx.Where("1 = 1").Delete(&models.Order{})
					resReg := tx.Where("1 = 1").Delete(&models.CashRegister{})
					resExp := tx.Where("1 = 1").Delete(&models.CashExpense{})
					summary["orders"] = resOrd.RowsAffected
					summary["order_items"] = resItems.RowsAffected
					summary["payments"] = resPay.RowsAffected
					summary["delivery_orders"] = resDeliv.RowsAffected
					summary["cash_registers"] = resReg.RowsAffected
					summary["cash_expenses"] = resExp.RowsAffected
				} else {
					var ids []int
					oq := tx.Model(&models.Order{})
					rq := tx.Model(&models.CashRegister{})
					eq := tx.Model(&models.CashExpense{})
					if startPtr != nil {
						oq = oq.Where("created_at >= ?", *startPtr)
						rq = rq.Where("opened_at >= ?", *startPtr)
						eq = eq.Where("created_at >= ?", *startPtr)
					}
					if endPtr != nil {
						oq = oq.Where("created_at <= ?", *endPtr)
						rq = rq.Where("opened_at <= ?", *endPtr)
						eq = eq.Where("created_at <= ?", *endPtr)
					}
					_ = oq.Pluck("id", &ids).Error
					if err := deleteOrdersAndChildren(tx, ids); err != nil {
						return err
					}
					resReg := rq.Delete(&models.CashRegister{})
					resExp := eq.Delete(&models.CashExpense{})
					summary["orders"] = int64(len(ids))
					summary["cash_registers"] = resReg.RowsAffected
					summary["cash_expenses"] = resExp.RowsAffected
				}
			}

			// B. Products & Categories
			if opts.ResetCategoriesAndMenu {
				prods, cats, mErr := deleteMenuForCategories(tx, nil, true)
				if mErr != nil {
					return mErr
				}
				summary["products"] = prods
				summary["categories"] = cats
			} else if len(opts.CategoryIDs) > 0 {
				prods, cats, mErr := deleteMenuForCategories(tx, opts.CategoryIDs, true)
				if mErr != nil {
					return mErr
				}
				summary["products"] = prods
				summary["categories"] = cats
			} else if opts.ResetProductsOnly {
				prods, _, mErr := deleteMenuForCategories(tx, nil, false)
				if mErr != nil {
					return mErr
				}
				summary["products"] = prods
			}

			// C. Stock & Ingredients
			if opts.ResetIngredientsFull {
				_ = tx.Where("1 = 1").Delete(&models.Recipe{}).Error
				resMov := tx.Where("1 = 1").Delete(&models.StockMovement{})
				_ = tx.Where("1 = 1").Delete(&models.WarehouseStock{}).Error
				resIng := tx.Where("1 = 1").Delete(&models.Ingredient{})
				summary["stock_movements"] = resMov.RowsAffected
				summary["ingredients"] = resIng.RowsAffected
			} else if opts.ResetStockMovements {
				resMov := tx.Where("1 = 1").Delete(&models.StockMovement{})
				_ = tx.Model(&models.Ingredient{}).Where("1 = 1").Update("current_stock", 0).Error
				_ = tx.Model(&models.WarehouseStock{}).Where("1 = 1").Update("quantity", 0).Error
				summary["stock_movements"] = resMov.RowsAffected
			}

			// D. Tables & Areas
			if opts.ResetTablesAndAreas {
				resTbl := tx.Where("1 = 1").Delete(&models.Table{})
				resArea := tx.Where("1 = 1").Delete(&models.Area{})
				summary["tables"] = resTbl.RowsAffected
				summary["areas"] = resArea.RowsAffected
			} else if opts.ClearOpenTablesState {
				if err := resetOpenTableStatuses(tx, nil); err != nil {
					return err
				}
				summary["tables_cleared"] = 1
			}

			// E. Audit Logs
			if opts.ResetAuditLogs {
				resLog := tx.Where("1 = 1").Delete(&models.AuditLog{})
				summary["audit_logs"] = resLog.RowsAffected
			}

			// F. Non-admin Staff
			if opts.ResetStaffNonAdmin {
				resSt := tx.Where("LOWER(role) NOT IN ?", []string{"manager", "admin", "master_admin", "superadmin"}).Delete(&models.StaffUser{})
				summary["staff_deleted"] = resSt.RowsAffected
			}

			// Write Master Audit log inside tenant DB (unless audit logs themselves were requested cleared, still log the reset action!)
			_ = tx.Create(&models.AuditLog{
				ActionType:   "MASTER_DATA_RESET",
				OperatorName: "SaaS Master Admin",
				OperatorRole: "master_admin",
				Details: models.JSONMap{
					"preset":  opts.Preset,
					"summary": summary,
				},
			}).Error

			return nil
		})
		if txErr != nil {
			return fiber.NewError(fiber.StatusInternalServerError, "Sıfırlama işlemi başarısız oldu: "+txErr.Error())
		}

		// G. Customers / Reservations / Campaigns (stored in modules_persistent_store + cache)
		if opts.ResetCustomersAndRes {
			_ = withTenantModulesStore(tdb, tenant.Code, true, func(store map[string]interface{}) error {
				summary["customers"] = int64(len(toMapSlice(store["customers"])))
				summary["reservations"] = int64(len(toMapSlice(store["reservations"])))
				summary["campaigns"] = int64(len(toMapSlice(store["campaigns"])))
				store["customers"] = []map[string]interface{}{}
				store["reservations"] = []map[string]interface{}{}
				store["campaigns"] = []map[string]interface{}{}
				return nil
			})
		}

		broadcastMasterTenantSync(svc, tenant.Code, "master_data_reset")
		return c.JSON(fiber.Map{
			"success":        true,
			"message":        "Seçilen veriler güvenle sıfırlandı ve POS ekranlarına senkronize edildi.",
			"summary":        summary,
			"backup":         backup,
			"backup_warning": backupWarn,
		})
	})
}
