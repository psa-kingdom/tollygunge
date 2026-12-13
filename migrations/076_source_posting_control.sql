-- Controlled, initially disabled source-to-ledger posting. No historical source is backfilled.
CREATE UNIQUE INDEX journal_one_primary_source ON tpa.journal_entries(source_kind,source_id)
  WHERE source_id IS NOT NULL AND reversal_of IS NULL;

CREATE TABLE tpa.finance_posting_control (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  state TEXT NOT NULL DEFAULT 'disabled' CHECK (state IN ('disabled','pending','enabled')),
  setup_versions JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(setup_versions)='object'),
  prepared_by TEXT REFERENCES public."user"(id),
  approved_by TEXT REFERENCES public."user"(id),
  prepared_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>0),
  CHECK (state<>'enabled' OR (prepared_by IS NOT NULL AND approved_by IS NOT NULL
    AND prepared_by<>approved_by AND approved_at IS NOT NULL))
);
INSERT INTO tpa.finance_posting_control(singleton) VALUES(true);

CREATE TABLE tpa.finance_posting_control_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  action TEXT NOT NULL CHECK (action IN ('requested','enabled','disabled')),
  actor_id TEXT NOT NULL REFERENCES public."user"(id),
  setup_versions JSONB NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION tpa.guard_finance_posting_control() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE approved_versions JSONB;
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Finance posting control cannot be deleted'; END IF;
  IF NEW.singleton IS DISTINCT FROM OLD.singleton OR NEW.version<>OLD.version+1 THEN
    RAISE EXCEPTION 'Posting control identity and version are immutable';
  END IF;
  IF NEW.state='pending' AND (OLD.state<>'disabled' OR NEW.prepared_by IS NULL
      OR NEW.prepared_at IS NULL OR NEW.approved_by IS NOT NULL) THEN
    RAISE EXCEPTION 'Posting activation requires a new preparation';
  END IF;
  IF NEW.state='enabled' THEN
    IF OLD.state<>'pending' OR NEW.prepared_by<>OLD.prepared_by OR NEW.approved_by IS NULL
        OR NEW.approved_by=NEW.prepared_by OR NEW.approved_at IS NULL
        OR NEW.setup_versions IS DISTINCT FROM OLD.setup_versions THEN
      RAISE EXCEPTION 'Independent approval of the prepared setup is required';
    END IF;
    PERFORM 1 FROM tpa.finance_setup_sections ORDER BY section FOR SHARE;
    SELECT jsonb_object_agg(section,to_jsonb(version)) INTO approved_versions
      FROM tpa.finance_setup_sections WHERE status='approved' AND approved_payload IS NOT NULL;
    IF (SELECT count(*) FROM tpa.finance_setup_sections WHERE status='approved' AND approved_payload IS NOT NULL)<>12
        OR NEW.setup_versions IS DISTINCT FROM approved_versions THEN
      RAISE EXCEPTION 'All reviewed finance setup versions are required';
    END IF;
  END IF;
  IF NEW.state='disabled' AND OLD.state='disabled' THEN
    RAISE EXCEPTION 'Posting control is already disabled';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_posting_control_guard BEFORE UPDATE OR DELETE ON tpa.finance_posting_control
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_posting_control();

CREATE FUNCTION tpa.guard_finance_posting_control_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Finance posting control history is append-only'; END $$;
CREATE TRIGGER finance_posting_control_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_posting_control_history
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_posting_control_history();

CREATE FUNCTION tpa.guard_source_journal_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE control_state TEXT; control_versions JSONB; approved_versions JSONB;
BEGIN
  IF NEW.status<>'posted' OR OLD.status='posted' OR NEW.source_kind IS NULL THEN RETURN NEW; END IF;
  IF NEW.source_kind='manual' THEN RAISE EXCEPTION 'Manual journals must not use a source identifier'; END IF;
  SELECT state,setup_versions INTO control_state,control_versions FROM tpa.finance_posting_control WHERE singleton=true FOR SHARE;
  PERFORM 1 FROM tpa.finance_setup_sections ORDER BY section FOR SHARE;
  SELECT jsonb_object_agg(section,to_jsonb(version)) INTO approved_versions
    FROM tpa.finance_setup_sections WHERE status='approved' AND approved_payload IS NOT NULL;
  IF control_state<>'enabled' OR (SELECT count(*) FROM tpa.finance_setup_sections WHERE status='approved' AND approved_payload IS NOT NULL)<>12
      OR control_versions IS DISTINCT FROM approved_versions THEN
    RAISE EXCEPTION 'Source posting is disabled until reviewed setup is activated';
  END IF;
  IF NEW.source_kind='finance_entry' AND NOT EXISTS (
    SELECT 1 FROM tpa.finance_entries WHERE id=NEW.source_id AND status='approved' AND source<>'legacy'
  ) THEN RAISE EXCEPTION 'Operational finance source is not approved for posting'; END IF;
  IF NEW.source_kind='membership_payment' AND NOT EXISTS (
    SELECT 1 FROM tpa.membership_payments WHERE id=NEW.source_id
  ) THEN RAISE EXCEPTION 'Membership payment source is missing'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER source_journal_post_guard BEFORE UPDATE ON tpa.journal_entries
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_source_journal_post();
