package middleware

import (
	"log"
	"net"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
)

// ResolveClientIP extracts the real end-user IP behind local Vite proxy and Cloudflare.
// Only trusts forwarded headers when the direct socket peer is loopback or a known Cloudflare edge IP.
func ResolveClientIP(c *fiber.Ctx) string {
	directIP := strings.TrimSpace(c.IP())
	if !isTrustedProxyIP(directIP) {
		return directIP
	}

	if cfIP := parseValidIP(c.Get("CF-Connecting-IP")); cfIP != "" {
		return cfIP
	}
	if xff := strings.TrimSpace(c.Get("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		// Walk left-to-right to pick the first valid non-proxy client address
		for _, part := range parts {
			if candidate := parseValidIP(part); candidate != "" && !isTrustedProxyIP(candidate) {
				return candidate
			}
		}
		if len(parts) > 0 {
			if fallback := parseValidIP(parts[0]); fallback != "" {
				return fallback
			}
		}
	}
	if realIP := parseValidIP(c.Get("X-Real-IP")); realIP != "" {
		return realIP
	}
	return directIP
}

func parseValidIP(raw string) string {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" {
		return ""
	}
	if ip := net.ParseIP(cleaned); ip != nil {
		return ip.String()
	}
	return ""
}

var cloudflareCIDRs = func() []*net.IPNet {
	rawCIDRs := []string{
		"127.0.0.0/8",
		"::1/128",
		// Official Cloudflare IPv4
		"173.245.48.0/20",
		"103.21.244.0/22",
		"103.22.200.0/22",
		"103.31.4.0/22",
		"141.101.64.0/18",
		"108.162.192.0/18",
		"190.93.240.0/20",
		"188.114.96.0/20",
		"197.234.240.0/22",
		"198.41.128.0/17",
		"162.158.0.0/15",
		"104.16.0.0/13",
		"104.24.0.0/14",
		"172.64.0.0/13",
		"131.0.72.0/22",
		// Official Cloudflare IPv6
		"2400:cb00::/32",
		"2606:4700::/32",
		"2803:f800::/32",
		"2405:b500::/32",
		"2405:8100::/32",
		"2a06:98c0::/29",
		"2c0f:f248::/32",
	}
	nets := make([]*net.IPNet, 0, len(rawCIDRs))
	for _, cidr := range rawCIDRs {
		if _, ipNet, err := net.ParseCIDR(cidr); err == nil {
			nets = append(nets, ipNet)
		}
	}
	return nets
}()

func isTrustedProxyIP(rawIP string) bool {
	ip := net.ParseIP(strings.TrimSpace(rawIP))
	if ip == nil {
		return false
	}
	for _, n := range cloudflareCIDRs {
		if n.Contains(ip) {
			return true
		}
	}
	return false
}

var (
	badScannerUARegex = regexp.MustCompile(`(?i)\b(sqlmap|nikto|nmap|masscan|zgrab|gobuster|dirbuster|feroxbuster|wpscan|acunetix|nessus|hydra|nuclei|havij)\b|libwww-perl`)

	pathTraversalRegex = regexp.MustCompile(`(?i)(\.\./|\.\.\\|%2e%2e%2f|%2e%2e/|\.\.%2f|%2e%2e%5c)`)

	sensitiveProbePathRegex = regexp.MustCompile(`(?i)(^|/)\.(env|git|svn|hg|htaccess|htpasswd|master_password|auth_secret|ds_store)(/|$)|^/(wp-login|wp-admin|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|adminer|cgi-bin|vendor/phpunit|actuator)|(\.(php|asp|aspx|jsp|cgi|sql|bak|swp)|/etc/passwd|/proc/self)$`)

	sqliRegex = regexp.MustCompile(`(?i)(\bunion\s+(all\s+)?select\b|\binformation_schema\b|\b(pg_sleep|sleep|benchmark)\s*\(\s*\d+|\bwaitfor\s+delay\b|\binto\s+(outfile|dumpfile)\b|\bxp_cmdshell\b|\bload_file\s*\(|('\s*or\s*'?\d+'?\s*=\s*'?\d+|"\s*or\s*"?\d+"?\s*=\s*"?\d+|\bor\s+1\s*=\s*1\s*(--|#))|;\s*(drop|truncate|alter)\s+(table|database)\b)`)

	xssRegex = regexp.MustCompile(`(?i)(<\s*script\b|<\s*/\s*script\s*>|\bjavascript\s*:|\bvbscript\s*:|\bon(error|load|mouseover|focus|click)\s*=|\bdocument\.cookie\b)`)

	rceRegex = regexp.MustCompile(`(?i)(\$\{jndi:|;\s*(cat|wget|curl|nc|bash|powershell|cmd\.exe)\s+|\|\s*(cat|sh|bash)\s+/|\$\(\s*(whoami|id|uname|cat)\s*\))`)
)

