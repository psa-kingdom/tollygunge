-- Additive accounting foundation. Existing operational finance entries are not posted here.
CREATE TABLE tpa.accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (length(btrim(code)) BETWEEN 1 AND 32),
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by TEXT REFERENCES public."user"(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on),
  CHECK ((status = 'open' AND closed_by IS NULL AND closed_at IS NULL)
      OR (status = 'closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL)),
  EXCLUDE USING gist (daterange(starts_on, ends_on, '[]') WITH &&)
);

CREATE TABLE tpa.ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (length(btrim(code)) BETWEEN 1 AND 32),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  class TEXT NOT NULL CHECK (class IN ('asset', 'liability', 'fund', 'income', 'expense')),
  parent_id UUID REFERENCES tpa.ledger_accounts(id),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TABLE tpa.journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_id UUID NOT NULL REFERENCES tpa.accounting_periods(id),
  entry_date DATE NOT NULL,
  narration TEXT NOT NULL CHECK (length(btrim(narration)) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'returned', 'approved', 'posted', 'rejected')),
  source_kind TEXT CHECK (source_kind IN ('manual', 'finance_entry', 'membership_payment')),
  source_id UUID,
  posting_key TEXT UNIQUE CHECK (posting_key IS NULL OR length(btrim(posting_key)) BETWEEN 1 AND 200),
  reversal_of UUID UNIQUE REFERENCES tpa.journal_entries(id),
  created_by TEXT NOT NULL REFERENCES public."user"(id),
  updated_by TEXT NOT NULL REFERENCES public."user"(id),
  approved_by TEXT REFERENCES public."user"(id),
  posted_by TEXT REFERENCES public."user"(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (approved_by IS NULL OR approved_by <> created_by),
  CHECK ((source_kind IS NULL AND source_id IS NULL) OR (source_kind IS NOT NULL AND source_id IS NOT NULL)),
  CHECK ((status <> 'posted') OR (approved_by IS NOT NULL AND posted_by IS NOT NULL AND posted_at IS NOT NULL))
);
CREATE INDEX journal_entries_period_status ON tpa.journal_entries(period_id, status, entry_date);
CREATE INDEX journal_entries_source ON tpa.journal_entries(source_kind, source_id) WHERE source_id IS NOT NULL;

CREATE TABLE tpa.journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES tpa.journal_entries(id),
  line_number INTEGER NOT NULL CHECK (line_number > 0),
  account_id UUID NOT NULL REFERENCES tpa.ledger_accounts(id),
  debit_paise BIGINT NOT NULL DEFAULT 0 CHECK (debit_paise >= 0),
  credit_paise BIGINT NOT NULL DEFAULT 0 CHECK (credit_paise >= 0),
  memo TEXT NOT NULL DEFAULT '',
  UNIQUE (journal_id, line_number),
  CHECK ((debit_paise > 0 AND credit_paise = 0) OR (credit_paise > 0 AND debit_paise = 0))
);
CREATE INDEX journal_lines_account ON tpa.journal_lines(account_id, journal_id);

