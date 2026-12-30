-- Book-specific working ledger. Legacy records remain unchanged until their
-- ownership is explicitly reviewed; none are copied into both sets of books.
CREATE TABLE tpa.finance_book_accounts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 code TEXT NOT NULL CHECK(length(btrim(code)) BETWEEN 1 AND 32),
 name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 160),
 class TEXT NOT NULL CHECK(class IN ('asset','liability','fund','income','expense')),
 group_name TEXT NOT NULL DEFAULT '' CHECK(length(group_name)<=120),
 tags TEXT[] NOT NULL DEFAULT '{}',
 details JSONB NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(details)='object'),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','rejected')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,id),UNIQUE(book_id,code),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by)
);
CREATE TABLE tpa.finance_book_vouchers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 kind TEXT NOT NULL CHECK(kind IN ('expense','income','journal')),
 entry_date DATE NOT NULL,
 narration TEXT NOT NULL CHECK(length(btrim(narration)) BETWEEN 3 AND 1000),
 payload JSONB NOT NULL CHECK(jsonb_typeof(payload)='object'),
 calculation JSONB NOT NULL CHECK(jsonb_typeof(calculation)='object'),
 policy_snapshot JSONB NOT NULL DEFAULT '{}',
 number TEXT,
 numbering_snapshot JSONB NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(numbering_snapshot)='object'),
 reversal_of UUID,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','posted','rejected','cancelled')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 posted_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 posted_at TIMESTAMPTZ,
 UNIQUE(book_id,id),UNIQUE(book_id,number),
 UNIQUE(book_id,reversal_of),
 FOREIGN KEY(book_id,reversal_of) REFERENCES tpa.finance_book_vouchers(book_id,id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by),
 CHECK(status<>'posted' OR (posted_by IS NOT NULL AND posted_at IS NOT NULL AND reviewed_by IS NOT NULL))
);
CREATE INDEX finance_book_vouchers_queue ON tpa.finance_book_vouchers(book_id,status,entry_date DESC);
CREATE TABLE tpa.finance_book_voucher_lines (
 book_id TEXT NOT NULL,
 voucher_id UUID NOT NULL,
 line_number INTEGER NOT NULL CHECK(line_number>0),
 account_id UUID NOT NULL,
 debit_paise BIGINT NOT NULL DEFAULT 0 CHECK(debit_paise>=0),
 credit_paise BIGINT NOT NULL DEFAULT 0 CHECK(credit_paise>=0),
 memo TEXT NOT NULL DEFAULT '' CHECK(length(memo)<=1000),
 PRIMARY KEY(book_id,voucher_id,line_number),
 FOREIGN KEY(book_id,voucher_id) REFERENCES tpa.finance_book_vouchers(book_id,id),
 FOREIGN KEY(book_id,account_id) REFERENCES tpa.finance_book_accounts(book_id,id),
 CHECK((debit_paise>0 AND credit_paise=0) OR (credit_paise>0 AND debit_paise=0))
);
CREATE TABLE tpa.finance_book_sequences (
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 series TEXT NOT NULL,
 bucket TEXT NOT NULL,
 last_number BIGINT NOT NULL CHECK(last_number>0),
 PRIMARY KEY(book_id,series,bucket)
);
CREATE TABLE tpa.finance_book_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 entity_kind TEXT NOT NULL CHECK(entity_kind IN ('account','voucher')),
 entity_id UUID NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL REFERENCES public."user"(id),
 version INTEGER NOT NULL,
 reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=1000),
 snapshot JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,entity_kind,entity_id,version)
);
CREATE TRIGGER finance_book_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
CREATE FUNCTION tpa.guard_book_voucher_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v tpa.finance_book_vouchers;
BEGIN
 SELECT * INTO v FROM tpa.finance_book_vouchers WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.voucher_id ELSE NEW.voucher_id END FOR UPDATE;
 IF NOT FOUND OR v.status NOT IN ('draft','returned') THEN RAISE EXCEPTION 'Only draft or returned voucher lines can change'; END IF;
 IF TG_OP='UPDATE' AND (NEW.book_id<>OLD.book_id OR NEW.voucher_id<>OLD.voucher_id) THEN RAISE EXCEPTION 'Lines cannot change ownership'; END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER finance_book_voucher_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_voucher_lines FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_voucher_lines();
