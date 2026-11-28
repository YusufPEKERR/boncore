package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/boncore/pos-backend/internal/api/middleware"
	"github.com/boncore/pos-backend/internal/models"
)

func TestAreaMobileColumns_CreateUpdateAndClamp(t *testing.T) {
	app, svc := setupTestApp(t)
	t.Cleanup(func() {
		_ = svc.DBManager.CloseTenantDB("fatihciftligi")
		if svc.DBManager.MasterGorm != nil {
			if sqlDB, err := svc.DBManager.MasterGorm.DB(); err == nil && sqlDB != nil {
				_ = sqlDB.Close()
			}
		}
	})

	tok, _ := middleware.CreateAccessToken(svc.Config, 1, "manager", false, "fatihciftligi", nil)
	authReq := func(method, path string, body interface{}) *http.Request {
		return masterAuthReq(method, path, body, tok)
	}

	// 1. Create area with 4 mobile columns and vertical table_flow
	createResp := execTest(t, app, authReq("POST", "/api/tables/areas", map[string]interface{}{
		"name":           "Teras",
		"order_index":    5,
		"mobile_columns": 4,
		"table_flow":     "vertical",
	}))
	if createResp.StatusCode != 200 {
		t.Fatalf("expected 200 creating area, got %d", createResp.StatusCode)
	}
	var createOut struct {
		Area struct {
			ID            int    `json:"id"`
			MobileColumns int    `json:"mobile_columns"`
			TableFlow     string `json:"table_flow"`
		} `json:"area"`
	}
	_ = json.NewDecoder(createResp.Body).Decode(&createOut)
	if createOut.Area.ID == 0 || createOut.Area.MobileColumns != 4 || createOut.Area.TableFlow != "vertical" {
		t.Fatalf("expected area mobile_columns=4 and table_flow=vertical, got %+v", createOut.Area)
	}

	// 2. Clamp out-of-range mobile columns (e.g. 9 -> 5) and normalize invalid flow via PUT
	updateResp := execTest(t, app, authReq("PUT", fmt.Sprintf("/api/tables/areas/%d", createOut.Area.ID), map[string]interface{}{
		"name":           "Teras Üst",
		"mobile_columns": 9,
		"table_flow":     "diagonal",
	}))
	if updateResp.StatusCode != 200 {
		t.Fatalf("expected 200 updating area, got %d", updateResp.StatusCode)
	}

	// 3. Fetch GET /api/tables/areas and confirm mobile_columns=5 and table_flow=horizontal
	listResp := execTest(t, app, authReq("GET", "/api/tables/areas", nil))
	if listResp.StatusCode != 200 {
		t.Fatalf("expected 200 listing areas, got %d", listResp.StatusCode)
	}
	var areas []models.Area
	_ = json.NewDecoder(listResp.Body).Decode(&areas)
	found := false
	for _, a := range areas {
		if a.ID == createOut.Area.ID {
			found = true
			if a.MobileColumns != 5 || a.Name != "Teras Üst" || a.TableFlow != "horizontal" {
				t.Fatalf("expected updated name='Teras Üst' mobile_columns=5 table_flow=horizontal, got name=%q mobile_columns=%d table_flow=%q", a.Name, a.MobileColumns, a.TableFlow)
			}
		}
	}
	if !found {
		t.Fatalf("created area ID %d not returned by GET /api/tables/areas", createOut.Area.ID)
	}

	// 4. Legacy table schema without mobile_columns/table_flow must migrate via AutoMigrateTenant
	tdb, _ := svc.DBManager.GetTenantDB("fatihciftligi")
	_ = tdb.Exec("ALTER TABLE areas DROP COLUMN mobile_columns").Error
	_ = tdb.Exec("ALTER TABLE areas DROP COLUMN table_flow").Error
	if err := svc.DBManager.AutoMigrateTenant(tdb); err != nil {
		t.Fatalf("AutoMigrateTenant failed: %v", err)
	}
	updateAfterMigrate := execTest(t, app, authReq("PUT", fmt.Sprintf("/api/tables/areas/%d", createOut.Area.ID), map[string]interface{}{
		"name":           "Teras Üst",
		"mobile_columns": 3,
		"table_flow":     "vertical",
	}))
	if updateAfterMigrate.StatusCode != 200 {
		t.Fatalf("expected 200 updating area after legacy migration, got %d", updateAfterMigrate.StatusCode)
	}
	var migratedArea models.Area
	tdb.First(&migratedArea, createOut.Area.ID)
	if migratedArea.MobileColumns != 3 || migratedArea.TableFlow != "vertical" {
		t.Fatalf("expected migrated mobile_columns=3 table_flow=vertical, got %d/%q", migratedArea.MobileColumns, migratedArea.TableFlow)
	}
}
