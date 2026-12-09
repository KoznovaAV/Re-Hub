package api

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const sessionCookie = "rehub_session"
const sessionLifetime = 8 * time.Hour

type sessionIdentity struct {
	ID                 string `json:"id"`
	Username           string `json:"username"`
	Role               string `json:"role"`
	Name               string `json:"display_name"`
	MustChangePassword bool   `json:"must_change_password"`
}

type identityKey struct{}

func passwordKey(password string, salt []byte) []byte {
	key, err := pbkdf2.Key(sha256.New, password, salt, 600_000, 32)
	if err != nil {
		panic(err)
	}
	return key
}

func validPassword(password, hash string) bool {
	salt := make([]byte, 16)
	var expected []byte
	if raw, err := base64.RawStdEncoding.DecodeString(hash); err == nil && len(raw) == 48 {
		salt, expected = raw[:16], raw[16:]
	}
	return subtle.ConstantTimeCompare(passwordKey(password, salt), expected) == 1
}

var errPasswordLength = errors.New("password must be 12–256 bytes")

func hashPassword(password string) (string, error) {
	if len(password) < 12 || len(password) > 256 {
		return "", errPasswordLength
	}
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	return base64.RawStdEncoding.EncodeToString(append(salt, passwordKey(password, salt)...)), nil
}

// SetPassword provisions an existing account and revokes its sessions.
func SetPassword(ctx context.Context, pool *pgxpool.Pool, username, password string) error {
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id string
	if err := tx.QueryRow(ctx, "UPDATE users SET password_hash=$1, must_change_password=false WHERE username=$2 AND disabled_at IS NULL RETURNING id::text", hash, username).Scan(&id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM user_sessions WHERE user_id=$1", id); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type Sessions struct {
	Pool         *pgxpool.Pool
	SecureCookie bool
	loginSlots   chan struct{}
}

func NewSessions(pool *pgxpool.Pool, secure bool) *Sessions {
	return &Sessions{Pool: pool, SecureCookie: secure, loginSlots: make(chan struct{}, 2)}
}

func (s *Sessions) cookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: sessionCookie, Value: value, Path: "/", HttpOnly: true, Secure: s.SecureCookie, SameSite: http.SameSiteStrictMode, MaxAge: maxAge})
}

