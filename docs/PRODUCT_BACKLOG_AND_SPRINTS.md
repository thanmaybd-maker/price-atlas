# Product Backlog, Sprint Schedule, XP Spikes & COCOMO II Estimate

## 1. Product Backlog (Scrum User Stories & Acceptance Criteria)

Aligned with Jira Project `PA` (`PA-1` to `PA-4`, Review Epic `PA-6`) `[P §3.5.2]`.

| Story ID | Priority | User Story                                                                                                                                                                                       | Acceptance Criteria                                                                                                                                                                                                       | Status | Sprint       |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------ |
| `PA-1`   | P0       | As a shopper searching with a brand and budget (e.g., "Sony mobiles under ₹2,000"), I want verified within-budget alternatives from other brands first and over-budget brand results separately. | Zero empty page; within-budget other-brand phones shown first; feature phones separated from smartphones; Sony phones above ₹2,000 labeled with budget overshoot; zero headphones/cases leaked.                           | Done   | Sprint 5     |
| `PA-2`   | P0       | As a shopper entering numeric specs or dimensions (e.g., "128 GB RAM 64 GB storage", "4 by 6 photo frame"), I want exact numeric parsing and closest alternatives ranked by spec/size distance.  | `parseQuery()` extracts RAM/storage and converts `4x6 in` and `10x15 cm` to comparable cm; `specDistanceLog2()` scores 64 GB and 256 GB symmetrically around 128 GB; virtual/microSD memory never satisfies physical RAM. | Done   | Sprint 2 / 5 |
| `PA-3`   | P0       | As a shopper searching hardware terms like "rack server" or "AI server", I want whole-word category matching so clothing, furniture stools, and accessories never appear.                        | Whole-word tokenizer rejects `"track"` / `"cracked"`; `hasPositiveCategoryEvidence()` filters non-compute products; complete rack servers grouped separately from tower servers and workstations.                         | Done   | Sprint 5     |
| `PA-4`   | P1       | As a shopper comparing offers across Amazon, Flipkart, Croma, and others, I want delivered total, price freshness timestamp, and 30-day fake-sale checks.                                        | Every offer card displays listed price, known delivery fees, store verification tier, and price check age; `raisedBeforeDrop` flags inflated reference prices.                                                            | Done   | Sprint 3 / 4 |
| `PA-5`   | P1       | As an engineer, I want each store isolated in a single adapter file behind `RetailerAdapter` with 4s timeouts and latency/error metrics.                                                         | `packages/providers/adapters/` has dedicated adapter files; `Promise.allSettled` isolates slow/failing stores; `GET /api/v1/retailers` exposes per-adapter latency & error counts.                                        | Done   | Sprint 1 / 5 |
| `PA-6`   | P0       | As a project evaluator, I want golden test queries, E2E browser checks, and CI verification running on every push.                                                                               | `pnpm test:golden`, `pnpm test`, `pnpm typecheck`, `pnpm build`, and `.github/workflows/ci.yml` pass without manual overrides.                                                                                            | Done   | Sprint 5     |
| `PA-7`   | P2       | As a shopper on an ambiguous query like "4 by 6" or "128 GB RAM, 120, 64 GB storage", I want interactive disambiguation chips instead of silent guessing.                                        | Editable unit chips (`ft` / `in` / `cm`) and interpretation cards (phone vs laptop vs workstation) rendered above results.                                                                                                | Done   | Sprint 5     |

---

## 2. Incremental Sprint Schedule (10-Week Semester Delivery)

| Sprint       | Weeks (2026)                 | Release Tag | Primary Deliverable                                                                                        |
| ------------ | ---------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------- |
| **Sprint 1** | Weeks 1-2 (Oct 14 - Oct 28)  | `v0.1.0`    | PostgreSQL `atlas` schema, initial retailer adapters, URL parser, and worker queue                         |
| **Sprint 2** | Weeks 3-4 (Oct 29 - Nov 12)  | `v1.0.0`    | Search engine query parser (`parseQuery`), category guard, and variant matching                            |
| **Sprint 3** | Weeks 5-6 (Nov 13 - Nov 26)  | `v1.2.0`    | Next.js shopping UI, cross-store comparison, shortlists, and editable filter chips                         |
| **Sprint 4** | Weeks 7-8 (Nov 27 - Dec 10)  | `v1.4.0`    | 30-day price history charts, fake-sale detector (`raisedBeforeDrop`), and alert delivery                   |
| **Sprint 5** | Weeks 9-10 (Dec 11 - Dec 16) | `v2.0.0`    | 6-tier recovery ladder, hybrid indexed search, single-file B2 adapters, golden CI gates, and BCS501 report |

