package media

import (
	"context"
	"sync"
	"testing"
	"time"

	"multiparse/internal/model"
)

func TestManagerReconfigureWakesTranscodeSlotWaiter(t *testing.T) {
	m, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.RWMutex
	cfg := model.DefaultConfig()
	cfg.Media.TranscodeConcurrency = 1
	reads := 0
	secondSawOldLimit := make(chan struct{})
	m.SetConfigFunc(func() model.Config {
		mu.RLock()
		defer mu.RUnlock()
		reads++
		if reads == 2 && cfg.Media.TranscodeConcurrency == 1 {
			select {
			case <-secondSawOldLimit:
			default:
				close(secondSawOldLimit)
			}
		}
		return cfg
	})

	release1, err := m.acquire(context.Background(), true, 1)
	if err != nil {
		t.Fatal(err)
	}
	defer release1()

	acquired2 := make(chan func(), 1)
	errCh := make(chan error, 1)
	go func() {
		rel, e := m.acquire(context.Background(), true, 1)
		if e != nil {
			errCh <- e
			return
		}
		acquired2 <- rel
	}()

	select {
	case <-secondSawOldLimit:
	case e := <-errCh:
		t.Fatal(e)
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for second transcode to read old limit")
	}
	select {
	case <-acquired2:
		t.Fatal("second transcode acquired before concurrency increase")
	case e := <-errCh:
		t.Fatal(e)
	default:
	}

	mu.Lock()
	cfg.Media.TranscodeConcurrency = 2
	mu.Unlock()
	m.Reconfigure()

	select {
	case rel2 := <-acquired2:
		rel2()
	case e := <-errCh:
		t.Fatal(e)
	case <-time.After(3 * time.Second):
		t.Fatal("raising TranscodeConcurrency and calling Reconfigure did not wake waiting transcode")
	}
}
