-- Blank, reviewable finance configuration. No opening balance or policy is assumed.
CREATE TABLE tpa.finance_setup_sections (
  section TEXT PRIMARY KEY CHECK (section IN ('fiscal','opening','mapping','tax','banking','numbering','approvals','cost_centres','budgets','parties','categories','reporting')),
  draft_payload JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(draft_payload) = 'object'),
  approved_payload JSONB CHECK (approved_payload IS NULL OR jsonb_typeof(approved_payload) = 'object'),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved')),
  prepared_by TEXT REFERENCES public."user"(id),
  approved_by TEXT REFERENCES public."user"(id),
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL AND approved_by <> prepared_by))
);

INSERT INTO tpa.finance_setup_sections(section) VALUES
  ('fiscal'),('opening'),('mapping'),('tax'),('banking'),('numbering'),
  ('approvals'),('cost_centres'),('budgets'),('parties'),('categories'),('reporting');

CREATE TABLE tpa.finance_setup_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  section TEXT NOT NULL REFERENCES tpa.finance_setup_sections(section),
  action TEXT NOT NULL CHECK (action IN ('saved','submitted','approved')),
  actor_id TEXT NOT NULL REFERENCES public."user"(id),
  version INTEGER NOT NULL,
  payload JSONB NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION tpa.guard_finance_setup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Finance setup sections cannot be deleted'; END IF;
  IF OLD.section <> NEW.section OR NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Finance setup identity and version are immutable';
  END IF;
  IF NEW.status = 'approved' AND (OLD.status <> 'submitted' OR NEW.approved_by = NEW.prepared_by
      OR NEW.approved_payload IS DISTINCT FROM NEW.draft_payload) THEN
    RAISE EXCEPTION 'Finance setup approval requires independent review of the submitted draft';
  END IF;
  IF NEW.status = 'submitted' AND (OLD.status NOT IN ('draft','submitted') OR NEW.prepared_by IS NULL
      OR NEW.submitted_at IS NULL OR NEW.draft_payload = '{}'::jsonb) THEN
    RAISE EXCEPTION 'Finance setup submission requires a prepared nonempty draft';
  END IF;
  IF OLD.status = 'submitted' AND NEW.status = 'draft' AND NEW.prepared_by IS DISTINCT FROM OLD.prepared_by THEN
    RAISE EXCEPTION 'Only the preparer can revise a submitted finance setup section';
  END IF;
  IF NEW.status = 'draft' AND NEW.approved_payload IS DISTINCT FROM OLD.approved_payload THEN
    RAISE EXCEPTION 'Approved finance setup snapshots are immutable outside approval';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_setup_guard BEFORE UPDATE OR DELETE ON tpa.finance_setup_sections
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_setup();

CREATE FUNCTION tpa.guard_finance_setup_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Finance setup history is append-only'; END $$;
CREATE TRIGGER finance_setup_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_setup_history
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_setup_history();
