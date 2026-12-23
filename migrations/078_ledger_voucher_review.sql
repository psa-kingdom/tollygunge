-- Additive reference-inspired voucher preparation. No operational backfill or posting activation.
CREATE TABLE tpa.ledger_groups (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 class TEXT NOT NULL CHECK(class IN ('asset','liability','fund','income','expense')),
 parent_id UUID REFERENCES tpa.ledger_groups(id),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=500),
 active BOOLEAN NOT NULL DEFAULT true,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 updated_by TEXT NOT NULL REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(parent_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX ledger_groups_name ON tpa.ledger_groups(class,lower(name));
CREATE TABLE tpa.ledger_account_profiles (
 account_id UUID PRIMARY KEY REFERENCES tpa.ledger_accounts(id),
 group_id UUID REFERENCES tpa.ledger_groups(id),
 purpose TEXT NOT NULL DEFAULT '' CHECK(length(purpose)<=160),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 updated_by TEXT NOT NULL REFERENCES public."user"(id)
);
CREATE TABLE tpa.accounting_voucher_details (
 journal_id UUID PRIMARY KEY REFERENCES tpa.journal_entries(id),
 kind TEXT NOT NULL CHECK(kind IN ('expense','income')),
 payload JSONB NOT NULL CHECK(jsonb_typeof(payload)='object'),
 calculation JSONB NOT NULL CHECK(jsonb_typeof(calculation)='object'),
 tax_setup_version INTEGER,
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 updated_by TEXT NOT NULL REFERENCES public."user"(id)
);
CREATE FUNCTION tpa.guard_ledger_group() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_class TEXT;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Archive ledger groups instead of deleting them'; END IF;
 PERFORM pg_advisory_xact_lock(894212039);
 IF TG_OP='UPDATE' AND (NEW.id<>OLD.id OR NEW.class<>OLD.class OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1) THEN
  RAISE EXCEPTION 'Group identity, class and version are controlled';
 END IF;
 IF NEW.parent_id IS NOT NULL THEN
  SELECT class INTO parent_class FROM tpa.ledger_groups WHERE id=NEW.parent_id AND active FOR SHARE;
  IF parent_class IS DISTINCT FROM NEW.class THEN RAISE EXCEPTION 'Choose an active parent of the same account class'; END IF;
  IF EXISTS(WITH RECURSIVE parents AS (
   SELECT id,parent_id FROM tpa.ledger_groups WHERE id=NEW.parent_id
   UNION SELECT g.id,g.parent_id FROM tpa.ledger_groups g JOIN parents p ON g.id=p.parent_id
  ) SELECT 1 FROM parents WHERE id=NEW.id) THEN RAISE EXCEPTION 'Ledger group hierarchy cannot contain a cycle'; END IF;
 END IF;
 IF NOT NEW.active AND (EXISTS(SELECT 1 FROM tpa.ledger_groups WHERE parent_id=NEW.id AND active) OR EXISTS(SELECT 1 FROM tpa.ledger_account_profiles WHERE group_id=NEW.id)) THEN
  RAISE EXCEPTION 'Reassign linked accounts and active child groups before archiving';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_group_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.ledger_groups FOR EACH ROW EXECUTE FUNCTION tpa.guard_ledger_group();
CREATE FUNCTION tpa.guard_ledger_account_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Ledger account classifications retain history'; END IF;
 IF TG_OP='UPDATE' AND (NEW.account_id<>OLD.account_id OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Refresh account classification before changing it'; END IF;
 IF NEW.group_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tpa.ledger_groups g JOIN tpa.ledger_accounts a ON a.class=g.class WHERE g.id=NEW.group_id AND g.active AND a.id=NEW.account_id) THEN
  RAISE EXCEPTION 'Account and group classes must match';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ledger_account_profile_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.ledger_account_profiles FOR EACH ROW EXECUTE FUNCTION tpa.guard_ledger_account_profile();
CREATE FUNCTION tpa.guard_accounting_voucher_details() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE entry tpa.journal_entries;
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Voucher details cannot be deleted'; END IF;
 SELECT * INTO entry FROM tpa.journal_entries WHERE id=NEW.journal_id FOR UPDATE;
 IF entry.status NOT IN ('draft','returned') OR entry.source_kind IS NOT NULL OR entry.reversal_of IS NOT NULL OR entry.created_by<>NEW.updated_by THEN
  RAISE EXCEPTION 'Only the creator can revise an unsubmitted manual voucher';
 END IF;
 IF NEW.created_by<>entry.created_by OR (TG_OP='UPDATE' AND (NEW.journal_id<>OLD.journal_id OR NEW.created_by<>OLD.created_by)) THEN RAISE EXCEPTION 'Voucher identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounting_voucher_details_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.accounting_voucher_details FOR EACH ROW EXECUTE FUNCTION tpa.guard_accounting_voucher_details();
CREATE FUNCTION tpa.guard_voucher_tax_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE voucher tpa.accounting_voucher_details; policy JSONB; policy_status TEXT; policy_version INTEGER; item JSONB;
BEGIN
 IF NEW.status NOT IN ('approved','posted') THEN RETURN NEW; END IF;
 SELECT * INTO voucher FROM tpa.accounting_voucher_details WHERE journal_id=NEW.id;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF voucher.payload->>'taxMode'<>'none' OR (voucher.payload->>'withholdingPaise')::bigint>0 THEN
  SELECT status,version,approved_payload INTO policy_status,policy_version,policy FROM tpa.finance_setup_sections WHERE section='tax' FOR SHARE;
  IF policy_status IS DISTINCT FROM 'approved' THEN RAISE EXCEPTION 'Review tax configuration before approving a taxed voucher'; END IF;
  IF voucher.tax_setup_version IS DISTINCT FROM policy_version AND (NEW.status='approved' OR NEW.updated_by=NEW.created_by) THEN RAISE EXCEPTION 'Changed tax setup requires current independent review'; END IF;
  IF voucher.payload->>'taxMode'<>'none' THEN
   IF policy->>'gstApplicable' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Approved configuration does not enable GST'; END IF;
   FOR item IN SELECT * FROM jsonb_array_elements(voucher.payload->'items') LOOP
    IF (item->>'rateBps')::int>0 AND NOT (
     (item->>'rateBps')::int=coalesce((policy->>'igstRateBps')::int,-1)
     OR EXISTS(SELECT 1 FROM regexp_split_to_table(coalesce(policy->>'voucherGstRates',''),',') rate WHERE btrim(rate)<>'' AND round(rate::numeric*100)=(item->>'rateBps')::int)
    ) THEN RAISE EXCEPTION 'Voucher GST rate is not in the approved tax configuration'; END IF;
   END LOOP;
  END IF;
  IF (voucher.payload->>'withholdingPaise')::bigint>0 AND policy->>'tdsApplicable' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Approved configuration does not enable withholding'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(voucher.payload->'documentIds') chosen
   LEFT JOIN tpa.finance_documents d ON d.id=chosen::uuid WHERE d.status IS DISTINCT FROM 'approved') THEN
  RAISE EXCEPTION 'Supporting documents must remain independently approved';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER voucher_tax_review_guard BEFORE UPDATE ON tpa.journal_entries FOR EACH ROW EXECUTE FUNCTION tpa.guard_voucher_tax_review();
