package store

// ValidateClientRows rejects every occurrence of an ambiguous directory key.
// Both preview and transactional persistence apply the same rule.
func ValidateClientRows(rows []NewClientData) ([]NewClientData, []ParsedError) {
	counts := make(map[string]int)
	for _, row := range rows {
		counts[row.ExternalID]++
	}
	valid := make([]NewClientData, 0, len(rows))
	problems := make([]ParsedError, 0)
	for _, row := range rows {
		code, message := "", ""
		if row.ExternalID == "" {
			code, message = "MISSING_KEY", "external_id is required"
		} else if counts[row.ExternalID] > 1 {
			code, message = "DUPLICATE_KEY", "All repeated client rows are rejected: "+row.ExternalID
		}
		if code == "" {
			valid = append(valid, row)
			continue
		}
		position := row.SourceRow
		column := row.SourceColumn
		if column == "" {
			column = "external_id"
		}
		problems = append(problems, ParsedError{Scope: "row", Sheet: row.SourceSheet, Row: &position, Column: column, Code: code, Message: message, RawValue: row.ExternalID, ExternalID: row.ExternalID})
	}
	return valid, problems
}