type wafEntry struct {
	count     int
	windowEnd time.Time
}

type wafState struct {
	mu           sync.Mutex
	rateBuckets  map[string]*wafEntry
	authBuckets  map[string]*wafEntry
	strikeCounts map[string]*wafEntry
	bannedUntil  map[string]time.Time
}

func newWAFState() *wafState {
	return &wafState{
		rateBuckets:  make(map[string]*wafEntry),
		authBuckets:  make(map[string]*wafEntry),
		strikeCounts: make(map[string]*wafEntry),
		bannedUntil:  make(map[string]time.Time),
	}
}

func (w *wafState) isBanned(ip string, now time.Time) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	until, ok := w.bannedUntil[ip]
	if !ok {
		return false
	}
	if now.After(until) {
		delete(w.bannedUntil, ip)
		return false
	}
	return true
}

func (w *wafState) recordStrike(ip string, now time.Time) bool {
	w.mu.Lock()
	defer w.mu.Unlock()

	if len(w.strikeCounts) > 4096 {
		for k, v := range w.strikeCounts {
			if now.After(v.windowEnd) {
				delete(w.strikeCounts, k)
			}
		}
	}
	entry, ok := w.strikeCounts[ip]
	if !ok || now.After(entry.windowEnd) {
		w.strikeCounts[ip] = &wafEntry{count: 1, windowEnd: now.Add(2 * time.Minute)}
		return false
	}
	entry.count++
	if entry.count >= 5 {
		w.bannedUntil[ip] = now.Add(15 * time.Minute)
		delete(w.strikeCounts, ip)
		return true
	}
	return false
}

func (w *wafState) checkRate(buckets map[string]*wafEntry, key string, limit int, window time.Duration, now time.Time) bool {
	w.mu.Lock()
	defer w.mu.Unlock()

	if len(buckets) > 4096 {
		for k, v := range buckets {
			if now.After(v.windowEnd) {
				delete(buckets, k)
			}
		}
	}
	entry, ok := buckets[key]
	if !ok || now.After(entry.windowEnd) {
		buckets[key] = &wafEntry{count: 1, windowEnd: now.Add(window)}
		return true
	}
	entry.count++
	return entry.count <= limit
}

