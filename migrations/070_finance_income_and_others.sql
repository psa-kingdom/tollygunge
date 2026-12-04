ALTER TABLE tpa.finance_entries ALTER COLUMN event_id DROP NOT NULL;
ALTER TABLE tpa.finance_entries DROP CONSTRAINT finance_entries_kind_check;
ALTER TABLE tpa.finance_entries ADD CHECK(kind IN ('receipt','refund','expenses','income'));
ALTER TABLE tpa.finance_entries ADD COLUMN participant_email TEXT, ADD COLUMN payment_at TIMESTAMPTZ;
ALTER TABLE tpa.finance_entries ADD CHECK(event_id IS NOT NULL OR (kind IN ('income','expenses') AND registration_id IS NULL));
CREATE TABLE tpa.finance_categories (
  kind TEXT NOT NULL CHECK(kind IN ('income','expenses')),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  PRIMARY KEY(kind,name)
);
CREATE UNIQUE INDEX finance_category_name_lower ON tpa.finance_categories(kind,lower(name));
CREATE TABLE tpa.finance_line_files (
  id UUID PRIMARY KEY,
  entry_id UUID NOT NULL REFERENCES tpa.finance_entries(id),
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK(content_type IN ('application/pdf','image/jpeg','image/png')),
  payload BYTEA NOT NULL CHECK(octet_length(payload) BETWEEN 1 AND 5242880)
);
