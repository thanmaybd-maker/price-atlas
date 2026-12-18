# Changelog

All notable incremental sprint releases of **Price Atlas** are recorded here (Part B3 change management and version control practice `[H §1.15]`).

## [2.0.0] - 2026-12-16 (Sprint 5: Hybrid Indexed Search, Recovery, Telemetry & BCS501 Verification)

- **Shared Search Decision & Recovery Engine**: Unified `interpretQuery()`, `parseQuery()`, `parseDimensions()`, and `resolveSearchDecision()` across `/api/v1/search`, `/api/v1/autocomplete`, retailer discovery, and UI components.
- **Query Understanding & Guards**: Added `between`/`above` budget ranges, Hinglish/Indian unit normalization (`2k`, `20 thousand`, `1.5 lakh`, `4 by 6`, `4 into 6`, `8/128`), whole-word category guards (`rack server` vs `track pants`), and separation of physical RAM/storage from virtual RAM and microSD expansion (`extractPhysicalMemory()`).
- **Symmetric Spec Distance & Explainable Ranking**: Added `specDistanceLog2()` (`|log2(actual / asked)|`), `computeCompositeScore()` (`0.40 * textRelevance + 0.25 * constraintFit + 0.20 * categoryMatch + 0.15 * priceScore + phraseBonus`), and separated smartphones from feature phones inside budget recovery.
- **Modular Retailer Adapters (B2)**: Refactored `packages/providers/retailer-adapters.ts` into one-file-per-store adapters (`amazon.ts`, `flipkart.ts`, `croma.ts`, `reliance-digital.ts`, `vijay-sales.ts`, `tata-cliq.ts`, `jiomart.ts`, `google-shopping-serpapi.ts` guarded at ₹0 cost when `SERPAPI_API_KEY` is unset) with `Promise.allSettled`, 4-second per-store timeout, dual-query (`full` + `category-only` price-sorted) retrieval, optional affiliate attribution, and per-retailer telemetry (`GET /api/v1/retailers`, `GET /api/v1/admin`).
- **Server-Side Hybrid Index & Performance**: Added PostgreSQL FTS + `pg_trgm` + 128-dim semantic embeddings (`packages/database/hybrid-search.ts`), pagination (24 items/page), and `016_observations_observed_at.sql`.
- **Golden Acceptance Tests & CI**: Added `tests/golden-bcs501-queries.test.ts` (`pnpm test:golden`) and updated `.github/workflows/ci.yml` to enforce formatting, typechecking, golden queries, full tests, and production build on every push.
- **Hosting & Process Docs**: Updated `render.yaml` for free Docker deployment (`price-atlas-web`), added `docs/PRODUCT_BACKLOG_AND_SPRINTS.md` (with COCOMO II Object Points), `docs/RISK_REGISTER.md`, `docs/BCS501_VIVA_AND_AGILE_EVIDENCE.md`, and updated `Reports/Price Atlas - BCS501 Report.docx` + `.pdf`.

## [1.4.0] - 2026-12-10 (Sprint 4: Price History, Fake-Sale Detection & Watch Alerts)

- **30-Day Price History & Insights**: Added `priceInsight()` computing 30-day min/median/max trends, `raisedBeforeDrop` fake-sale inflation detection, and `buyNowOrWait()` advice.
- **Price Target Alerts**: Implemented multi-channel alerts (in-app, signed-unsubscribe email via Resend, Telegram link/notifications, Discord webhook) triggered when qualifying verified offers cross target thresholds.
- **Delivered-Price & International Context**: Added itemized shipping/fees breakdown (`landedCost()`) and explicit international currency/customs warnings.

## [1.2.0] - 2026-11-26 (Sprint 3: Responsive Shopping UI & Cross-Store Comparison)

- **Interactive Comparison Tray & Shortlists**: Implemented multi-store comparison grid, specification diff highlighting, unit-price comparison, basket optimizer, and shareable `/shortlist/:id` links.
- **Query Chips & Budget Explorer**: Added editable parsed filter chips (brand, budget basis, dimension unit toggle) and "What if you spend ₹500 more/less" steps.

## [1.0.0] - 2026-11-12 (Sprint 2: Search Pipeline, Variant Matching & Query Recovery)

- **Search Pipeline**: Implemented normalization, typo correction, synonym disambiguation, category inference (`categoryFor()`), and 6-tier nearest-match relaxation ladder.
- **Canonical Product Identity**: Added model number, GTIN/ISBN, and variant attribute matching with quarantine queue for uncertain scrapes.

## [0.1.0] - 2026-10-28 (Sprint 1: Core Database Schema & Retailer Adapters)

- **Database Schema & Migrations**: Created core PostgreSQL `atlas` schema (`products`, `listings`, `observations`, `current_offers`, `watches`, `rules`, `notifications`) with strict referential integrity and row-level security policies.
- **Collection Worker & Adapters**: Built asynchronous collection job queue (`apps/worker/index.ts`), `RetailerAdapter` interface, and initial Indian e-commerce parsers.
