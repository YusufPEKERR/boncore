package main

import (
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/boncore/pos-backend/internal/api"
	"github.com/boncore/pos-backend/internal/api/middleware"
	"github.com/boncore/pos-backend/internal/config"
	"github.com/boncore/pos-backend/internal/models"
	"github.com/boncore/pos-backend/internal/repository"
	"github.com/boncore/pos-backend/internal/service"
	"github.com/boncore/pos-backend/internal/ws"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/compress"
	"github.com/gofiber/fiber/v2/middleware/cors"
	"github.com/gofiber/fiber/v2/middleware/logger"
	"github.com/gofiber/fiber/v2/middleware/recover"
)

func main() {
	cfg := config.Load()

	// Initialize PostgreSQL Connection Pool & Multi-Tenant Repository Manager
	dbManager, err := repository.NewDatabaseManager(cfg)
	if err != nil {
		log.Printf("[WARN] Veritabani havuzu baslatilirken uyari: %v", err)
	}
	defer dbManager.Close()

	// Initialize Real-Time Redis Pub/Sub + WebSocket Hub Engine (ADIM 3)
	wsHub := ws.NewHub(cfg.RedisURL)
	defer wsHub.Close()

	// Initialize Domain Services
	services := service.NewServices(cfg, dbManager, wsHub)
	if services.Scheduler != nil {
		services.Scheduler.Start()
		defer services.Scheduler.Stop()
	}

	// Trusted Cloudflare IPv4/IPv6 + Loopback ranges so CF-Connecting-IP cannot be spoofed
	trustedProxies := []string{
		"127.0.0.1", "::1",
		"173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
		"141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
		"197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
		"104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
		"2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32",
		"2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
	}

	// Initialize Fiber v2 Engine with FastAPI-compatible JSON ErrorHandler (`{"detail": "..."}`)
	app := fiber.New(fiber.Config{
		AppName:                 cfg.AppName,
		DisableStartupMessage:   false,
		StrictRouting:           false, // Trailing slash (/api/settings vs /api/settings/) 307 redirect olmadan çalışır
		BodyLimit:               50 * 1024 * 1024,
		EnableTrustedProxyCheck: true,
		TrustedProxies:          trustedProxies,
		ProxyHeader:             "CF-Connecting-IP",
		ErrorHandler: func(c *fiber.Ctx, err error) error {
			code := fiber.StatusInternalServerError
			var e *fiber.Error
			if errors.As(err, &e) {
				code = e.Code
			}
			return c.Status(code).JSON(models.FastAPIErrorResponse{
				Detail: err.Error(),
			})
		},
	})

	// Crash-Free Recovery, Canonical HTTPS Redirect, Security Headers, WAF & Request Logging Middleware
	app.Use(recover.New(recover.Config{
		EnableStackTrace: true,
	}))
	app.Use(func(c *fiber.Ctx) error {
		if cfg.Env == "production" {
			host := strings.ToLower(strings.TrimSpace(c.Hostname()))
			isLocal := host == "localhost" || host == "127.0.0.1" || host == "::1" || host == ""
			if !isLocal && c.Path() != "/health" {
				isHttpForwarded := strings.EqualFold(c.Get("X-Forwarded-Proto"), "http")
				isWwwHost := strings.HasPrefix(host, "www.")
				if isHttpForwarded || isWwwHost {
					canonicalBase := strings.TrimRight(cfg.PublicBaseURL, "/")
					if canonicalBase == "" {
						canonicalBase = "https://" + strings.TrimPrefix(host, "www.")
					}
					status := fiber.StatusMovedPermanently
					if c.Method() != fiber.MethodGet && c.Method() != fiber.MethodHead {
						status = fiber.StatusPermanentRedirect
					}
					return c.Redirect(canonicalBase+c.OriginalURL(), status)
				}
			}
		}

		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("X-Frame-Options", "SAMEORIGIN")
		c.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		c.Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' ws: wss: http://127.0.0.1:9099 http://localhost:9099 http://127.0.0.1:* http://localhost:* https:; media-src 'self' data: blob:; frame-ancestors 'self'; object-src 'none'; base-uri 'self'")
		if cfg.Env == "production" || c.Protocol() == "https" || strings.EqualFold(c.Get("X-Forwarded-Proto"), "https") {
			c.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
		return c.Next()
	})
	app.Use(middleware.WAFMiddleware())
	app.Use(logger.New())

	// High-Performance Gzip / Brotli Compression Middleware
	app.Use(compress.New(compress.Config{
		Level: compress.LevelBestSpeed,
	}))

	// CORS Configuration (strict origin in production, configurable via CORS_ALLOW_ORIGINS)
	app.Use(cors.New(cors.Config{
		AllowOrigins:     cfg.CORSAllowOrigins,
		AllowMethods:     "GET,POST,PUT,DELETE,OPTIONS,PATCH",
		AllowHeaders:     "Origin,Content-Type,Accept,Authorization,X-Restaurant-Code,X-Tenant-Code,X-User-Role,X-Idempotency-Key,X-Agent-Key",
		AllowCredentials: false,
	}))

	// Register All REST & WebSocket Routes
	api.RegisterRoutes(app, services)

	// Optional Production Single-Binary Frontend Serving (SERVE_FRONTEND=true)
	if cfg.ServeFrontend {
		mountFrontendStatic(app, cfg.FrontendDistDir)
	}

	// Graceful Shutdown Channel
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, os.Interrupt, syscall.SIGTERM)

	go func() {
		listenAddr := fmt.Sprintf("%s:%s", cfg.Host, cfg.Port)
		log.Printf("[BonCore Go Engine] Listening on http://%s", listenAddr)
		if err := app.Listen(listenAddr); err != nil {
			log.Fatalf("[FATAL] Fiber server error: %v", err)
		}
	}()

	<-quit
	log.Println("[BonCore Go Engine] Shutting down gracefully...")
	_ = app.Shutdown()
}

