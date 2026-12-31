CREATE TABLE tpa.finance_book_gst_workpapers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),source_voucher_id UUID NOT NULL,
 created_by TEXT NOT NULL REFERENCES public."user"(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),version INTEGER NOT NULL DEFAULT 1,
 facts JSONB NOT NULL,stages JSONB NOT NULL DEFAULT '{}',UNIQUE(book_id,id),UNIQUE(book_id,source_voucher_id),
 FOREIGN KEY(book_id,source_voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id)
);
CREATE TABLE tpa.finance_book_gst_workpaper_history (
 book_id TEXT NOT NULL,workpaper_id UUID NOT NULL,version INTEGER NOT NULL,actor_id TEXT NOT NULL REFERENCES public."user"(id),snapshot JSONB NOT NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(workpaper_id,version),FOREIGN KEY(book_id,workpaper_id) REFERENCES tpa.finance_book_gst_workpapers(book_id,id)
);
CREATE TRIGGER gst_workpaper_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_gst_workpaper_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_gst_workpaper() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'GST workpapers are retained'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.id,NEW.book_id,NEW.source_voucher_id,NEW.facts,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.source_voucher_id,OLD.facts,OLD.created_by,OLD.created_at) OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Retain reviewed GST facts and version history'; END IF;
 RETURN NEW;END $$;
CREATE TRIGGER gst_workpaper_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_gst_workpapers FOR EACH ROW EXECUTE FUNCTION tpa.guard_gst_workpaper();
