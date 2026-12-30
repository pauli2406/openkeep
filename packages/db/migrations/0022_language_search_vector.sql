-- Text search compares words in the language of the document. Computing that
-- vector took about a millisecond per document on every search, and the index of
-- migration 0007 only covers unstemmed words. The vector is now stored and
-- indexed. Adding it rewrites the documents table once. textMatch() in
-- documents.service.ts has to map languages the same way.
ALTER TABLE "documents" ADD COLUMN "search_vector" tsvector GENERATED ALWAYS AS (
	to_tsvector(
		CASE "language"
			WHEN 'de' THEN 'german'::regconfig
			WHEN 'en' THEN 'english'::regconfig
			ELSE 'simple'::regconfig
		END,
		"full_text"
	)
) STORED;--> statement-breakpoint
CREATE INDEX "documents_search_vector_idx" ON "documents" USING gin ("search_vector");
