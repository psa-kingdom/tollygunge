-- Empty by default. Schema deployment never releases an invitation or queues mail.
CREATE TABLE tpa.event_invitation_plans (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),event_id UUID NOT NULL UNIQUE REFERENCES tpa.events(id),
 audience TEXT NOT NULL CHECK(audience IN ('registrants','accounts','everyone')),in_app BOOLEAN NOT NULL DEFAULT true,email BOOLEAN NOT NULL DEFAULT true,
 subject TEXT NOT NULL CHECK(length(subject) BETWEEN 3 AND 180),body TEXT NOT NULL CHECK(length(body) BETWEEN 10 AND 4000),
 selected_keys TEXT[] NOT NULL DEFAULT '{}',event_version INTEGER NOT NULL,approved_event_version INTEGER,review_fingerprint TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),released_at TIMESTAMPTZ,released_by TEXT REFERENCES public."user"(id),
 created_by TEXT NOT NULL REFERENCES public."user"(id),updated_by TEXT NOT NULL REFERENCES public."user"(id),updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(cardinality(selected_keys)<=1000),CHECK(in_app OR email),CHECK(status<>'active' OR released_at IS NOT NULL AND released_by IS NOT NULL)
);
CREATE TABLE tpa.event_invitation_recipients (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),plan_id UUID NOT NULL REFERENCES tpa.event_invitation_plans(id),recipient_key TEXT NOT NULL,
 user_id TEXT REFERENCES public."user"(id),roster_key TEXT,name TEXT NOT NULL,email TEXT NOT NULL,registered BOOLEAN NOT NULL,
 email_allowed BOOLEAN NOT NULL,email_reason TEXT,mail_id UUID UNIQUE REFERENCES tpa.onboarding_mail(id),
 account_published_at TIMESTAMPTZ,seen_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(plan_id,recipient_key),CHECK(account_published_at IS NULL OR user_id IS NOT NULL),CHECK(seen_at IS NULL OR account_published_at IS NOT NULL)
);
CREATE INDEX event_invitation_account ON tpa.event_invitation_recipients(user_id,account_published_at) WHERE account_published_at IS NOT NULL;
CREATE TABLE tpa.event_invitation_history (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),plan_id UUID NOT NULL REFERENCES tpa.event_invitation_plans(id),
 actor_id TEXT NOT NULL REFERENCES public."user"(id),action TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE FUNCTION tpa.guard_event_invitation_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invitation plans retain their history'; END IF;
 IF TG_OP='UPDATE' THEN
  IF NEW.id<>OLD.id OR NEW.event_id<>OLD.event_id OR NEW.created_by<>OLD.created_by OR NEW.version<>OLD.version+1 THEN RAISE EXCEPTION 'Invitation identity and versions are controlled'; END IF;
  IF OLD.released_at IS NOT NULL AND ((NEW.audience<>OLD.audience AND NEW.audience<>'everyone') OR NEW.in_app<>OLD.in_app OR NEW.email<>OLD.email OR NEW.subject<>OLD.subject OR NEW.body<>OLD.body OR NEW.released_at IS DISTINCT FROM OLD.released_at) THEN RAISE EXCEPTION 'Released invitation content is immutable; use an event update for changed messages'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER event_invitation_plan_guard BEFORE UPDATE OR DELETE ON tpa.event_invitation_plans FOR EACH ROW EXECUTE FUNCTION tpa.guard_event_invitation_plan();
CREATE FUNCTION tpa.guard_event_invitation_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Invitation receipts cannot be deleted'; END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-'seen_at') IS DISTINCT FROM (to_jsonb(OLD)-'seen_at') THEN RAISE EXCEPTION 'Released invitation recipients are immutable'; END IF;
 IF TG_OP='UPDATE' AND OLD.seen_at IS NOT NULL AND NEW.seen_at IS DISTINCT FROM OLD.seen_at THEN RAISE EXCEPTION 'Invitation acknowledgement is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER event_invitation_recipient_guard BEFORE UPDATE OR DELETE ON tpa.event_invitation_recipients FOR EACH ROW EXECUTE FUNCTION tpa.guard_event_invitation_recipient();
