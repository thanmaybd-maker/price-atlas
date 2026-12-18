BEGIN;

-- Guarded extensions so PGlite unit tests and constrained environments remain 100% compatible.
DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS pg_trgm; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS unaccent; EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS vector; EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- Expand registered retailers from 10 to 28 across general, electronics, computers,
-- enterprise hardware, furniture, fashion, beauty, books, refurbished, and international.
ALTER TABLE atlas.listings DROP CONSTRAINT IF EXISTS listings_store_check;
ALTER TABLE atlas.listings ADD CONSTRAINT listings_store_check CHECK(
  store IN (
    'Amazon','Flipkart','Meesho','JioMart',
    'Croma','Reliance Digital','Vijay Sales','Poorvika',
    'MDComputers','PrimeABGB','Vedant Computers',
    'Dell India','HPE','Lenovo',
    'Pepperfry','Urban Ladder','IKEA India','Wakefit',
    'Myntra','AJIO','Tata CLiQ',
    'Nykaa','Purplle',
    'Bookswagon',
    'Ubuy India','iHerb','B&H',
    'Cashify'
  )
);

INSERT INTO atlas.provider_state(store) VALUES
  ('JioMart'),('Vijay Sales'),('Poorvika'),
  ('MDComputers'),('PrimeABGB'),('Vedant Computers'),
  ('Dell India'),('HPE'),('Lenovo'),
  ('Pepperfry'),('Urban Ladder'),('IKEA India'),('Wakefit'),
  ('Tata CLiQ'),('Purplle'),('Bookswagon'),
  ('Ubuy India'),('Cashify')
ON CONFLICT DO NOTHING;

-- Priority tiers for refresh scheduling: 1=watched/active, 2=top500, 3=standard, 4=long-tail/blocked
ALTER TABLE atlas.listings ADD COLUMN IF NOT EXISTS priority_tier integer DEFAULT 3;
CREATE INDEX IF NOT EXISTS listings_priority_due_idx ON atlas.listings(priority_tier, next_check) WHERE match_state='accepted';

-- Indexed hybrid search table (lexical FTS + trigram + structured attributes + local 128-dim semantic vector)
CREATE TABLE IF NOT EXISTS atlas.product_search_index (
  product_id text PRIMARY KEY REFERENCES atlas.products(id) ON DELETE CASCADE,
  category text NOT NULL,
  brand_norm text NOT NULL DEFAULT '',
  search_text text NOT NULL,
  search_tsv tsvector,
  ram_gb numeric,
  storage_gb numeric,
  dim_a_cm numeric,
  dim_b_cm numeric,
  min_price_paise bigint,
  fresh_in_stock boolean NOT NULL DEFAULT false,
  store_count integer NOT NULL DEFAULT 0,
  stores text[] NOT NULL DEFAULT '{}',
  international boolean NOT NULL DEFAULT false,
  quote_only boolean NOT NULL DEFAULT false,
  embedding_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at bigint NOT NULL
);

CREATE INDEX IF NOT EXISTS psi_category_price_idx ON atlas.product_search_index(category, min_price_paise);
CREATE INDEX IF NOT EXISTS psi_fresh_cat_idx ON atlas.product_search_index(fresh_in_stock, category);
CREATE INDEX IF NOT EXISTS psi_tsv_gin_idx ON atlas.product_search_index USING GIN(search_tsv);
CREATE INDEX IF NOT EXISTS psi_stores_gin_idx ON atlas.product_search_index USING GIN(stores);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS psi_search_trgm_idx ON atlas.product_search_index USING GIN(search_text gin_trgm_ops);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname='vector') THEN
    ALTER TABLE atlas.product_search_index ADD COLUMN IF NOT EXISTS embedding vector(128);
    CREATE INDEX IF NOT EXISTS psi_embedding_hnsw_idx ON atlas.product_search_index USING hnsw (embedding vector_cosine_ops);
  END IF;
EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- Separate table for probable cross-store matches awaiting confirmation of missing specs
CREATE TABLE IF NOT EXISTS atlas.probable_matches (
  id text PRIMARY KEY,
  canonical_product_id text NOT NULL REFERENCES atlas.products(id) ON DELETE CASCADE,
  candidate_product_id text NOT NULL REFERENCES atlas.products(id) ON DELETE CASCADE,
  unverified_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  reason text NOT NULL,
  created_at bigint NOT NULL,
  UNIQUE(canonical_product_id, candidate_product_id)
);

-- Smart requirement-based saved search alerts (Feature #15)
CREATE TABLE IF NOT EXISTS atlas.saved_searches (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES atlas.users(id) ON DELETE CASCADE,
  query text NOT NULL,
  constraints jsonb NOT NULL DEFAULT '{}'::jsonb,
  max_paise bigint,
  enabled boolean NOT NULL DEFAULT true,
  last_matched_at bigint,
  last_match_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS saved_searches_user_idx ON atlas.saved_searches(user_id);

-- Shareable shortlists (Feature #19)
CREATE TABLE IF NOT EXISTS atlas.shortlists (
  id text PRIMARY KEY,
  title text NOT NULL,
  query text NOT NULL DEFAULT '',
  product_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES atlas.users(id) ON DELETE SET NULL,
  created_at bigint NOT NULL
);

GRANT SELECT ON atlas.product_search_index, atlas.probable_matches, atlas.shortlists TO atlas_request;
GRANT SELECT, INSERT, UPDATE, DELETE ON atlas.saved_searches TO atlas_request;
GRANT INSERT ON atlas.shortlists TO atlas_request;

ALTER TABLE atlas.saved_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE atlas.saved_searches FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_access ON atlas.saved_searches;
CREATE POLICY owner_access ON atlas.saved_searches TO atlas_request USING (user_id=atlas.request_user()) WITH CHECK (user_id=atlas.request_user());
DROP POLICY IF EXISTS service_access ON atlas.saved_searches;
DO $$ BEGIN
  EXECUTE format('CREATE POLICY service_access ON atlas.saved_searches TO %I USING (true) WITH CHECK (true)', current_user);
END $$;

REVOKE ALL ON atlas.product_search_index, atlas.probable_matches, atlas.saved_searches, atlas.shortlists FROM PUBLIC;
INSERT INTO atlas.migrations(version) VALUES('015_price_atlas_2_0') ON CONFLICT DO NOTHING;

COMMIT;
