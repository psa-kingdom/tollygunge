CREATE TABLE tpa.finance_book_imports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 source_name TEXT NOT NULL CHECK(length(source_name)<=160),
 rows JSONB NOT NULL CHECK(jsonb_typeof(rows)='array'),
 valid BOOLEAN NOT NULL,
 status TEXT NOT NULL DEFAULT 'previewed' CHECK(status IN ('previewed','committed')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 committed_at TIMESTAMPTZ,
 CHECK((status='previewed' AND committed_at IS NULL) OR (status='committed' AND committed_at IS NOT NULL AND valid))
);
CREATE FUNCTION tpa.guard_book_import() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Import history is retained'; END IF;
 IF OLD.status<>'previewed' OR NEW.status<>'committed' OR NOT OLD.valid OR NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.created_by<>OLD.created_by OR NEW.rows<>OLD.rows OR NEW.source_name<>OLD.source_name OR NEW.valid<>OLD.valid OR NEW.created_at<>OLD.created_at THEN RAISE EXCEPTION 'Only a valid unchanged preview can be committed once'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_import_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_imports FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_import();
