CREATE TABLE tpa.finance_book_periods (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 code TEXT NOT NULL CHECK(length(btrim(code)) BETWEEN 1 AND 60),starts_on DATE NOT NULL,ends_on DATE NOT NULL CHECK(ends_on>=starts_on),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','open','close_requested','closed','reopen_requested','rejected')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),created_by TEXT NOT NULL REFERENCES public."user"(id),
 updated_by TEXT NOT NULL REFERENCES public."user"(id),requested_by TEXT REFERENCES public."user"(id),reviewed_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),closed_at TIMESTAMPTZ,close_snapshot JSONB,
 UNIQUE(book_id,id),UNIQUE(book_id,code)
);
CREATE INDEX finance_period_dates ON tpa.finance_book_periods(book_id,starts_on,ends_on);
CREATE TABLE tpa.finance_book_period_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL,period_id UUID NOT NULL,version INTEGER NOT NULL,
 action TEXT NOT NULL,actor_id TEXT NOT NULL REFERENCES public."user"(id),reason TEXT NOT NULL DEFAULT '',snapshot JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),FOREIGN KEY(book_id,period_id) REFERENCES tpa.finance_book_periods(book_id,id),UNIQUE(period_id,version)
);
CREATE TRIGGER finance_period_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_period_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_book_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Period history is retained'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-ledger:'||NEW.book_id,0));
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.created_by<>NEW.updated_by THEN RAISE EXCEPTION 'New periods start as drafts'; END IF;
  IF EXISTS(SELECT 1 FROM tpa.finance_book_periods WHERE book_id=NEW.book_id AND status<>'rejected' AND starts_on<=NEW.ends_on AND ends_on>=NEW.starts_on) THEN RAISE EXCEPTION 'Financial periods must not overlap'; END IF;
  RETURN NEW;
 END IF;
 IF (NEW.id,NEW.book_id,NEW.code,NEW.starts_on,NEW.ends_on,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.code,OLD.starts_on,OLD.ends_on,OLD.created_by,OLD.created_at) OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Period identity, dates and version are controlled'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status='submitted') OR (OLD.status='submitted' AND NEW.status IN ('open','returned','rejected')) OR (OLD.status='open' AND NEW.status='close_requested') OR (OLD.status='close_requested' AND NEW.status IN ('closed','open')) OR (OLD.status='closed' AND NEW.status='reopen_requested') OR (OLD.status='reopen_requested' AND NEW.status IN ('open','closed'))) THEN RAISE EXCEPTION 'Invalid period transition'; END IF;
 IF NEW.status IN ('submitted','close_requested','reopen_requested') AND NEW.requested_by IS DISTINCT FROM NEW.updated_by THEN RAISE EXCEPTION 'Period requester is controlled'; END IF;
 IF OLD.status IN ('submitted','close_requested','reopen_requested') AND (NEW.updated_by IS NOT DISTINCT FROM OLD.requested_by OR NEW.reviewed_by IS DISTINCT FROM NEW.updated_by) THEN RAISE EXCEPTION 'Independent period decision required'; END IF;
 IF NEW.close_snapshot IS DISTINCT FROM OLD.close_snapshot AND NOT ((OLD.status='open' AND NEW.status='close_requested') OR (OLD.status='close_requested' AND NEW.status='closed')) THEN RAISE EXCEPTION 'Closing snapshots change only through reviewed closing'; END IF;
 IF NEW.status IN ('close_requested','closed') AND OLD.status IN ('open','close_requested') AND EXISTS(SELECT 1 FROM tpa.finance_book_vouchers WHERE book_id=NEW.book_id AND entry_date BETWEEN NEW.starts_on AND NEW.ends_on AND status NOT IN ('posted','rejected','cancelled')) THEN RAISE EXCEPTION 'Resolve pending vouchers before closing'; END IF;
 IF NEW.status='closed' AND (NEW.close_snapshot IS NULL OR NEW.closed_at IS NULL) THEN RAISE EXCEPTION 'Closing snapshot required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_period_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_periods FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_period();
ALTER TABLE tpa.finance_book_vouchers ADD COLUMN period_id UUID;
ALTER TABLE tpa.finance_book_vouchers ADD FOREIGN KEY(book_id,period_id) REFERENCES tpa.finance_book_periods(book_id,id);
CREATE TABLE tpa.finance_book_source_receipts (
 id UUID PRIMARY KEY,book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),ownership_id UUID NOT NULL,
 source_kind TEXT NOT NULL CHECK(source_kind IN ('finance_entry','membership_payment','finance_document','legacy_journal')),
 source_id UUID NOT NULL,source_date DATE NOT NULL,amount_paise BIGINT NOT NULL CHECK(amount_paise>0 AND amount_paise<=9000000000000),
 snapshot JSONB NOT NULL,posting_required BOOLEAN NOT NULL DEFAULT true,imported_by TEXT NOT NULL REFERENCES public."user"(id),imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,id),UNIQUE(source_kind,source_id)
);
CREATE TRIGGER finance_source_receipt_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_source_receipts FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
ALTER TABLE tpa.finance_book_vouchers ADD COLUMN source_receipt_id UUID;
ALTER TABLE tpa.finance_book_vouchers ADD FOREIGN KEY(book_id,source_receipt_id) REFERENCES tpa.finance_book_source_receipts(book_id,id);
CREATE UNIQUE INDEX finance_one_source_voucher ON tpa.finance_book_vouchers(book_id,source_receipt_id) WHERE source_receipt_id IS NOT NULL AND status NOT IN ('rejected','cancelled');
CREATE FUNCTION tpa.guard_voucher_period_and_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p tpa.finance_book_periods;s tpa.finance_book_source_receipts;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-ledger:'||NEW.book_id,0));
 IF TG_OP='UPDATE' AND NEW.source_receipt_id IS DISTINCT FROM OLD.source_receipt_id THEN RAISE EXCEPTION 'Voucher source identity is immutable'; END IF;
 IF TG_OP='INSERT' OR NEW.entry_date<>OLD.entry_date OR NEW.status IN ('submitted','approved','posted') OR (TG_OP='UPDATE' AND NEW.status='draft') THEN
  SELECT * INTO p FROM tpa.finance_book_periods WHERE book_id=NEW.book_id AND starts_on<=NEW.entry_date AND ends_on>=NEW.entry_date AND status='open' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an independently opened financial period for this date'; END IF;
  NEW.period_id=p.id;
 END IF;
 IF NEW.source_receipt_id IS NOT NULL THEN
  SELECT * INTO s FROM tpa.finance_book_source_receipts WHERE book_id=NEW.book_id AND id=NEW.source_receipt_id;
  IF NOT FOUND OR NOT s.posting_required OR s.source_date<>NEW.entry_date OR (NEW.calculation->>'totalPaise')::bigint<>s.amount_paise THEN RAISE EXCEPTION 'Source vouchers retain the approved posting requirement, source date and amount'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_voucher_period_source_guard BEFORE INSERT OR UPDATE ON tpa.finance_book_vouchers FOR EACH ROW EXECUTE FUNCTION tpa.guard_voucher_period_and_source();