---

## 3. XP Spike Solutions Log `[P §3.4.2]`

Before building or wiring each retailer source, short time-boxed technical spikes verified markup, `robots.txt` constraints, and API availability:

1. **Google Shopping via SerpApi Spike**: Verified `engine=google_shopping&gl=in` covers multiple Indian merchants in one call, but Starter quotas are metered (~$25/1,000 searches). Decision: implement `packages/providers/adapters/google-shopping-serpapi.ts` with a strict ₹0 runtime guard (disabled no-op when `SERPAPI_API_KEY` is unset).
2. **Flipkart Spike**: Verified Affiliate API search is capped at 10 results with legacy tokens and `robots.txt` restricts automated search crawling. Decision: prioritize product-page URL resolution and feed imports with graceful search-link fallback (`packages/providers/adapters/flipkart.ts`).
3. **Amazon India Spike**: PA-API 5 retired May 2026 in favor of Creators API requiring active referral volume. Decision: keep modular page-reading adapter (`packages/providers/adapters/amazon.ts`) with optional `AMAZON_AFFILIATE_TAG` attribution and strict 4-second timeout.
4. **Croma, Reliance Digital, Vijay Sales, JioMart & Tata CLiQ Spikes**: Confirmed no public search APIs exist; stores expose structured JSON-LD / OpenGraph product metadata on PDPs and affiliate links via Cuelinks/EarnKaro. Decision: isolated single-file adapters under `packages/providers/adapters/` using shared `parseSearchHtml` + `applyAffiliateTag` with polite rate limits and per-adapter failure telemetry.
5. **Dell India & HPE Enterprise Spikes**: Verified PowerEdge / ProLiant server configurations often show business quote workflows rather than retail INR checkout prices. Decision: label quote-only enterprise items explicitly (`quoteOnly: true`, tier `'quote'`) so they never fabricate checkout prices.

---

## 4. Effort Estimation with COCOMO II Object Points `[P §26.7.2]`

Using Pressman's COCOMO II Application Composition model (screens, components, complexity weights, reuse %, and student-team productivity rate):

| Object Type                            | Items & Complexity                                                                                                                               | Unit Weight | Object Points |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- | ------------- |
| **Simple Screens (x1)**                | Search bar & results entry, Price Alerts dashboard, Operator Admin view (3 screens)                                                              | 1 each      | 3             |
| **Medium Screens (x2)**                | 30-Day Price History & Insights view (1 screen)                                                                                                  | 2           | 2             |
| **Difficult Screens (x3)**             | Recovery Results & Filter Sheet view, Side-by-Side Comparison Matrix (2 screens)                                                                 | 3 each      | 6             |
| **3GL / Integration Components (x10)** | 4 core Retailer Adapters (Amazon, Flipkart, Croma, Reliance Digital), Query Parser/Interpreter, Hybrid Search & Relaxation Engine (6 components) | 10 each     | 60            |
| **Total Object Points (OP)**           |                                                                                                                                                  |             | **71**        |

- **Reuse adjustment (`%reuse = 30%`)** via Next.js App Router, React, PostgreSQL/pgvector, and UI primitives:
  $$\text{NOP} = \text{OP} \times \frac{100 - 30}{100} = 71 \times 0.70 = 49.7 \approx 50$$
- **Productivity rate (`PROD = 7` NOP/person-month, student/low familiarity band `[P §26.7.2]`)**:
  $$\text{Effort} = \frac{\text{NOP}}{\text{PROD}} = \frac{50}{7} \approx 7.1 \text{ person-months}$$
- **Schedule estimate for the 4-member project team**:
  $$\text{Duration} \approx \frac{7.1}{4} \approx 1.78 \text{ calendar months (~8 weeks of active engineering within the 10-week semester schedule)}$$
