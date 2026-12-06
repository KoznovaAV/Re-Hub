package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/KoznovaAV/Re-Hub/backend/internal/store"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (s *Sessions) restoreOperator(w http.ResponseWriter, r *http.Request) {
	s.setOperatorTemporaryPassword(w, r, true)
}

func (s *Sessions) resetOperatorPassword(w http.ResponseWriter, r *http.Request) {
	s.setOperatorTemporaryPassword(w, r, false)
}

func (s *Sessions) setOperatorTemporaryPassword(w http.ResponseWriter, r *http.Request, restore bool) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Только администратор может выдавать временный пароль")
		return
	}
	var id pgtype.UUID
	if id.Scan(r.PathValue("id")) != nil || !id.Valid {
		writeError(w, 400, "INVALID_OPERATOR", "Некорректный идентификатор оператора")
		return
	}
	var form struct {
		Password string `json:"temporary_password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&form); err != nil {
		writeError(w, 400, "INVALID_BODY", "Введите временный пароль")
		return
	}
	hash, err := hashPassword(form.Password)
	if err != nil {
		writeAccountPasswordError(w, err)
		return
	}
	ctx := r.Context()
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось выдать временный пароль")
		return
	}
	defer tx.Rollback(ctx)
	account := operatorAccount{ID: id.String(), Status: "pending"}
	err = tx.QueryRow(ctx, `UPDATE users SET disabled_at=NULL, password_hash=$2, must_change_password=true
		WHERE id=$1 AND role='operator' AND (disabled_at IS NOT NULL)=$3
		RETURNING COALESCE(NULLIF(display_name,''),username), username`, id, hash, restore).Scan(&account.Name, &account.Username)
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(w, 409, "OPERATOR_UNAVAILABLE", "Статус учётной записи изменился. Обновите список операторов.")
		return
	}
	if err == nil {
		_, err = tx.Exec(ctx, "DELETE FROM user_sessions WHERE user_id=$1", id)
	}
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось выдать временный пароль")
		return
	}
	writeJSON(w, 200, account)
}

func (s *Server) distributePool(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Распределять клиентов может только администратор")
		return
	}
	if !s.ready(w) {
		return
	}
	var form struct {
		IDs       []string `json:"ids"`
		Operators []string `json:"operator_ids"`
		Counts    []int    `json:"counts"`
		Period    string   `json:"period"`
		Preview   *bool    `json:"preview"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&form); err != nil ||
		len(form.IDs) < 1 || len(form.IDs) > 5000 || len(form.Operators) < 1 || len(form.Operators) > 100 || form.Period == "" || form.Preview == nil {
		writeError(w, 400, "INVALID_BODY", "Выберите период, клиентов и операторов")
		return
	}
	for i, value := range form.Operators {
		var id pgtype.UUID
		if id.Scan(value) != nil || !id.Valid {
			writeError(w, 422, "INVALID_OPERATOR", "Выберите доступных операторов")
			return
		}
		form.Operators[i] = id.String()
	}
	var counts map[string]int
	if form.Counts != nil {
		total := 0
		counts = make(map[string]int, len(form.Operators))
		if len(form.Counts) != len(form.Operators) {
			writeError(w, 422, "INVALID_DISTRIBUTION", "Укажите количество для каждого оператора")
			return
		}
		for i, count := range form.Counts {
			if count < 0 || count > len(form.IDs) {
				writeError(w, 422, "INVALID_DISTRIBUTION", "Укажите целое число от 0 до числа выбранных клиентов")
				return
			}
			counts[form.Operators[i]] = count
			total += count
		}
		if total != len(form.IDs) || len(counts) != len(form.Operators) {
			writeError(w, 422, "INVALID_DISTRIBUTION", "Распределите всех выбранных клиентов без повторов операторов")
			return
		}
	}
	result, err := s.store.DistributeClients(r.Context(), form.IDs, form.Operators, form.Period, actorID(r), *form.Preview, counts)
	switch {
	case errors.Is(err, store.ErrConflict):
		writeError(w, 409, "DISTRIBUTION_CHANGED", "Кто-то из клиентов или операторов больше недоступен. Обновите список и проверьте выбор.")
	case err != nil:
		writeError(w, 500, "DB_ERROR", "Не удалось распределить клиентов")
	default:
		writeJSON(w, 200, map[string]any{"data": result})
	}
}

func (s *Sessions) operatorActivity(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Сводка доступна только администратору")
		return
	}
	query := r.URL.Query()
	day, err := time.Parse(time.DateOnly, query.Get("date"))
	if err != nil || day.Year() < 1 {
		writeError(w, 422, "INVALID_DATE", "Выберите дату")
		return
	}
	if operator := query.Get("operator_id"); operator != "" {
		var id pgtype.UUID
		if id.Scan(operator) != nil || !id.Valid {
			writeError(w, 422, "INVALID_OPERATOR", "Выберите оператора")
			return
		}
		offset := 0
		if value := query.Get("offset"); value != "" {
			offset, err = strconv.Atoi(value)
			if err != nil || offset < 0 {
				writeError(w, 422, "INVALID_OFFSET", "Некорректная страница звонков")
				return
			}
		}
		calls, more, err := store.OperatorCalls(r.Context(), s.Pool, id.String(), day, offset)
		if err != nil {
			writeError(w, 500, "DB_ERROR", "Не удалось загрузить звонки")
			return
		}
		writeJSON(w, 200, map[string]any{"data": calls, "has_more": more})
		return
	}
	data, err := store.OperatorActivity(r.Context(), s.Pool, day)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Не удалось загрузить сводку")
		return
	}
	writeJSON(w, 200, map[string]any{"data": data})
}
