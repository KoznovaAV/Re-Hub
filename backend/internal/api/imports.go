package api

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/KoznovaAV/Re-Hub/backend/internal/parser"
	"github.com/KoznovaAV/Re-Hub/backend/internal/store"
)

const maxUploadBytes = 25 << 20

func writeSnapshotDateConflict(w http.ResponseWriter) {
	writeError(w, http.StatusConflict, "SNAPSHOT_DATE_EXISTS", "Для одного из периодов уже есть срез на эту дату. Загруженный срез сохранён без изменений. Проверьте дату и период файла.")
}

var importIDRE = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func validImportID(id string) bool {
	return importIDRE.MatchString(strings.TrimSpace(id))
}

func (s *Server) importClients(w http.ResponseWriter, r *http.Request) {
	if !s.ready(w) {
		return
	}
	if !isAdmin(r) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "Only an administrator can import clients")
		return
	}
	path, name, cleanup, err := receiveUpload(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "UPLOAD_ERROR", err.Error())
		return
	}
	defer cleanup()

	context, err := clientsContext(r.FormValue("context"))
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "INVALID_CONTEXT", err.Error())
		return
	}
	if s.parser == nil {
		writeError(w, http.StatusServiceUnavailable, "PARSER_UNAVAILABLE", "Parser service is not configured")
		return
	}
	result, err := s.parser.Parse(r.Context(), path, context)
	if err != nil {
		writeImportParseError(w, err)
		return
	}
	if fileError := firstFileError(result); fileError != nil {
		if fileError.Code == "UNEXPECTED_SHEETS" {
			writeError(w, 422, "INVALID_FILE", "Во вкладке «Клиенты» нужен справочник с листом «Все КЦР». Для выгрузки остатков выберите вкладку «Срез».")
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "INVALID_FILE", fileError.Message)
		return
	}

	layout, _ := context["layout"].(map[string]any)
	columns, _ := layout["columns"].(map[string]any)
	keyField := "anonymous_id"
	if result.KeyMode == "kcr" {
		keyField = "kcr_code"
	}
	keyColumn, _ := columns[keyField].(string)
	rows := make([]store.NewClientData, 0, len(result.Rows))
	for _, row := range result.Rows {
		var data parser.ClientData
		if err := json.Unmarshal(row.Data, &data); err != nil {
			continue
		}
		rows = append(rows, store.NewClientData{
			ExternalID:     data.ExternalID,
			Name:           data.Name,
			JoinedOn:       data.JoinedOn,
			ContactDetails: data.ContactDetails,
			Tags:           data.Tags,
			Excluded:       data.Excluded,
			Active:         data.Active,
			SourceRow:      row.Source.Row,
			SourceSheet:    row.Source.Sheet,
			SourceColumn: func() string {
				if row.Source.Column != nil {
					return *row.Source.Column
				}
				return keyColumn
			}(),
		})
	}
	validRows, domainErrors := store.ValidateClientRows(rows)
	rows = validRows
	errorsList := append(convertParserErrors(result.Errors), domainErrors...)
	if r.URL.Query().Get("preview") == "true" {
		out := []map[string]any{}
		created, updated := 0, 0
		for _, row := range rows {
			var existingName *string
			err := s.pool.QueryRow(r.Context(), "SELECT (SELECT name FROM clients WHERE external_id=$1)", row.ExternalID).Scan(&existingName)
			if err != nil {
				writeError(w, 500, "DB_ERROR", "Could not read client directory")
				return
			}
			action, name := "create", row.Name
			if existingName != nil {
				action = "update"
				updated++
				if name == "" {
					name = *existingName
				}
			} else {
				created++
			}
			if name == "" {
				name = "Клиент " + row.ExternalID
			}
			out = append(out, map[string]any{"row": row.SourceRow, "externalId": row.ExternalID, "name": name, "action": action})
		}
		writeJSON(w, 200, map[string]any{"rows": out, "errors": errorsList, "counters": map[string]int{"created": created, "updated": updated, "errors": len(errorsList), "total": result.NonemptyRowCount}, "fatal": false})
		return
	}
	if len(errorsList) > 0 && r.FormValue("accept_partial") != "true" {
		writeError(w, 422, "PARTIAL_IMPORT_REQUIRES_CONSENT", "Confirm importing valid rows separately")
		return
	}

	if len(rows) == 0 {
		writeError(w, 422, "NO_VALID_ROWS", "В файле нет строк, которые можно сохранить.")
		return
	}
	keyMode, _ := context["key_mode"].(string)
	importResult, err := s.store.SaveClients(r.Context(), name, actorID(r), keyMode, result.NonemptyRowCount, rows, errorsList)
	if err != nil {
		log.Printf("save clients: %v", err)
		writeError(w, http.StatusInternalServerError, "IMPORT_ERROR", "Could not save clients")
		return
	}
	writeImportResult(w, importResult)
}

