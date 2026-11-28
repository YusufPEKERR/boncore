package api_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"
	"time"
)

func TestScaleAgentHeartbeatStatusAndIPPreservation(t *testing.T) {
	app, svc := setupTestApp(t)
	defer svc.DBManager.Close()

	testTID := "test_kasa_unit_01"
	testMachineID := "mach-unit-test-999"

	defer func() {
		delReq := newTenantReq(svc, "fatihciftligi", "manager", "DELETE", "/api/scale/terminals/"+testTID, nil)
		_ = execTest(t, app, delReq)
	}()

	// 1. Agent sends initial heartbeat with real LAN IP and machine_id
	hb1 := map[string]interface{}{
		"terminal_id":   testTID,
		"terminal_name": "Test Kasa",
		"machine_id":    testMachineID,
		"local_ip":      "192.168.0.120",
		"version":       "2.4.5",
		"scale_ip":      "192.168.0.15",
		"scale_port":    2004,
		"printers":      []string{"MUTFAK-POS"},
	}
	b1, _ := json.Marshal(hb1)
	req1 := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/heartbeat", bytes.NewReader(b1))
	req1.Header.Set("Content-Type", "application/json")
	resp1 := execTest(t, app, req1)
	if resp1.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on heartbeat 1, got %d", resp1.StatusCode)
	}

	// 2. Transient 127.0.0.1 heartbeat must NOT overwrite good local_ip
	hb2 := map[string]interface{}{
		"terminal_id":   testTID,
		"terminal_name": "Test Kasa",
		"machine_id":    testMachineID,
		"local_ip":      "127.0.0.1",
		"version":       "2.4.5",
	}
	b2, _ := json.Marshal(hb2)
	req2 := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/heartbeat", bytes.NewReader(b2))
	req2.Header.Set("Content-Type", "application/json")
	resp2 := execTest(t, app, req2)
	if resp2.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on heartbeat 2, got %d", resp2.StatusCode)
	}

	// 3. /api/scale/agent/status must return frontend camelCase fields (isOnline, localIp, version)
	statusReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/agent/status?terminal_id="+testTID, nil)
	statusResp := execTest(t, app, statusReq)
	if statusResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /agent/status, got %d", statusResp.StatusCode)
	}
	statusBody, _ := io.ReadAll(statusResp.Body)
	var statusJSON map[string]interface{}
	if err := json.Unmarshal(statusBody, &statusJSON); err != nil {
		t.Fatalf("invalid json from /agent/status: %v", err)
	}
	if isOnline, _ := statusJSON["isOnline"].(bool); !isOnline {
		t.Fatalf("expected isOnline=true, got %+v", statusJSON)
	}
	if gotIP, _ := statusJSON["localIp"].(string); gotIP != "192.168.0.120" {
		t.Fatalf("expected preserved localIp=192.168.0.120, got %q (payload: %+v)", gotIP, statusJSON)
	}
	if gotVer, _ := statusJSON["version"].(string); gotVer != "2.4.5" {
		t.Fatalf("expected version=2.4.5, got %q", gotVer)
	}

	// 4. /api/scale/agent/poll keeps terminal alive and succeeds without pending commands
	pollReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/agent/poll?terminal_id="+testTID, nil)
	pollResp := execTest(t, app, pollReq)
	if pollResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /agent/poll, got %d", pollResp.StatusCode)
	}

	// 5. Heartbeat matching by machine_id updates existing terminal rather than duplicating
	hb3 := map[string]interface{}{
		"terminal_id":   testTID,
		"terminal_name": "Test Kasa",
		"machine_id":    testMachineID,
		"local_ip":      "192.168.0.125",
		"version":       "2.4.5",
	}
	b3, _ := json.Marshal(hb3)
	req3 := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/heartbeat", bytes.NewReader(b3))
	req3.Header.Set("Content-Type", "application/json")
	_ = execTest(t, app, req3)

	termsReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/terminals", nil)
	termsResp := execTest(t, app, termsReq)
	termsBody, _ := io.ReadAll(termsResp.Body)
	var termsJSON struct {
		Terminals []map[string]interface{} `json:"terminals"`
	}
	if err := json.Unmarshal(termsBody, &termsJSON); err != nil {
		t.Fatalf("invalid json from /terminals: %v", err)
	}
	matches := 0
	for _, term := range termsJSON.Terminals {
		if term["id"] == testTID {
			matches++
			if term["local_ip"] != "192.168.0.125" {
				t.Fatalf("expected updated local_ip=192.168.0.125, got %v", term["local_ip"])
			}
			if online, _ := term["is_online"].(bool); !online {
				t.Fatalf("expected terminal to be online")
			}
		}
	}
	if matches != 1 {
		t.Fatalf("expected exactly 1 terminal for %s, got %d", testTID, matches)
	}
}

