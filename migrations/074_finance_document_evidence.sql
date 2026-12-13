CREATE TABLE tpa.finance_document_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES tpa.finance_documents(id),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 240),
  content_type TEXT NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 5242880),
  payload BYTEA NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES public."user"(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (octet_length(payload) = byte_size)
);
CREATE INDEX finance_document_evidence_document ON tpa.finance_document_evidence(document_id,uploaded_at);

CREATE FUNCTION tpa.guard_finance_document_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE document_status TEXT;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Finance document evidence is append-only'; END IF;
  SELECT status INTO document_status FROM tpa.finance_documents WHERE id=NEW.document_id FOR UPDATE;
  IF document_status NOT IN ('draft','returned') THEN
    RAISE EXCEPTION 'Evidence can only be attached to a draft or returned document';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER finance_document_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.finance_document_evidence
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_finance_document_evidence();
