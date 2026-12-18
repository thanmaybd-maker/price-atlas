-- Speed up global 30-day historyOverview window queries without full table scan
CREATE INDEX IF NOT EXISTS observations_observed_at_idx
  ON atlas.observations (observed_at DESC, expires_at, product_id);

CREATE INDEX IF NOT EXISTS observations_primary_overview_idx
  ON atlas.observations (observed_at DESC, product_id)
  WHERE (data->>'historyAllowed')::boolean = true
    AND (data->>'accepted')::boolean = true
    AND (data->>'stock')::boolean = true
    AND data->>'currency' = 'INR'
    AND data->>'condition' = 'new'
    AND coalesce(data->>'source', 'primary') = 'primary';
