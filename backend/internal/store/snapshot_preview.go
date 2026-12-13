package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var (
	ErrSnapshotDateExists = errors.New("snapshot already exists for a period on this date")
	ErrStalePreview       = errors.New("snapshot preview is stale")
	ErrEmptyImport        = errors.New("no valid rows to import")
	ErrPartialImport      = errors.New("partial import requires consent")
)

type SnapshotCommit struct {
	Token         string
	Fingerprint   string
	AcceptPartial bool
}

func lockImports(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(72634801)")
	return err
}

func snapshotPreviewToken(ctx context.Context, tx pgx.Tx, fingerprint string) (string, error) {
	var revision int64
	if err := tx.QueryRow(ctx, "SELECT COALESCE(max(preview_revision), 0) FROM import_jobs").Scan(&revision); err != nil {
		return "", err
	}
	return fmt.Sprintf("%d:%s", revision, fingerprint), nil
}

// PreviewSnapshot only reads business data and uses the same lock as client and snapshot imports.
func (s *Store) PreviewSnapshot(ctx context.Context, scope []string, date time.Time, rows []ParsedRow, parserErrors []ParsedError, fingerprint string) ([]ParsedRow, []ParsedError, string, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, nil, "", err
	}
	defer tx.Rollback(ctx)
	if err := lockImports(ctx, tx); err != nil {
		return nil, nil, "", err
	}
	valid, problems, err := validateSnapshot(ctx, tx, scope, date, rows, parserErrors)
	if err != nil {
		return nil, nil, "", err
	}

	periods := make([]string, 0)
	seen := make(map[string]bool)
	for _, row := range valid {
		if !seen[row.PeriodCode] {
			seen[row.PeriodCode] = true
			periods = append(periods, row.PeriodCode)
		}
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(
		SELECT 1 FROM slices s JOIN report_periods p ON p.id=s.period_id
		WHERE s.slice_date=$1 AND p.label=ANY($2))`, date, periods).Scan(&exists); err != nil {
		return nil, nil, "", err
	}
	if exists {
		return nil, nil, "", ErrSnapshotDateExists
	}
	token, err := snapshotPreviewToken(ctx, tx, fingerprint)
	return valid, problems, token, err
}

// checkSnapshotPreview runs inside the import lock, before any write.
func checkSnapshotPreview(ctx context.Context, tx pgx.Tx, options SnapshotCommit) (*ImportResult, error) {
	_, fingerprint, ok := strings.Cut(options.Token, ":")
	if !ok || fingerprint != options.Fingerprint {
		return nil, ErrStalePreview
	}
	result := &ImportResult{Kind: "snapshot"}
	err := tx.QueryRow(ctx, `
		SELECT id::text, rows_total, rows_ok, rows_errors, period_scope, status
		FROM import_jobs WHERE preview_token = $1 AND kind = 'snapshot'`, options.Token).
		Scan(&result.ImportID, &result.RowsTotal, &result.RowsOK, &result.RowsErrors, &result.PeriodScope, &result.Status)
	if err == nil {
		result.Errors, err = listImportErrors(ctx, tx, result.ImportID)
		return result, err
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	token, err := snapshotPreviewToken(ctx, tx, options.Fingerprint)
	if err == nil && options.Token != token {
		err = ErrStalePreview
	}
	return nil, err
}
