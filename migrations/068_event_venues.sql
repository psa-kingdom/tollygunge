CREATE TABLE tpa.event_venues (
  name TEXT PRIMARY KEY CHECK (length(name) BETWEEN 1 AND 200)
);
CREATE UNIQUE INDEX event_venues_name_lower ON tpa.event_venues (lower(name));
