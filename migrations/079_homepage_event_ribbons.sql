-- Independent presentation settings: no event, payment, registration or mail backfill.
CREATE TABLE tpa.homepage_event_ribbons (
 event_id UUID PRIMARY KEY REFERENCES tpa.events(id), enabled BOOLEAN NOT NULL DEFAULT false,
 starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, priority INTEGER NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 1000),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0), updated_by TEXT NOT NULL REFERENCES public."user"(id),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), CHECK(ends_at IS NULL OR starts_at IS NULL OR ends_at>starts_at)
);
CREATE FUNCTION tpa.guard_homepage_event_ribbon() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Disable a homepage ribbon instead of deleting its settings'; END IF;
 IF TG_OP='UPDATE' AND (NEW.event_id<>OLD.event_id OR NEW.version<>OLD.version+1) THEN RAISE EXCEPTION 'Refresh ribbon settings before changing them'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER homepage_event_ribbon_guard BEFORE UPDATE OR DELETE ON tpa.homepage_event_ribbons FOR EACH ROW EXECUTE FUNCTION tpa.guard_homepage_event_ribbon();
