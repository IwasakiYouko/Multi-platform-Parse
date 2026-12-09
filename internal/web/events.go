package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"multiparse/internal/store"
)

const (
	maxSSESubscribers = 16
	sseChannelBuffer  = 32
	sseWriteTimeout   = 5 * time.Second
)

type sseEvent struct {
	Kind string
	Data []byte
}

type sseSubscriber struct {
	ch chan sseEvent
}

type eventBroker struct {
	mu     sync.Mutex
	subs   map[*sseSubscriber]struct{}
	closed bool
	done   chan struct{}
}

func newEventBroker() *eventBroker {
	return &eventBroker{
		subs: make(map[*sseSubscriber]struct{}),
		done: make(chan struct{}),
	}
}

func (b *eventBroker) Close() {
	b.mu.Lock()
	if b.closed {
		b.mu.Unlock()
		return
	}
	b.closed = true
	close(b.done)
	for sub := range b.subs {
		delete(b.subs, sub)
	}
	b.mu.Unlock()
}

func (b *eventBroker) Subscribe() (*sseSubscriber, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed || len(b.subs) >= maxSSESubscribers {
		return nil, false
	}
	sub := &sseSubscriber{ch: make(chan sseEvent, sseChannelBuffer)}
	b.subs[sub] = struct{}{}
	return sub, true
}

func (b *eventBroker) Unsubscribe(sub *sseSubscriber) {
	b.mu.Lock()
	delete(b.subs, sub)
	b.mu.Unlock()
}

func (b *eventBroker) Publish(kind string, payload any) {
	var raw []byte
	if payload == nil {
		raw = []byte("{}")
	} else {
		enc, err := json.Marshal(payload)
		if err != nil {
			return
		}
		raw = enc
	}
	ev := sseEvent{Kind: kind, Data: raw}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.closed || len(b.subs) == 0 {
		return
	}
	for sub := range b.subs {
		select {
		case sub.ch <- ev:
		default:
			// Slow consumer: drain one stale frame and push a lightweight resync signal.
			select {
			case <-sub.ch:
			default:
			}
			select {
			case sub.ch <- sseEvent{Kind: "resync", Data: []byte("{}")}:
			default:
			}
		}
	}
}

// PublishEvent pushes a real-time SSE update to all connected admin consoles.
func (s *Server) PublishEvent(kind string, payload any) {
	if s.broker != nil {
		s.broker.Publish(kind, payload)
	}
}

func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request, a store.Session, token string) {
	waitDur := time.Until(a.ExpiresAt)
	if waitDur <= 0 {
		failure(w, http.StatusUnauthorized, "请重新登录")
		return
	}
	sub, ok := s.broker.Subscribe()
	if !ok {
		failure(w, http.StatusServiceUnavailable, "实时连接数已达上限，请关闭多余标签页")
		return
	}
	defer s.broker.Unsubscribe(sub)

	sessionValid := func() bool {
		sess, err := s.st.Session(token)
		if err != nil || !time.Now().Before(sess.ExpiresAt) {
			return false
		}
		cfg := s.st.Config()
		if len(cfg.Server.AdminNetworks) > 0 {
			addr, err := clientIP(r, cfg)
			if err != nil || !inNetworks(addr, cfg.Server.AdminNetworks) {
				return false
			}
		}
		return true
	}

	rc := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache, no-store")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)

	writeRaw := func(payload string) error {
		_ = rc.SetWriteDeadline(time.Now().Add(sseWriteTimeout))
		if _, err := fmt.Fprint(w, payload); err != nil {
			return err
		}
		return rc.Flush()
	}

	writeEvent := func(kind string, data []byte) error {
		return writeRaw(fmt.Sprintf("event: %s\ndata: %s\n\n", kind, data))
	}

	hello, _ := json.Marshal(map[string]any{
		"revision":    s.st.Revision(),
		"server_time": time.Now().UTC(),
	})
	if err := writeEvent("hello", hello); err != nil {
		return
	}

	expiryTimer := time.NewTimer(waitDur)
	defer expiryTimer.Stop()
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-s.broker.done:
			return
		case <-expiryTimer.C:
			return
		case <-ticker.C:
			if !sessionValid() {
				return
			}
			if err := writeRaw(": ping\n\n"); err != nil {
				return
			}
		case ev := <-sub.ch:
			if !sessionValid() {
				return
			}
			if err := writeEvent(ev.Kind, ev.Data); err != nil {
				return
			}
		}
	}
}
