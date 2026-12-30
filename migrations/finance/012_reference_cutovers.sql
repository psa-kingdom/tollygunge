CREATE TABLE tpa.finance_book_reference_cutovers (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),book_id TEXT NOT NULL REFERENCES tpa.finance_books(id),
 workpaper_id UUID NOT NULL,created_by TEXT NOT NULL REFERENCES public."user"(id),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 source_name TEXT NOT NULL,fingerprint TEXT NOT NULL,year_from DATE NOT NULL,year_to DATE NOT NULL,
 balances JSONB NOT NULL,bills JSONB NOT NULL,source_rows JSONB NOT NULL,coverage_note TEXT NOT NULL,
 UNIQUE(book_id,workpaper_id),FOREIGN KEY(book_id,workpaper_id) REFERENCES tpa.finance_book_opening_workpapers(book_id,id),CHECK(year_from<=year_to)
);
CREATE TRIGGER reference_cutover_guard BEFORE UPDATE OR DELETE ON tpa.finance_book_reference_cutovers FOR EACH ROW EXECUTE FUNCTION tpa.keep_book_configuration_history();
