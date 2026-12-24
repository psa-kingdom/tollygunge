-- Event media only. Private/member document limits are unchanged.
ALTER TABLE tpa.event_assets DROP CONSTRAINT event_assets_content_type_check;
ALTER TABLE tpa.event_assets ADD CONSTRAINT event_assets_content_type_check CHECK(content_type IN (
 'application/pdf','image/jpeg','image/png','application/vnd.openxmlformats-officedocument.presentationml.presentation','video/mp4','audio/mpeg','audio/wav'));
ALTER TABLE tpa.event_assets DROP CONSTRAINT event_assets_byte_size_check;
ALTER TABLE tpa.event_assets ADD CONSTRAINT event_assets_byte_size_check CHECK(byte_size BETWEEN 1 AND 20971520);
ALTER TABLE tpa.event_assets ADD CONSTRAINT event_assets_scoped_size CHECK(content_type IS NULL OR byte_size<=CASE WHEN content_type IN ('video/mp4','audio/mpeg','audio/wav') THEN 20971520 ELSE 5242880 END);
ALTER TABLE tpa.event_assets ADD COLUMN replaces_id UUID REFERENCES tpa.event_assets(id);
