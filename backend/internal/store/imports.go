package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

func (s *Store) SaveSnapshot(ctx context.Context, fileName, sourceProfile string, scope []string, snapshotDate time.Time, userID string, totalRows int, rows []ParsedRow, parserErrors []ParsedError) (*ImportResult, error) {
	return s.CommitSnapshot(ctx, fileName, sourceProfile, scope, snapshotDate, userID, totalRows, rows, parserErrors, SnapshotCommit{AcceptPartial: true})
}

func (s *Store) CommitSnapshot(ctx context.Context, fileName, sourceProfile string, scope []string, snapshotDate time.Time, userID string, totalRows int, rows []ParsedRow, parserErrors []ParsedError, options SnapshotCommit) (*ImportResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if err := lockImports(ctx, tx); err != nil {
		return nil, err
	}
	if options.Token != "" {
		replayed, err := checkSnapshotPreview(ctx, tx, options)
		if replayed != nil || err != nil {
			return replayed, err
		}
	}
	if snapshotDate.IsZero() {
		snapshotDate = time.Now()
	}
	if err := ensureSnapshotDateAvailable(ctx, tx, scope, snapshotDate); err != nil {
		return nil, err
	}
	rows, domainErrors, err := validateSnapshot(ctx, tx, scope, snapshotDate, rows, parserErrors)
	if err != nil {
		return nil, err
	}
	parserErrors = append(parserErrors, domainErrors...)
	if len(rows) == 0 {
		return nil, ErrEmptyImport
	}
	if len(parserErrors) > 0 && !options.AcceptPartial {
		return nil, ErrPartialImport
	}
	importID, err := createImportJob(ctx, tx, "snapshot", fileName, scope, userID)
	if err != nil {
		return nil, err
	}

	periodIDs, err := periodIDs(ctx, tx)
	if err != nil {
		return nil, err
	}
	clientIDs, err := clientIDs(ctx, tx)
	if err != nil {
		return nil, err
	}

	counts := make(map[string]int)
	sliceIDs := make(map[string]string)
	rowsOK := 0
	importErrors := append([]ParsedError{}, parserErrors...)

	for _, row := range rows {
		counts[row.ExternalID+"\x00"+row.PeriodCode]++
	}
	for _, row := range rows {
		key := row.ExternalID + "\x00" + row.PeriodCode
		if row.ExternalID == "" || row.PeriodCode == "" {
			importErrors = append(importErrors, rowError(row, "MISSING_KEY", "external_id and period_code are required"))
			continue
		}
		if counts[key] > 1 {
			importErrors = append(importErrors, rowError(row, "DUPLICATE_KEY", fmt.Sprintf("duplicate external_id + period_code: %s/%s", row.ExternalID, row.PeriodCode)))
			continue
		}

		clientID, ok := clientIDs[row.ExternalID]
		if !ok {
			importErrors = append(importErrors, rowError(row, "CLIENT_UNKNOWN", fmt.Sprintf("client %s is not loaded", row.ExternalID)))
			continue
		}
		periodID, ok := periodIDs[row.PeriodCode]
		if !ok {
			year, quarter, valid := calendarPeriod(row.PeriodCode)
			if !valid {
				return nil, fmt.Errorf("invalid validated period %s", row.PeriodCode)
			}
			err := tx.QueryRow(ctx, `
				INSERT INTO report_periods (year, quarter, label) VALUES ($1, $2, $3)
				RETURNING id::text`, year, quarter, row.PeriodCode).Scan(&periodID)
			if err != nil {
				return nil, fmt.Errorf("create period %s: %w", row.PeriodCode, err)
			}
			periodIDs[row.PeriodCode] = periodID
		}

		sliceID := sliceIDs[row.PeriodCode]
		if sliceID == "" {
			err := tx.QueryRow(ctx, `
				INSERT INTO slices (period_id, slice_date, uploaded_by, file_name, source_profile)
				VALUES ($1::uuid, $2::date, NULLIF($3, '')::uuid, $4, $5)
				ON CONFLICT (period_id, slice_date) DO NOTHING
				RETURNING id::text`, periodID, snapshotDate, userID, fileName, sourceProfile).Scan(&sliceID)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, ErrSnapshotDateExists
			}
			if err != nil {
				return nil, fmt.Errorf("create slice %s: %w", row.PeriodCode, err)
			}
			sliceIDs[row.PeriodCode] = sliceID
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO slice_records (slice_id, client_id, total_docs, not_sent_docs, source_sheet, source_row, raw_external_id, total_source_record_id)
			VALUES ($1::uuid, $2::uuid, $3, $4, NULLIF($5, ''), NULLIF($6, 0), $7, NULLIF($8, '')::uuid)`,
			sliceID, clientID, row.TotalDocs, row.NotSent, row.Sheet, row.Row, row.ExternalID, row.TotalSourceID); err != nil {
			return nil, fmt.Errorf("insert slice record %s/%s: %w", row.ExternalID, row.PeriodCode, err)
		}
		rowsOK++
	}

	if err := insertErrors(ctx, tx, importID, importErrors); err != nil {
		return nil, err
	}
	status := "completed"
	if len(importErrors) > 0 {
		status = "partial"
	}
	if _, err := tx.Exec(ctx, `
		UPDATE import_jobs
		SET status = $1, rows_total = $2, rows_ok = $3, rows_errors = $4, preview_token = NULLIF($6, '')
		WHERE id = $5::uuid`, status, totalRows, rowsOK, len(importErrors), importID, options.Token); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &ImportResult{
		ImportID: importID, Kind: "snapshot", RowsTotal: totalRows, RowsOK: rowsOK,
		RowsErrors: len(importErrors), PeriodScope: scope, Status: status, Errors: importErrors,
	}, nil
}

func (s *Store) SaveClients(ctx context.Context, fileName, userID, sourceKeyMode string, totalRows int, rows []NewClientData, parserErrors []ParsedError) (*ImportResult, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	if err := lockImports(ctx, tx); err != nil {
		return nil, err
	}
	rows, domainErrors := ValidateClientRows(rows)
	if len(rows) == 0 {
		return nil, ErrEmptyImport
	}

	importID, err := createImportJob(ctx, tx, "clients", fileName, nil, userID)
	if err != nil {
		return nil, err
	}
	if sourceKeyMode == "" {
		sourceKeyMode = "anonymous"
	}

	created, updated, rowsOK := 0, 0, 0
	importErrors := append(append([]ParsedError{}, parserErrors...), domainErrors...)
	for _, row := range rows {
		name := row.Name
		if name == "" {
			name = "Клиент " + row.ExternalID
		}

		var clientID string
		var inserted bool
		if err := tx.QueryRow(ctx, `
			INSERT INTO clients (external_id, name, excluded, inactive, stage, source_key_mode, contact_details, joined_on, updated_at)
			VALUES ($1, $2, COALESCE($3::boolean,false), NOT COALESCE($4::boolean,true), 'Не в работе', $5, $6, $8::text::date, NOW())
			ON CONFLICT (external_id) DO UPDATE
			SET name = CASE WHEN $7 THEN EXCLUDED.name ELSE clients.name END,
				contact_details = COALESCE(EXCLUDED.contact_details, clients.contact_details),
				joined_on = COALESCE(EXCLUDED.joined_on, clients.joined_on),
				excluded = COALESCE($3::boolean,clients.excluded),
				inactive = NOT COALESCE($4::boolean,NOT clients.inactive),
				updated_at = NOW()
			RETURNING id::text, (xmax = 0) AS inserted`,
			row.ExternalID, name, row.Excluded, row.Active, sourceKeyMode, row.ContactDetails, row.Name != "", row.JoinedOn).Scan(&clientID, &inserted); err != nil {
			return nil, fmt.Errorf("upsert client %s: %w", row.ExternalID, err)
		}
		if inserted {
			created++
		} else {
			updated++
		}
		if row.Tags != nil {
			if _, err := tx.Exec(ctx, "DELETE FROM client_tags WHERE client_id = $1::uuid", clientID); err != nil {
				return nil, err
			}
			for _, tag := range row.Tags {
				if _, err := tx.Exec(ctx, "INSERT INTO client_tags (client_id, tag) VALUES ($1::uuid, $2) ON CONFLICT DO NOTHING", clientID, tag); err != nil {
					return nil, err
				}
			}
		}
		rowsOK++
	}

	if err := insertErrors(ctx, tx, importID, importErrors); err != nil {
		return nil, err
	}
	status := "completed"
	if len(importErrors) > 0 {
		status = "partial"
	}
	if _, err := tx.Exec(ctx, `
		UPDATE import_jobs
		SET status = $1, rows_total = $2, rows_ok = $3, rows_errors = $4
		WHERE id = $5::uuid`, status, totalRows, rowsOK, len(importErrors), importID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &ImportResult{
		ImportID: importID, Kind: "clients", RowsTotal: totalRows, RowsOK: rowsOK,
		RowsErrors: len(importErrors), Created: created, Updated: updated, Status: status, Errors: importErrors,
	}, nil
}

func createImportJob(ctx context.Context, tx pgx.Tx, kind, fileName string, scope []string, userID string) (string, error) {
	var id string
	if scope == nil {
		scope = []string{}
	}
	if err := tx.QueryRow(ctx, `
		INSERT INTO import_jobs (kind, file_name, period_scope, status, created_by)
		VALUES ($1, $2, $3, 'completed', NULLIF($4, '')::uuid)
		RETURNING id::text`, kind, fileName, scope, userID).Scan(&id); err != nil {
		return "", err
	}
	return id, nil
}

func periodIDs(ctx context.Context, tx pgx.Tx) (map[string]string, error) {
	rows, err := tx.Query(ctx, "SELECT label, id::text FROM report_periods")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string]string)
	for rows.Next() {
		var code, id string
		if err := rows.Scan(&code, &id); err != nil {
			return nil, err
		}
		result[code] = id
	}
	return result, rows.Err()
}

func clientIDs(ctx context.Context, tx pgx.Tx) (map[string]string, error) {
	rows, err := tx.Query(ctx, "SELECT external_id, id::text FROM clients")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make(map[string]string)
	for rows.Next() {
		var externalID, id string
		if err := rows.Scan(&externalID, &id); err != nil {
			return nil, err
		}
		result[externalID] = id
	}
	return result, rows.Err()
}

func insertErrors(ctx context.Context, tx pgx.Tx, importID string, errorsList []ParsedError) error {
	for _, item := range errorsList {
		var rowNumber any
		if item.Row != nil {
			rowNumber = *item.Row
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO import_errors (import_id, scope, row_number, column_name, code, message, raw_value, external_id, period_code, source_sheet)
			VALUES ($1::uuid, $2, $3, NULLIF($4, ''), $5, $6, NULLIF($7, ''), NULLIF($8, ''), NULLIF($9, ''), NULLIF($10, ''))`,
			importID, item.Scope, rowNumber, item.Column, item.Code, item.Message, item.RawValue, item.ExternalID, item.PeriodCode, item.Sheet); err != nil {
			return err
		}
	}
	return nil
}

