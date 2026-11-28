package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/boncore/pos-backend/internal/api/middleware"
	"github.com/boncore/pos-backend/internal/models"
)

func masterAuthReq(method, path string, body interface{}, token string) *http.Request {
	var reader *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		reader = bytes.NewReader(b)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	return req
}

func TestSaaSDataMgmt_ReportsEditDeleteAndModularResets(t *testing.T) {
	app, svc := setupTestApp(t)
	t.Cleanup(func() {
		_ = svc.DBManager.CloseTenantDB("fatihciftligi")
		if svc.DBManager.MasterGorm != nil {
			if sqlDB, err := svc.DBManager.MasterGorm.DB(); err == nil && sqlDB != nil {
				_ = sqlDB.Close()
			}
		}
	})

	masterTok, _ := middleware.CreateMasterAccessToken(svc.Config, 999999, true)
	tenantTok, _ := middleware.CreateAccessToken(svc.Config, 1, "manager", false, "fatihciftligi", nil)

	// Locate seeded tenant
	var tenant models.RestaurantTenant
	if err := svc.DBManager.MasterGorm.Where("code = ?", "fatihciftligi").First(&tenant).Error; err != nil {
		t.Fatalf("seeded tenant not found: %v", err)
	}
	tdb, err := svc.DBManager.GetTenantDB(tenant.Code)
	if err != nil {
		t.Fatalf("GetTenantDB failed: %v", err)
	}

	// 1. Auth guard: unauthenticated & regular tenant manager must get 401/403
	unauthResp := execTest(t, app, masterAuthReq("GET", fmt.Sprintf("/api/master/tenants/%d/data-summary", tenant.ID), nil, ""))
	if unauthResp.StatusCode != 401 && unauthResp.StatusCode != 403 {
		t.Fatalf("expected 401/403 for unauthenticated request, got %d", unauthResp.StatusCode)
	}
	tenantForbiddenResp := execTest(t, app, masterAuthReq("GET", fmt.Sprintf("/api/master/tenants/%d/data-summary", tenant.ID), nil, tenantTok))
	if tenantForbiddenResp.StatusCode != 401 && tenantForbiddenResp.StatusCode != 403 {
		t.Fatalf("expected 401/403 for tenant token on master data-summary, got %d", tenantForbiddenResp.StatusCode)
	}

	// 2. Seed test data across registers, orders, expenses, categories/products, and stock
	now := time.Now()
	yesterday := now.Add(-24 * time.Hour)

	catKeep := models.Category{Name: "Korunacak Kategori", TargetStation: "kitchen", ShowInPos: true}
	catDel := models.Category{Name: "Silinecek Kategori", TargetStation: "bar", ShowInPos: true}
	tdb.Create(&catKeep)
	tdb.Create(&catDel)

	prodKeep := models.Product{CategoryID: catKeep.ID, Name: "Kebap", BasePrice: 350, IsAvailable: true, ShowInPos: true}
	prodDel := models.Product{CategoryID: catDel.ID, Name: "Test İçecek", BasePrice: 50, IsAvailable: true, ShowInPos: true}
	tdb.Create(&prodKeep)
	tdb.Create(&prodDel)

	area := models.Area{Name: "Ana Salon"}
	tdb.Create(&area)

	ordPaid := models.Order{
		OrderNo:    "ORD-TEST-001",
		OrderType:  "dine_in",
		Status:     "paid",
		Subtotal:   350,
		GrandTotal: 350,
		PaidTotal:  350,
		WaiterName: "Ahmet",
		CreatedAt:  yesterday,
		ClosedAt:   &yesterday,
	}
	tdb.Create(&ordPaid)
	tdb.Create(&models.OrderItem{OrderID: ordPaid.ID, ProductID: prodKeep.ID, ProductName: prodKeep.Name, UnitPrice: 350, Quantity: 1, TotalPrice: 350, Status: "served"})
	tdb.Create(&models.Payment{OrderID: ordPaid.ID, Amount: 350, PaymentMethod: "cash"})

	tblBusy := models.Table{AreaID: area.ID, Name: "Masa 1", Status: "occupied", CurrentOrderID: &ordPaid.ID}
	tdb.Create(&tblBusy)

	zNo := "Z-2026-001"
	closedBy := "Ali"
	reg1 := models.CashRegister{Status: "closed", OpeningFloat: 500, TotalCash: 350, TotalCard: 100, TotalRevenue: 450, OpenedBy: "Ali", ClosedBy: &closedBy, OpenedAt: yesterday, ClosedAt: &yesterday, ZReportNo: &zNo}
	reg2 := models.CashRegister{Status: "closed", OpeningFloat: 500, TotalCash: 200, TotalCard: 0, TotalRevenue: 200, OpenedBy: "Veli", OpenedAt: now}
	tdb.Create(&reg1)
	tdb.Create(&reg2)

	exp1 := models.CashExpense{Category: "Mutfak", Amount: 120, ExpenseType: "out", Description: "Domates alımı", CreatedBy: "Ali", CreatedAt: now}
	tdb.Create(&exp1)

	ing := models.Ingredient{Name: "Un", Unit: "Kg", CurrentStock: 25, CostPerUnit: 20}
	tdb.Create(&ing)
	tdb.Create(&models.StockMovement{MovementType: "purchase", IngredientID: ing.ID, Amount: 25, Unit: "Kg"})

	// 3. Edit Z-Report #1 (change total_cash=500, total_card=250, auto_recalc_total=true -> 750)
	putZ := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/master/tenants/%d/reports/z-reports/%d", tenant.ID, reg1.ID), map[string]interface{}{
		"total_cash":        500,
		"total_card":        250,
		"auto_recalc_total": true,
		"closed_by":         "Müdür Düzenledi",
	}, masterTok))
	if putZ.StatusCode != 200 {
		t.Fatalf("expected 200 updating Z report, got %d", putZ.StatusCode)
	}
	var updatedReg models.CashRegister
	tdb.First(&updatedReg, reg1.ID)
	if updatedReg.TotalRevenue != 750 || updatedReg.ClosedBy == nil || *updatedReg.ClosedBy != "Müdür Düzenledi" {
		t.Fatalf("unexpected Z report values after update: rev=%.2f closedBy=%v", updatedReg.TotalRevenue, updatedReg.ClosedBy)
	}

	// 4. Delete Z-Report #2 individually
	delZ := execTest(t, app, masterAuthReq("DELETE", fmt.Sprintf("/api/master/tenants/%d/reports/z-reports/%d", tenant.ID, reg2.ID), nil, masterTok))
	if delZ.StatusCode != 200 {
		t.Fatalf("expected 200 deleting Z report #2, got %d", delZ.StatusCode)
	}
	var zCountAfterDel int64
	tdb.Model(&models.CashRegister{}).Count(&zCountAfterDel)
	if zCountAfterDel != 1 {
		t.Fatalf("expected 1 Z report remaining, got %d", zCountAfterDel)
	}

	// 5. Edit Order #1 (payment_method -> credit_card, grand_total -> 400)
	putOrd := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/master/tenants/%d/reports/orders/%d", tenant.ID, ordPaid.ID), map[string]interface{}{
		"grand_total":    400,
		"paid_total":     400,
		"payment_method": "credit_card",
	}, masterTok))
	if putOrd.StatusCode != 200 {
		t.Fatalf("expected 200 updating order, got %d", putOrd.StatusCode)
	}
	var updatedPay models.Payment
	tdb.Where("order_id = ?", ordPaid.ID).First(&updatedPay)
	if updatedPay.PaymentMethod != "credit_card" || updatedPay.Amount != 400 {
		t.Fatalf("expected updated payment credit_card/400, got %s/%.2f", updatedPay.PaymentMethod, updatedPay.Amount)
	}

	// 6. Edit Expense #1
	putExp := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/master/tenants/%d/reports/expenses/%d", tenant.ID, exp1.ID), map[string]interface{}{
		"amount":      175.5,
		"description": "Güncel alım",
	}, masterTok))
	if putExp.StatusCode != 200 {
		t.Fatalf("expected 200 updating expense, got %d", putExp.StatusCode)
	}

	// 7. Dry-run preview for selective category delete + live_readiness reports reset
	prevResp := execTest(t, app, masterAuthReq("POST", fmt.Sprintf("/api/master/tenants/%d/data-reset/preview", tenant.ID), map[string]interface{}{
		"reset_reports_and_orders": true,
		"reset_stock_movements":    true,
		"clear_open_tables_state":  true,
		"category_ids":             []int{catDel.ID},
	}, masterTok))
	if prevResp.StatusCode != 200 {
		t.Fatalf("expected 200 on reset preview, got %d", prevResp.StatusCode)
	}
	var prevJSON struct {
		Affected      map[string]int64 `json:"affected"`
		TotalAffected int64            `json:"total_affected"`
	}
	_ = json.NewDecoder(prevResp.Body).Decode(&prevJSON)
	if prevJSON.Affected["orders"] != 1 || prevJSON.Affected["products"] != 1 || prevJSON.Affected["categories"] != 1 {
		t.Fatalf("unexpected preview counts: %+v", prevJSON.Affected)
	}

	// 8. Execute reset with wrong confirm_code -> must reject 400
	badExec := execTest(t, app, masterAuthReq("POST", fmt.Sprintf("/api/master/tenants/%d/data-reset/execute", tenant.ID), map[string]interface{}{
		"reset_reports_and_orders": true,
		"confirm_code":             "wrong_code",
	}, masterTok))
	if badExec.StatusCode != 400 {
		t.Fatalf("expected 400 on wrong confirm_code, got %d", badExec.StatusCode)
	}

	// 9. Execute valid reset (selective category + reports + stock movements zeroing)
	goodExec := execTest(t, app, masterAuthReq("POST", fmt.Sprintf("/api/master/tenants/%d/data-reset/execute", tenant.ID), map[string]interface{}{
		"reset_reports_and_orders": true,
		"reset_stock_movements":    true,
		"clear_open_tables_state":  true,
		"category_ids":             []int{catDel.ID},
		"confirm_code":             tenant.Code,
	}, masterTok))
	if goodExec.StatusCode != 200 {
		t.Fatalf("expected 200 on reset execute, got %d", goodExec.StatusCode)
	}
	var execOut struct {
		Success bool                 `json:"success"`
		Backup  *models.TenantBackup `json:"backup"`
	}
	_ = json.NewDecoder(goodExec.Body).Decode(&execOut)
	if !execOut.Success || execOut.Backup == nil || execOut.Backup.BackupType != "pre_reset" {
		t.Fatalf("expected automatic pre_reset backup snapshot, got %+v", execOut)
	}

	// Verify kept category/product survived, deleted category/product removed, orders/Z cleared, table emptied, stock zeroed!
	var remCats, remProds, remOrders, remZ, remExp int64
	tdb.Model(&models.Category{}).Count(&remCats)
	tdb.Model(&models.Product{}).Count(&remProds)
	tdb.Model(&models.Order{}).Count(&remOrders)
	tdb.Model(&models.CashRegister{}).Count(&remZ)
	tdb.Model(&models.CashExpense{}).Count(&remExp)
	if remCats != 1 || remProds != 1 || remOrders != 0 || remZ != 0 || remExp != 0 {
		t.Fatalf("unexpected post-reset counts: cats=%d prods=%d orders=%d z=%d exp=%d", remCats, remProds, remOrders, remZ, remExp)
	}
	var refreshedTable models.Table
	tdb.First(&refreshedTable, tblBusy.ID)
	if refreshedTable.Status != "empty" || refreshedTable.CurrentOrderID != nil {
		t.Fatalf("expected occupied table reset to empty, got status=%s order=%v", refreshedTable.Status, refreshedTable.CurrentOrderID)
	}
	var refreshedIng models.Ingredient
	tdb.First(&refreshedIng, ing.ID)
	if refreshedIng.CurrentStock != 0 {
		t.Fatalf("expected ingredient current_stock zeroed, got %.2f", refreshedIng.CurrentStock)
	}
}
