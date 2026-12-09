package jobs

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"multiparse/internal/media"
	"multiparse/internal/model"
	"multiparse/internal/store"
)

func TestQueuedTaskUsesLatestConfigAndCookieChangeInvalidatesCache(t *testing.T) {
	s := cacheService(t)

	// Limit concurrency to 1 so the second task waits in queue while config changes.
	cfg := s.st.Config()
	cfg.Media.Concurrency = 1
	cfg.Policy.CooldownSeconds = 0
	if err := s.st.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}

	firstStarted := make(chan struct{})
	releaseFirst := make(chan struct{})
	secondDone := make(chan model.Config, 1)

	s.resolve = func(ctx context.Context, c model.Config, raw string) (*model.ParseResult, error) {
		if strings.Contains(raw, "BV1First0001") {
			close(firstStarted)
			select {
			case <-releaseFirst:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		} else {
			secondDone <- c
		}
		return &model.ParseResult{
			Platform:  "bilibili",
			SourceURL: raw,
			Title:     "ok",
			Type:      "article",
			Content:   "body",
		}, nil
	}
	s.prepare = func(_ context.Context, _ model.Config, _ model.ParseResult, _ string) ([]model.Artifact, error) {
		return nil, nil
	}

	if _, err := s.Submit(context.Background(), model.Target{}, "https://www.bilibili.com/video/BV1First0001"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-firstStarted:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for first task to enter resolver")
	}

	// Queue second task BEFORE updating config.
	if _, err := s.Submit(context.Background(), model.Target{}, "https://www.bilibili.com/video/BV1Second002"); err != nil {
		t.Fatal(err)
	}

	// Update config while second task is queued.
	old := s.st.Config()
	next := s.st.Config()
	next.Media.Quality = 2160
	p := next.Platforms["bilibili"]
	p.Cookie = "SESSDATA=fresh-live-cookie"
	next.Platforms["bilibili"] = p
	if err := s.st.SaveConfig(next); err != nil {
		t.Fatal(err)
	}
	s.Reconfigure(old, next)
	close(releaseFirst)

	select {
	case seen := <-secondDone:
		if seen.Media.Quality != 2160 || seen.Platforms["bilibili"].Cookie != "SESSDATA=fresh-live-cookie" {
			t.Fatalf("queued task received stale config: quality=%d cookie=%q", seen.Media.Quality, seen.Platforms["bilibili"].Cookie)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for queued task")
	}

	// Seed a bilibili cache entry and verify changing bilibili cookie invalidates it immediately.
	key := strings.Repeat("f", 64)
	entry := seedCache(t, s, key, time.Now())
	before := s.st.Config()
	after := s.st.Config()
	bp := after.Platforms["bilibili"]
	bp.Cookie = "SESSDATA=rotated-cookie"
	after.Platforms["bilibili"] = bp
	if err := s.st.SaveConfig(after); err != nil {
		t.Fatal(err)
	}
	effects := s.ReconfigureWithReport(before, after)
	if len(effects) == 0 {
		t.Fatal("expected reconfigure report for cookie cache invalidation")
	}
	if _, err := os.Stat(entry.Files[0].Path); !os.IsNotExist(err) {
		t.Fatalf("stale bilibili cache file survived cookie update: %v", err)
	}
	if got, _ := s.st.GetCache(key); got != nil {
		t.Fatalf("stale bilibili cache row survived cookie update: %+v", got)
	}
}

func TestMaxDiskBytesShrinkEvictsOldestCacheEntriesImmediately(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(filepath.Join(root, "data"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	mediaDir := filepath.Join(root, "media")
	keyOld := strings.Repeat("1", 64)
	keyNew := strings.Repeat("2", 64)

	// Pre-populate cache files so media.New accounts their real disk sizes cleanly.
	makeFile := func(key string, size int) string {
		dir := filepath.Join(mediaDir, key)
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		p := filepath.Join(dir, "blob.jpg")
		if err := os.WriteFile(p, make([]byte, size), 0600); err != nil {
			t.Fatal(err)
		}
		return p
	}
	pOld := makeFile(keyOld, 4096)
	pNew := makeFile(keyNew, 4096)

	now := time.Now().UTC()
	if err = st.PutCache(model.CacheEntry{
		Key: keyOld, Platform: "bilibili", URL: "https://www.bilibili.com/video/BV1Old000001",
		Files:     []model.Artifact{{Kind: "image", Path: pOld, Size: 4096}},
		CreatedAt: now.Add(-2 * time.Hour), ExpiresAt: now.Add(22 * time.Hour),
	}); err != nil {
		t.Fatal(err)
	}
	if err = st.PutCache(model.CacheEntry{
		Key: keyNew, Platform: "bilibili", URL: "https://www.bilibili.com/video/BV1New000002",
		Files:     []model.Artifact{{Kind: "image", Path: pNew, Size: 4096}},
		CreatedAt: now.Add(-10 * time.Minute), ExpiresAt: now.Add(23 * time.Hour),
	}); err != nil {
		t.Fatal(err)
	}

	m, err := media.New(mediaDir)
	if err != nil {
		t.Fatal(err)
	}
	s := New(st, m, nil)
	defer s.Close()

	old := st.Config()
	next := old
	next.Media.MaxBytes = 2048
	next.Media.MaxDiskBytes = 5000 // Enough for 1 entry (4096), not 2 (8192)
	if err = st.SaveConfig(next); err != nil {
		t.Fatal(err)
	}
	effects := s.ReconfigureWithReport(old, next)
	if len(effects) == 0 {
		t.Fatal("expected disk eviction effect in reconfigure report")
	}
	if got, _ := st.GetCache(keyOld); got != nil {
		t.Fatal("oldest cache entry was not evicted")
	}
	if got, _ := st.GetCache(keyNew); got == nil {
		t.Fatal("newest cache entry should have been preserved")
	}
	if used, _ := m.Usage(); used > next.Media.MaxDiskBytes {
		t.Fatalf("usage %d still exceeds new MaxDiskBytes %d", used, next.Media.MaxDiskBytes)
	}
}

func TestJobsServiceReconfigureWakesBlockedConcurrencyWaiter(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(filepath.Join(root, "data"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	cfg := st.Config()
	cfg.Media.Concurrency = 1
	if err = st.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	m, err := media.New(filepath.Join(root, "media"))
	if err != nil {
		t.Fatal(err)
	}

	s := New(st, m, nil)
	defer s.Close()

	var started atomic.Int32
	gate := make(chan struct{})
	secondEntered := make(chan struct{})
	secondWaiting := make(chan struct{})
	var waitOnce sync.Once
	s.onSlotWait = func() {
		waitOnce.Do(func() { close(secondWaiting) })
	}
	s.resolve = func(ctx context.Context, _ model.Config, raw string) (*model.ParseResult, error) {
		n := started.Add(1)
		if n == 2 {
			close(secondEntered)
		}
		select {
		case <-gate:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		return &model.ParseResult{Platform: "bilibili", SourceURL: raw, Title: "t", Type: "article", Content: "c"}, nil
	}
	s.prepare = func(_ context.Context, _ model.Config, _ model.ParseResult, _ string) ([]model.Artifact, error) {
		return nil, nil
	}

	if _, err = s.Submit(context.Background(), model.Target{}, "https://www.bilibili.com/video/BV1Conc00001"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Submit(context.Background(), model.Target{}, "https://www.bilibili.com/video/BV1Conc00002"); err != nil {
		t.Fatal(err)
	}
	// Wait deterministically until the second worker actually blocks in takeSlot().
	select {
	case <-secondWaiting:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for second worker to block on concurrency slot")
	}
	select {
	case <-secondEntered:
		t.Fatal("second task should have been blocked at concurrency=1")
	default:
	}

	// Raise concurrency to 2 and reconfigure: worker 2 must wake immediately without waiting for gate!
	old := st.Config()
	next := old
	next.Media.Concurrency = 2
	if err = st.SaveConfig(next); err != nil {
		t.Fatal(err)
	}
	s.Reconfigure(old, next)

	select {
	case <-secondEntered:
	case <-time.After(3 * time.Second):
		t.Fatal("raising concurrency did not wake blocked worker immediately")
	}
	close(gate)
}
