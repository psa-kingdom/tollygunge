ALTER TABLE tpa.event_assets DROP CONSTRAINT event_assets_content_type_check;
ALTER TABLE tpa.event_assets ADD CONSTRAINT event_assets_content_type_check
  CHECK(content_type IN ('application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.presentationml.presentation'));