func (s *Server) importSnapshot(w http.ResponseWriter, r *http.Request) {
	if !s.ready(w) {
		return
	}
	if !isAdmin(r) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "Only an administrator can import snapshots")
		return
	}
	path, name, cleanup, err := receiveUpload(w, r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "UPLOAD_ERROR", err.Error())
		return
	}
	defer cleanup()

	context, snapshotDate, err := snapshotContext(r)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "INVALID_CONTEXT", err.Error())
		return
	}
	if s.parser == nil {
		writeError(w, http.StatusServiceUnavailable, "PARSER_UNAVAILABLE", "Parser service is not configured")
		return
	}
	result, err := s.parser.Parse(r.Context(), path, context)
	if err != nil {
		writeImportParseError(w, err)
		return
	}
	if fileError := firstFileError(result); fileError != nil {
		if fileError.Code == "PERIOD_SCOPE_MISMATCH" {
			writeError(w, 422, "INVALID_FILE", "Проверьте названия листов и даты периодов. Для нестандартного листа укажите свой формат Excel. Справочник «Все КЦР» загружайте на вкладке «Клиенты».")
			return
		}
		writeError(w, http.StatusUnprocessableEntity, "INVALID_FILE", fileError.Message)
		return
	}

	layout, _ := context["layout"].(map[string]any)
	columns, _ := layout["columns"].(map[string]any)
	keyColumn, _ := columns["external_id"].(string)
	totalColumn, _ := columns["total_docs"].(string)
	unsentColumn, _ := columns["unsent_docs"].(string)
	rows := make([]store.ParsedRow, 0, len(result.Rows))
	for _, row := range result.Rows {
		var data parser.SnapshotData
		if err := json.Unmarshal(row.Data, &data); err != nil {
			continue
		}
		rows = append(rows, store.ParsedRow{
			KeyColumn: keyColumn, TotalColumn: totalColumn, UnsentColumn: unsentColumn,
			ExternalID: data.ExternalID,
			PeriodCode: data.PeriodCode,
			TotalDocs:  data.TotalDocs,
			NotSent:    data.UnsentDocs,
			Sheet:      row.Source.Sheet,
			Row:        row.Source.Row,
		})
	}
	scope := stringSlice(context["period_scope"])
	if len(scope) == 0 {
		seen := map[string]bool{}
		for _, row := range rows {
			if !seen[row.PeriodCode] {
				seen[row.PeriodCode] = true
				scope = append(scope, row.PeriodCode)
			}
		}
	}
	preview := r.URL.Query().Get("preview") == "true"
	token := r.FormValue("preview_token")
	var fingerprint string
	if preview || token != "" {
		fingerprint, err = snapshotFingerprint(path, name, actorID(r), context)
		if err != nil {
			writeError(w, 500, "UPLOAD_ERROR", "Could not read uploaded snapshot")
			return
		}
	}
	parserErrors := convertParserErrors(result.Errors)
	if preview {
		validRows, domainErrors, token, err := s.store.PreviewSnapshot(r.Context(), scope, snapshotDate, rows, parserErrors, fingerprint)
		if errors.Is(err, store.ErrSnapshotDateExists) {
			writeSnapshotDateConflict(w)
			return
		}
		if err != nil {
			writeError(w, 500, "DB_ERROR", "Could not validate snapshot")
			return
		}
		errorsList := append(parserErrors, domainErrors...)
		configured, err := s.store.ListPeriods(r.Context())
		if err != nil {
			writeError(w, 500, "DB_ERROR", "Could not load periods")
			return
		}
		known := map[string]bool{}
		for _, period := range configured {
			known[period.Code] = true
		}
		newPeriods := []string{}
		for _, row := range validRows {
			if !known[row.PeriodCode] {
				known[row.PeriodCode] = true
				newPeriods = append(newPeriods, row.PeriodCode)
			}
		}
		out := []map[string]any{}
		for _, row := range validRows {
			out = append(out, map[string]any{"row": row.Row, "period": row.PeriodCode, "externalId": row.ExternalID, "total": row.TotalDocs, "unsent": row.NotSent, "inherited": row.TotalSourceID != "", "inheritedTotal": func() *int {
				if row.TotalSourceID != "" {
					return row.TotalDocs
				}
				return nil
			}(), "status": "update"})
		}
		writeJSON(w, 200, map[string]any{"rows": out, "errors": errorsList, "counters": map[string]int{"accepted": len(validRows), "errors": len(errorsList), "total": result.NonemptyRowCount}, "fatal": false, "preview_token": token, "new_periods": newPeriods})
		return
	}
	profile, _ := context["mapping_profile"].(string)
	importResult, err := s.store.CommitSnapshot(r.Context(), name, profile, scope, snapshotDate, actorID(r), result.NonemptyRowCount, rows, parserErrors, store.SnapshotCommit{
		Token: token, Fingerprint: fingerprint, AcceptPartial: r.FormValue("accept_partial") == "true",
	})
	switch {
	case errors.Is(err, store.ErrSnapshotDateExists):
		writeSnapshotDateConflict(w)
	case errors.Is(err, store.ErrStalePreview):
		writeError(w, 409, "PREVIEW_STALE", "Данные изменились. Проверьте файл ещё раз.")
	case errors.Is(err, store.ErrEmptyImport):
		writeError(w, 422, "NO_VALID_ROWS", "В файле нет строк, которые можно сохранить.")
	case errors.Is(err, store.ErrPartialImport):
		writeError(w, 422, "PARTIAL_IMPORT_REQUIRES_CONSENT", "Confirm importing valid rows separately")
	case err != nil:
		log.Printf("save snapshot: %v", err)
		writeError(w, http.StatusInternalServerError, "IMPORT_ERROR", "Could not save snapshot")
	default:
		writeImportResult(w, importResult)
	}
}

