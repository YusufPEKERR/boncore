package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestMasterPasswordPersistsAcrossLoads(t *testing.T) {
	t.Setenv("BONCORE_MASTER_PASSWORD", "")
	t.Setenv("BONCORE_SECRET_KEY", "")
	t.Setenv("BONCORE_ENV", "development")

	tmp := t.TempDir()
	backendDir := filepath.Join(tmp, "backend")
	if err := os.MkdirAll(backendDir, 0755); err != nil {
		t.Fatal(err)
	}
	origWD, _ := os.Getwd()
	if err := os.Chdir(tmp); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chdir(origWD) }()

	// Persist an explicit password and verify repeated Load() calls return it identically.
	if err := os.WriteFile(filepath.Join(backendDir, ".master_password"), []byte("CustomTest:58\n"), 0600); err != nil {
		t.Fatal(err)
	}

	cfg1 := Load()
	cfg2 := Load()
	if cfg1.MasterAdminPassword != "CustomTest:58" || cfg2.MasterAdminPassword != "CustomTest:58" {
		t.Fatalf("expected persisted MasterAdminPassword=CustomTest:58 across loads, got %q / %q", cfg1.MasterAdminPassword, cfg2.MasterAdminPassword)
	}

	// Environment variable must override persisted file when explicitly provided.
	t.Setenv("BONCORE_MASTER_PASSWORD", "EnvOverridePass123!")
	cfg3 := Load()
	if cfg3.MasterAdminPassword != "EnvOverridePass123!" {
		t.Fatalf("expected env override, got %q", cfg3.MasterAdminPassword)
	}
}
