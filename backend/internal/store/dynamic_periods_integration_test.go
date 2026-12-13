package store

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/KoznovaAV/Re-Hub/backend/internal/db"
)

func TestNewPeriodsAreWrittenOnlyForAcceptedRows(t *testing.T) {
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL required")
	}
	ctx := context.Background()
	pool, err := db.Open(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if _, err := db.Migrate(ctx, pool); err != nil {
		t.Fatal(err)
	}
	scope := []string{"2073Q4", "Y2074", "2074Q1"}
	const clientCode = "PERIOD-DEMO-TEST"
	const fileName = "period-regression.xlsx"
	defer func() {
		statements := []struct {
			query string
			arg   any
		}{
			{"DELETE FROM import_jobs WHERE file_name=$1", fileName},
			{"DELETE FROM slices WHERE file_name=$1", fileName},
			{"DELETE FROM clients WHERE external_id=$1", clientCode},
			{"DELETE FROM report_periods WHERE label=ANY($1)", scope},
		}
		for _, statement := range statements {
			if _, err := pool.Exec(ctx, statement.query, statement.arg); err != nil {
				t.Errorf("cleanup %q: %v", statement.query, err)
			}
		}
	}()
	if _, err := pool.Exec(ctx, "INSERT INTO clients(external_id,name) VALUES($1,'Period test')", clientCode); err != nil {
		t.Fatal(err)
	}
	s := New(pool)
	total := 10
	rows := []ParsedRow{
		{ExternalID: clientCode, PeriodCode: scope[0], TotalDocs: &total, NotSent: 2},
		{ExternalID: clientCode, PeriodCode: scope[1], TotalDocs: &total},
		{ExternalID: clientCode, PeriodCode: scope[2], NotSent: 1},
	}
	date := time.Date(2074, 4, 1, 0, 0, 0, 0, time.UTC)
	count := func(want int) {
		t.Helper()
		var got int
		err := pool.QueryRow(ctx, "SELECT count(*) FROM report_periods WHERE label=ANY($1)", scope).Scan(&got)
		if err != nil || got != want {
			t.Fatalf("new periods = %d, want %d: %v", got, want, err)
		}
	}
	valid, problems, token, err := s.PreviewSnapshot(ctx, scope, date, rows, nil, "period-regression")
	if err != nil || len(valid) != 2 || len(problems) != 1 || problems[0].Code != "TOTAL_MISSING_FIRST_OBSERVATION" {
		t.Fatalf("preview = %v, %v, %v", valid, problems, err)
	}
	count(0)
	for range 2 {
		result, err := s.CommitSnapshot(ctx, fileName, "customer_october_tabs_v1",
			scope, date, "", len(rows), rows, nil,
			SnapshotCommit{Token: token, Fingerprint: "period-regression", AcceptPartial: true})
		if err != nil || result.RowsOK != 2 || result.RowsErrors != 1 {
			t.Fatalf("commit = %+v, %v", result, err)
		}
		count(2)
	}
	if _, _, _, err := s.PreviewSnapshot(ctx, scope, date, rows, nil, "changed-file"); !errors.Is(err, ErrSnapshotDateExists) {
		t.Fatalf("repeat preview: %v", err)
	}
	newScope := []string{scope[2], scope[0]}
	replacement := []ParsedRow{
		{ExternalID: clientCode, PeriodCode: scope[2], TotalDocs: &total, NotSent: 6},
		{ExternalID: clientCode, PeriodCode: scope[0], TotalDocs: &total, NotSent: 9},
	}
	if _, err := s.CommitSnapshot(ctx, "other-file.xlsx", "customer_october_tabs_v1",
		newScope, date, "", len(replacement), replacement, nil, SnapshotCommit{}); !errors.Is(err, ErrSnapshotDateExists) {
		t.Fatalf("overlapping snapshot: %v", err)
	}
	replacement[1].ExternalID = "PERIOD-DEMO-UNKNOWN"
	if _, err := s.CommitSnapshot(ctx, "other-file.xlsx", "customer_october_tabs_v1",
		newScope, date, "", len(replacement), replacement, nil, SnapshotCommit{AcceptPartial: true}); !errors.Is(err, ErrSnapshotDateExists) {
		t.Fatalf("overlapping snapshot with invalid rows: %v", err)
	}
	count(2)
	clients, _, err := s.ListClients(ctx, ListFilters{ExternalID: clientCode, PeriodCode: scope[0]})
	if err != nil || len(clients) != 1 || clients[0].Latest == nil || clients[0].Latest.NotSentDocs != 2 {
		t.Fatalf("original snapshot changed: %+v, %v", clients, err)
	}
}