func TestScaleAgentPrintPollNonNullFieldsAndStaleIPFallback(t *testing.T) {
	app, svc := setupTestApp(t)
	defer svc.DBManager.Close()

	testTID := "test_print_unit_01"
	testMachineID := "mach-print-test-001"
	defer func() {
		delReq := newTenantReq(svc, "fatihciftligi", "manager", "DELETE", "/api/scale/terminals/"+testTID, nil)
		_ = execTest(t, app, delReq)
	}()

	// Register online terminal owning MUTFAK YAZICISI on 192.168.0.120
	hb := map[string]interface{}{
		"terminal_id":   testTID,
		"terminal_name": "Kasa Print Test",
		"machine_id":    testMachineID,
		"local_ip":      "192.168.0.120",
		"version":       "2.5.0",
		"printers":      []string{"MUTFAK YAZICISI"},
	}
	hbBytes, _ := json.Marshal(hb)
	hbReq := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/heartbeat", bytes.NewReader(hbBytes))
	hbReq.Header.Set("Content-Type", "application/json")
	if resp := execTest(t, app, hbReq); resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on heartbeat, got %d", resp.StatusCode)
	}

	// Simulate an agent poll/report cycle alongside POST /api/scale/print with a stale IP prefix
	pollDone := make(chan map[string]interface{}, 1)
	go func() {
		deadline := time.Now().Add(4 * time.Second)
		for time.Now().Before(deadline) {
			pollReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/agent/poll?terminal_id="+testTID, nil)
			pollResp := execTest(t, app, pollReq)
			body, _ := io.ReadAll(pollResp.Body)
			var payload map[string]interface{}
			if err := json.Unmarshal(body, &payload); err == nil {
				if hasCmd, _ := payload["has_command"].(bool); hasCmd {
					// Report back as desktop_app.py would once fields are valid
					rep := map[string]interface{}{
						"req_id":          payload["req_id"],
						"success":         true,
						"message":         "1/1 yazıcıdan çıktı alındı.",
						"restaurant_code": "fatihciftligi",
					}
					repBytes, _ := json.Marshal(rep)
					repReq := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/report", bytes.NewReader(repBytes))
					repReq.Header.Set("Content-Type", "application/json")
					_ = execTest(t, app, repReq)
					pollDone <- payload
					return
				}
			}
			time.Sleep(50 * time.Millisecond)
		}
		pollDone <- nil
	}()

	printBody, _ := json.Marshal(map[string]interface{}{
		"printers": []string{"192.168.1.101::MUTFAK YAZICISI"},
		"raw_text": "TEST FIS",
	})
	printReq := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/print", bytes.NewReader(printBody))
	printReq.Header.Set("Content-Type", "application/json")
	printResp := execTest(t, app, printReq)
	if printResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /api/scale/print, got %d", printResp.StatusCode)
	}
	resBytes, _ := io.ReadAll(printResp.Body)
	var printJSON map[string]interface{}
	if err := json.Unmarshal(resBytes, &printJSON); err != nil {
		t.Fatalf("invalid JSON from /api/scale/print: %v", err)
	}
	if ok, _ := printJSON["success"].(bool); !ok {
		t.Fatalf("expected print success=true with stale IP fallback, got %+v", printJSON)
	}

	pollPayload := <-pollDone
	if pollPayload == nil {
		t.Fatalf("expected agent poll to receive print_receipt command")
	}
	// Regression check: desktop_app.py v2.5.0 calls float(poll_data.get("timeout", 2.5)) and int(poll_data.get("port") or 2004);
	// JSON null values for timeout/ip/port caused TypeError crash in the installed agent.
	if pollPayload["timeout"] == nil {
		t.Fatalf("expected non-nil timeout in poll payload, got %+v", pollPayload)
	}
	if _, ok := pollPayload["timeout"].(float64); !ok {
		t.Fatalf("expected numeric timeout in poll payload, got %T (%v)", pollPayload["timeout"], pollPayload["timeout"])
	}
	if pollPayload["ip"] == nil {
		t.Fatalf("expected non-nil ip in poll payload, got %+v", pollPayload)
	}
	if pollPayload["port"] == nil {
		t.Fatalf("expected non-nil port in poll payload, got %+v", pollPayload)
	}
	if prs, ok := pollPayload["printers"].([]interface{}); !ok || len(prs) != 1 || prs[0] != "MUTFAK YAZICISI" {
		t.Fatalf("expected cleaned printer list [MUTFAK YAZICISI], got %+v", pollPayload["printers"])
	}
}