func snapshotFingerprint(path, name, userID string, settings map[string]any) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	if err := json.NewEncoder(hash).Encode([]any{name, userID, settings}); err != nil {
		return "", err
	}
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return fmt.Sprintf("%x", hash.Sum(nil)), nil
}

func receiveUpload(w http.ResponseWriter, r *http.Request) (string, string, func(), error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(maxUploadBytes); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return "", "", func() {}, fmt.Errorf("file is too large")
		}
		return "", "", func() {}, fmt.Errorf("expected multipart form with file")
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		return "", "", func() {}, fmt.Errorf("file field is required")
	}
	defer file.Close()
	name := filepath.Base(header.Filename)
	if strings.ToLower(filepath.Ext(name)) != ".xlsx" {
		return "", "", func() {}, fmt.Errorf("only .xlsx files are supported")
	}
	if header.Size > maxUploadBytes {
		return "", "", func() {}, fmt.Errorf("file is too large")
	}
	temp, err := os.CreateTemp("", "rehub-*.xlsx")
	if err != nil {
		return "", "", func() {}, fmt.Errorf("could not create temporary file")
	}
	cleanup := func() {
		_ = temp.Close()
		_ = os.Remove(temp.Name())
	}
	if _, err := io.Copy(temp, io.LimitReader(file, maxUploadBytes)); err != nil {
		cleanup()
		return "", "", func() {}, fmt.Errorf("could not save uploaded file")
	}
	if err := temp.Close(); err != nil {
		cleanup()
		return "", "", func() {}, fmt.Errorf("could not save uploaded file")
	}
	return temp.Name(), name, cleanup, nil
}

