package store

import "testing"

func TestClientDuplicatesRejectEveryOccurrenceWithCoordinates(t *testing.T) {
	valid, problems := ValidateClientRows([]NewClientData{{ExternalID: "AAA00001", SourceRow: 3, SourceSheet: "Все КЦР"}, {ExternalID: "AAA00002", SourceRow: 4, SourceSheet: "Все КЦР"}, {ExternalID: "AAA00001", SourceRow: 5, SourceSheet: "Все КЦР"}})
	if len(valid) != 1 || valid[0].ExternalID != "AAA00002" || len(problems) != 2 {
		t.Fatalf("valid=%+v problems=%+v", valid, problems)
	}
	for i, p := range problems {
		want := 3 + i*2
		if p.Code != "DUPLICATE_KEY" || p.Row == nil || *p.Row != want || p.Sheet != "Все КЦР" || p.ExternalID != "AAA00001" || p.RawValue != "AAA00001" || p.Column != "external_id" {
			t.Fatalf("missing duplicate coordinates: %+v", p)
		}
	}
	again, more := ValidateClientRows(valid)
	if len(again) != 1 || len(more) != 0 {
		t.Fatal("valid rows changed during repeated validation")
	}
}
