ALTER TABLE import_jobs ADD COLUMN preview_revision bigint GENERATED ALWAYS AS IDENTITY UNIQUE;
ALTER TABLE import_jobs ADD COLUMN preview_token text UNIQUE;