CREATE TABLE tpa.journal_history (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  journal_id UUID NOT NULL REFERENCES tpa.journal_entries(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES public."user"(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION tpa.guard_journal_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry_status TEXT; target_journal UUID;
BEGIN
  target_journal := CASE WHEN TG_OP = 'DELETE' THEN OLD.journal_id ELSE NEW.journal_id END;
  SELECT status INTO entry_status FROM tpa.journal_entries
    WHERE id = target_journal FOR UPDATE;
  IF entry_status IS NULL OR entry_status NOT IN ('draft', 'returned') THEN
    RAISE EXCEPTION 'Journal lines can only change in draft or returned state';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.journal_id <> OLD.journal_id THEN
    RAISE EXCEPTION 'Journal lines cannot move between entries';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER journal_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.journal_lines
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_journal_lines();

CREATE FUNCTION tpa.guard_journal_entry() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE period_start DATE; period_end DATE; period_status TEXT;
DECLARE line_count INTEGER; debit_total NUMERIC; credit_total NUMERIC; inactive_count INTEGER;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Journal entries cannot be deleted'; END IF;
  SELECT starts_on, ends_on, status INTO period_start, period_end, period_status
    FROM tpa.accounting_periods WHERE id = NEW.period_id FOR SHARE;
  IF period_start IS NULL OR NEW.entry_date NOT BETWEEN period_start AND period_end THEN
    RAISE EXCEPTION 'Journal date must belong to its accounting period';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR period_status <> 'open' THEN
      RAISE EXCEPTION 'New journals must start as drafts in an open period';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'posted' OR OLD.status = 'rejected' THEN
    RAISE EXCEPTION 'Posted or rejected journals are immutable';
  END IF;
  IF NEW.created_by <> OLD.created_by OR NEW.period_id <> OLD.period_id
      OR NEW.source_kind IS DISTINCT FROM OLD.source_kind
      OR NEW.source_id IS DISTINCT FROM OLD.source_id
      OR NEW.posting_key IS DISTINCT FROM OLD.posting_key
      OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of THEN
    RAISE EXCEPTION 'Journal identity and source cannot change';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Journal version must increment exactly once';
  END IF;
  IF OLD.status = 'approved' AND (NEW.approved_by IS DISTINCT FROM OLD.approved_by
      OR NEW.approved_at IS DISTINCT FROM OLD.approved_at) THEN
    RAISE EXCEPTION 'Approval history cannot change at posting';
  END IF;
  IF NOT ((OLD.status = 'draft' AND NEW.status IN ('draft', 'submitted'))
      OR (OLD.status = 'returned' AND NEW.status IN ('returned', 'submitted'))
      OR (OLD.status = 'submitted' AND NEW.status IN ('returned', 'rejected', 'approved'))
      OR (OLD.status = 'approved' AND NEW.status = 'posted')) THEN
    RAISE EXCEPTION 'Invalid journal transition from % to %', OLD.status, NEW.status;
  END IF;
  IF period_status <> 'open' THEN
    RAISE EXCEPTION 'Closed accounting period cannot be modified';
  END IF;
  IF NEW.status = 'submitted' AND NEW.submitted_at IS NULL THEN
    RAISE EXCEPTION 'Submission timestamp is required';
  END IF;
  IF NEW.status IN ('approved', 'posted') AND (NEW.approved_by IS NULL OR NEW.approved_at IS NULL) THEN
    RAISE EXCEPTION 'Approval actor and timestamp are required';
  END IF;
  IF NEW.status = 'approved' AND NEW.updated_by <> NEW.approved_by THEN
    RAISE EXCEPTION 'Approval actor must match the recorded change actor';
  END IF;
  IF NEW.status = 'approved' THEN
    SELECT count(*), coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0),
      count(*) FILTER (WHERE NOT a.active)
      INTO line_count, debit_total, credit_total, inactive_count
      FROM tpa.journal_lines l JOIN tpa.ledger_accounts a ON a.id = l.account_id
      WHERE l.journal_id = NEW.id;
    IF line_count < 2 OR debit_total <= 0 OR debit_total <> credit_total OR inactive_count > 0 THEN
      RAISE EXCEPTION 'Approval requires at least two active-account lines and equal positive debits and credits';
    END IF;
  END IF;
  IF NEW.status = 'posted' THEN
    IF NEW.posted_by IS NULL OR NEW.posted_at IS NULL THEN
      RAISE EXCEPTION 'Posting actor and timestamp are required';
    END IF;
    IF NEW.updated_by <> NEW.posted_by THEN
      RAISE EXCEPTION 'Posting actor must match the recorded change actor';
    END IF;
    SELECT count(*), coalesce(sum(debit_paise), 0), coalesce(sum(credit_paise), 0),
      count(*) FILTER (WHERE NOT a.active)
      INTO line_count, debit_total, credit_total, inactive_count
      FROM tpa.journal_lines l JOIN tpa.ledger_accounts a ON a.id = l.account_id
      WHERE l.journal_id = NEW.id;
    IF line_count < 2 OR debit_total <= 0 OR debit_total <> credit_total OR inactive_count > 0 THEN
      RAISE EXCEPTION 'Posted journal requires at least two active-account lines and equal positive debits and credits';
    END IF;
    IF NEW.reversal_of IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM tpa.journal_entries WHERE id = NEW.reversal_of AND status = 'posted'
    ) THEN
      RAISE EXCEPTION 'A reversal must reference a posted journal';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_entry_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.journal_entries
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_journal_entry();

CREATE FUNCTION tpa.record_journal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO tpa.journal_history(journal_id, from_status, to_status, actor_id)
      VALUES (NEW.id, CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.status END, NEW.status, NEW.updated_by);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_history_record AFTER INSERT OR UPDATE ON tpa.journal_entries
  FOR EACH ROW EXECUTE FUNCTION tpa.record_journal_history();

CREATE FUNCTION tpa.guard_journal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Journal history is append-only';
END $$;
CREATE TRIGGER journal_history_guard BEFORE UPDATE OR DELETE ON tpa.journal_history
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_journal_history();

CREATE FUNCTION tpa.guard_accounting_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Accounting periods cannot be deleted'; END IF;
  IF OLD.status = 'closed' THEN RAISE EXCEPTION 'Closed periods require a separate controlled reopening process'; END IF;
  IF NEW.starts_on <> OLD.starts_on OR NEW.ends_on <> OLD.ends_on OR NEW.code <> OLD.code THEN
    RAISE EXCEPTION 'Accounting period boundaries cannot change';
  END IF;
  IF NEW.status = 'closed' AND (NEW.closed_by IS NULL OR NEW.closed_at IS NULL) THEN
    RAISE EXCEPTION 'Closing actor and timestamp are required';
  END IF;
  IF NEW.status = 'closed' AND EXISTS (
    SELECT 1 FROM tpa.journal_entries WHERE period_id = NEW.id AND status NOT IN ('posted', 'rejected')
  ) THEN
    RAISE EXCEPTION 'Resolve unposted journals before closing the period';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounting_period_guard BEFORE UPDATE OR DELETE ON tpa.accounting_periods
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_accounting_period();