func (s *Sessions) login(w http.ResponseWriter, r *http.Request) {
	var form struct {
		Username string
		Password string
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if err := dec.Decode(&form); err != nil || len(form.Username) > 128 || len(form.Password) > 256 {
		writeError(w, 400, "INVALID_CREDENTIALS", "Некорректные данные для входа")
		return
	}
	select {
	case s.loginSlots <- struct{}{}:
		defer func() { <-s.loginSlots }()
	default:
		writeError(w, 429, "LOGIN_BUSY", "Повторите вход через несколько секунд")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var hash string
	var user sessionIdentity
	err := s.Pool.QueryRow(ctx, "SELECT id::text, username, role, display_name, must_change_password, password_hash FROM users WHERE username=$1 AND disabled_at IS NULL", strings.TrimSpace(form.Username)).Scan(&user.ID, &user.Username, &user.Role, &user.Name, &user.MustChangePassword, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
		return
	}
	if !validPassword(form.Password, hash) || err != nil {
		writeError(w, 401, "INVALID_CREDENTIALS", "Неверный логин или пароль")
		return
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
		return
	}
	defer tx.Rollback(ctx)
	var current string
	if err := tx.QueryRow(ctx, "SELECT password_hash FROM users WHERE id=$1 AND disabled_at IS NULL FOR UPDATE", user.ID).Scan(&current); err != nil || current != hash {
		writeError(w, 401, "INVALID_CREDENTIALS", "Повторите вход")
		return
	}
	if _, err := tx.Exec(ctx, "DELETE FROM user_sessions WHERE expires_at<=now()"); err != nil {
		writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
		return
	}
	if old, ok := sessionHash(r); ok {
		if _, err := tx.Exec(ctx, "DELETE FROM user_sessions WHERE token_hash=$1", old[:]); err != nil {
			writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
			return
		}
	}
	token := make([]byte, 32)
	rand.Read(token)
	digest := sha256.Sum256(token)
	if _, err := tx.Exec(ctx, "INSERT INTO user_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)", digest[:], user.ID, time.Now().Add(sessionLifetime)); err != nil {
		writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
		return
	}
	if err = tx.Commit(ctx); err != nil {
		writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
		return
	}
	s.cookie(w, base64.RawURLEncoding.EncodeToString(token), int(sessionLifetime.Seconds()))
	writeJSON(w, 200, user)
}

func sessionHash(r *http.Request) ([32]byte, bool) {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil {
		return [32]byte{}, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(cookie.Value)
	if err != nil || len(raw) != 32 {
		return [32]byte{}, false
	}
	return sha256.Sum256(raw), true
}

func (s *Sessions) Protect(next http.Handler) http.Handler {
	endpoints := http.NewServeMux()
	endpoints.HandleFunc("POST /api/v1/session/login", s.login)
	endpoints.HandleFunc("POST /api/v1/session/logout", s.logout)
	endpoints.HandleFunc("POST /api/v1/session/password", s.changePassword)
	endpoints.HandleFunc("GET /api/v1/operators", s.listOperators)
	endpoints.HandleFunc("POST /api/v1/operators", s.createOperator)
	endpoints.HandleFunc("POST /api/v1/operators/{id}/disable", s.disableOperator)
	endpoints.HandleFunc("POST /api/v1/operators/{id}/restore", s.restoreOperator)
	endpoints.HandleFunc("POST /api/v1/operators/{id}/reset-password", s.resetOperatorPassword)
	endpoints.HandleFunc("GET /api/v1/operators/activity", s.operatorActivity)
	endpoints.HandleFunc("GET /api/v1/session", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, r.Context().Value(identityKey{}))
	})
	protected := http.NewCrossOriginProtection().Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s.Pool == nil {
			writeError(w, 503, "DB_UNAVAILABLE", "Вход временно недоступен")
			return
		}
		_, pattern := endpoints.Handler(r)
		if pattern == "POST /api/v1/session/login" || pattern == "POST /api/v1/session/logout" {
			endpoints.ServeHTTP(w, r)
			return
		}
		digest, ok := sessionHash(r)
		var user sessionIdentity
		err := pgx.ErrNoRows
		if ok {
			err = s.Pool.QueryRow(r.Context(), `SELECT u.id::text, u.username, u.role, u.display_name, u.must_change_password FROM user_sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.disabled_at IS NULL`, digest[:]).Scan(&user.ID, &user.Username, &user.Role, &user.Name, &user.MustChangePassword)
		}
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, 401, "SESSION_REQUIRED", "Войдите в систему")
			return
		}
		if err != nil {
			writeError(w, 503, "DB_UNAVAILABLE", "Не удалось проверить сеанс")
			return
		}
		if user.MustChangePassword && pattern != "GET /api/v1/session" && pattern != "POST /api/v1/session/password" {
			writeError(w, 403, "PASSWORD_CHANGE_REQUIRED", "Задайте новый пароль перед началом работы")
			return
		}
		r = r.WithContext(context.WithValue(r.Context(), identityKey{}, user))
		if pattern != "" {
			endpoints.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	}))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/v1/") {
			protected.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Sessions) logout(w http.ResponseWriter, r *http.Request) {
	if digest, ok := sessionHash(r); ok {
		if _, err := s.Pool.Exec(r.Context(), "DELETE FROM user_sessions WHERE token_hash=$1", digest[:]); err != nil {
			writeError(w, 503, "DB_UNAVAILABLE", "Не удалось завершить сеанс")
			return
		}
	}
	s.cookie(w, "", -1)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
