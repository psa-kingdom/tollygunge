-- Separate book identity and reviewed configuration. Existing finance/ledger rows
-- are deliberately not assigned, moved, copied or activated by this migration.
CREATE TABLE tpa.finance_books (
 id TEXT PRIMARY KEY CHECK(id IN ('association','study-circle')),
 organiser TEXT NOT NULL UNIQUE CHECK(organiser IN ('TPA','CA CP Study Circle')),
 name TEXT NOT NULL,
 CHECK ((id='association' AND organiser='TPA') OR (id='study-circle' AND organiser='CA CP Study Circle'))
);
INSERT INTO tpa.finance_books VALUES
 ('association','TPA','Tollygunge Professional Association'),
 ('study-circle','CA CP Study Circle','Tollygunge CA CPE Study Circle of EIRC of ICAI');

CREATE TABLE tpa.finance_book_configuration (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 kind TEXT NOT NULL CHECK(kind IN ('company','tds','numbering','statements')),
 effective_from DATE NOT NULL,
 payload JSONB NOT NULL CHECK(jsonb_typeof(payload)='object'),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','returned','approved','rejected')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_by TEXT NOT NULL REFERENCES public."user"(id),
 updated_by TEXT NOT NULL REFERENCES public."user"(id),
 reviewed_by TEXT REFERENCES public."user"(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 approved_at TIMESTAMPTZ,
 UNIQUE(book_id,id),
 CHECK(reviewed_by IS NULL OR reviewed_by<>created_by),
 CHECK(status<>'approved' OR (approved_at IS NOT NULL AND reviewed_by IS NOT NULL))
);
CREATE UNIQUE INDEX finance_book_configuration_approved_date
 ON tpa.finance_book_configuration(book_id,kind,effective_from) WHERE status='approved';
CREATE INDEX finance_book_configuration_lookup ON tpa.finance_book_configuration(book_id,kind,effective_from DESC,status);
CREATE TABLE tpa.finance_book_configuration_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 book_id TEXT NOT NULL,
 configuration_id UUID NOT NULL,
 version INTEGER NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('created','saved','submitted','returned','approved','rejected')),
 actor_id TEXT NOT NULL REFERENCES public."user"(id),
 reason TEXT NOT NULL DEFAULT '' CHECK(length(reason)<=1000),
 payload JSONB NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(book_id,configuration_id) REFERENCES tpa.finance_book_configuration(book_id,id),
 UNIQUE(configuration_id,version)
);
CREATE FUNCTION tpa.guard_book_configuration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Configuration history is retained'; END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'draft' OR NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.reviewed_by IS NOT NULL OR NEW.approved_at IS NOT NULL THEN
   RAISE EXCEPTION 'New configuration starts as a draft';
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.id<>OLD.id OR NEW.book_id<>OLD.book_id OR NEW.kind<>OLD.kind OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.version<>OLD.version+1 THEN
  RAISE EXCEPTION 'Configuration identity and version are controlled';
 END IF;
 IF OLD.status IN ('approved','rejected') THEN RAISE EXCEPTION 'Reviewed final configuration is immutable; prepare a dated replacement'; END IF;
 IF NOT ((OLD.status IN ('draft','returned') AND NEW.status IN ('draft','submitted')) OR (OLD.status='submitted' AND NEW.status IN ('returned','approved','rejected'))) THEN
  RAISE EXCEPTION 'Invalid configuration review transition';
 END IF;
 IF OLD.status='submitted' AND (NEW.payload<>OLD.payload OR NEW.effective_from<>OLD.effective_from) THEN
  RAISE EXCEPTION 'Review the submitted configuration without changing its content';
 END IF;
 IF NEW.status IN ('draft','submitted') AND NEW.updated_by<>NEW.created_by THEN RAISE EXCEPTION 'Only the preparer edits or submits this draft'; END IF;
 IF NEW.status IN ('returned','approved','rejected') AND (NEW.updated_by=NEW.created_by OR NEW.reviewed_by IS DISTINCT FROM NEW.updated_by) THEN
  RAISE EXCEPTION 'Independent reviewer required';
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END $$;
CREATE TRIGGER finance_book_configuration_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_book_configuration FOR EACH ROW EXECUTE FUNCTION tpa.guard_book_configuration();
CREATE FUNCTION tpa.keep_book_configuration_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Configuration history is append-only'; END $$;
CREATE TRIGGER finance_book_configuration_history_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_configuration_history FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
