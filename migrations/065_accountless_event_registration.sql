DROP TRIGGER provision_free_signup ON public."user";
DROP FUNCTION tpa.provision_free_signup();

CREATE TABLE tpa.event_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE CHECK (email=lower(btrim(email))),
  details JSONB NOT NULL CHECK (jsonb_typeof(details)='object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE tpa.event_registrations
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN participant_id UUID REFERENCES tpa.event_participants(id),
  ADD CONSTRAINT event_registration_owner CHECK (num_nonnulls(user_id,participant_id)=1),
  ADD UNIQUE (event_id,participant_id);

CREATE VIEW tpa.event_registration_contacts AS
SELECT r.id AS registration_id,
       coalesce(nullif(concat_ws(' ',p.details->>'firstName',p.details->>'lastName'),''),u.name) AS name,
       coalesce(p.email,u.email) AS email,
       p.details->>'mobile' AS mobile
FROM tpa.event_registrations r
LEFT JOIN public."user" u ON u.id=r.user_id
LEFT JOIN tpa.event_participants p ON p.id=r.participant_id;


-- Free stays available for historical references, but no new signup offers it.
UPDATE tpa.membership_plans SET active=false WHERE code='Free';

ALTER TABLE tpa.finance_proofs ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE tpa.finance_history ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE tpa.event_payment_history ALTER COLUMN actor_id DROP NOT NULL;
ALTER TABLE tpa.finance_entries DROP CONSTRAINT finance_entries_check;
ALTER TABLE tpa.finance_entries ADD CONSTRAINT finance_entry_owner CHECK (
  source='legacy' OR created_by IS NOT NULL OR (source='member' AND kind='receipt' AND registration_id IS NOT NULL)
);
ALTER TABLE tpa.audit_events DROP CONSTRAINT audit_actor_required;
ALTER TABLE tpa.audit_events ADD CONSTRAINT audit_actor_required CHECK (
  actor_user_id IS NOT NULL OR action IN (
    'inquiry.public_created','newsletter.email_unsubscribed','registration.participant_created','finance.proof_cleanup_required'
  )
);
