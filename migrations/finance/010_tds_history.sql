-- Reviewed historical facts are separate from financial opening journals.
CREATE TABLE tpa.finance_book_tds_imports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 source_name TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 rows JSONB NOT NULL,
 errors JSONB NOT NULL,
 valid BOOLEAN NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,id)
);
CREATE TRIGGER tds_import_provenance_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_tds_imports FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE TABLE tpa.finance_book_tds_history_batches (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 tax_year TEXT NOT NULL DEFAULT '2026-27' CHECK(tax_year='2026-27'),
 coverage_through DATE NOT NULL CHECK(coverage_through BETWEEN DATE '2026-03-31' AND DATE '2027-03-31'),
 deductor_tan TEXT NOT NULL CHECK(deductor_tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
 source_name TEXT NOT NULL,
 source_import_id UUID,
 source_reference TEXT NOT NULL CHECK(length(btrim(source_reference))>=10),
 complete_declaration BOOLEAN NOT NULL CHECK(complete_declaration),
 zero_declaration BOOLEAN NOT NULL,
 rows JSONB NOT NULL CHECK(jsonb_typeof(rows)='array'),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','rejected')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 approved_at TIMESTAMPTZ,
 UNIQUE(book_id,id),
 FOREIGN KEY(book_id,source_import_id) REFERENCES tpa.finance_book_tds_imports(book_id,id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by),
 CHECK(status<>'approved' OR (approved_at IS NOT NULL AND reviewed_by IS NOT NULL)),
 CHECK(jsonb_array_length(rows)>0 OR zero_declaration)
);
CREATE TABLE tpa.finance_book_tds_history_audit (
 book_id TEXT NOT NULL,
 batch_id UUID NOT NULL,
 version INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),
 reason TEXT NOT NULL DEFAULT '',
 snapshot JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(batch_id,version),
 FOREIGN KEY(book_id,batch_id) REFERENCES tpa.finance_book_tds_history_batches(book_id,id)
);
CREATE TRIGGER tds_history_audit_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_tds_history_audit FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_tds_history_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tax history is retained'; END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.reviewed_by IS NOT NULL OR NEW.approved_at IS NOT NULL THEN RAISE EXCEPTION 'Tax history starts as an unreviewed draft'; END IF;
 ELSE
   IF OLD.status IN ('approved','rejected') OR NEW.version<>OLD.version+1 OR
    (NEW.id,NEW.book_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.created_at) THEN RAISE EXCEPTION 'Reviewed tax facts and ownership are immutable'; END IF;
   IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('approved','returned','rejected'))) THEN RAISE EXCEPTION 'Use the historical tax review workflow'; END IF;
   IF OLD.status='submitted' AND (NEW.rows,NEW.coverage_through,NEW.deductor_tan,NEW.source_name,NEW.source_import_id,NEW.source_reference,NEW.complete_declaration,NEW.zero_declaration) IS DISTINCT FROM (OLD.rows,OLD.coverage_through,OLD.deductor_tan,OLD.source_name,OLD.source_import_id,OLD.source_reference,OLD.complete_declaration,OLD.zero_declaration) THEN RAISE EXCEPTION 'Review cannot rewrite tax facts'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tds_history_batch_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_tds_history_batches FOR EACH ROW EXECUTE FUNCTION tpa.guard_tds_history_batch();
CREATE INDEX finance_tds_history_effective ON tpa.finance_book_tds_history_batches(book_id,approved_at DESC) WHERE status='approved';
CREATE INDEX finance_voucher_tds_identity ON tpa.finance_book_vouchers(book_id,((payload->'automaticTds')->>'payeeKey'),((payload->'automaticTds')->>'ruleId')) WHERE status='posted' AND payload ? 'automaticTds';