func clientsContext(raw string) (map[string]any, error) {
	context := map[string]any{}
	if strings.TrimSpace(raw) != "" {
		if err := json.Unmarshal([]byte(raw), &context); err != nil {
			return nil, fmt.Errorf("context must be valid JSON")
		}
	}
	if context["contract_version"] == nil {
		context["contract_version"] = "1.0"
	}
	context["file_kind"] = "clients"
	if context["key_mode"] == nil {
		context["key_mode"] = "anonymous"
	}
	if context["mapping_profile"] == nil {
		context["mapping_profile"] = "customer_kcr_directory_v1"
	}
	return context, nil
}

func snapshotContext(r *http.Request) (map[string]any, time.Time, error) {
	context := map[string]any{}
	if raw := r.FormValue("context"); strings.TrimSpace(raw) != "" {
		if err := json.Unmarshal([]byte(raw), &context); err != nil {
			return nil, time.Time{}, fmt.Errorf("context must be valid JSON")
		}
	}
	if context["supersedes_snapshot_id"] != nil {
		return nil, time.Time{}, fmt.Errorf("Исправление уже загруженных срезов в этой версии недоступно.")
	}
	if context["contract_version"] == nil {
		context["contract_version"] = "1.0"
	}
	context["file_kind"] = "snapshot"
	if context["key_mode"] == nil {
		context["key_mode"] = "anonymous"
	}
	if context["mapping_profile"] == nil {
		context["mapping_profile"] = "customer_october_tabs_v1"
	}
	if context["coverage"] == nil {
		context["coverage"] = "unknown"
	}

	dateText := r.FormValue("snapshot_date")
	if dateText == "" {
		dateText = r.FormValue("slice_date")
	}
	if dateText == "" {
		if value, ok := context["snapshot_date"].(string); ok {
			dateText = value
		}
	}
	if dateText == "" {
		dateText = time.Now().Format("2006-01-02")
	}
	date, err := time.Parse("2006-01-02", dateText)
	if err != nil {
		return nil, time.Time{}, fmt.Errorf("snapshot_date must be YYYY-MM-DD")
	}
	context["snapshot_date"] = dateText

	scope := stringSlice(context["period_scope"])
	if len(scope) == 0 {
		for _, value := range strings.Split(r.FormValue("period_scope"), ",") {
			if value = strings.TrimSpace(value); value != "" {
				scope = append(scope, value)
			}
		}
	}
	if len(scope) == 0 {
		if context["mapping_profile"] == "explicit_columns_v1" {
			return nil, time.Time{}, fmt.Errorf("Укажите период для выбранного листа.")
		}
		scope = []string{}
	}
	context["period_scope"] = scope
	return context, date, nil
}

func firstFileError(result *parser.Result) *parser.Error {
	for i := range result.Errors {
		if result.Errors[i].Scope == "file" {
			return &result.Errors[i]
		}
	}
	return nil
}

