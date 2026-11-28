package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/boncore/pos-backend/internal/api/middleware"
	"github.com/boncore/pos-backend/internal/models"
	"github.com/boncore/pos-backend/internal/repository"
)

func TestStaffLegacySchema_CreateUpdateAndDeduplicate(t *testing.T) {
	app, svc := setupTestApp(t)
	t.Cleanup(func() {
		_ = svc.DBManager.CloseTenantDB("fatihciftligi")
		if svc.DBManager.MasterGorm != nil {
			if sqlDB, err := svc.DBManager.MasterGorm.DB(); err == nil && sqlDB != nil {
				_ = sqlDB.Close()
			}
		}
	})

	mgrTok, _ := middleware.CreateAccessToken(svc.Config, 1, "manager", false, "fatihciftligi", nil)
	masterTok, _ := middleware.CreateMasterAccessToken(svc.Config, 999999, true)

	tdb, err := svc.DBManager.GetTenantDB("fatihciftligi")
	if err != nil {
		t.Fatalf("GetTenantDB failed: %v", err)
	}

	// Simulate legacy SQLite staff_users table missing pin_hash and pin_lookup_hash
	_ = tdb.Exec("ALTER TABLE staff_users DROP COLUMN pin_hash").Error
	_ = tdb.Exec("ALTER TABLE staff_users DROP COLUMN pin_lookup_hash").Error

	// 1. Create first user without explicit username -> auto migrates & creates
	r1 := execTest(t, app, masterAuthReq("POST", "/api/auth/staff", map[string]interface{}{
		"name":     "Garson Ahmet",
		"role":     "waiter",
		"pin_code": "4321",
	}, mgrTok))
	if r1.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 creating first staff user on legacy table, got %d", r1.StatusCode)
	}

	// 2. Create second user with identical name and no explicit username -> auto-deduplicates username
	r2 := execTest(t, app, masterAuthReq("POST", "/api/auth/staff", map[string]interface{}{
		"name":     "Garson Ahmet",
		"role":     "waiter",
		"pin_code": "4322",
	}, mgrTok))
	if r2.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 creating second staff user with same name, got %d", r2.StatusCode)
	}
	var out2 struct {
		User struct {
			ID       int    `json:"id"`
			Username string `json:"username"`
		} `json:"user"`
	}
	_ = json.NewDecoder(r2.Body).Decode(&out2)
	if out2.User.ID == 0 || out2.User.Username != "garson-ahmet2" {
		t.Fatalf("expected deduplicated username garson-ahmet2, got %+v", out2.User)
	}

	// 3. Duplicate PIN must return 400
	rDupPin := execTest(t, app, masterAuthReq("POST", "/api/auth/staff", map[string]interface{}{
		"name":     "Farklı Garson",
		"role":     "waiter",
		"pin_code": "4321",
	}, mgrTok))
	if rDupPin.StatusCode != http.StatusBadRequest {
		t.Fatalf("expected 400 on duplicate PIN, got %d", rDupPin.StatusCode)
	}

	// 4. Update user PIN via PUT /api/auth/staff/:id must persist
	rUpd := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/auth/staff/%d", out2.User.ID), map[string]interface{}{
		"name":     "Garson Ahmet Yeni",
		"pin_code": "4399",
	}, mgrTok))
	if rUpd.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 updating staff user, got %d", rUpd.StatusCode)
	}
	var updated models.StaffUser
	tdb.First(&updated, out2.User.ID)
	if updated.Name != "Garson Ahmet Yeni" || updated.PinHash == nil || *updated.PinHash == "" {
		t.Fatalf("expected persisted updated name & hashed pin, got name=%q pinHash=%v", updated.Name, updated.PinHash)
	}

	// 5. Create via Master Admin endpoint
	var tenant models.RestaurantTenant
	svc.DBManager.MasterGorm.Where("code = ?", "fatihciftligi").First(&tenant)
	rMaster := execTest(t, app, masterAuthReq("POST", fmt.Sprintf("/api/master/tenants/%d/users", tenant.ID), map[string]interface{}{
		"name":     "Kasa Mehmet",
		"username": "kasamehmet",
		"role":     "cashier",
		"pin_code": "7788",
	}, masterTok))
	if rMaster.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 creating user via master admin, got %d", rMaster.StatusCode)
	}

	// 6. Manager can view decrypted PINs via GET /api/auth/staff while waiter cannot, and DB pin_code stays hashed sentinel
	rListMgr := execTest(t, app, masterAuthReq("GET", "/api/auth/staff", nil, mgrTok))
	if rListMgr.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on GET /api/auth/staff as manager, got %d", rListMgr.StatusCode)
	}
	var mgrUsers []map[string]interface{}
	_ = json.NewDecoder(rListMgr.Body).Decode(&mgrUsers)
	found4399 := false
	for _, u := range mgrUsers {
		if int(u["id"].(float64)) == out2.User.ID {
			if u["pin_code"] != "4399" {
				t.Fatalf("expected manager to see decrypted pin_code=4399, got %v", u["pin_code"])
			}
			found4399 = true
		}
	}
	if !found4399 {
		t.Fatalf("expected updated user in manager staff list")
	}

	waiterTok, _ := middleware.CreateAccessToken(svc.Config, out2.User.ID, "waiter", false, "fatihciftligi", nil)
	rListWaiter := execTest(t, app, masterAuthReq("GET", "/api/auth/staff", nil, waiterTok))
	var waiterUsers []map[string]interface{}
	_ = json.NewDecoder(rListWaiter.Body).Decode(&waiterUsers)
	for _, u := range waiterUsers {
		if _, hasPin := u["pin_code"]; hasPin {
			t.Fatalf("non-manager must not see pin_code in GET /api/auth/staff, got %v", u["pin_code"])
		}
	}

	if !repository.IsHashedPinSentinel(updated.PinCode) {
		t.Fatalf("DB pin_code must stay hashed sentinel, got %q", updated.PinCode)
	}

	// 7. Password change + PIN coexistence on POST /api/auth/login and POST /api/auth/change-password
	rSetPwd := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/auth/staff/%d", out2.User.ID), map[string]interface{}{
		"password": "sifre123 ",
	}, mgrTok))
	if rSetPwd.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 setting password, got %d", rSetPwd.StatusCode)
	}

	// Both new password and existing PIN must log in via /api/auth/login
	for _, secret := range []string{"sifre123", "4399"} {
		rLog := execTest(t, app, masterAuthReq("POST", "/api/auth/login", map[string]interface{}{
			"username": "fatihciftligi",
			"password": secret,
		}, ""))
		if rLog.StatusCode != http.StatusOK {
			t.Fatalf("expected 200 logging in with secret %q after password change, got %d", secret, rLog.StatusCode)
		}
	}

	// Self-service /change-password updates password and keeps login working
	rSelfChg := execTest(t, app, masterAuthReq("POST", "/api/auth/change-password", map[string]interface{}{
		"current_password": "sifre123",
		"new_password":     "yeni9999",
	}, waiterTok))
	if rSelfChg.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /change-password, got %d", rSelfChg.StatusCode)
	}
	rLogNew := execTest(t, app, masterAuthReq("POST", "/api/auth/login", map[string]interface{}{
		"username": "garson-ahmet2",
		"password": "yeni9999",
	}, ""))
	if rLogNew.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 logging in with changed password via username, got %d", rLogNew.StatusCode)
	}

	// Master Admin user list also returns decrypted PIN
	rMasterUsers := execTest(t, app, masterAuthReq("GET", fmt.Sprintf("/api/master/tenants/%d/users", tenant.ID), nil, masterTok))
	if rMasterUsers.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on master tenant users list, got %d", rMasterUsers.StatusCode)
	}
	var masterOut struct {
		Users []map[string]interface{} `json:"users"`
	}
	_ = json.NewDecoder(rMasterUsers.Body).Decode(&masterOut)
	foundMasterPin := false
	for _, u := range masterOut.Users {
		if u["username"] == "kasamehmet" && u["pin_code"] == "7788" {
			foundMasterPin = true
		}
	}
	if !foundMasterPin {
		t.Fatalf("expected master admin to see decrypted PIN 7788 for kasamehmet")
	}
}
