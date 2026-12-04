ALTER TABLE tpa.events
  ADD COLUMN registration_base_fee_paise INTEGER,
  ADD COLUMN registration_gst_basis_points INTEGER,
  ADD CONSTRAINT event_registration_gst_check CHECK (
    (registration_base_fee_paise IS NULL AND registration_gst_basis_points IS NULL)
    OR (registration_base_fee_paise IS NOT NULL AND registration_base_fee_paise >= 0
      AND registration_gst_basis_points IS NOT NULL AND registration_gst_basis_points BETWEEN 1 AND 10000
      AND fee_paise = registration_base_fee_paise + round(registration_base_fee_paise::numeric * registration_gst_basis_points / 10000))
  );
