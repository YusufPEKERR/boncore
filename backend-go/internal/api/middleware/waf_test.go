package middleware

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gofiber/fiber/v2"
)

func newTestWAFApp() *fiber.App {
	app := fiber.New()
	app.Use(WAFMiddleware())
	app.All("/*", func(c *fiber.Ctx) error {
		return c.JSON(fiber.Map{"ok": true, "ip": ResolveClientIP(c)})
	})
	return app
}

func TestWAFBlocksAttacksAndAllowsNormalPOSRequests(t *testing.T) {
	app := newTestWAFApp()

	blockedCases := []struct {
		name   string
		method string
		path   string
		body   string
		ua     string
	}{
		{"sqli_query", "GET", "/api/products?q=1%20union%20select%201,2,3", "", "Mozilla/5.0"},
		{"xss_body", "POST", "/api/orders", `{"note":"<script>alert(document.cookie)</script>"}`, "Mozilla/5.0"},
		{"path_traversal", "GET", "/api/../../etc/passwd", "", "Mozilla/5.0"},
		{"sensitive_probe", "GET", "/.env", "", "Mozilla/5.0"},
		{"master_pwd_probe", "GET", "/backend/.master_password", "", "Mozilla/5.0"},
		{"scanner_ua", "GET", "/health", "", "sqlmap/1.7"},
	}

	for _, tc := range blockedCases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("User-Agent", tc.ua)
			req.Header.Set("CF-Connecting-IP", "203.0.113.50")
			resp, err := app.Test(req, -1)
			if err != nil {
				t.Fatalf("app.Test failed: %v", err)
			}
			if resp.StatusCode != http.StatusForbidden {
				t.Fatalf("expected 403 for %s, got %d", tc.name, resp.StatusCode)
			}
		})
	}

	// 6th attack from same IP triggers auto-ban (scanner_ua was strike 6, banned at strike 5)
	// Verify a fresh WAF instance allows legitimate POS payloads with Turkish text cleanly
	legitApp := newTestWAFApp()
	req := httptest.NewRequest("POST", "/api/orders", bytes.NewBufferString(`{"table_name":"Bahçe Masa 5","note":"Az acılı, soğan or 1 adet olsun","items":[{"product_name":"Dana Antrikot"}]}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Mozilla/5.0")
	req.Header.Set("CF-Connecting-IP", "198.51.100.22")
	resp, err := legitApp.Test(req, -1)
	if err != nil {
		t.Fatalf("legit request failed: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for legitimate POS payload, got %d", resp.StatusCode)
	}
	if resp.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("expected nosniff security header")
	}
}
