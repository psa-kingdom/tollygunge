CREATE TABLE tpa.finance_book_documents (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 kind TEXT NOT NULL CHECK(kind IN ('invoice','bill','purchase','expense','receipt','payment','contra','credit_note')),
 document_date DATE NOT NULL,due_date DATE CHECK(due_date IS NULL OR due_date>=document_date),
 party_id UUID,party_snapshot JSONB NOT NULL DEFAULT '{}',
 reference TEXT NOT NULL DEFAULT '' CHECK(length(reference)<=120),narration TEXT NOT NULL CHECK(length(btrim(narration)) BETWEEN 3 AND 1000),
 amount_paise BIGINT NOT NULL CHECK(amount_paise>0 AND amount_paise<=9000000000000),tax_paise BIGINT NOT NULL DEFAULT 0 CHECK(tax_paise>=0 AND tax_paise<=amount_paise),
 payment_method TEXT,cost_centre TEXT,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','verified','approved','returned','rejected')),
 created_by TEXT NOT NULL REFERENCES public."user"(id),verified_by TEXT REFERENCES public."user"(id),approved_by TEXT REFERENCES public."user"(id),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),submitted_at TIMESTAMPTZ,verified_at TIMESTAMPTZ,approved_at TIMESTAMPTZ,
 source_receipt_id UUID,posting_required BOOLEAN NOT NULL DEFAULT true,UNIQUE(book_id,id),UNIQUE(source_receipt_id),
 FOREIGN KEY(book_id,party_id) REFERENCES tpa.finance_book_accounts(book_id,id),FOREIGN KEY(book_id,source_receipt_id) REFERENCES tpa.finance_book_source_receipts(book_id,id),
 CHECK(verified_by IS NULL OR verified_by<>created_by),CHECK(approved_by IS NULL OR (approved_by<>created_by AND approved_by<>verified_by))
);
CREATE INDEX finance_book_documents_queue ON tpa.finance_book_documents(book_id,status,document_date);
CREATE TABLE tpa.finance_book_document_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL,document_id UUID NOT NULL,from_status TEXT,to_status TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=1000),recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(book_id,document_id) REFERENCES tpa.finance_book_documents(book_id,id)
);
CREATE TRIGGER finance_book_document_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_document_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE TABLE tpa.finance_book_document_evidence (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL,document_id UUID NOT NULL,name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 240),
 content_type TEXT NOT NULL CHECK(content_type IN ('application/pdf','image/jpeg','image/png')),byte_size INTEGER NOT NULL CHECK(byte_size BETWEEN 1 AND 5242880),payload BYTEA NOT NULL,
 uploaded_by TEXT NOT NULL REFERENCES public."user"(id),uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(book_id,document_id) REFERENCES tpa.finance_book_documents(book_id,id),CHECK(octet_length(payload)=byte_size)
);
CREATE FUNCTION tpa.guard_book_document_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Evidence is append-only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM tpa.finance_book_documents WHERE book_id=NEW.book_id AND id=NEW.document_id AND status IN ('draft','returned') FOR UPDATE) THEN RAISE EXCEPTION 'Evidence belongs to a draft or returned document'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_document_evidence FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_document_evidence();
CREATE FUNCTION tpa.guard_book_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Document history is retained'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('finance-ledger:'||NEW.book_id,0));
 IF NEW.posting_required AND EXISTS(SELECT 1 FROM tpa.finance_book_periods WHERE book_id=NEW.book_id AND NEW.document_date BETWEEN starts_on AND ends_on AND status IN ('close_requested','closed','reopen_requested')) THEN RAISE EXCEPTION 'Reopen this period before creating or reviewing posting-required documents'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'draft' OR NEW.version<>1 THEN RAISE EXCEPTION 'Documents start as drafts'; END IF; RETURN NEW; END IF;
 IF (NEW.id,NEW.book_id,NEW.created_by,NEW.created_at,NEW.source_receipt_id) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.created_at,OLD.source_receipt_id) OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Document identity and version are controlled'; END IF;
 IF OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'Final documents are immutable'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('verified','returned','rejected')) OR (OLD.status='verified' AND NEW.status IN ('approved','returned','rejected'))) THEN RAISE EXCEPTION 'Invalid document review transition'; END IF;
 IF OLD.status NOT IN ('draft','returned') AND (NEW.kind,NEW.document_date,NEW.due_date,NEW.party_id,NEW.party_snapshot,NEW.reference,NEW.narration,NEW.amount_paise,NEW.tax_paise,NEW.payment_method,NEW.cost_centre,NEW.posting_required) IS DISTINCT FROM (OLD.kind,OLD.document_date,OLD.due_date,OLD.party_id,OLD.party_snapshot,OLD.reference,OLD.narration,OLD.amount_paise,OLD.tax_paise,OLD.payment_method,OLD.cost_centre,OLD.posting_required) THEN RAISE EXCEPTION 'Return a document before changing its details'; END IF;
 IF NEW.status='verified' AND (NEW.verified_by IS NULL OR NEW.verified_by=NEW.created_by OR NEW.verified_at IS NULL) THEN RAISE EXCEPTION 'Independent verification required'; END IF;
 IF NEW.status='approved' AND (NEW.approved_by IS NULL OR NEW.approved_by IN (NEW.created_by,NEW.verified_by) OR NEW.approved_at IS NULL) THEN RAISE EXCEPTION 'A third person must approve the document'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_document_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_documents FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_document();
CREATE TABLE tpa.finance_book_voucher_documents(book_id TEXT NOT NULL,voucher_id UUID NOT NULL,document_id UUID NOT NULL,
 PRIMARY KEY(book_id,voucher_id,document_id),FOREIGN KEY(book_id,voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id),FOREIGN KEY(book_id,document_id) REFERENCES tpa.finance_book_documents(book_id,id));
CREATE FUNCTION tpa.guard_voucher_document_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers WHERE book_id=CASE WHEN TG_OP='DELETE' THEN OLD.book_id ELSE NEW.book_id END AND id=CASE WHEN TG_OP='DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END AND status IN ('draft','returned') FOR UPDATE) THEN RAISE EXCEPTION 'Only unreviewed voucher document links can change'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finance_voucher_document_link_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_voucher_documents FOR EACH ROW EXECUTE FUNCTION tpa.guard_voucher_document_link();
CREATE FUNCTION tpa.guard_reviewed_voucher_documents() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d UUID;
BEGIN
 IF NEW.status IN ('submitted','approved','posted') THEN
  FOR d IN SELECT document_id FROM tpa.finance_book_voucher_documents WHERE book_id=NEW.book_id AND voucher_id=NEW.id ORDER BY document_id LOOP
   IF NOT EXISTS(SELECT 1 FROM tpa.finance_book_documents WHERE book_id=NEW.book_id AND id=d AND status='approved' FOR UPDATE) THEN RAISE EXCEPTION 'Supporting documents need three-person approval'; END IF;
   IF EXISTS(SELECT 1 FROM tpa.finance_book_voucher_documents l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id WHERE l.book_id=NEW.book_id AND l.document_id=d AND l.voucher_id<>NEW.id AND v.status IN ('submitted','approved','posted')) THEN RAISE EXCEPTION 'This document is already linked to another active voucher'; END IF;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_voucher_document_review_guard BEFORE UPDATE ON tpa.finance_book_vouchers FOR EACH ROW EXECUTE FUNCTION tpa.guard_reviewed_voucher_documents();
