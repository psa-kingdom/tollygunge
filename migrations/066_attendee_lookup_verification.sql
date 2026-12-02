CREATE TABLE tpa.attendee_lookup_codes (
  email TEXT PRIMARY KEY,
  digest TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
