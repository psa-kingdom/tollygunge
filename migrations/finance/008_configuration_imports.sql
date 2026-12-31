-- Reviewed setup imports create drafts in the selected existing book only.
CREATE TABLE tpa.finance_book_configuration_imports (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 kind TEXT NOT NULL CHECK(kind IN ('company','tds')),
 source_name TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 rows JSONB NOT NULL CHECK(jsonb_typeof(rows)='array'),
 valid BOOLEAN NOT NULL,
 status TEXT NOT NULL DEFAULT 'preview' CHECK(status IN ('preview','committed')),
 configuration_ids UUID[] NOT NULL DEFAULT '{}',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,created_by,kind,fingerprint)
);
CREATE FUNCTION tpa.guard_configuration_import() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Import provenance is retained'; END IF;
 IF TG_OP='UPDATE' AND (OLD.status<>'preview' OR NEW.status<>'committed' OR
   (to_jsonb(NEW)-ARRAY['status','configuration_ids'])<>(to_jsonb(OLD)-ARRAY['status','configuration_ids'])) THEN
   RAISE EXCEPTION 'Only a preview can be committed without changing its provenance';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER configuration_import_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_configuration_imports FOR EACH ROW EXECUTE FUNCTION tpa.guard_configuration_import();
