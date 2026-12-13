CREATE INDEX IF NOT EXISTS client_events_author_date_idx
    ON client_events (author_id, event_date) WHERE event_type = 'call';
