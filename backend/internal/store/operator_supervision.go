package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type DistributionCount struct {
	ID    string `json:"id"`
	Name  string `json:"display_name"`
	Count int    `json:"count"`
}

func (s *Store) DistributeClients(ctx context.Context, codes, operatorIDs []string, period, actor string, preview bool, counts map[string]int) ([]DistributionCount, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `SELECT id::text AS id, COALESCE(NULLIF(display_name,''),username) AS name, 0 AS count
		FROM users WHERE id=ANY($1::text[]::uuid[]) AND role='operator' AND disabled_at IS NULL
		AND NOT must_change_password ORDER BY users.id FOR SHARE`, operatorIDs)
	if err != nil {
		return nil, err
	}
	operators, err := pgx.CollectRows(rows, pgx.RowToStructByName[DistributionCount])
	if err != nil {
		return nil, err
	}
	if len(operators) != len(operatorIDs) {
		return nil, ErrConflict
	}

	rows, err = tx.Query(ctx, `SELECT external_id FROM clients WHERE external_id=ANY($1::text[])
		AND assigned_to IS NULL AND NOT inactive AND NOT excluded AND stage<>'Закрыт'
		ORDER BY external_id FOR UPDATE`, codes)
	if err != nil {
		return nil, err
	}
	locked, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	if len(locked) != len(codes) {
		return nil, ErrConflict
	}

	no := false
	candidates, _, err := listClients(ctx, tx, ListFilters{ExternalIDs: locked, PeriodCode: period,
		CallList: true, Assigned: "free", Excluded: &no, Inactive: &no, Limit: len(locked)})
	if err != nil {
		return nil, err
	}
	if len(candidates) != len(locked) {
		return nil, ErrConflict
	}

	targets := make([]string, 0, len(locked))
	if counts == nil {
		for i := range locked {
			operator := &operators[i%len(operators)]
			targets = append(targets, operator.ID)
			operator.Count++
		}
	} else {
		for i := range operators {
			operator := &operators[i]
			operator.Count = counts[operator.ID]
			for range operator.Count {
				targets = append(targets, operator.ID)
			}
		}
	}
	if preview {
		return operators, nil
	}

	_, err = tx.Exec(ctx, `WITH distributed AS (
		UPDATE clients c SET assigned_to=d.operator_id::uuid, in_pool=false, stage='В работе', updated_at=now()
		FROM unnest($1::text[], $2::text[]) AS d(code,operator_id)
		WHERE c.external_id=d.code RETURNING c.id, c.assigned_to
	)
	INSERT INTO client_events(client_id,event_type,event_date,comment,author_id)
	SELECT d.id,'system',CURRENT_DATE,'Назначен оператор: ' || COALESCE(NULLIF(u.display_name,''),u.username),
		NULLIF($3,'')::uuid FROM distributed d JOIN users u ON u.id=d.assigned_to`, locked, targets, actor)
	if err != nil {
		return nil, err
	}
	return operators, tx.Commit(ctx)
}

type OperatorActivityRow struct {
	ID      string `json:"id"`
	Name    string `json:"display_name"`
	Clients int    `json:"clients"`
	Calls   int    `json:"calls"`
	Reached int    `json:"reached"`
	Missed  int    `json:"missed"`
}

func OperatorActivity(ctx context.Context, pool *pgxpool.Pool, day time.Time) ([]OperatorActivityRow, error) {
	rows, err := pool.Query(ctx, `SELECT u.id::text AS id, COALESCE(NULLIF(u.display_name,''),u.username) AS name,
		count(DISTINCT e.client_id) AS clients, count(e.id) AS calls,
		count(*) FILTER (WHERE e.result='Дозвон') AS reached,
		count(*) FILTER (WHERE e.result='Недозвон') AS missed
		FROM users u LEFT JOIN client_events e ON e.author_id=u.id AND e.event_type='call' AND e.event_date=$1
		WHERE u.role='operator' GROUP BY u.id
		HAVING u.disabled_at IS NULL OR count(e.id)>0
		ORDER BY name, u.id`, day)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[OperatorActivityRow])
}

type OperatorCall struct {
	ID           string `json:"id"`
	ClientID     string `json:"client_id"`
	ClientName   string `json:"client_name"`
	ExternalID   string `json:"external_id"`
	Result       string `json:"result"`
	CallbackDate string `json:"callback_on"`
}

func OperatorCalls(ctx context.Context, pool *pgxpool.Pool, operatorID string, day time.Time, offset int) ([]OperatorCall, bool, error) {
	const pageSize = 50
	rows, err := pool.Query(ctx, `SELECT e.id::text AS id, c.id::text AS client_id, c.name AS client_name, c.external_id,
		COALESCE(e.result,'') AS result, COALESCE(e.callback_on::text,'') AS callback_date
		FROM client_events e JOIN users u ON u.id=e.author_id AND u.role='operator' JOIN clients c ON c.id=e.client_id
		WHERE u.id=$1::uuid AND e.event_type='call' AND e.event_date=$2
		ORDER BY e.created_at DESC, e.id DESC LIMIT $3 OFFSET $4`, operatorID, day, pageSize+1, offset)
	if err != nil {
		return nil, false, err
	}
	calls, err := pgx.CollectRows(rows, pgx.RowToStructByName[OperatorCall])
	if len(calls) > pageSize {
		return calls[:pageSize], true, err
	}
	return calls, false, err
}
