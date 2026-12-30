CREATE TABLE tpa.finance_book_tds_workpapers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 proposal JSONB NOT NULL,calculation JSONB NOT NULL,
 treatment TEXT NOT NULL DEFAULT 'separate-recovery' CHECK(treatment IN ('separate-recovery','reviewed-current-deduction','advance','payment')),
 treatment_note TEXT NOT NULL DEFAULT '',treatment_lines JSONB NOT NULL DEFAULT '[]',
 recovery_account_id UUID,tds_account_id UUID,bank_account_id UUID,
 journal_id UUID,original_voucher_id UUID,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','prepared','resumed','superseded')),
 version INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,id),CHECK(reviewed_by IS NULL OR reviewed_by<>created_by),
 FOREIGN KEY(book_id,recovery_account_id) REFERENCES tpa.finance_book_accounts(book_id,id),
 FOREIGN KEY(book_id,tds_account_id) REFERENCES tpa.finance_book_accounts(book_id,id),
 FOREIGN KEY(book_id,bank_account_id) REFERENCES tpa.finance_book_accounts(book_id,id),
 FOREIGN KEY(book_id,journal_id) REFERENCES tpa.finance_book_vouchers(book_id,id),
 FOREIGN KEY(book_id,original_voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id)
);
CREATE UNIQUE INDEX tds_workpaper_event ON tpa.finance_book_tds_workpapers(book_id,(calculation->>'payeeKey'),(calculation->>'ruleId'),(calculation->>'eventKey')) WHERE status<>'superseded';
CREATE TABLE tpa.finance_book_tds_workpaper_history (
 book_id TEXT NOT NULL,workpaper_id UUID NOT NULL,version INTEGER NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),snapshot JSONB NOT NULL,recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(workpaper_id,version),FOREIGN KEY(book_id,workpaper_id) REFERENCES tpa.finance_book_tds_workpapers(book_id,id)
);
CREATE TRIGGER tds_workpaper_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_tds_workpaper_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_tds_workpaper() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Tax workpapers are retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 THEN RAISE EXCEPTION 'Tax workpapers start as drafts'; END IF;
 ELSE
  IF (OLD.status='resumed' AND NEW.status<>'superseded') OR NEW.version<>OLD.version+1 OR (NEW.id,NEW.book_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.book_id,OLD.created_by,OLD.created_at) THEN RAISE EXCEPTION 'Retain tax workpaper history and ownership'; END IF;
  IF OLD.status IN ('submitted','approved','prepared') AND (NEW.proposal,NEW.calculation,NEW.treatment,NEW.treatment_lines,NEW.recovery_account_id,NEW.tds_account_id,NEW.bank_account_id) IS DISTINCT FROM (OLD.proposal,OLD.calculation,OLD.treatment,OLD.treatment_lines,OLD.recovery_account_id,OLD.tds_account_id,OLD.bank_account_id) THEN RAISE EXCEPTION 'Reviewed treatment is immutable'; END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER tds_workpaper_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_tds_workpapers FOR EACH ROW EXECUTE FUNCTION tpa.guard_tds_workpaper();
