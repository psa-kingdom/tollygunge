-- Reviewed amendments keep an approved account usable until its replacement is approved.
ALTER TABLE tpa.finance_book_accounts ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE tpa.finance_book_account_revisions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL,
 account_id UUID NOT NULL,
 base_version INTEGER NOT NULL CHECK(base_version>0),
 payload JSONB NOT NULL CHECK(jsonb_typeof(payload)='object'),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','rejected')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(book_id,id),
 FOREIGN KEY(book_id,account_id) REFERENCES tpa.finance_book_accounts(book_id,id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by)
);
ALTER TABLE tpa.finance_book_accounts ADD COLUMN applied_revision UUID;
ALTER TABLE tpa.finance_book_accounts ADD FOREIGN KEY(book_id,applied_revision) REFERENCES tpa.finance_book_account_revisions(book_id,id);
CREATE FUNCTION tpa.guard_book_account_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Master revision history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.reviewed_by IS NOT NULL THEN RAISE EXCEPTION 'New master amendments start as drafts'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.account_id<>OLD.account_id OR NEW.base_version<>OLD.base_version OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Revision ownership and version are controlled'; END IF;
 IF OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'Final amendments are immutable'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('returned','approved','rejected'))) THEN RAISE EXCEPTION 'Invalid amendment review transition'; END IF;
 IF OLD.status='submitted' AND NEW.payload<>OLD.payload THEN RAISE EXCEPTION 'Return an amendment before editing'; END IF;
 IF NEW.status IN ('approved','returned','rejected') AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by) THEN RAISE EXCEPTION 'Independent amendment review required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_account_revision_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_account_revisions FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_account_revision();
CREATE OR REPLACE FUNCTION tpa.guard_book_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Master history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.reviewed_by IS NOT NULL OR NEW.applied_revision IS NOT NULL OR NOT NEW.active THEN RAISE EXCEPTION 'New masters start as active drafts'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Master ownership and version are controlled'; END IF;
 IF OLD.status='approved' THEN
  IF NEW.status<>'approved' OR NEW.code<>OLD.code OR NEW.class<>OLD.class OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by OR NOT EXISTS (
   SELECT 1 FROM tpa.finance_book_account_revisions r WHERE r.book_id=OLD.book_id AND r.account_id=OLD.id AND r.id=NEW.applied_revision AND r.base_version=OLD.version AND r.status='approved'
   AND r.payload->>'name'=NEW.name AND r.payload->>'groupName'=NEW.group_name AND r.payload->'details'=NEW.details AND r.payload->'tags'=to_jsonb(NEW.tags) AND (r.payload->>'active')::boolean=NEW.active
  ) THEN RAISE EXCEPTION 'Approved masters require an independently reviewed amendment; code and class remain fixed'; END IF;
  RETURN NEW;
 END IF;
 IF OLD.status='rejected' THEN RAISE EXCEPTION 'Rejected master history is retained'; END IF;
 IF NEW.active<>OLD.active OR NEW.applied_revision IS DISTINCT FROM OLD.applied_revision THEN RAISE EXCEPTION 'Use reviewed amendments for availability changes'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('approved','returned','rejected'))) THEN RAISE EXCEPTION 'Invalid master review transition'; END IF;
 IF OLD.status='submitted' AND (NEW.code<>OLD.code OR NEW.name<>OLD.name OR NEW.class<>OLD.class OR NEW.details<>OLD.details OR NEW.tags<>OLD.tags OR NEW.group_name<>OLD.group_name) THEN RAISE EXCEPTION 'Return a master before editing submitted content'; END IF;
 IF NEW.status IN ('approved','returned','rejected') AND (NEW.reviewed_by IS NULL OR NEW.reviewed_by=NEW.created_by) THEN RAISE EXCEPTION 'Independent master review required'; END IF;
 RETURN NEW;
END $$;
ALTER TABLE tpa.finance_book_history DROP CONSTRAINT finance_book_history_entity_kind_check;
ALTER TABLE tpa.finance_book_history ADD CHECK(entity_kind IN ('account','voucher','account-revision'));
