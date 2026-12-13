package store

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Lock accounts before clients, using the same order during transfers and deactivation.
func lockActiveOperators(ctx context.Context, tx pgx.Tx, actor, target string) error {
	ids := []string{actor}
	if target != "" && target != actor {
		ids = append(ids, target)
	}
	var count int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM (
		SELECT id FROM users WHERE id=ANY($1::text[]::uuid[]) AND role='operator' AND disabled_at IS NULL
		ORDER BY id FOR SHARE
	) active`, ids).Scan(&count)
	if err != nil {
		return err
	}
	if count != len(ids) {
		return ErrForbidden
	}
	return nil
}

// Transfer and release are explicit operator actions. A row lock serializes them
// with contact updates, so a former owner cannot write after a transfer.
func (s *Store) Transfer(ctx context.Context, externalID, actor, target string) (*Client, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if err := lockActiveOperators(ctx, tx, actor, target); err != nil {
		return nil, err
	}
	var id, owner string
	err = tx.QueryRow(ctx, `SELECT id::text,COALESCE(assigned_to::text,'') FROM clients WHERE external_id=$1 AND NOT inactive AND NOT excluded AND stage<>'Закрыт' FOR UPDATE`, externalID).Scan(&id, &owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if owner != actor {
		return nil, ErrForbidden
	}
	var assigned any
	if target != "" {
		assigned = target
	}
	_, err = tx.Exec(ctx, `UPDATE clients SET assigned_to=$1::uuid,in_pool=($1::uuid IS NULL),stage=CASE WHEN $1::uuid IS NULL THEN 'Не в работе' ELSE 'В работе' END,updated_at=now() WHERE id=$2::uuid`, assigned, id)
	if err != nil {
		return nil, err
	}
	result := "assignment_released"
	if target != "" {
		result = "assignment_transferred"
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO client_events(client_id,event_type,event_date,result,comment,author_id)
		SELECT $1::uuid,'system',CURRENT_DATE,$2,
			'Ответственный: ' || COALESCE(NULLIF(old_owner.display_name,''),old_owner.username)
			|| ' → ' || COALESCE(NULLIF(new_owner.display_name,''),new_owner.username,'Свободен'), old_owner.id
		FROM users old_owner LEFT JOIN users new_owner ON new_owner.id=$4::uuid
		WHERE old_owner.id=$3::uuid`, id, result, actor, assigned)
	if err != nil {
		return nil, err
	}
	client, err := getClient(ctx, tx, externalID)
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	return client, nil
}

func (s *Store) AddToPool(ctx context.Context, ids []string, period string, actor string) (int, error) {
	no := false
	candidates, _, err := s.ListClients(ctx, ListFilters{ExternalIDs: ids, PeriodCode: period, CallList: true, Assigned: "free", Excluded: &no, Inactive: &no, Limit: 5000})
	if err != nil {
		return 0, err
	}
	allowed := map[string]bool{}
	for _, c := range candidates {
		allowed[c.ExternalID] = true
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	count := 0
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] || !allowed[id] {
			continue
		}
		seen[id] = true
		var clientID string
		err = tx.QueryRow(ctx, `UPDATE clients SET in_pool=true,updated_at=now() WHERE external_id=$1 AND assigned_to IS NULL AND NOT in_pool AND NOT inactive AND NOT excluded AND stage<>'Закрыт' RETURNING id::text`, id).Scan(&clientID)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return 0, err
		}
		_, err = tx.Exec(ctx, `INSERT INTO client_events(client_id,event_type,event_date,comment,author_id) VALUES($1::uuid,'system',CURRENT_DATE,'Добавлен в пул обзвона',$2::uuid)`, clientID, actor)
		if err != nil {
			return 0, err
		}
		count++
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	return count, nil
}

var (
	ErrFollowupExists    = errors.New("further work already started")
	ErrClaimExists       = errors.New("claim already exists for this cycle")
	ErrClaimRequired     = errors.New("a claim is required before further work")
	ErrActionCycleClosed = errors.New("work cycle is closed")
)

type ClientAction struct {
	Period       string    `json:"period_code,omitempty"`
	CycleKey     string    `json:"cycle_key,omitempty"`
	SanctionType string    `json:"sanction_type,omitempty"`
	ID           string    `json:"id"`
	Kind         string    `json:"kind"`
	Number       string    `json:"number"`
	Date         time.Time `json:"date"`
	Status       string    `json:"status"`
	Comment      string    `json:"comment"`
	AuthorID     string    `json:"author_id"`
	AuthorName   string    `json:"author_name"`
}

