package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

var operatorLogin = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{2,63}$`)

type operatorAccount struct {
	ID       string `json:"id"`
	Name     string `json:"display_name"`
	Username string `json:"username,omitempty"`
	Status   string `json:"status,omitempty"`
}

func (s *Sessions) listOperators(w http.ResponseWriter, r *http.Request) {
	admin := isAdmin(r)
	rows, err := s.Pool.Query(r.Context(), `SELECT id::text, COALESCE(NULLIF(display_name,''),username), username,
		CASE WHEN disabled_at IS NOT NULL THEN 'disabled' WHEN must_change_password THEN 'pending' ELSE 'active' END
		FROM users WHERE role='operator' AND ($1 OR disabled_at IS NULL) ORDER BY display_name, username`, admin)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось загрузить список операторов")
		return
	}
	defer rows.Close()
	accounts := []operatorAccount{}
	for rows.Next() {
		var account operatorAccount
		if err = rows.Scan(&account.ID, &account.Name, &account.Username, &account.Status); err != nil {
			break
		}
		if !admin {
			account.Username, account.Status = "", ""
		}
		accounts = append(accounts, account)
	}
	if err != nil || rows.Err() != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось загрузить список операторов")
		return
	}
	writeJSON(w, 200, map[string]any{"data": accounts})
}

func (s *Sessions) createOperator(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Добавлять операторов может только администратор")
		return
	}
	var form struct {
		Name     string `json:"display_name"`
		Username string `json:"username"`
		Password string `json:"temporary_password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&form); err != nil {
		writeError(w, 400, "INVALID_BODY", "Проверьте данные оператора")
		return
	}
	form.Name = strings.TrimSpace(form.Name)
	form.Username = strings.ToLower(strings.TrimSpace(form.Username))
	if form.Name == "" || utf8.RuneCountInString(form.Name) > 100 || !operatorLogin.MatchString(form.Username) {
		writeError(w, 422, "INVALID_OPERATOR", "Введите имя и логин. Логин от 3 до 64 знаков, допустимы латинские буквы, цифры, точка, дефис и подчёркивание")
		return
	}
	hash, err := hashPassword(form.Password)
	if err != nil {
		writeAccountPasswordError(w, err)
		return
	}
	account := operatorAccount{Name: form.Name, Username: form.Username, Status: "pending"}
	err = s.Pool.QueryRow(r.Context(), `INSERT INTO users (username,password_hash,role,display_name,must_change_password)
		VALUES ($1,$2,'operator',$3,true) RETURNING id::text`, form.Username, hash, form.Name).Scan(&account.ID)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		writeError(w, 409, "USERNAME_TAKEN", "Этот логин уже занят")
		return
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось добавить оператора")
		return
	}
	writeJSON(w, 201, account)
}

func (s *Sessions) disableOperator(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Отключать операторов может только администратор")
		return
	}
	var id pgtype.UUID
	if id.Scan(r.PathValue("id")) != nil || !id.Valid {
		writeError(w, 400, "INVALID_OPERATOR", "Некорректный идентификатор оператора")
		return
	}
	ctx := r.Context()
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось отключить оператора")
		return
	}
	defer tx.Rollback(ctx)
	var name string
	err = tx.QueryRow(ctx, `UPDATE users SET disabled_at=COALESCE(disabled_at,now())
		WHERE id=$1 AND role='operator' RETURNING COALESCE(NULLIF(display_name,''),username)`, id).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 404, "OPERATOR_NOT_FOUND", "Оператор не найден")
		return
	}
	if err == nil {
		_, err = tx.Exec(ctx, `DELETE FROM user_sessions WHERE user_id=$1`, id)
	}
	var returned int
	if err == nil {
		err = tx.QueryRow(ctx, `WITH released AS (
			UPDATE clients SET assigned_to=NULL,
				in_pool=NOT inactive AND NOT excluded AND stage<>'Закрыт',
				stage=CASE WHEN stage='В работе' THEN 'Не в работе' ELSE stage END, updated_at=now()
			WHERE assigned_to=$1 RETURNING id,in_pool
		), recorded AS (
			INSERT INTO client_events(client_id,event_type,event_date,comment,author_id)
			SELECT id,'system',CURRENT_DATE,$2,$3::uuid FROM released RETURNING client_id
		) SELECT COUNT(*) FROM released WHERE in_pool`, id, "Оператор отключён: "+name, actorID(r)).Scan(&returned)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось отключить оператора")
		return
	}
	writeJSON(w, 200, map[string]int{"returned_to_pool": returned})
}

func writeAccountPasswordError(w http.ResponseWriter, err error) {
	if errors.Is(err, errPasswordLength) {
		writeError(w, 422, "INVALID_PASSWORD", "Пароль должен содержать от 12 до 256 байт")
		return
	}
	writeError(w, 500, "PASSWORD_ERROR", "Не удалось сохранить пароль")
}

func (s *Sessions) changePassword(w http.ResponseWriter, r *http.Request) {
	user := r.Context().Value(identityKey{}).(sessionIdentity)
	if !user.MustChangePassword {
		writeError(w, 403, "FORBIDDEN", "Смена временного пароля уже выполнена")
		return
	}
	var form struct {
		Temporary string `json:"temporary_password"`
		Password  string `json:"new_password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&form); err != nil || len(form.Temporary) > 256 {
		writeError(w, 400, "INVALID_BODY", "Проверьте введённые пароли")
		return
	}
	if form.Temporary == form.Password {
		writeError(w, 422, "INVALID_PASSWORD", "Новый пароль должен отличаться от временного")
		return
	}
	ctx := r.Context()
	var temporaryHash string
	err := s.Pool.QueryRow(ctx, `SELECT password_hash FROM users WHERE id=$1 AND must_change_password AND disabled_at IS NULL`, user.ID).Scan(&temporaryHash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 500, "DB_ERROR", "Не удалось сменить пароль")
		return
	}
	if err != nil || !validPassword(form.Temporary, temporaryHash) {
		writeError(w, 422, "INVALID_PASSWORD", "Неверный временный пароль")
		return
	}
	hash, err := hashPassword(form.Password)
	if err != nil {
		writeAccountPasswordError(w, err)
		return
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось сменить пароль")
		return
	}
	defer tx.Rollback(ctx)
	result, err := tx.Exec(ctx, `UPDATE users SET password_hash=$1, must_change_password=false
		WHERE id=$2 AND password_hash=$3 AND must_change_password AND disabled_at IS NULL`, hash, user.ID, temporaryHash)
	if err == nil && result.RowsAffected() == 0 {
		writeError(w, 409, "ACCOUNT_CHANGED", "Учётная запись изменилась. Выйдите и войдите снова")
		return
	}
	if err == nil {
		_, err = tx.Exec(ctx, `DELETE FROM user_sessions WHERE user_id=$1`, user.ID)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось сменить пароль")
		return
	}
	s.cookie(w, "", -1)
	writeJSON(w, 200, map[string]bool{"ok": true})
}