func TestScaleAgentPollDoesNotHijackOnlineTargetTerminal(t *testing.T) {
	app, svc := setupTestApp(t)
	defer svc.DBManager.Close()

	termA := "test_term_target_a"
	termB := "test_term_other_b"
	defer func() {
		_ = execTest(t, app, newTenantReq(svc, "fatihciftligi", "manager", "DELETE", "/api/scale/terminals/"+termA, nil))
		_ = execTest(t, app, newTenantReq(svc, "fatihciftligi", "manager", "DELETE", "/api/scale/terminals/"+termB, nil))
	}()

	for _, item := range []map[string]interface{}{
		{
			"terminal_id":   termA,
			"terminal_name": "Terminal A",
			"machine_id":    "mach-term-a",
			"local_ip":      "192.168.1.104",
			"version":       "2.5.0",
			"printers":      []string{"Microsoft Print to PDF"},
		},
		{
			"terminal_id":   termB,
			"terminal_name": "Terminal B",
			"machine_id":    "mach-term-b",
			"local_ip":      "192.168.0.120",
			"version":       "2.5.0",
			"printers":      []string{"MUTFAK-POS", "Microsoft Print to PDF"},
		},
	} {
		b, _ := json.Marshal(item)
		req := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/heartbeat", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		if resp := execTest(t, app, req); resp.StatusCode != http.StatusOK {
			t.Fatalf("heartbeat failed for %s: %d", item["terminal_id"], resp.StatusCode)
		}
	}

	bPollResult := make(chan bool, 1)
	doneCh := make(chan struct{})
	go func() {
		defer close(doneCh)
		// Wait briefly until POST /api/scale/print has enqueued the command
		time.Sleep(150 * time.Millisecond)

		// Terminal B polls first — must NOT steal Terminal A's explicit job
		pollBReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/agent/poll?terminal_id="+termB, nil)
		pollBResp := execTest(t, app, pollBReq)
		bodyB, _ := io.ReadAll(pollBResp.Body)
		var payloadB map[string]interface{}
		_ = json.Unmarshal(bodyB, &payloadB)
		hasCmdB, _ := payloadB["has_command"].(bool)
		bPollResult <- hasCmdB

		// Now Terminal A polls and handles its own command
		deadline := time.Now().Add(4 * time.Second)
		for time.Now().Before(deadline) {
			pollAReq := newTenantReq(svc, "fatihciftligi", "manager", "GET", "/api/scale/agent/poll?terminal_id="+termA, nil)
			pollAResp := execTest(t, app, pollAReq)
			bodyA, _ := io.ReadAll(pollAResp.Body)
			var payloadA map[string]interface{}
			if err := json.Unmarshal(bodyA, &payloadA); err == nil {
				if hasCmdA, _ := payloadA["has_command"].(bool); hasCmdA {
					rep, _ := json.Marshal(map[string]interface{}{
						"req_id":          payloadA["req_id"],
						"success":         true,
						"restaurant_code": "fatihciftligi",
					})
					repReq := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/agent/report", bytes.NewReader(rep))
					repReq.Header.Set("Content-Type", "application/json")
					_ = execTest(t, app, repReq)
					return
				}
			}
			time.Sleep(50 * time.Millisecond)
		}
	}()

	printBody, _ := json.Marshal(map[string]interface{}{
		"terminal_id": termA,
		"printers":    []string{"192.168.1.104::Microsoft Print to PDF"},
		"raw_text":    "TARGET A ONLY",
	})
	printReq := newTenantReq(svc, "fatihciftligi", "manager", "POST", "/api/scale/print", bytes.NewReader(printBody))
	printReq.Header.Set("Content-Type", "application/json")
	printResp := execTest(t, app, printReq)
	if printResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 on /api/scale/print, got %d", printResp.StatusCode)
	}
	<-doneCh
	if <-bPollResult {
		t.Fatalf("expected online Terminal B NOT to hijack job targeted at online Terminal A")
	}
}
