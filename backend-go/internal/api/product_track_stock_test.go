package api_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/boncore/pos-backend/internal/api/middleware"
	"github.com/boncore/pos-backend/internal/models"
)

func TestProductTrackStockToggle(t *testing.T) {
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
	tdb, err := svc.DBManager.GetTenantDB("fatihciftligi")
	if err != nil {
		t.Fatalf("GetTenantDB failed: %v", err)
	}

	cat := models.Category{Name: "STOK TEST KAT", ShowInPos: true}
	if err := tdb.Create(&cat).Error; err != nil {
		t.Fatalf("create category failed: %v", err)
	}

	// 1. Create product with track_stock = false -> no stock card created, order does not fail or create stock
	rUntracked := execTest(t, app, masterAuthReq("POST", "/api/products/items", map[string]interface{}{
		"category_id":          cat.ID,
		"name":                 "Takipsiz Çorba",
		"base_price":           90,
		"unit":                 "PORSİYON",
		"track_stock":          false,
		"stock_quantity":       5,
		"allow_negative_stock": true,
	}, mgrTok))
	if rUntracked.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 creating untracked product, got %d", rUntracked.StatusCode)
	}
	var resUntracked struct {
		ProductID int `json:"product_id"`
	}
	_ = json.NewDecoder(rUntracked.Body).Decode(&resUntracked)

	var ingCount int64
	tdb.Model(&models.Ingredient{}).Where("LOWER(name) = LOWER(?)", "Takipsiz Çorba").Count(&ingCount)
	if ingCount != 0 {
		t.Fatalf("expected no ingredient created when track_stock=false, got count=%d", ingCount)
	}

	// Verify /api/products/categories returns track_stock=false and stock_quantity=null
	rCats := execTest(t, app, masterAuthReq("GET", "/api/products/categories?all=true", nil, mgrTok))
	if rCats.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /api/products/categories, got %d", rCats.StatusCode)
	}
	var cats []map[string]interface{}
	_ = json.NewDecoder(rCats.Body).Decode(&cats)
	foundUntracked := false
	for _, c := range cats {
		prods, _ := c["products"].([]interface{})
		for _, rawP := range prods {
			p, _ := rawP.(map[string]interface{})
			if int(p["id"].(float64)) == resUntracked.ProductID {
				foundUntracked = true
				if p["track_stock"] != false {
					t.Fatalf("expected track_stock=false in API output, got %v", p["track_stock"])
				}
				if p["stock_quantity"] != nil {
					t.Fatalf("expected stock_quantity=nil when track_stock=false, got %v", p["stock_quantity"])
				}
				if p["has_stock_tracking"] != false {
					t.Fatalf("expected has_stock_tracking=false, got %v", p["has_stock_tracking"])
				}
			}
		}
	}
	if !foundUntracked {
		t.Fatalf("untracked product not returned in /api/products/categories")
	}

	// Order untracked product -> succeeds without creating stock card
	rOrd := execTest(t, app, masterAuthReq("POST", "/api/orders/create", map[string]interface{}{
		"order_type": "takeaway",
		"items":      []map[string]interface{}{{"product_id": resUntracked.ProductID, "quantity": 2}},
	}, mgrTok))
	if rOrd.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 ordering untracked product, got %d", rOrd.StatusCode)
	}
	tdb.Model(&models.Ingredient{}).Where("LOWER(name) = LOWER(?)", "Takipsiz Çorba").Count(&ingCount)
	if ingCount != 0 {
		t.Fatalf("expected no stock card created on order when track_stock=false, got %d", ingCount)
	}

	// 2. Enable track_stock = true with stock_quantity = 10 -> stock saved, visible, and deducted on order
	rUpd := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/products/items/%d", resUntracked.ProductID), map[string]interface{}{
		"track_stock":    true,
		"stock_quantity": 10,
		"unit":           "Adet",
	}, mgrTok))
	if rUpd.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 enabling track_stock, got %d", rUpd.StatusCode)
	}

	rOrd2 := execTest(t, app, masterAuthReq("POST", "/api/orders/create", map[string]interface{}{
		"order_type": "takeaway",
		"items":      []map[string]interface{}{{"product_id": resUntracked.ProductID, "quantity": 3}},
	}, mgrTok))
	if rOrd2.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 ordering tracked product, got %d", rOrd2.StatusCode)
	}

	var ing models.Ingredient
	if err := tdb.Where("LOWER(name) = LOWER(?)", "Takipsiz Çorba").First(&ing).Error; err != nil {
		t.Fatalf("expected tracked ingredient created, err=%v", err)
	}
	if ing.CurrentStock != 7 {
		t.Fatalf("expected remaining stock 7 after ordering 3 from 10, got %v", ing.CurrentStock)
	}

	// 3. Turn track_stock back OFF -> future orders must leave ingredient stock untouched (7) and hide stock_quantity
	rOff := execTest(t, app, masterAuthReq("PUT", fmt.Sprintf("/api/products/items/%d", resUntracked.ProductID), map[string]interface{}{
		"track_stock": false,
	}, mgrTok))
	if rOff.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 disabling track_stock, got %d", rOff.StatusCode)
	}
	rOrd3 := execTest(t, app, masterAuthReq("POST", "/api/orders/create", map[string]interface{}{
		"order_type": "takeaway",
		"items":      []map[string]interface{}{{"product_id": resUntracked.ProductID, "quantity": 2}},
	}, mgrTok))
	if rOrd3.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 ordering re-disabled product, got %d", rOrd3.StatusCode)
	}
	tdb.First(&ing, ing.ID)
	if ing.CurrentStock != 7 {
		t.Fatalf("expected stock untouched at 7 when track_stock turned off, got %v", ing.CurrentStock)
	}
}