CREATE FUNCTION tpa.guard_book_voucher() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Voucher history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.number IS NOT NULL OR NEW.reviewed_by IS NOT NULL OR NEW.posted_by IS NOT NULL THEN RAISE EXCEPTION 'New vouchers start as unnumbered drafts'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.kind<>OLD.kind OR NEW.reversal_of IS DISTINCT FROM OLD.reversal_of OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Voucher identity and version are controlled'; END IF;
 IF OLD.status IN ('posted','rejected','cancelled') THEN RAISE EXCEPTION 'Final vouchers cannot change'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted','cancelled')) OR (OLD.status='submitted' AND NEW.status IN ('returned','approved','rejected')) OR (OLD.status='approved' AND NEW.status IN ('posted','returned'))) THEN RAISE EXCEPTION 'Invalid voucher review transition'; END IF;
 IF OLD.number IS NOT NULL AND NEW.number IS DISTINCT FROM OLD.number THEN RAISE EXCEPTION 'Issued numbers cannot change'; END IF;
 IF OLD.number IS NOT NULL AND NEW.numbering_snapshot<>OLD.numbering_snapshot THEN RAISE EXCEPTION 'Issued number configuration is immutable'; END IF;
 IF OLD.status IN ('submitted','approved') AND (NEW.payload<>OLD.payload OR NEW.calculation<>OLD.calculation OR NEW.entry_date<>OLD.entry_date OR NEW.narration<>OLD.narration OR NEW.policy_snapshot<>OLD.policy_snapshot) THEN RAISE EXCEPTION 'Return a voucher before changing reviewed content'; END IF;
 IF NEW.status IN ('approved','posted') AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by) THEN RAISE EXCEPTION 'Independent review required'; END IF;
 IF NEW.status IN ('submitted','approved','posted') AND (
  NEW.number IS NULL OR
  (SELECT count(*) FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.id)<2 OR
  (SELECT coalesce(sum(debit_paise-credit_paise),1) FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.id)<>0 OR
  EXISTS(SELECT 1 FROM tpa.finance_book_voucher_lines l JOIN tpa.finance_book_accounts a ON a.book_id=l.book_id AND a.id=l.account_id WHERE l.book_id=NEW.book_id AND l.voucher_id=NEW.id AND a.status<>'approved')
 ) THEN RAISE EXCEPTION 'Reviewed accounts, issued number and balanced lines required'; END IF;
 IF NEW.status IN ('submitted','approved','posted') AND NEW.reversal_of IS NOT NULL AND (
  NOT EXISTS(SELECT 1 FROM tpa.finance_book_vouchers WHERE book_id=NEW.book_id AND id=NEW.reversal_of AND status='posted' AND reversal_of IS NULL) OR
  EXISTS((SELECT line_number,account_id,debit_paise,credit_paise FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.id)
   EXCEPT (SELECT line_number,account_id,credit_paise,debit_paise FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.reversal_of)) OR
  EXISTS((SELECT line_number,account_id,credit_paise,debit_paise FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.reversal_of)
   EXCEPT (SELECT line_number,account_id,debit_paise,credit_paise FROM tpa.finance_book_voucher_lines WHERE book_id=NEW.book_id AND voucher_id=NEW.id))
 ) THEN RAISE EXCEPTION 'Reversal must exactly invert the original posted voucher'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_voucher_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_vouchers FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_voucher();
CREATE FUNCTION tpa.guard_book_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Master history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'New masters start as drafts'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Master ownership and version are controlled'; END IF;
 IF OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'Reviewed masters retain their identity'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted','cancelled')) OR (OLD.status='submitted' AND NEW.status IN ('approved','returned','rejected'))) THEN RAISE EXCEPTION 'Invalid master review transition'; END IF;
 IF OLD.status='submitted' AND (NEW.code<>OLD.code OR NEW.name<>OLD.name OR NEW.class<>OLD.class OR NEW.details<>OLD.details OR NEW.tags<>OLD.tags OR NEW.group_name<>OLD.group_name) THEN RAISE EXCEPTION 'Return a master before editing submitted content'; END IF;
 IF NEW.status IN ('approved','returned','rejected') AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by) THEN RAISE EXCEPTION 'Independent master review required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_account_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_accounts FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_account();
