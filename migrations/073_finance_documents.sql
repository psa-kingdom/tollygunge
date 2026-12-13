-- Operational document drafts and review; deliberately no ledger posting or official numbering.
CREATE TABLE tpa.finance_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('supplier','customer','both')),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 160),
  email TEXT CHECK (email IS NULL OR length(email) <= 254),
  tax_identifier TEXT CHECK (tax_identifier IS NULL OR length(tax_identifier) <= 32),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT NOT NULL REFERENCES public."user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX finance_parties_name ON tpa.finance_parties(lower(name));

CREATE TABLE tpa.finance_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('invoice','bill','purchase','expense','receipt','payment','contra','credit_note')),
  document_date DATE NOT NULL,
  due_date DATE,
  party_id UUID REFERENCES tpa.finance_parties(id),
  reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 120),
  narration TEXT NOT NULL CHECK (length(btrim(narration)) BETWEEN 3 AND 1000),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0 AND amount_paise <= 9000000000000),
  tax_paise BIGINT NOT NULL DEFAULT 0 CHECK (tax_paise >= 0 AND tax_paise <= amount_paise),
  payment_method TEXT CHECK (payment_method IS NULL OR length(payment_method) <= 80),
  cost_centre TEXT CHECK (cost_centre IS NULL OR length(cost_centre) <= 80),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','verified','approved','returned','rejected')),
  created_by TEXT NOT NULL REFERENCES public."user"(id),
  verified_by TEXT REFERENCES public."user"(id),
  approved_by TEXT REFERENCES public."user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (due_date IS NULL OR due_date >= document_date),
  CHECK (verified_by IS NULL OR verified_by <> created_by),
  CHECK (approved_by IS NULL OR (approved_by <> created_by AND approved_by <> verified_by))
);
CREATE INDEX finance_documents_queue ON tpa.finance_documents(status, created_at DESC);
CREATE INDEX finance_documents_party ON tpa.finance_documents(party_id, document_date DESC);

CREATE TABLE tpa.finance_document_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES tpa.finance_documents(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES public."user"(id),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION tpa.guard_finance_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Finance documents cannot be deleted'; END IF;
  IF NEW.id <> OLD.id OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
      OR NEW.version <> OLD.version + 1 THEN RAISE EXCEPTION 'Finance document identity and version are immutable'; END IF;
  IF OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'Final finance documents are immutable'; END IF;
  IF NOT ((OLD.status = 'draft' AND NEW.status IN ('submitted','draft'))
      OR (OLD.status = 'returned' AND NEW.status IN ('submitted','returned','draft'))
      OR (OLD.status = 'submitted' AND NEW.status IN ('verified','returned','rejected'))
      OR (OLD.status = 'verified' AND NEW.status IN ('approved','returned','rejected'))) THEN
    RAISE EXCEPTION 'Invalid finance document status transition';
  END IF;
  IF OLD.status NOT IN ('draft','returned') AND (NEW.kind,NEW.document_date,NEW.due_date,NEW.party_id,
      NEW.reference,NEW.narration,NEW.amount_paise,NEW.tax_paise,NEW.payment_method,NEW.cost_centre)
    IS DISTINCT FROM (OLD.kind,OLD.document_date,OLD.due_date,OLD.party_id,
      OLD.reference,OLD.narration,OLD.amount_paise,OLD.tax_paise,OLD.payment_method,OLD.cost_centre) THEN
    RAISE EXCEPTION 'Submitted finance document details are immutable';
  END IF;
  IF NEW.status = 'verified' AND (OLD.status <> 'submitted' OR NEW.verified_by IS NULL
      OR NEW.verified_at IS NULL OR NEW.verified_by = NEW.created_by) THEN
    RAISE EXCEPTION 'Independent verification required';
  END IF;
  IF NEW.status = 'approved' AND (OLD.status <> 'verified' OR NEW.approved_by IS NULL
      OR NEW.approved_at IS NULL OR NEW.approved_by IN (NEW.created_by,NEW.verified_by)) THEN
    RAISE EXCEPTION 'Independent approval required';
  END IF;
  IF NEW.status = 'submitted' AND NEW.submitted_at IS NULL THEN RAISE EXCEPTION 'Submission timestamp required'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_document_guard BEFORE UPDATE OR DELETE ON tpa.finance_documents
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_document();

CREATE FUNCTION tpa.guard_finance_document_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Finance document history is append-only'; END $$;
CREATE TRIGGER finance_document_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_document_history
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_document_history();
