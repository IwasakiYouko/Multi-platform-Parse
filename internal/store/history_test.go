package store

import (
	"bytes"
	"errors"
	"testing"
	"time"
)

func TestConfigHistoryRevisionConflictAndElevation(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	cfg, rev1 := st.ConfigWithRevision()
	if rev1 < 1 {
		t.Fatalf("expected initial revision >= 1, got %d", rev1)
	}

	cfg.Policy.CooldownSeconds = 99
	p := cfg.Platforms["bilibili"]
	p.Cookie = "SESSDATA=secret-history-cookie"
	cfg.Platforms["bilibili"] = p

	rev2, err := st.SaveConfigWithMeta(cfg, rev1, "admin", "更新冷却与B站Cookie")
	if err != nil {
		t.Fatal(err)
	}
	if rev2 <= rev1 {
		t.Fatalf("expected revision to increment: rev1=%d rev2=%d", rev1, rev2)
	}

	// Verify config_history stores encrypted payload, not plaintext cookie.
	var enc []byte
	if err = st.DB().QueryRow("SELECT payload FROM config_history WHERE revision=?", rev2).Scan(&enc); err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(enc, []byte("secret-history-cookie")) {
		t.Fatal("config_history stored secret cookie in plaintext")
	}

	// Optimistic lock conflict on stale expectedRevision.
	cfg.Policy.CooldownSeconds = 10
	if _, err = st.SaveConfigWithMeta(cfg, rev1, "admin", "stale write"); !errors.Is(err, ErrConfigConflict) {
		t.Fatalf("expected ErrConfigConflict, got %v", err)
	}

	// History list and snapshot restore.
	hist, err := st.ListConfigHistory(10)
	if err != nil || len(hist) < 2 {
		t.Fatalf("expected at least 2 history items, got %d err=%v", len(hist), err)
	}
	if hist[0].Revision != rev2 || hist[0].Summary != "更新冷却与B站Cookie" {
		t.Fatalf("unexpected latest history entry: %+v", hist[0])
	}
	restored, err := st.GetConfigSnapshot(rev1)
	if err != nil {
		t.Fatal(err)
	}
	if restored.Policy.CooldownSeconds != 30 || restored.Platforms["bilibili"].Cookie != "" {
		t.Fatalf("unexpected restored snapshot: cooldown=%d cookie=%q", restored.Policy.CooldownSeconds, restored.Platforms["bilibili"].Cookie)
	}

	// Session elevation (Sudo Mode) & manual lock.
	if err = st.ResetAdmin("admin", "strong-admin-pass"); err != nil {
		t.Fatal(err)
	}
	acc, err := st.Authenticate("admin", "strong-admin-pass")
	if err != nil {
		t.Fatal(err)
	}
	token, _, err := st.NewSession(acc)
	if err != nil {
		t.Fatal(err)
	}
	sess, err := st.Session(token)
	if err != nil || !sess.ElevatedUntil.IsZero() {
		t.Fatalf("new session must not be elevated: %+v err=%v", sess, err)
	}
	until, err := st.ElevateSession(token, 10*time.Minute)
	if err != nil || !until.After(time.Now().Add(9*time.Minute)) {
		t.Fatalf("elevate failed: until=%v err=%v", until, err)
	}
	sess, err = st.Session(token)
	if err != nil || sess.ElevatedUntil.IsZero() {
		t.Fatalf("elevated session not persisted: %+v err=%v", sess, err)
	}
	if err = st.LockSession(token); err != nil {
		t.Fatal(err)
	}
	sess, err = st.Session(token)
	if err != nil || !sess.ElevatedUntil.IsZero() {
		t.Fatalf("locked session remained elevated: %+v err=%v", sess, err)
	}
}
