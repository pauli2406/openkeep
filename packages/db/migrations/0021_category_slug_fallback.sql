-- Categories whose name slugify cannot transliterate (CJK, emoji) were stored
-- with an empty slug, like tags before migration 0020: only one could exist,
-- and archive snapshots, which match categories by slug, could not carry it.
-- Same recipe as categorySlug() in the API: `category-` + the first 16 hex
-- chars of sha256 over the normalized name.
UPDATE "categories"
SET "slug" = 'category-' || left(
	encode(
		sha256(
			convert_to(
				lower(regexp_replace(regexp_replace("name", '^\s+|\s+$', '', 'g'), '\s+', ' ', 'g')),
				'UTF8'
			)
		),
		'hex'
	),
	16
)
WHERE "slug" = '';