func mountFrontendStatic(app *fiber.App, distDir string) {
	absDist, err := filepath.Abs(distDir)
	if err != nil {
		log.Printf("[WARN] Frontend dist path error: %v", err)
		return
	}
	indexFile := filepath.Join(absDist, "index.html")
	if _, err := os.Stat(indexFile); err != nil {
		log.Printf("[WARN] SERVE_FRONTEND=true ancak %s bulunamadi.", indexFile)
		return
	}

	log.Printf("[BonCore Go Engine] Serving production frontend statically from %s", absDist)

	// Immutable long-term cache for Vite hashed assets (/assets/*)
	app.Static("/assets", filepath.Join(absDist, "assets"), fiber.Static{
		Compress:      true,
		CacheDuration: 10 * time.Minute,
		MaxAge:        31536000,
		ModifyResponse: func(c *fiber.Ctx) error {
			c.Set("Cache-Control", "public, max-age=31536000, immutable")
			return nil
		},
	})

	// Root static files (icons, favicon, manifest, sw.js)
	app.Static("/", absDist, fiber.Static{
		Compress: true,
		Index:    "index.html",
		ModifyResponse: func(c *fiber.Ctx) error {
			p := c.Path()
			if p == "/" || p == "/index.html" || p == "/sw.js" || p == "/manifest.json" {
				c.Set("Cache-Control", "no-store, no-cache, must-revalidate")
			} else {
				c.Set("Cache-Control", "public, max-age=86400")
			}
			return nil
		},
	})

	// SPA Fallback for client-side routes (never swallow /api, /ws, or /static)
	app.Get("/*", func(c *fiber.Ctx) error {
		p := c.Path()
		if strings.HasPrefix(p, "/api") || strings.HasPrefix(p, "/ws") || strings.HasPrefix(p, "/static") {
			return fiber.ErrNotFound
		}
		c.Set("Cache-Control", "no-store, no-cache, must-revalidate")
		return c.SendFile(indexFile)
	})
}