func convertParserErrors(items []parser.Error) []store.ParsedError {
	result := make([]store.ParsedError, 0, len(items))
	dropped := 0
	for _, item := range items {
		message := strings.TrimSpace(item.Message)
		if message == "" {
			message = item.Code
		}
		if strings.TrimSpace(item.Code) == "" {
			dropped++
			continue
		}
		parsed := store.ParsedError{Scope: item.Scope, Code: item.Code, Message: message}
		if item.Source != nil {
			parsed.Sheet = item.Source.Sheet
			row := item.Source.Row
			parsed.Row = &row
			if item.Source.Column != nil {
				parsed.Column = *item.Source.Column
			}
		}
		if item.RawValue != nil {
			parsed.RawValue = fmt.Sprint(item.RawValue)
		}
		if item.KeyHint.ExternalID != nil {
			parsed.ExternalID = *item.KeyHint.ExternalID
		}
		if item.KeyHint.PeriodCode != nil {
			parsed.PeriodCode = *item.KeyHint.PeriodCode
		}
		// Production path keeps only CSV-complete errors for downstream download/storage.
		if !CompleteForCSV(parsed) {
			dropped++
			continue
		}
		result = append(result, parsed)
	}
	if dropped > 0 {
		log.Printf("convertParserErrors: dropped %d incomplete error(s)", dropped)
	}
	return result
}

func (s *Server) listImportJobs(w http.ResponseWriter, r *http.Request) {
	if !isAdmin(r) {
		writeError(w, 403, "FORBIDDEN", "Only an administrator can view import history")
		return
	}
	if !s.ready(w) {
		return
	}
	limit, offset := parseLimit(r)
	jobs, total, err := s.store.ListImportJobs(r.Context(), limit, offset)
	if err != nil {
		writeError(w, 500, "DB_ERROR", "Could not load import history")
		return
	}
	writeJSON(w, 200, map[string]any{
		"data": jobs,
		"meta": map[string]int{"total": total, "limit": limit, "offset": offset},
	})
}

func (s *Server) downloadImportErrorsCSV(w http.ResponseWriter, r *http.Request) {
	importID := strings.TrimSpace(r.PathValue("id"))
	if !validImportID(importID) {
		writeError(w, http.StatusBadRequest, "INVALID_IMPORT_ID", "import id must be a UUID")
		return
	}
	if !isAdmin(r) {
		writeError(w, http.StatusForbidden, "FORBIDDEN", "Only an administrator can download import errors")
		return
	}
	if !s.ready(w) {
		return
	}
	exists, err := s.store.ImportExists(r.Context(), importID)
	if err != nil {
		log.Printf("import exists: %v", err)
		writeError(w, http.StatusInternalServerError, "DB_ERROR", "Failed to read import")
		return
	}
	if !exists {
		writeError(w, http.StatusNotFound, "IMPORT_NOT_FOUND", "Import was not found")
		return
	}
	items, err := s.store.ListImportErrors(r.Context(), importID)
	if err != nil {
		log.Printf("list import errors: %v", err)
		writeError(w, http.StatusInternalServerError, "DB_ERROR", "Failed to read import errors")
		return
	}
	body := ErrorsCSV(items)
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="errors-%s.csv"`, importID))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, body)
}

func stringSlice(value any) []string {
	items, ok := value.([]any)
	if !ok {
		if values, ok := value.([]string); ok {
			return values
		}
		return nil
	}
	result := make([]string, 0, len(items))
	for _, item := range items {
		if text, ok := item.(string); ok {
			result = append(result, text)
		}
	}
	return result
}

func writeImportResult(w http.ResponseWriter, result *store.ImportResult) {
	writeJSON(w, http.StatusCreated, map[string]any{
		"data": map[string]any{
			"import_id": result.ImportID,
			"kind":      result.Kind,
			"status":    result.Status,
			"counters": map[string]int{
				"rows_total": result.RowsTotal, "rows_ok": result.RowsOK, "rows_errors": result.RowsErrors,
				"created": result.Created, "updated": result.Updated,
			},
			"period_scope": result.PeriodScope,
			"errors":       result.Errors,
		},
	})
}

func writeImportParseError(w http.ResponseWriter, err error) {
	var invalid *parser.InvalidInput
	if errors.As(err, &invalid) {
		writeError(w, 422, "INVALID_CONTEXT", invalid.Message)
		return
	}
	log.Printf("parse import: %v", err)
	writeError(w, http.StatusBadGateway, "PARSER_ERROR", "Parser service failed")
}
