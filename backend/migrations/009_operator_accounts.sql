ALTER TABLE users
    ADD COLUMN display_name text NOT NULL DEFAULT '',
    ADD COLUMN disabled_at timestamptz,
    ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

UPDATE users SET display_name = CASE username
    WHEN 'admin' THEN 'Администратор'
    WHEN 'operator-a' THEN 'Оператор А'
    WHEN 'operator-b' THEN 'Оператор Б'
    ELSE username
END WHERE display_name = '';

CREATE INDEX IF NOT EXISTS clients_assigned_to_idx ON clients (assigned_to) WHERE assigned_to IS NOT NULL;
