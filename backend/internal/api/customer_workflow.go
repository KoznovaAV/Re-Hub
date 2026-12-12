package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/KoznovaAV/Re-Hub/backend/internal/store"
	"github.com/jackc/pgx/v5/pgtype"
)

func (s *Server) assignmentResult(w http.ResponseWriter, c *store.Client, err error) {
	if errors.Is(err, store.ErrForbidden) {
		writeError(w, 403, "FORBIDDEN", "Only the assigned operator may transfer or release a client")
		return
	}
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, 404, "CLIENT_NOT_FOUND", "Active client not found")
		return
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Could not change assignment")
		return
	}
	writeJSON(w, 200, map[string]any{"data": c})
}
func (s *Server) releaseClient(w http.ResponseWriter, r *http.Request) {
	if !operatorAction(w, r) || !s.ready(w) {
		return
	}
	c, err := s.store.Transfer(r.Context(), r.PathValue("external_id"), actorID(r), "")
	s.assignmentResult(w, c, err)
}
func (s *Server) reassignClient(w http.ResponseWriter, r *http.Request) {
	if !operatorAction(w, r) || !s.ready(w) {
		return
	}
	var p struct {
		Target string `json:"user_id"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&p); err != nil || p.Target == "" {
		writeError(w, 400, "INVALID_BODY", "user_id is required")
		return
	}
	var target pgtype.UUID
	if target.Scan(p.Target) != nil || !target.Valid {
		writeError(w, 422, "INVALID_OPERATOR", "Выберите доступного оператора")
		return
	}
	c, err := s.store.Transfer(r.Context(), r.PathValue("external_id"), actorID(r), target.String())
	s.assignmentResult(w, c, err)
}

func (s *Server) setWorkCycle(w http.ResponseWriter, r *http.Request) {
	if !s.ready(w) {
		return
	}
	var form struct {
		Period string `json:"period"`
		Action string `json:"action"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&form); err != nil || form.Period == "" || (form.Action != "complete" && form.Action != "reopen") {
		writeError(w, 400, "INVALID_WORK_CYCLE", "Укажите период и действие с обзвоном")
		return
	}
	err := s.store.SetWorkCycle(r.Context(), r.PathValue("external_id"), form.Period, actorID(r), form.Action == "reopen", isAdmin(r))
	switch {
	case errors.Is(err, store.ErrForbidden):
		writeError(w, 403, "FORBIDDEN", "Завершить обзвон может ответственный оператор. Возобновить его может ответственный или администратор.")
	case errors.Is(err, store.ErrNotFound):
		writeError(w, 404, "CLIENT_NOT_FOUND", "Клиент не найден")
	case errors.Is(err, store.ErrInvalidEvent):
		writeError(w, 422, "INVALID_PERIOD", "Выберите существующий отчётный период")
	case errors.Is(err, store.ErrCycleDebt):
		writeError(w, 409, "WORK_CYCLE_DEBT", "Для завершения нужен актуальный срез с нулём непереданных документов")
	case errors.Is(err, store.ErrConflict):
		writeError(w, 409, "WORK_CYCLE_UNAVAILABLE", "Клиент недоступен для обзвона")
	case err != nil:
		writeError(w, 500, "DB_ERROR", "Не удалось изменить состояние обзвона")
	default:
		writeJSON(w, 200, map[string]bool{"ok": true})
	}
}
func (s *Server) addToPool(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Only administrators prepare the pool")
		return
	}
	if !s.ready(w) {
		return
	}
	var p struct {
		IDs    []string `json:"ids"`
		Period string   `json:"period"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&p); err != nil || len(p.IDs) == 0 || len(p.IDs) > 5000 {
		writeError(w, 400, "INVALID_BODY", "Supply 1 to 5000 client codes")
		return
	}
	if p.Period == "" {
		p.Period, _ = s.store.LatestPeriod(r.Context())
	}
	n, err := s.store.AddToPool(r.Context(), p.IDs, p.Period, actorID(r))
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Could not prepare pool")
		return
	}
	writeJSON(w, 200, map[string]any{"changed": n})
}
func (s *Server) addClientAction(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Only administrators record claims and sanctions")
		return
	}
	if !s.ready(w) {
		return
	}
	var p struct {
		Kind         string `json:"kind"`
		Number       string `json:"number"`
		Date         string `json:"date"`
		Status       string `json:"status"`
		Comment      string `json:"comment"`
		Period       string `json:"period_code"`
		SanctionType string `json:"sanction_type"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10)).Decode(&p); err != nil {
		writeError(w, 400, "INVALID_BODY", "Invalid JSON")
		return
	}
	date, err := time.Parse("2006-01-02", p.Date)
	if err != nil {
		writeError(w, 422, "INVALID_DATE", "date must be YYYY-MM-DD")
		return
	}
	a, err := s.store.AddAction(r.Context(), r.PathValue("external_id"), actorID(r), store.ClientAction{Kind: p.Kind, Number: p.Number, Date: date, Status: p.Status, Comment: p.Comment, Period: p.Period, SanctionType: p.SanctionType})
	if errors.Is(err, store.ErrInvalidEvent) {
		writeError(w, 422, "INVALID_ACTION", "Проверьте период, вид записи, дату и реквизиты письма.")
		return
	}
	switch {
	case errors.Is(err, store.ErrClaimExists):
		writeError(w, 409, "CLAIM_EXISTS", "В этом цикле уже есть претензия.")
		return
	case errors.Is(err, store.ErrFollowupExists):
		writeError(w, 409, "FOLLOWUP_EXISTS", "Дальнейшая работа уже начата.")
		return
	case errors.Is(err, store.ErrClaimRequired):
		writeError(w, 409, "CLAIM_REQUIRED", "Сначала зарегистрируйте претензию.")
		return
	case errors.Is(err, store.ErrActionCycleClosed):
		writeError(w, 409, "WORK_CYCLE_CLOSED", "Сначала возобновите обзвон за этот период.")
		return
	}
	if errors.Is(err, store.ErrForbidden) {
		writeError(w, 403, "FORBIDDEN", "Administrative action required")
		return
	}
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Could not record action")
		return
	}
	writeJSON(w, 201, map[string]any{"data": a})
}
