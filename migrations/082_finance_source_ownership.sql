-- Website sources are not assigned to an organisation by this migration.
CREATE TABLE tpa.finance_ownership_requests (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL CHECK(book_id IN ('association','study-circle')),
 source_kind TEXT NOT NULL CHECK(source_kind IN ('finance_entry','membership_payment','finance_document','legacy_journal')),
 source_id UUID NOT NULL,
 source_snapshot JSONB NOT NULL CHECK(jsonb_typeof(source_snapshot)='object'),
 posting_required BOOLEAN NOT NULL DEFAULT true,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','rejected','revoked')),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 1000),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 reviewed_at TIMESTAMPTZ,
 UNIQUE(book_id,id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by)
);
CREATE UNIQUE INDEX finance_ownership_one_active ON tpa.finance_ownership_requests(source_kind,source_id) WHERE status IN ('submitted','approved');
CREATE INDEX finance_ownership_book ON tpa.finance_ownership_requests(book_id,status,created_at DESC);
CREATE TABLE tpa.finance_ownership_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id UUID NOT NULL REFERENCES tpa.finance_ownership_requests(id),
 version INTEGER NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),
 reason TEXT NOT NULL DEFAULT '',
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(request_id,version)
);
CREATE TABLE tpa.finance_source_transfers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 ownership_id UUID NOT NULL,
 book_id TEXT NOT NULL,
 source_kind TEXT NOT NULL,
 source_id UUID NOT NULL,
 snapshot JSONB NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 economic_key TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 received_at TIMESTAMPTZ,
 cancelled_at TIMESTAMPTZ,cancelled_by TEXT REFERENCES public."user"(id),cancel_reason TEXT,
 FOREIGN KEY(book_id,ownership_id) REFERENCES tpa.finance_ownership_requests(book_id,id),
 CHECK(cancelled_at IS NULL OR (received_at IS NULL AND cancelled_by IS NOT NULL AND length(btrim(cancel_reason))>=3))
);
CREATE UNIQUE INDEX finance_transfer_ownership ON tpa.finance_source_transfers(ownership_id) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX finance_transfer_source ON tpa.finance_source_transfers(source_kind,source_id) WHERE cancelled_at IS NULL;
CREATE UNIQUE INDEX finance_transfer_economic ON tpa.finance_source_transfers(economic_key) WHERE cancelled_at IS NULL;
CREATE FUNCTION tpa.guard_finance_ownership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Ownership history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'Ownership starts as a draft'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.source_kind<>OLD.source_kind OR NEW.source_id<>OLD.source_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Ownership identity is controlled'; END IF;
 IF OLD.status IN ('rejected','revoked') THEN RAISE EXCEPTION 'Final ownership history is immutable'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('approved','returned','rejected')) OR (OLD.status='approved' AND NEW.status='revoked')) THEN RAISE EXCEPTION 'Invalid ownership review transition'; END IF;
 IF OLD.status IN ('submitted','approved') AND (NEW.source_snapshot<>OLD.source_snapshot OR NEW.posting_required<>OLD.posting_required OR NEW.reason<>OLD.reason) THEN RAISE EXCEPTION 'Return an ownership proposal before changing it'; END IF;
 IF NEW.status IN ('approved','returned','rejected','revoked') AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by) THEN RAISE EXCEPTION 'Independent ownership reviewer required'; END IF;
 IF NEW.status='revoked' AND EXISTS(SELECT 1 FROM tpa.finance_source_transfers WHERE ownership_id=OLD.id AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'Transferred ownership is fixed; use ledger corrections'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_ownership_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_ownership_requests FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_ownership();
CREATE FUNCTION tpa.guard_finance_bridge_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Finance bridge history is append-only'; END $$;
CREATE TRIGGER finance_ownership_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_ownership_history FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_bridge_history();
CREATE FUNCTION tpa.guard_finance_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Transfer history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NOT EXISTS(SELECT 1 FROM tpa.finance_ownership_requests r WHERE r.id=NEW.ownership_id AND r.book_id=NEW.book_id AND r.source_kind=NEW.source_kind AND r.source_id=NEW.source_id AND r.status='approved' AND r.source_snapshot=NEW.snapshot) THEN RAISE EXCEPTION 'An unchanged approved ownership decision is required'; END IF;
 ELSE
  IF (NEW.id,NEW.book_id,NEW.ownership_id,NEW.source_kind,NEW.source_id,NEW.snapshot,NEW.economic_key,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.ownership_id,OLD.source_kind,OLD.source_id,OLD.snapshot,OLD.economic_key,OLD.created_by,OLD.created_at) OR OLD.received_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'Transfer identity and snapshots are immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_transfer_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_source_transfers FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_transfer();
CREATE FUNCTION tpa.freeze_transferred_finance_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind TEXT;
BEGIN
 kind=CASE TG_TABLE_NAME WHEN 'finance_entries' THEN 'finance_entry' WHEN 'membership_payments' THEN 'membership_payment' WHEN 'finance_documents' THEN 'finance_document' ELSE 'legacy_journal' END;
 IF EXISTS(SELECT 1 FROM tpa.finance_source_transfers WHERE source_kind=kind AND source_id=OLD.id AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'This source has entered an organisation ledger; correct it through a reviewed reversal'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finance_transferred_source BEFORE UPDATE OR DELETE ON tpa.finance_entries FOR EACH ROW EXECUTE FUNCTION tpa.freeze_transferred_finance_source();
CREATE TRIGGER membership_transferred_source BEFORE UPDATE OR DELETE ON tpa.membership_payments FOR EACH ROW EXECUTE FUNCTION tpa.freeze_transferred_finance_source();
CREATE TRIGGER document_transferred_source BEFORE UPDATE OR DELETE ON tpa.finance_documents FOR EACH ROW EXECUTE FUNCTION tpa.freeze_transferred_finance_source();
CREATE TRIGGER journal_transferred_source BEFORE UPDATE OR DELETE ON tpa.journal_entries FOR EACH ROW EXECUTE FUNCTION tpa.freeze_transferred_finance_source();