func (s *Store) Actions(ctx context.Context, clientID string) ([]ClientAction, error) {
	rows, err := s.pool.Query(ctx, `SELECT a.id::text,a.kind,a.letter_number,a.letter_date,a.status,a.comment,a.author_id::text,
		COALESCE(NULLIF(u.display_name,''),u.username), COALESCE(a.period_code,''), COALESCE(a.cycle_key,''), COALESCE(a.sanction_type,'') FROM client_actions a JOIN users u ON u.id=a.author_id
		WHERE a.client_id=$1::uuid ORDER BY a.letter_date DESC,a.created_at DESC`, clientID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ClientAction{}
	for rows.Next() {
		var a ClientAction
		if err = rows.Scan(&a.ID, &a.Kind, &a.Number, &a.Date, &a.Status, &a.Comment, &a.AuthorID, &a.AuthorName, &a.Period, &a.CycleKey, &a.SanctionType); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *Store) AddAction(ctx context.Context, externalID, actor string, a ClientAction) (*ClientAction, error) {
	if a.Kind == "followup" {
		a.Number = ""
		a.Status = "Дальнейшая работа"
	}
	if (a.Kind != "claim" && a.Kind != "sanction" && a.Kind != "followup") || a.Date.IsZero() ||
		(a.Kind != "followup" && (strings.TrimSpace(a.Number) == "" || strings.TrimSpace(a.Status) == "")) ||
		(a.Kind == "sanction" && a.SanctionType != "fine" && a.SanctionType != "certificate_revocation" && !(a.SanctionType == "" && a.Period == "")) ||
		(a.Kind != "sanction" && a.SanctionType != "") {
		return nil, ErrInvalidEvent
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var clientID string
	err = tx.QueryRow(ctx, `SELECT c.id::text, COALESCE(NULLIF(u.display_name,''),u.username) FROM clients c
		JOIN users u ON u.id=$2::uuid AND u.role='admin' WHERE c.external_id=$1 FOR UPDATE OF c`, externalID, actor).Scan(&clientID, &a.AuthorName)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrForbidden
	}
	if err != nil {
		return nil, err
	}
	if a.Period == "" {
		err = tx.QueryRow(ctx, `SELECT label FROM report_periods
			ORDER BY EXISTS(SELECT 1 FROM slices WHERE period_id=report_periods.id) DESC, year DESC, quarter DESC LIMIT 1`).Scan(&a.Period)
		if err != nil {
			return nil, err
		}
	}
	var periodExists bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM report_periods WHERE label=$1)", a.Period).Scan(&periodExists); err != nil {
		return nil, err
	}
	if !periodExists {
		return nil, ErrInvalidEvent
	}
	closed, err := cycleIsClosed(ctx, tx, clientID, a.Period)
	if err != nil {
		return nil, err
	}
	if closed {
		return nil, ErrActionCycleClosed
	}
	err = tx.QueryRow(ctx, `SELECT COALESCE((
		SELECT id::text FROM client_events WHERE client_id=$1::uuid AND period_code=$2
			AND event_type='system' AND result IN ('cycle_completed','cycle_reopened')
		ORDER BY created_at DESC, id DESC LIMIT 1), 'initial')`, clientID, a.Period).Scan(&a.CycleKey)
	if err != nil {
		return nil, err
	}
	var claimExists bool
	err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM client_actions
		WHERE client_id=$1::uuid AND period_code=$2 AND cycle_key=$3 AND kind='claim')`,
		clientID, a.Period, a.CycleKey).Scan(&claimExists)
	if err != nil {
		return nil, err
	}
	if a.Kind == "claim" && claimExists {
		return nil, ErrClaimExists
	}
	if a.Kind == "followup" && !claimExists {
		return nil, ErrClaimRequired
	}
	if a.Kind == "followup" {
		var exists bool
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM client_actions
			WHERE client_id=$1::uuid AND period_code=$2 AND cycle_key=$3 AND kind='followup')`,
			clientID, a.Period, a.CycleKey).Scan(&exists)
		if err != nil {
			return nil, err
		}
		if exists {
			return nil, ErrFollowupExists
		}
	}
	err = tx.QueryRow(ctx, `INSERT INTO client_actions
		(client_id,kind,letter_number,letter_date,status,comment,author_id,period_code,cycle_key,sanction_type)
		VALUES($1::uuid,$2,$3,$4,$5,$6,$7::uuid,$8,$9,NULLIF($10,'')) RETURNING id::text`,
		clientID, a.Kind, a.Number, a.Date, a.Status, a.Comment, actor, a.Period, a.CycleKey, a.SanctionType).Scan(&a.ID)
	if err != nil {
		return nil, err
	}
	title := a.Status
	if a.Kind != "followup" {
		names := map[string]string{"fine": "Штраф", "certificate_revocation": "Отзыв сертификатов"}
		name := "Претензия"
		if a.Kind == "sanction" {
			name = names[a.SanctionType]
			if name == "" {
				name = "Санкция"
			}
		}
		title = name + " № " + a.Number + " · " + a.Status
	}
	if a.Comment != "" {
		title += " · " + a.Comment
	}
	_, err = tx.Exec(ctx, `INSERT INTO client_events
		(client_id,event_type,event_date,comment,author_id,period_code) VALUES($1::uuid,'claim',$2,$3,$4::uuid,$5)`,
		clientID, a.Date, title, actor, a.Period)
	if err != nil {
		return nil, err
	}
	if err = tx.Commit(ctx); err != nil {
		return nil, err
	}
	a.AuthorID = actor
	return &a, nil
}
