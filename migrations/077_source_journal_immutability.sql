-- Rejected source proposals may be prepared again; all active/posted source links stay unique.
DROP INDEX tpa.journal_one_primary_source;
CREATE UNIQUE INDEX journal_one_primary_source ON tpa.journal_entries(source_kind,source_id)
  WHERE source_id IS NOT NULL AND reversal_of IS NULL AND status<>'rejected';

CREATE FUNCTION tpa.guard_source_journal_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_type TEXT; target_journal UUID;
BEGIN
  target_journal := CASE WHEN TG_OP='DELETE' THEN OLD.journal_id ELSE NEW.journal_id END;
  SELECT source_kind INTO source_type FROM tpa.journal_entries WHERE id=target_journal FOR UPDATE;
  IF source_type IS NOT NULL AND TG_OP<>'INSERT' THEN
    RAISE EXCEPTION 'Source-linked journal lines cannot be edited';
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER source_journal_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON tpa.journal_lines
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_source_journal_lines();

CREATE FUNCTION tpa.guard_source_journal_details() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.source_kind IS NOT NULL AND (NEW.entry_date IS DISTINCT FROM OLD.entry_date
      OR NEW.narration IS DISTINCT FROM OLD.narration) THEN
    RAISE EXCEPTION 'Source-linked journal details cannot be edited';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER source_journal_details_guard BEFORE UPDATE ON tpa.journal_entries
  FOR EACH ROW EXECUTE FUNCTION tpa.guard_source_journal_details();
