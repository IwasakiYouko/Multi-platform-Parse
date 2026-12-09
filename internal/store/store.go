package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/tls"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
	"multiparse/internal/model"
)

var (
	ErrConfigConflict   = errors.New("配置已被其他会话更新，请刷新后重试")
	ErrSnapshotNotFound = errors.New("指定的历史配置版本不存在")
)

type ConfigSnapshotMeta struct {
	Revision  int64     `json:"revision"`
	CreatedAt time.Time `json:"created_at"`
	Actor     string    `json:"actor"`
	Summary   string    `json:"summary"`
}

type Store struct {
	db       *sql.DB
	dir      string
	aead     cipher.AEAD
	mu       sync.RWMutex
	cfg      model.Config
	revision int64
	authMu   sync.Mutex
}

func Open(dataDir string) (*Store, error) {
	dir, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	if err = os.Chmod(dir, 0700); err != nil {
		return nil, err
	}
	keyPath := filepath.Join(dir, "encryption.key")
	key, err := os.ReadFile(keyPath)
	if errors.Is(err, os.ErrNotExist) {
		key = make([]byte, 32)
		if _, err = rand.Read(key); err != nil {
			return nil, err
		}
		f, e := os.OpenFile(keyPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return nil, e
		}
		_, err = f.Write(key)
		if err == nil {
			err = f.Sync()
		}
		ce := f.Close()
		if err == nil {
			err = ce
		}
	}
	if err != nil {
		return nil, err
	}
	if len(key) != 32 {
		return nil, fmt.Errorf("invalid encryption.key length")
	}
	if err = os.Chmod(keyPath, 0600); err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", filepath.Join(dir, "state.db"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	s := &Store{db: db, dir: dir, aead: aead}
	fail := func(e error) (*Store, error) { db.Close(); return nil, e }
	_, err = db.Exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), payload BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS config_history(revision INTEGER PRIMARY KEY AUTOINCREMENT, created_at INTEGER NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, payload BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS admin(id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, password TEXT NOT NULL, must_change INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, version INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, elevated_until INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS bans(ip TEXT PRIMARY KEY, failures INTEGER NOT NULL, window_start INTEGER NOT NULL, banned_until INTEGER NOT NULL);
 DROP TABLE IF EXISTS cap_replays;
 CREATE TABLE IF NOT EXISTS cache(cache_key TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, payload BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY, cache_key TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, payload BLOB NOT NULL);
 CREATE INDEX IF NOT EXISTS tasks_cache_key ON tasks(cache_key);
 CREATE INDEX IF NOT EXISTS tasks_created ON tasks(created_at);
 CREATE TABLE IF NOT EXISTS request_limits(bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL);`)
	if err != nil {
		return fail(err)
	}
	if err = ensureSessionsElevatedColumn(db); err != nil {
		return fail(err)
	}
	if err = os.Chmod(filepath.Join(dir, "state.db"), 0600); err != nil {
		return fail(err)
	}
	var encrypted []byte
	err = db.QueryRow("SELECT payload FROM settings WHERE id=1").Scan(&encrypted)
	if errors.Is(err, sql.ErrNoRows) {
		s.cfg = model.DefaultConfig()
		if _, err = s.SaveConfigWithMeta(s.cfg, 0, "system", "初始化默认配置"); err != nil {
			return fail(err)
		}
	} else if err != nil {
		return fail(err)
	} else {
		plain, e := s.decrypt(encrypted)
		if e != nil {
			return fail(fmt.Errorf("decrypt configuration: %w", e))
		}
		s.cfg = model.DefaultConfig()
		s.cfg.SchemaVersion = 0
		if e = json.Unmarshal(plain, &s.cfg); e != nil {
			return fail(e)
		}
		model.NormalizeConfig(&s.cfg)
		var maxRev sql.NullInt64
		if err = db.QueryRow("SELECT MAX(revision) FROM config_history").Scan(&maxRev); err != nil {
			return fail(err)
		}
		if maxRev.Valid && maxRev.Int64 > 0 {
			s.revision = maxRev.Int64
		} else {
			seedPlain, se := json.Marshal(s.cfg)
			if se != nil {
				return fail(fmt.Errorf("marshal baseline configuration: %w", se))
			}
			seedEnc, ee := s.encrypt(seedPlain)
			if ee != nil {
				return fail(fmt.Errorf("encrypt baseline configuration: %w", ee))
			}
			res, ie := db.Exec("INSERT INTO config_history(created_at,actor,summary,payload) VALUES(?,?,?,?)", time.Now().Unix(), "system", "历史配置基线", seedEnc)
			if ie != nil {
				return fail(fmt.Errorf("insert baseline configuration: %w", ie))
			}
			id, le := res.LastInsertId()
			if le != nil || id <= 0 {
				if le == nil {
					le = errors.New("invalid baseline configuration revision")
				}
				return fail(le)
			}
			s.revision = id
		}
	}
	if err = s.bootstrapAdmin(); err != nil {
		return fail(err)
	}
	return s, nil
}

func ensureSessionsElevatedColumn(db *sql.DB) error {
	rows, err := db.Query("PRAGMA table_info(sessions)")
	if err != nil {
		return err
	}
	hasCol := false
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull int
		var dflt sql.NullString
		var pk int
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			rows.Close()
			return err
		}
		if name == "elevated_until" {
			hasCol = true
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	if !hasCol {
		if _, err := db.Exec("ALTER TABLE sessions ADD COLUMN elevated_until INTEGER NOT NULL DEFAULT 0"); err != nil {
			return err
		}
	}
	return nil
}
func (s *Store) encrypt(b []byte) ([]byte, error) {
	nonce := make([]byte, s.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return s.aead.Seal(nonce, nonce, b, []byte("multiparse-config-v1")), nil
}
func (s *Store) decrypt(b []byte) ([]byte, error) {
	n := s.aead.NonceSize()
	if len(b) < n {
		return nil, errors.New("encrypted configuration truncated")
	}
	return s.aead.Open(nil, b[:n], b[n:], []byte("multiparse-config-v1"))
}
func (s *Store) Close() error    { return s.db.Close() }
func (s *Store) DB() *sql.DB     { return s.db }
func (s *Store) DataDir() string { return s.dir }
func clone(c model.Config) model.Config {
	b, _ := json.Marshal(c)
	var d model.Config
	_ = json.Unmarshal(b, &d)
	return d
}
func (s *Store) Config() model.Config { s.mu.RLock(); defer s.mu.RUnlock(); return clone(s.cfg) }
func (s *Store) MediaLimits() (downloadConcurrency, transcodeConcurrency int, maxDiskBytes int64) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.cfg.Media.Concurrency, s.cfg.Media.TranscodeConcurrency, s.cfg.Media.MaxDiskBytes
}
func (s *Store) ConfigWithRevision() (model.Config, int64) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return clone(s.cfg), s.revision
}
func (s *Store) Revision() int64 { s.mu.RLock(); defer s.mu.RUnlock(); return s.revision }
func ValidateConfig(c model.Config) error {
	if err := c.Validate(); err != nil {
		return err
	}
	if net.ParseIP(c.Server.Listen) == nil && c.Server.Listen != "localhost" {
		return errors.New("监听地址必须为IP或localhost")
	}
	for _, list := range [][]string{c.Server.TrustedProxies, c.Server.AdminNetworks} {
		for _, v := range list {
			if _, err := netip.ParsePrefix(v); err != nil {
				if _, e := netip.ParseAddr(v); e != nil {
					return fmt.Errorf("无效IP或CIDR：%s", v)
				}
			}
		}
	}
	if c.Server.ExternalURL != "" {
		u, e := url.Parse(c.Server.ExternalURL)
		if e != nil || u.Host == "" || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") || u.RawQuery != "" || u.Fragment != "" || strings.Trim(u.Path, "/") != "" {
			return errors.New("外部URL必须为HTTP(S)源地址")
		}
	}
	if (c.Server.CertFile == "") != (c.Server.KeyFile == "") {
		return errors.New("证书和私钥必须成对配置")
	}
	if c.Server.TLS && (c.Server.CertFile == "" || c.Server.KeyFile == "") {
		return errors.New("TLS需要证书和私钥")
	}
	if c.Server.CertFile != "" {
		if _, e := tls.LoadX509KeyPair(c.Server.CertFile, c.Server.KeyFile); e != nil {
			return fmt.Errorf("证书和私钥不可读取或不匹配：%w", e)
		}
	}
	return nil
}
func (s *Store) SaveConfig(c model.Config) error {
	_, err := s.SaveConfigWithMeta(c, 0, "system", "更新配置")
	return err
}

func (s *Store) SaveConfigWithMeta(c model.Config, expectedRevision int64, actor, summary string) (int64, error) {
	model.NormalizeConfig(&c)
	if err := ValidateConfig(c); err != nil {
		return 0, err
	}
	c = clone(c)
	plain, err := json.Marshal(c)
	if err != nil {
		return 0, err
	}
	enc, err := s.encrypt(plain)
	if err != nil {
		return 0, err
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	if strings.TrimSpace(summary) == "" {
		summary = "更新配置"
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if expectedRevision > 0 && s.revision != expectedRevision {
		return s.revision, ErrConfigConflict
	}
	tx, err := s.db.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT INTO settings(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", enc); err != nil {
		return 0, err
	}
	res, err := tx.Exec("INSERT INTO config_history(created_at,actor,summary,payload) VALUES(?,?,?,?)", time.Now().Unix(), actor, summary, enc)
	if err != nil {
		return 0, err
	}
	nextRev, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	// Retain the most recent 25 encrypted snapshots.
	if _, err = tx.Exec("DELETE FROM config_history WHERE revision NOT IN (SELECT revision FROM config_history ORDER BY revision DESC LIMIT 25)"); err != nil {
		return 0, err
	}
	ttl := int64(time.Duration(c.Cache.TTLHours) * time.Hour / time.Second)
	if s.cfg.Cache.TTLHours != c.Cache.TTLHours {
		oldTTL := int64(time.Duration(s.cfg.Cache.TTLHours) * time.Hour / time.Second)
		now := time.Now().Unix()
		for _, table := range []string{"cache", "tasks"} {
			if _, err = tx.Exec("UPDATE "+table+" SET expires_at=CASE WHEN expires_at<created_at+? THEN MIN(expires_at,created_at+?) ELSE created_at+? END WHERE expires_at>? AND created_at+?>?", oldTTL, ttl, ttl, now, oldTTL, now); err != nil {
				return 0, err
			}
		}
	}
	if c.Security.SessionHours < s.cfg.Security.SessionHours {
		if _, err = tx.Exec("UPDATE sessions SET expires_at=MIN(expires_at,created_at+?), elevated_until=MIN(elevated_until,MIN(expires_at,created_at+?))", int64(time.Duration(c.Security.SessionHours)*time.Hour/time.Second), int64(time.Duration(c.Security.SessionHours)*time.Hour/time.Second)); err != nil {
			return 0, err
		}
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	s.cfg = c
	s.revision = nextRev
	return nextRev, nil
}

func (s *Store) ListConfigHistory(limit int) ([]ConfigSnapshotMeta, error) {
	if limit < 1 || limit > 50 {
		limit = 20
	}
	rows, err := s.db.Query("SELECT revision,created_at,actor,summary FROM config_history ORDER BY revision DESC LIMIT ?", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ConfigSnapshotMeta{}
	for rows.Next() {
		var m ConfigSnapshotMeta
		var ts int64
		if err = rows.Scan(&m.Revision, &ts, &m.Actor, &m.Summary); err != nil {
			return nil, err
		}
		m.CreatedAt = time.Unix(ts, 0).UTC()
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *Store) GetConfigSnapshot(revision int64) (model.Config, error) {
	var enc []byte
	err := s.db.QueryRow("SELECT payload FROM config_history WHERE revision=?", revision).Scan(&enc)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Config{}, ErrSnapshotNotFound
	}
	if err != nil {
		return model.Config{}, err
	}
	plain, err := s.decrypt(enc)
	if err != nil {
		return model.Config{}, fmt.Errorf("decrypt configuration snapshot: %w", err)
	}
	cfg := model.DefaultConfig()
	cfg.SchemaVersion = 0
	if err = json.Unmarshal(plain, &cfg); err != nil {
		return model.Config{}, err
	}
	model.NormalizeConfig(&cfg)
	return cfg, nil
}