// WAFMiddleware enforces security response headers, scanner/OWASP signature blocking,
// real-IP rate limiting, and automatic temporary IP banning while keeping POS bridge/WS flows unaffected.
func WAFMiddleware() fiber.Handler {
	state := newWAFState()

	return func(c *fiber.Ctx) error {
		// Security response headers
		c.Set("X-Content-Type-Options", "nosniff")
		c.Set("X-Frame-Options", "SAMEORIGIN")
		c.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		c.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")

		method := strings.ToUpper(c.Method())
		switch method {
		case fiber.MethodGet, fiber.MethodPost, fiber.MethodPut, fiber.MethodPatch, fiber.MethodDelete, fiber.MethodOptions, fiber.MethodHead:
		default:
			return c.Status(fiber.StatusMethodNotAllowed).JSON(fiber.Map{"detail": "İzin verilmeyen HTTP metodu."})
		}

		clientIP := ResolveClientIP(c)
		now := time.Now()
		path := c.Path()

		// Reject banned external IPs immediately (never ban loopback)
		if clientIP != "127.0.0.1" && clientIP != "::1" && state.isBanned(clientIP, now) {
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Güvenlik duvarı (WAF): IP adresiniz geçici olarak engellendi."})
		}

		// User-Agent scanner check
		ua := c.Get("User-Agent")
		if ua != "" && badScannerUARegex.MatchString(ua) {
			banned := state.recordStrike(clientIP, now)
			log.Printf("[WAF BLOCK] scanner_ua ip=%s method=%s path=%s ua=%q banned=%v", clientIP, method, path, ua, banned)
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Güvenlik duvarı tarafından engellendi."})
		}

		// URI & Query path traversal / probe checks
		rawURI := string(c.Request().URI().RequestURI())
		decodedURI, err := url.QueryUnescape(rawURI)
		if err != nil {
			decodedURI = rawURI
		}

		if pathTraversalRegex.MatchString(rawURI) || pathTraversalRegex.MatchString(decodedURI) {
			banned := state.recordStrike(clientIP, now)
			log.Printf("[WAF BLOCK] path_traversal ip=%s method=%s uri=%q banned=%v", clientIP, method, path, banned)
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Geçersiz yol isteği (WAF)."})
		}

		if sensitiveProbePathRegex.MatchString(path) {
			banned := state.recordStrike(clientIP, now)
			log.Printf("[WAF BLOCK] sensitive_probe ip=%s method=%s path=%q banned=%v", clientIP, method, path, banned)
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Erişim reddedildi (WAF)."})
		}

		if rule := matchPayloadSignature(decodedURI); rule != "" {
			banned := state.recordStrike(clientIP, now)
			log.Printf("[WAF BLOCK] %s_query ip=%s method=%s path=%q banned=%v", rule, clientIP, method, path, banned)
			return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Zararlı istek deseni tespit edildi (WAF)."})
		}

		// Inspect non-multipart request bodies (skip binary uploads / backups / setup downloads)
		ct := strings.ToLower(c.Get("Content-Type"))
		if !strings.Contains(ct, "multipart/form-data") && len(c.Body()) > 0 && len(c.Body()) <= 256*1024 {
			bodyStr := string(c.Body())
			if rule := matchPayloadSignature(bodyStr); rule != "" {
				banned := state.recordStrike(clientIP, now)
				log.Printf("[WAF BLOCK] %s_body ip=%s method=%s path=%q banned=%v", rule, clientIP, method, path, banned)
				return c.Status(fiber.StatusForbidden).JSON(fiber.Map{"detail": "Zararlı içerik güvenlik duvarı tarafından engellendi (WAF)."})
			}
		}

		// Exempt hardware bridge polling, WebSockets, and /health from strict global rate limit
		isBridgeOrWS := strings.HasPrefix(path, "/api/scale/agent/") || strings.HasPrefix(path, "/ws/") || path == "/health"
		if !isBridgeOrWS && clientIP != "127.0.0.1" && clientIP != "::1" {
			if strings.HasSuffix(path, "/api/auth/login") || strings.HasSuffix(path, "/api/master/login") {
				if !state.checkRate(state.authBuckets, clientIP, 30, time.Minute, now) {
					log.Printf("[WAF RATE] auth_limit ip=%s path=%s", clientIP, path)
					return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"detail": "Çok fazla giriş denemesi. Lütfen 1 dakika sonra tekrar deneyin."})
				}
			}
			if !state.checkRate(state.rateBuckets, clientIP, 300, 10*time.Second, now) {
				log.Printf("[WAF RATE] global_limit ip=%s path=%s", clientIP, path)
				return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{"detail": "İstek hız sınırı aşıldı. Lütfen kısa süre sonra tekrar deneyin."})
			}
		}

		return c.Next()
	}
}

func matchPayloadSignature(s string) string {
	if s == "" {
		return ""
	}
	if sqliRegex.MatchString(s) {
		return "sqli"
	}
	if xssRegex.MatchString(s) {
		return "xss"
	}
	if rceRegex.MatchString(s) {
		return "rce"
	}
	return ""
}