type ImportJob struct {
	ID          string    `json:"id"`
	Kind        string    `json:"kind"`
	FileName    string    `json:"file_name"`
	PeriodScope []string  `json:"period_scope"`
	CreatedAt   time.Time `json:"created_at"`
	RowsOK      int       `json:"rows_ok"`
	RowsErrors  int       `json:"rows_errors"`
}

func (s *Store) ListImportJobs(ctx context.Context, limit, offset int) ([]ImportJob, int, error) {
	tx, err := s.pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, 0, err
	}
	defer tx.Rollback(ctx)
	var total int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM import_jobs").Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := tx.Query(ctx, `
		SELECT id::text, kind, file_name, period_scope, created_at, rows_ok, rows_errors
		FROM import_jobs ORDER BY created_at DESC, id DESC LIMIT $1 OFFSET $2`, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	jobs, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ImportJob])
	if err != nil {
		return nil, 0, err
	}
	return jobs, total, tx.Commit(ctx)
}

// ImportExists reports whether an import_jobs row is present.
func (s *Store) ImportExists(ctx context.Context, importID string) (bool, error) {
	var ok bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM import_jobs WHERE id = $1::uuid)`, importID).Scan(&ok)
	return ok, err
}

// ListImportErrors returns persisted parser/domain errors for CSV download.
func (s *Store) ListImportErrors(ctx context.Context, importID string) ([]ParsedError, error) {
	return listImportErrors(ctx, s.pool, importID)
}

func listImportErrors(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, importID string) ([]ParsedError, error) {
	rows, err := q.Query(ctx, `
		SELECT scope, row_number, COALESCE(column_name, ''), code, message,
		       COALESCE(raw_value, ''), COALESCE(external_id, ''), COALESCE(period_code, ''), COALESCE(source_sheet, '')
		FROM import_errors
		WHERE import_id = $1::uuid
		ORDER BY row_number NULLS FIRST, code, id`, importID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := make([]ParsedError, 0)
	for rows.Next() {
		var item ParsedError
		var rowNumber *int
		if err := rows.Scan(
			&item.Scope, &rowNumber, &item.Column, &item.Code, &item.Message,
			&item.RawValue, &item.ExternalID, &item.PeriodCode, &item.Sheet,
		); err != nil {
			return nil, err
		}
		item.Row = rowNumber
		result = append(result, item)
	}
	return result, rows.Err()
}

func rowError(row ParsedRow, code, message string) ParsedError {
	rowNumber := row.Row
	return ParsedError{
		Scope: "row", Row: &rowNumber, Sheet: row.Sheet, Code: code, Message: message,
		ExternalID: row.ExternalID, PeriodCode: row.PeriodCode,
	}
}
