CREATE TABLE tpa.finance_book_transaction_imports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 created_by TEXT NOT NULL REFERENCES public."user"(id),source_name TEXT NOT NULL,groups JSONB NOT NULL,errors JSONB NOT NULL,
 valid BOOLEAN NOT NULL,status TEXT NOT NULL DEFAULT 'previewed' CHECK(status IN ('previewed','committed','cancelled')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),committed_at TIMESTAMPTZ,UNIQUE(book_id,id)
);
CREATE TABLE tpa.finance_book_import_vouchers (
 book_id TEXT NOT NULL,batch_id UUID NOT NULL,source_key TEXT NOT NULL,voucher_id UUID NOT NULL,
 active BOOLEAN NOT NULL DEFAULT true,PRIMARY KEY(book_id,source_key,voucher_id),FOREIGN KEY(book_id,batch_id) REFERENCES tpa.finance_book_transaction_imports(book_id,id),
 FOREIGN KEY(book_id,voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id)
);
CREATE UNIQUE INDEX finance_import_active_key ON tpa.finance_book_import_vouchers(book_id,source_key) WHERE active;
CREATE FUNCTION tpa.guard_import_voucher_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Import lineage is retained'; END IF;
 IF (NEW.book_id,NEW.batch_id,NEW.source_key,NEW.voucher_id) IS DISTINCT FROM (OLD.book_id,OLD.batch_id,OLD.source_key,OLD.voucher_id) OR NOT OLD.active OR NEW.active OR NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers WHERE book_id=OLD.book_id AND id=OLD.voucher_id AND status IN ('cancelled','rejected')) THEN RAISE EXCEPTION 'Only withdrawn or rejected voucher keys can be released'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_import_voucher_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_import_vouchers FOR EACH ROW EXECUTE FUNCTION tpa.guard_import_voucher_key();
CREATE FUNCTION tpa.release_import_voucher_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN IF NEW.status IN ('cancelled','rejected') THEN UPDATE tpa.finance_book_import_vouchers SET active=false WHERE book_id=NEW.book_id AND voucher_id=NEW.id AND active; END IF; RETURN NEW; END $$;
CREATE TRIGGER finance_import_key_release AFTER UPDATE OF status ON tpa.finance_book_vouchers FOR EACH ROW EXECUTE FUNCTION tpa.release_import_voucher_key();
CREATE FUNCTION tpa.guard_transaction_import() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Import history is retained'; END IF;
 IF TG_OP='INSERT' THEN IF NEW.status<>'previewed' OR NEW.committed_at IS NOT NULL THEN RAISE EXCEPTION 'Start with an import preview'; END IF; RETURN NEW; END IF;
 IF (NEW.id,NEW.book_id,NEW.created_by,NEW.source_name,NEW.groups,NEW.errors,NEW.valid,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.source_name,OLD.groups,OLD.errors,OLD.valid,OLD.created_at) OR NOT ((OLD.status='previewed' AND NEW.status='committed' AND NEW.valid AND NEW.committed_at IS NOT NULL) OR (OLD.status='committed' AND NEW.status='cancelled')) THEN RAISE EXCEPTION 'Import previews and history are immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_transaction_import_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_transaction_imports FOR EACH ROW EXECUTE FUNCTION tpa.guard_transaction_import();
