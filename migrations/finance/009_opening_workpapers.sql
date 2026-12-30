-- Individual opening targets are proposals, never account balances.
CREATE TABLE tpa.finance_book_opening_workpapers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 entry_date DATE NOT NULL,
 target_lines JSONB NOT NULL CHECK(jsonb_typeof(target_lines)='array'),
 coverage_note TEXT NOT NULL CHECK(length(coverage_note)<=2000),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','prepared')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 voucher_id UUID,
 carry_balances JSONB NOT NULL DEFAULT '[]',
 account_versions JSONB NOT NULL DEFAULT '{}',
 UNIQUE(book_id,id),
 FOREIGN KEY(book_id,voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id),
 CHECK((status='draft' AND voucher_id IS NULL) OR (status='prepared' AND voucher_id IS NOT NULL))
);
CREATE TABLE tpa.finance_book_opening_history (
 book_id TEXT NOT NULL,
 workpaper_id UUID NOT NULL,
 version INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),
 snapshot JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(workpaper_id,version),
 FOREIGN KEY(book_id,workpaper_id) REFERENCES tpa.finance_book_opening_workpapers(book_id,id)
);
CREATE TRIGGER opening_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_opening_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_opening_workpaper() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Opening provenance is retained'; END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.status<>'draft' OR NEW.version<>1 THEN RAISE EXCEPTION 'Opening workpapers start as drafts'; END IF;
 ELSE
   IF OLD.status<>'draft' OR NEW.version<>OLD.version+1 OR
      (NEW.id,NEW.book_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.created_at) THEN
     RAISE EXCEPTION 'Prepared opening workpapers and their ownership are immutable';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER opening_workpaper_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_opening_workpapers FOR EACH ROW EXECUTE FUNCTION tpa.guard_opening_workpaper();
