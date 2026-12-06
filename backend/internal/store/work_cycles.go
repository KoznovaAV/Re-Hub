package store

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var ErrCycleDebt = errors.New("latest slice does not confirm zero outstanding documents")

func (s *Store) SetWorkCycle(ctx context.Context, code, period, actor string, reopen, admin bool) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if !admin {
		if err := lockActiveOperators(ctx, tx, actor, ""); err != nil {
			return err
		}
	}
	var id, owner string
	var inactive, excluded bool
	err = tx.QueryRow(ctx, `SELECT id::text, COALESCE(assigned_to::text,''), inactive OR stage='Закрыт', excluded
		FROM clients WHERE external_id=$1 FOR UPDATE`, code).Scan(&id, &owner, &inactive, &excluded)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	if (!admin && owner != actor) || (admin && !reopen) {
		return ErrForbidden
	}
	if inactive || excluded {
		return ErrConflict
	}
	var periodID string
	err = tx.QueryRow(ctx, `SELECT id::text FROM report_periods WHERE label=$1`, period).Scan(&periodID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrInvalidEvent
	}
	if err != nil {
		return err
	}
	closed, err := cycleIsClosed(ctx, tx, id, period)
	if err != nil {
		return err
	}
	// Retrying a successful request must not add another history entry.
	if closed != reopen {
		return nil
	}
	result := "cycle_reopened"
	var snapshot pgtype.Date
	if !reopen {
		var debt pgtype.Int4
		err := tx.QueryRow(ctx, `SELECT s.slice_date, r.not_sent_docs FROM slices s
			LEFT JOIN slice_records r ON r.slice_id=s.id AND r.client_id=$2::uuid
			WHERE s.period_id=$1::uuid ORDER BY s.slice_date DESC LIMIT 1`, periodID, id).Scan(&snapshot, &debt)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if !debt.Valid || debt.Int32 != 0 {
			return ErrCycleDebt
		}
		result = "cycle_completed"
	}
	_, err = tx.Exec(ctx, `INSERT INTO client_events
		(client_id, event_type, event_date, period_code, result, author_id, cycle_slice_date, created_at)
		VALUES ($1::uuid, 'system', CURRENT_DATE, $2, $3, $4::uuid, $5, clock_timestamp())`,
		id, period, result, actor, snapshot)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func cycleIsClosed(ctx context.Context, tx pgx.Tx, id, period string) (bool, error) {
	var closed bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM (
			SELECT result, cycle_slice_date FROM client_events
			WHERE client_id=$1::uuid AND period_code=$2 AND event_type='system'
			  AND result IN ('cycle_completed','cycle_reopened') ORDER BY created_at DESC, id DESC LIMIT 1
		) e WHERE e.result='cycle_completed' AND NOT EXISTS (
			SELECT 1 FROM slice_records r JOIN slices s ON s.id=r.slice_id JOIN report_periods p ON p.id=s.period_id
			WHERE r.client_id=$1::uuid AND p.label=$2 AND s.slice_date>=e.cycle_slice_date AND r.not_sent_docs>0
		)
	)`, id, period).Scan(&closed)
	return closed, err
}
