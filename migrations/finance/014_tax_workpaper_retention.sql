-- Retain reviewed tax evidence even if a runtime database credential is misused.
CREATE OR REPLACE FUNCTION tpa.guard_gst_workpaper() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'GST workpapers are retained'; END IF;
 IF jsonb_typeof(NEW.stages)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(NEW.stages) k WHERE k NOT IN ('accrual','payment','claim')) THEN RAISE EXCEPTION 'Use the retained GST stage structure'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.version<>1 OR NEW.stages<>'{}'::jsonb THEN RAISE EXCEPTION 'GST workpapers start without stage journals'; END IF;
 ELSE
  IF (NEW.id,NEW.book_id,NEW.source_voucher_id,NEW.facts,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.source_voucher_id,OLD.facts,OLD.created_by,OLD.created_at) OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Retain reviewed GST facts and version history'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_each(OLD.stages) previous WHERE NEW.stages->previous.key IS DISTINCT FROM previous.value) THEN RAISE EXCEPTION 'Existing GST stage journals are immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER gst_workpaper_guard ON tpa.finance_book_gst_workpapers;
CREATE TRIGGER gst_workpaper_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_gst_workpapers FOR EACH ROW EXECUTE FUNCTION tpa.guard_gst_workpaper();

CREATE OR REPLACE FUNCTION tpa.guard_tds_workpaper() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tax workpapers are retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 THEN RAISE EXCEPTION 'Tax workpapers start as drafts'; END IF;
 ELSE
  IF OLD.status='superseded' OR (OLD.status='resumed' AND NEW.status<>'superseded') OR NEW.version<>OLD.version+1 OR (NEW.id,NEW.book_id,NEW.created_by,NEW.created_at,NEW.proposal,NEW.calculation) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.created_at,OLD.proposal,OLD.calculation) THEN RAISE EXCEPTION 'Retain tax workpaper history, proposal and ownership'; END IF;
  IF (OLD.journal_id IS NOT NULL AND NEW.journal_id IS DISTINCT FROM OLD.journal_id) OR (OLD.original_voucher_id IS NOT NULL AND NEW.original_voucher_id IS DISTINCT FROM OLD.original_voucher_id) THEN RAISE EXCEPTION 'Retain original tax voucher links'; END IF;
  IF OLD.status IN ('submitted','approved','prepared') AND (NEW.treatment,NEW.treatment_note,NEW.treatment_lines,NEW.recovery_account_id,NEW.tds_account_id,NEW.bank_account_id) IS DISTINCT FROM (OLD.treatment,OLD.treatment_note,OLD.treatment_lines,OLD.recovery_account_id,OLD.tds_account_id,OLD.bank_account_id) THEN RAISE EXCEPTION 'Reviewed treatment is immutable'; END IF;
 END IF;
 RETURN NEW;
END $$;
