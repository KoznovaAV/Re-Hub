ALTER TABLE client_actions DROP CONSTRAINT client_actions_kind_check;
ALTER TABLE client_actions ADD CONSTRAINT client_actions_kind_check
    CHECK (kind IN ('claim', 'sanction', 'followup'));
ALTER TABLE client_actions
    ADD COLUMN period_code text REFERENCES report_periods(label),
    ADD COLUMN cycle_key text,
    ADD COLUMN sanction_type text CHECK (sanction_type IN ('fine', 'certificate_revocation')),
    ADD CONSTRAINT client_actions_cycle_scope CHECK ((period_code IS NULL) = (cycle_key IS NULL));

CREATE UNIQUE INDEX client_actions_one_step_per_cycle
    ON client_actions (client_id, period_code, cycle_key, kind)
    WHERE cycle_key IS NOT NULL AND kind IN ('claim', 'followup');
