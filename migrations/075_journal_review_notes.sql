-- Reasons for independent journal review decisions; posted journals remain immutable.
CREATE TABLE tpa.journal_review_notes (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_id UUID NOT NULL REFERENCES tpa.journal_entries(id),
  action TEXT NOT NULL CHECK (action IN ('returned','rejected')),
  actor_id TEXT NOT NULL REFERENCES public."user"(id),
  note TEXT NOT NULL CHECK (length(btrim(note)) BETWEEN 3 AND 1000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX journal_review_notes_journal ON tpa.journal_review_notes(journal_id,id);

CREATE FUNCTION tpa.guard_journal_review_notes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Journal review notes are append-only'; END $$;
CREATE TRIGGER journal_review_notes_guard BEFORE UPDATE OR DELETE ON tpa.journal_review_notes
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_journal_review_notes();

CREATE FUNCTION tpa.guard_period_close_readiness() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='open' AND NEW.status='closed' AND
      (SELECT count(*) FROM tpa.finance_setup_sections WHERE status='approved' AND approved_payload IS NOT NULL) <> 12 THEN
    RAISE EXCEPTION 'Finance setup must be fully reviewed before closing a period';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_period_close_readiness BEFORE UPDATE ON tpa.accounting_periods
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_period_close_readiness();
