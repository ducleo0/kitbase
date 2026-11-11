CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

CREATE FUNCTION platform.vn_fold(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT lower(public.unaccent('public.unaccent'::regdictionary, normalize($1, NFC))) $$;

-- Invalid/vanity/extension numbers have no phone key. No country is inferred.
CREATE FUNCTION platform.vn_phone(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT CASE WHEN btrim($1) ~ '^\+?[0-9[:space:].()\-]+$' AND $1 ~ '[0-9]' THEN
    CASE WHEN digits ~ '^84[0-9]{9}$' THEN '0' || substring(digits FROM 3)
         ELSE digits END
    ELSE NULL END
  FROM (SELECT regexp_replace($1, '[^0-9]', '', 'g') AS digits) value
$$;

-- An immutable document builder for STORED generated columns. Text and phone
-- inputs are separate so only declared phone fields receive phone folding.
CREATE FUNCTION platform.vn_search(text[], text[]) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$
  SELECT coalesce(string_agg(value, ' '), '') FROM (
    SELECT platform.vn_fold(unnest($1)) AS value
    UNION ALL SELECT platform.vn_phone(unnest($2)) AS value
  ) parts
$$;
