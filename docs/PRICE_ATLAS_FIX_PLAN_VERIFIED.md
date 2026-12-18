# Price Atlas: What We Do Next (verified fix plan after sir's review)

> Written 4 Dec 2026 by Claude. Read this together with `docs/PRICE_ATLAS_AI_CONTEXT_AND_JUDGE_MASTER.md` (the Antigravity dossier). Where this file and the dossier disagree, this file shows the evidence. Check it yourself before trusting either one.
>
> **How this was checked:** I ran the real `packages/domain/*` code with `tsx` on copies of the repo files, and I called the live API at `price-atlas-ashen.vercel.app` (4 Dec, about 23:20 IST).
> **Not checked:** `pnpm typecheck`, `pnpm test`, `pnpm build` and the UI in a browser. The laptop's Linux shell would not start because hardware virtualization is off in the BIOS. The first person who runs the repo must run those three commands.

---

## 0. The short version

1. **The catalog can't answer half of sir's queries, so fixing the code alone won't help.** The cheapest phone in the live catalog costs **₹11,999** (Motorola g06 power). Searching "nokia phones" finds nothing. There is no furniture category. "AI server" returns **27 CCTV/DVR cabinets and no actual servers**. No ranking logic can show a ₹2,000 phone that we never stored. Live store search has to run on its own, keeping the budget and dropping the brand, and the catalog crawler needs fixing: it has reported `blocked` for about 4 days.
2. **The search logic has bugs, and the two worst ones are missing from the dossier.**
   - `iphone 15 pro max 256 gb` is read as **"budget at most ₹256"**, so the live search returns 0 results. The same thing happens with "above 55 inch", "up to 30 hours" and "less than 1 kg".
   - The word `ai` matches the boilerplate subtitle that every imported product carries, _"variant **de-tai-ls** from source"_. So "AI server" turns into just "server", and the only "server" items we have are rack cabinets.
3. **"Shows only one retailer" is not caused by `discovery.ts:440`.** That limit is applied separately for each store, so the dossier is wrong here. The real cause: every store listing becomes its own product (ids like `amazon-…` and `flipkart-…`), and they are never merged. The Samsung S24 FE Graphite 128 GB exists twice, once per store.
4. **Order of work:** P0 make search understand words → P1 never leave the user at an empty page, and fill the catalog → P2 show one product with many stores, plus a "Top Picks" strip → P3 build a labelled test set and rehearse the demo.
5. **29 gate tests are ready (Appendix A).** I ran all of them: 23 fail today, which is expected, and 6 pass today and must stay passing.

---

## 1. Sir's demo, query by query

| What sir typed                                                  | Live API today                             | Real cause (checked)                                                                                                                                                                                                                                                                                                                                                                                               | Fix              |
| :-------------------------------------------------------------- | :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------- |
| `64 GB storage, 128 TB RAM laptop`                              | (UI flow, not checked in browser)          | The closest laptops **are already computed**: `findNearestProducts` ranks Lenovo 16 GB/512 GB, ASUS 8/512 and HP 32 GB/1 TB first. But they appear in a lower section only. The live store search is sent **without** a nearest flag (`atlas.tsx` around L397: body has only `query`, `store`, `searchMore`). "Fetch nearest" is a button (L2089, L2174). Nothing tells the user that 128 TB of RAM doesn't exist. | P1.2, P1.3       |
| `AI server`                                                     | **27 results, all CCTV/DVR rack cabinets** | (a) `ai` matches inside "details" in the import subtitle, so the query becomes just "server". (b) There is no computers or servers category, so a Dell PowerEdge lands in `other`. (c) Rack cabinets are not treated as accessories.                                                                                                                                                                               | P0.1, P0.5, P1.4 |
| `Sony phones under 2000`                                        | **0**                                      | (a) The catalog has **no phone under ₹11,999**. (b) The fallback keeps the brand ahead of the budget: on a test set that has 3 phones under ₹2,000, `nearMisses` returns only the ₹1,19,990 Sony. (c) Searching just `sony phones` returns **24 Sony headphones**, because "phone" is a substring of "headphone".                                                                                                  | P0.6, P1.1, P1.5 |
| `table 4 by 6`, `table 4 into 6`                                | **0**                                      | Substring matching lets in a "Portable **Baby** Bed 4 in 1 with 6 Toys" and a "**Standby** Fan". Real "Dining Table 4x6 ft" and "48 x 72 inch" tables **do not match**, because the code needs `4` and `6` as separate words. `discoveryConflict` also throws them out of live results. There is no furniture category, and a dining table was found filed under `personal-care`.                                  | P0.1, P0.4, P0.5 |
| "Just filtering, like Amazon"                                   | —                                          | The default "recommended" order applies **no sorting** (raw database order). With a budget it only sorts by price, low to high. Words like `cheapest`, `lowest` and `top` stay inside the search text and kill the results: `cheapest phone under 2000` returns 0 where 3 phones exist.                                                                                                                            | P0.3, P2.2       |
| "Claims many retailers, shows one"                              | Products are per store listing             | The phone matching rules need Brand, Model Number, RAM, Storage, Color and Connectivity. Flipkart search cards carry only "Variant memory". When any of those is missing, the listing goes to `review`, and review listings are hidden from offers.                                                                                                                                                                | P2.1             |
| _(not tried by sir, but will break)_ `iphone 15 pro max 256 gb` | **0**                                      | Read as "maximum ₹256"                                                                                                                                                                                                                                                                                                                                                                                             | P0.2             |

---

## 2. Checking the Antigravity dossier (no glazing)

| Dossier claim                                                                                      | Verdict                                                                                                                                                                                                                                                                                                                                                                                                       | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search.ts:119` matches substrings, not words                                                      | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | T1, T2, T7, T8, T10 fail today                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| P0.1 gate: `'Portable Adjustable Stand by Brand 4 in 1 6W'` must not match                         | ❌ **Useless test.** It already returns `false` today, because "6w" isn't "6". It passes before any fix.                                                                                                                                                                                                                                                                                                      | Replaced by T1, T2, T7, T8                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| P0.1 fix: use `tokens.has(word) \|\| near(word)`                                                   | ❌ **Not enough.** For words of 5+ letters, `near()` still does `compact.includes(word)` and a prefix edit-distance check. I simulated the fix: "Portable Speaker", "Adjustable Dumbbell", "Galaxy **Tablet**" and "Vege**table** Chopper" still match `table 4 6`.                                                                                                                                           | `near()` must change too (P0.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `discovery.ts:440` cuts other stores down to 1 URL                                                 | ❌ **Wrong.** This line runs inside `uncheckedStores.map(async (store) => …)`, and `carded` counts only _that store's_ own priced cards. Croma, with no cards, gets 6 checks. Only Amazon and Flipkart limit their own extra page checks.                                                                                                                                                                     | Read L265–440                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| One store per product because of the missing-attribute quarantine                                  | ✅ Most likely the main cause                                                                                                                                                                                                                                                                                                                                                                                 | The live data shows separate products per store. Still confirm in `importScraped` (not read yet).                                                                                                                                                                                                                                                                                                                                                                                            |
| "recommended" applies no sorting                                                                   | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | `query-intent.ts` L302–330                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Live search never sends `nearest`; nearest needs a click                                           | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | `atlas.tsx` around L397, L2089, L2174                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `/assist` is off when `AGENT_RESEARCH_ENABLED=true`; the Gemini prompt forbids adding words        | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | `route.ts` around L286, `gemini.ts` L71–82                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Missed by the dossier**                                                                          | ❌                                                                                                                                                                                                                                                                                                                                                                                                            | Price parser reads specs as budgets (N1–N3). Ranking words leak into the search text (N4). The subtitle matches `ai` (T8b). Headphones count as phones (T10, R3). Real tables are rejected (D1, D2). The catalog has no phone under ₹11,999. The crawler is stalled (`catalog/status`: lastError `blocked`, 349 of 2,500 base products, next attempt about 4 days overdue). The search API returns **every offer in the catalog** in every response (`offers: all`, `route.ts` around L329). |
| "ESCI 0–3/0–4 rubric", "Core Triad / Engineering Quad / Seven Paired Lenses" as industry standards | ⚠️ **Made-up names.** ESCI is four labels (Exact, Substitute, Complement, Irrelevant) from Amazon's Shopping Queries Dataset. Turning them into scores 3/2/1/0 is fine, but call it _our_ rubric. The "panel of judges" idea is real research: a 2024 paper found that a panel of several smaller, different LLM judges agreed with humans better than one big judge. **No standard says 3, 7 or 14 judges.** | See Sources                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Wire up the official Amazon Creators API (P2.2)                                                    | ⚠️ **Not possible for us right now.** It needs an Amazon Associates account **plus 10 qualifying sales in the last 30 days**. Flipkart's affiliate API documents a product feed for registered affiliates, so register and test whether the token works.                                                                                                                                                      | See Sources                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Targets like `nDCG@5 ≥ 0.80`                                                                       | ⚠️ Meaningless until we have labelled queries. Label the set, measure where we are today, _then_ set targets.                                                                                                                                                                                                                                                                                                 | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 37 unit test files, 9 E2E specs                                                                    | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | Counted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Delivery rules exist only for Amazon and Nykaa                                                     | ✅ Correct                                                                                                                                                                                                                                                                                                                                                                                                    | `landed-cost.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

---

## 3. The plan

**Rules for every task:** write the failing test first (Appendix A), make one small change, run `pnpm typecheck && pnpm test` until green, then commit. Nothing counts as done without the command output pasted.

### P0: Search that understands words (target: 2 days)

| ID       | File(s)                                                                                   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Gate                                                                                                                                                                                                   |
| :------- | :---------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P0.1** | `packages/domain/search.ts` (`matchesQuery`, `near`)                                      | (1) Every query word must match a **whole word**, or its plural. (2) Allow one-letter typos (edit distance 1) **only** for words of 6+ letters, and **never** for product-type nouns: `table, tablet, phone, pen, watch, case, cover, stand, bed, fan, ai, tv, pc`. (3) Allow joined-word matches (Fire-Boltt → "firebolt") only when the word **starts at a word boundary** in the joined text. That keeps the brand case and stops "por**table**". (4) Stop matching against the boilerplate subtitle. Better still, stop writing "Amazon listing · variant details from source" into `subtitle`, and show that label from attributes in the UI instead.                                                                                                                                                                                                                                                       | T1, T2, T7, T8, T8b, T10 turn green. T3, T6, T9 stay green. The whole existing suite stays green.                                                                                                      |
| **P0.2** | `packages/domain/query-intent.ts` (`AMOUNT`, `under`/`over` regexes)                      | A number followed by a unit is **never** money: `gb tb mb inch in " hours hrs h kg g mah w hz mp cm mm ft l ml seater pcs pack gen`. For `max/min/over/above/sub`, also require ₹/rs/inr, a k/lakh/crore unit, or a number ≥ 100 (pick the number and test it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | N1, N1b, N2, N3, N3b turn green. N5, N6 stay green.                                                                                                                                                    |
| **P0.3** | `query-intent.ts`                                                                         | Remove `best top good cheapest cheap lowest budget affordable value` from the search text, and record them as `rankingMode: 'best' \| 'cheapest' \| 'default'`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | N4 (×3), N4b                                                                                                                                                                                           |
| **P0.4** | **new** `packages/domain/dimensions.ts`, plus `search.ts` and `discovery-guard.ts`        | Parse sizes from the **raw** text _before_ `normalizeQuery`, because it turns `4*6` into `4 6` and drops `'` and `"`. Patterns: `A [unit] (x \| × \| * \| by \| into \| /) B [unit]`, with units ft/feet/'/in/inch/"/cm/mm. Also handle `4ft x 6ft` and `122 x 183 cm`. **Guessing the unit:** if there's no unit and both numbers are ≤ 12, assume feet (that's how Indians size tables, beds and rugs), and show a chip "4×6 ft · switch to inches". On the product side, read the title **and** the `Product Dimensions` attribute (the live data has values like "45 x 30 x 30 inches"). Compare the two largest sides in either orientation: within ±5% is an exact match, otherwise show a "nearest" result with a size-difference badge. **Then** remove the numbers the size parser used from the rule "every digit in the query must appear in the title". If you skip this, real tables stay rejected. | T4, T5, T5b, D1, D2 turn green. D3 stays green.                                                                                                                                                        |
| **P0.5** | `packages/domain/index.ts`, `packages/matching/index.ts` (`categoryFor`), `categories.ts` | Add `furniture` and `computers` (desktops, workstations, servers, mini PCs). Rack cabinets, DVR/NVR boxes and enclosures go to `accessories`. Fix the dining-table-filed-as-personal-care case.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | New tests: `categoryFor('Dell PowerEdge T160 Tower Server') === 'computers'`, `categoryFor('Wooden Dining Table 4x6 ft') === 'furniture'`, `categoryFor('1U CCTV DVR Rack Cabinet') === 'accessories'` |
| **P0.6** | `query-intent.ts` (`applyIntent`, category-word check)                                    | The category-word check must use whole words, so "phones" never lets in "headphones".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | R3                                                                                                                                                                                                     |

### P1: Never leave the user at an empty page (target: 3 days)

| ID       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Gate                                                                                                            |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| **P1.1** | **New `packages/domain/relaxation.ts`**: one fallback ladder used by the UI, the API and live discovery alike. **Tier 0** exact match → **Tier 1** loosen specs by ±20% or take the nearest size → **Tier 2** keep category + budget, drop the brand ("No Sony phones under ₹2,000. Best phones under ₹2,000 from other brands:") → **Tier 3** keep brand + category, drop the budget, in a separate rail ("Sony phones from ₹X, which is ₹Y over budget") → **Tier 4** category best sellers or "did you mean" chips. Every tier is labelled in plain words, and a substitute is never called an exact match. | R1, R2                                                                                                          |
| **P1.2** | When Tier 0 finds nothing, `atlas.tsx` sends the relaxed plan to `/api/v1/discovery` **automatically**. "Fetch nearest" becomes "Search more stores". Keep the `AbortController` check so an older search can't overwrite a newer one.                                                                                                                                                                                                                                                                                                                                                                         | E2E: an impossible query shows closest results with no click                                                    |
| **P1.3** | Catch impossible or swapped specs: laptop RAM above 128 GB, phone RAM above 24 GB, or RAM larger than storage. Show a banner: _"Laptops with 128 TB RAM don't exist. Showing the closest: 16–64 GB RAM"_, plus clickable spec chips.                                                                                                                                                                                                                                                                                                                                                                           | Unit test on `64 GB storage, 128 TB RAM laptop`                                                                 |
| **P1.4** | "Did you mean" chips for jargon. Use a fixed map first: `ai server` → GPU workstation, rack server, tower server, mini PC, Jetson dev kit. Gemini only adds suggestions on top. Split the `route.ts` L286 switch into "spelling assist" and "query expansion".                                                                                                                                                                                                                                                                                                                                                 | `AI server` shows 3 or more chips, and no cabinet in the top 10                                                 |
| **P1.5** | **Fill the catalog where sir looked.** No code change fixes this part. (1) Find out why catalog expansion reports `blocked`. (2) Seed these searches: "keypad phone", "feature phone", "smartphone under 10000", "4x6 dining table", "study table", "office table", "tower server", "gpu workstation", "mini pc". (3) Test whether Amazon and Flipkart search URLs accept a price-range filter, so a budget search fetches budget items. Don't rely on it until it's tested.                                                                                                                                   | Live: `phones under 10000` total > 0; `best phone under 10000` > 0; top 5 for `dining table 4x6` are all tables |

### P2: Better than Amazon, not a copy of it (target: 1 week)

| ID       | Change                                                                                                                                                                                                                                                                                                                                                                                                                                    | Gate                                                                                                                                                                                                             |
| :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P2.1** | **Entity resolution: one product, many stores.** Match on brand + model family taken from the title ("galaxy s24 fe") + storage + color. Allow RAM to be missing on one side if nothing conflicts. Use GTIN or model number as a fast path when present. Show two tiers: "Verified same" and "Likely same: RAM not listed on Flipkart" (visible, not hidden). Group colors as variants under one card instead of three separate products. | `amazon-b0dhl7yt5s` (S24 FE Graphite 8/128) and the Flipkart S24 FE Graphite 128 GB end up on **one** product with 2 store prices. S24 FE 128 GB and 256 GB **never** merge. The variant-guard tests stay green. |
| **P2.2** | **"Top Picks" strip:** Best overall / Best value / Lowest verified price, each with a one-line reason. Use signals we already compute: price vs 30-day low (`priceInsight`), the fake-discount flag (`raisedBeforeDrop`), number of stores, and in-stock freshness. In `cheapest` mode, sort strictly by price; in `best` mode, sort by score. List feature phones separately from smartphones.                                           | `best phone under 10000` and `cheapest phone under 10000` give different orders                                                                                                                                  |
| **P2.3** | **Put our advantages on the search cards**, not only on product pages: a store price strip (Amazon ₹X · Flipkart ₹Y), a "price was raised before this sale" badge, a "lowest in 30 days" badge, and an alert button.                                                                                                                                                                                                                      | E2E screenshot review                                                                                                                                                                                            |
| **P2.4** | Add delivery rules for Flipkart, Croma, Reliance Digital, Meesho, Myntra and AJIO (only Amazon and Nykaa have them now). Never call a store the "delivered winner" when its shipping cost is unknown.                                                                                                                                                                                                                                     | Unit tests per store                                                                                                                                                                                             |

**Measure P2.1 before and after** (run on Supabase):

```sql
select round(100.0 * count(*) filter (where stores >= 2) / count(*), 1) as pct_multi_store
from (select product_id, count(distinct store) as stores
      from atlas.listings where match_state = 'accepted' group by product_id) t;
```

### P3: Prove it (ongoing)

- **P3.1 Labelled query set.** Collect 100 queries: exact models, impossible specs, brand + budget, sizes, jargon, and Hinglish typos like `lpatop lenevo under 40k`. Label each of the top 10 results E/S/C/I. Track three numbers: zero-result rate, hard-rule violations (over-budget items shown as in budget, a wrong variant called exact), and nDCG@10. Measure today's numbers first, then set targets.
- **P3.2 Rehearse the demo** (section 6) on the live site the day before.
- **P3.3 Split `atlas.tsx` (4,076 lines) only after P0–P2.** Restructuring it during a demo crunch will create new bugs.

---

## 4. The judges: 14 against, 14 for

**About panel size:** no rule says 3, 7 or 14 judges. What matters is that the judges are **independent** (different people or models), use a **written rubric**, and test on **queries the builder didn't pick**. Sir found 6 failures in about 5 minutes with queries he made up on the spot, so be that kind of judge.

Evidence tags: **[ran]** I ran the code · **[live]** live API · **[read]** I read the code · **[dossier]** taken from the dossier, not re-checked.

### 14 negative judges

| ID  | Judge                            | Verdict        | Evidence                                                                                                                                                 | Pass when                                                  |
| :-- | :------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------- |
| N01 | Word matching                    | **FAIL**       | [ran] T1 baby bed, T2 tablet, T7 "open" contains "pen", T10 headphone/phone                                                                              | Appendix A tokenizer tests green                           |
| N02 | Price parser                     | **FAIL**       | [ran][live] "pro max 256 gb" becomes a ₹256 budget; the live search returns 0                                                                            | N1–N3b green                                               |
| N03 | Sizes and furniture              | **FAIL**       | [ran] Real 4×6 ft and 48×72 in tables are rejected in both local and live search                                                                         | T4, T5, T5b, D1, D2 green                                  |
| N04 | Catalog coverage                 | **FAIL**       | [live] Cheapest phone ₹11,999; zero Nokia results; 608 of 3,036 products in `other`; only 4 monitors; crawler `blocked`                                  | P1.5 live checks                                           |
| N05 | Brand ahead of budget            | **FAIL**       | [ran] Fallback returns the ₹1,19,990 Sony and skips 3 phones under ₹2,000                                                                                | R1, R2 green                                               |
| N06 | Ranking                          | **FAIL**       | [read][ran] No sorting by default; "cheapest" kills the results                                                                                          | N4b green, plus the P2.2 gate                              |
| N07 | One product, many stores         | **FAIL**       | [live][read] Separate product per store; 6 required attributes; Flipkart cards lack most of them                                                         | P2.1 gate and SQL shows ≥ 2 stores for most popular models |
| N08 | Jargon and intent                | **FAIL**       | [live][ran] "AI server" returns 27 CCTV cabinets; `ai` matches the subtitle                                                                              | T8, T8b, P1.4                                              |
| N09 | Category taxonomy                | **FAIL**       | [live] Dining table filed as `personal-care`; no furniture or computers category                                                                         | P0.5 tests                                                 |
| N10 | Recovery from empty results      | **PARTIAL**    | [read][ran] Nearest results are computed but never run against live stores automatically; manual button                                                  | P1.2 E2E                                                   |
| N11 | Delivered price                  | **PARTIAL**    | [read] Delivery rules for only 2 of 8 Indian stores                                                                                                      | P2.4                                                       |
| N12 | Scale and freshness              | **PARTIAL**    | [read] The whole catalog goes to the browser; the search API returns **all offers** in every response; budget filters use dated prices up to 14 days old | Server-side search and pagination; no `offers: all`        |
| N13 | Testing discipline               | **FAIL**       | [read] Tests use small hand-made fixtures; no labelled query set                                                                                         | P3.1                                                       |
| N14 | "Why not just Amazon or Google?" | **FAIL today** | [live] Our advantages are buried on product pages; most products have one store                                                                          | P2.1–P2.3                                                  |

### 14 positive judges (what to keep and protect)

| ID  | Judge                         | Strength                                                                         | Evidence                          | Protect by                                                                    |
| :-- | :---------------------------- | :------------------------------------------------------------------------------- | :-------------------------------- | :---------------------------------------------------------------------------- |
| P01 | Variant honesty               | Rejects 128 GB vs 256 GB, refurbished vs new, pack-size differences              | [ran] D3 guard green              | Keep the variant-guard tests; "likely same" is a separate tier, never "exact" |
| P02 | Fake-discount detection       | `raisedBeforeDrop` catches "price raised, then 'discounted' back to normal"      | [read] `price-insight.ts`         | Keep the 7-day minimum before showing any verdict                             |
| P03 | Money math                    | Prices stored as integer paise; GST shown as part of the price, not added on top | [read]                            | No floats in prices                                                           |
| P04 | Indian budget parsing offline | Understands "1 lakh", "60k", "₹1,00,000" with no AI call                         | [ran] N5, N6 green                | Keep it working without Gemini                                                |
| P05 | Closest-spec ranking          | Ranked Lenovo 16 GB/512 GB first for the 128 TB query                            | [ran]                             | Add impossible-spec detection beside it; don't replace it                     |
| P06 | Free-first scraping           | Name searches spend 0 paid credits; paid lookups are capped                      | [read] `discovery.ts` `allowPaid` | Never let anonymous searches spend paid credits                               |
| P07 | Time limits                   | 18 s for name searches, 45 s for URL lookups, inside the serverless limit        | [read]                            | Keep the deadlines                                                            |
| P08 | History source labels         | Keepa and Wayback data are kept out of current offers                            | [read] `postgres.ts` offers query | Never show archive prices as current                                          |
| P09 | Alerts                        | Episodes with cooldown; Telegram, Discord and email                              | [dossier]                         | Add category alerts ("any 5G phone under ₹8,000")                             |
| P10 | Security                      | Row-level security, retailer URL allowlist, Zod input checks                     | [dossier], Zod [read]             | Every new store goes into the allowlist                                       |
| P11 | Search that doesn't freeze    | Live checks don't block the page; `AbortController`                              | [read] `atlas.tsx`                | Keep it when auto-nearest is added                                            |
| P12 | Demo and live modes           | Runs offline on SQLite, or live on Supabase                                      | [dossier]                         | Grow the demo catalog to cover all 6 of sir's queries                         |
| P13 | Clean domain code             | I could run the domain logic alone with `tsx`, with no database                  | [ran]                             | New modules stay pure functions in `packages/domain`                          |
| P14 | Test habit                    | 37 unit test files, 9 E2E specs, CI                                              | [ran] count                       | Add Appendix A plus the labelled set to CI                                    |

---

## 5. Who does what (Codex + Claude + Antigravity)

| Tool            | Owns                                                                                                                                                | Hands back                                                      |
| :-------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| **Antigravity** | P0.1–P0.6 in the repo (it already has the repo and the dossier)                                                                                     | Diff plus `pnpm typecheck`, `pnpm test` and `pnpm build` output |
| **Codex**       | P1.5 (crawler and catalog seeding) and P2.1 (merging products across stores), including the SQL measurement                                         | Diff, SQL before/after numbers, test output                     |
| **Claude**      | Reviews every diff against this file; writes the specs for P1.1 (fallback ladder) and P2.2 (ranking); red-teams new queries; writes the demo script | A written review that names any failing gate                    |

**Cross-review:** Codex reviews Antigravity's P0 work, and Antigravity reviews Codex's P2.1. The tool that wrote the code never marks it done.

---

## 6. Re-demo script for sir (run it after P0 + P1)

| Query                                                    | What he should see                                                                                     | What to say                                                                  |
| :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `table 4 by 6`                                           | Tables only, marked as 4×6 ft or the nearest size, with an "inches" chip                               | "It reads sizes the way you'd say them: 'by', 'into', 'x', feet or inches."  |
| `64 GB storage, 128 TB RAM laptop`                       | Banner explaining the spec is impossible, the closest real laptops, spec chips                         | "When the spec can't exist, it says so and shows the closest real options."  |
| `Sony phones under 2000`                                 | "No Sony phones under ₹2,000. Best phones under ₹2,000:" first, then a Sony rail marked as over budget | "It keeps your budget and category, and only drops the brand, with a label." |
| `AI server`                                              | "Did you mean" chips (GPU workstation, rack server…), and no cabinets                                  | "Jargon gets clarifying options instead of a dead end."                      |
| `iphone 15 pro max 256 gb`                               | iPhone 15 Pro Max 256 GB listings                                                                      | (This one was broken before. Run it on the live site the day before.)        |
| `best phone under 10000` vs `cheapest phone under 10000` | Different orders; Top Picks with a reason for each                                                     | "'Best' and 'cheapest' are different questions, and we answer each one."     |
| A product with prices from 2+ stores                     | Store price strip, 30-day low, fake-discount badge if it applies                                       | "This is what Amazon will never show you."                                   |

**If sir says "Amazon also has filters":** Amazon ranks its own marketplace. It will never show Flipkart's price next to its own, never warn you that a price was raised before a "sale", and never alert you when another store drops its price. Those features _are_ the product. Search only has to be good enough that people reach them.

**If sir says "Who told you to be accurate?":** We stay accurate (a substitute is never called an exact match), but we never show an empty page. Most shopping sites get this wrong: Baymard's benchmark found that 68% of e-commerce sites have a "no results" page that is a dead end. Loosening the query step by step is a standard technique (Algolia's `removeWordsIfNoResults` is one example).

---

## 7. Don't promise these yet

- "14 retailers". The registry has 8 Indian stores today, and most of the data comes from Amazon and Flipkart.
- "Official Amazon API". It needs 10 qualifying affiliate sales in 30 days.
- Any nDCG or accuracy number before we have a labelled set.
- "AI understands any query". The Gemini assist only fixes spelling, by design.

---

## 8. Prompt to paste into Antigravity, ChatGPT or Codex

```text
Read docs/PRICE_ATLAS_FIX_PLAN_VERIFIED.md first, then docs/PRICE_ATLAS_AI_CONTEXT_AND_JUDGE_MASTER.md.
Where they disagree, trust the one with run evidence and tell me which claim you used.
Your task: <P0.x / P1.x / P2.x ID>.
1. Add the matching tests from Appendix A to tests/professor-regressions.test.ts. Run them. Show they FAIL.
2. Make the smallest change that turns them green. Do not touch other features.
3. Run pnpm typecheck && pnpm test && pnpm build. Paste the full summary lines.
4. List every GUARD test and confirm it still passes.
5. Do not say "done", "should work" or "probably". Show output.
6. Attack your own change with 5 new queries I did not give you. Report what broke.
```

---

## Appendix A: gate tests (`tests/professor-regressions.test.ts`)

Run on 4 Dec 2026 with a small `describe/it/expect` stand-in for vitest: **23 RED tests fail today and 6 GUARD tests pass today.** Real vitest should give the same result, but run it once to confirm. Put this file into `tests/` **when P0 starts**. It will make `pnpm test` fail until P0 is done; that is intended.

```ts
// Professor regression gates (4 Dec 2026 review).
// Every `RED` test below was run against the current code and FAILS today. That is the point:
// the fix is done only when they pass. Every `GUARD` test passes today and must keep passing.
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { matchesQuery } from '../packages/domain/search';
import { applyIntent, nearMisses, parseQueryIntent } from '../packages/domain/query-intent';
import { discoveryConflict } from '../packages/domain/discovery-guard';
import { findNearestProducts } from '../packages/domain/nearest';

const P = (name: string, subtitle = '') => ({ name, brand: '', subtitle });
const now = Date.now();
let n = 0;
function row(name: string, brand: string, category: Product['category'], rupees: number) {
  const id = `fx${++n}`;
  const p = {
    id,
    slug: id,
    name,
    brand,
    category,
    color: '',
    subtitle: '',
    description: '',
    attributes: {},
    basePrice: rupees * 100,
    accent: '#000',
  } as Product;
  const o = {
    id,
    productId: id,
    store: 'Amazon',
    itemPrice: rupees * 100,
    shipping: 0,
    charges: 0,
    discount: 0,
    currency: 'INR',
    stock: true,
    accepted: true,
    condition: 'new',
    observedAt: now - 60_000,
    validUntil: now + 3_600_000,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: '',
    context: '',
  } as Offer;
  return { p, o };
}
const fixture = [
  row('Nokia 105 Classic Keypad Phone Dual SIM', 'Nokia', 'phones', 1299),
  row('itel Ace 2 Keypad Mobile Phone', 'itel', 'phones', 899),
  row('Lava A1 Josh Feature Phone', 'Lava', 'phones', 1049),
  row('Sony Xperia 1 VI 5G 12GB RAM 256GB', 'Sony', 'phones', 119990),
  row('Sony WH-CH520 Wireless Bluetooth Headphones', 'Sony', 'audio', 2989),
];
const products = fixture.map((r) => r.p);
const offers = fixture.map((r) => r.o);

describe('tokenizer: whole words, not substrings', () => {
  it('RED T1 baby bed is not a "table 4 by 6"', () =>
    expect(matchesQuery(P('Portable Baby Bed 4 in 1 with 6 Toys'), 'table 4 by 6')).toBe(false));
  it('RED T2 tablet is not a table', () =>
    expect(matchesQuery(P('Samsung Galaxy Tablet 4 6'), 'table 4 6')).toBe(false));
  it('RED T7 "open box" does not contain the word "pen"', () =>
    expect(matchesQuery(P('Open Box Earphone'), 'pen')).toBe(false));
  it('RED T8 "ai" must be a whole word (not "details", "air", "chair")', () =>
    expect(matchesQuery(P('42U Server Rack Cabinet with Air Vents'), 'ai server')).toBe(false));
  it('RED T8b boilerplate subtitle must not satisfy query words', () =>
    expect(
      matchesQuery(P('Raise 1U DVR Cabinet', 'Amazon listing · variant details from source'), 'ai'),
    ).toBe(false));
  it('RED T10 headphones are not phones', () =>
    expect(matchesQuery(P('Sony WH-CH520 Wireless Bluetooth Headphones'), 'phone')).toBe(false));
  it('GUARD T3 table fan stays out of "table 4 by 6"', () =>
    expect(matchesQuery(P('Usha Table Fan 4 Blade 6 inch'), 'table 4 by 6')).toBe(false));
  it('GUARD T6 joined brand names still match ("firebolt" -> "Fire-Boltt")', () =>
    expect(matchesQuery(P('Fire-Boltt Ninja Smartwatch'), 'firebolt watch')).toBe(true));
  it('GUARD T9 plain model words still match', () =>
    expect(matchesQuery(P('boAt Airdopes 141 Earbud'), 'airdopes')).toBe(true));
});

describe('dimensions: "4 by 6", "4 into 6", "4x6", "48 x 72 in"', () => {
  it('RED T4 a 4x6 ft table matches "table 4 by 6"', () =>
    expect(matchesQuery(P('Wooden Dining Table 4x6 ft'), 'table 4 by 6')).toBe(true));
  it('RED T5 a 48 x 72 inch table matches "table 4 by 6" (4 ft = 48 in, 6 ft = 72 in)', () =>
    expect(matchesQuery(P('Dining Table 48 x 72 inch'), 'table 4 by 6')).toBe(true));
  it('RED T5b "4 into 6" means the same as "4 by 6"', () =>
    expect(matchesQuery(P('Wooden Dining Table 4x6 ft'), 'table 4 into 6')).toBe(true));
  it('RED D1 live discovery keeps a real 4x6 ft table', () =>
    expect(discoveryConflict('Dining Table 4x6 ft Teak', 'table 4 by 6')).toBe(false));
  it('RED D2 live discovery keeps a real 48 x 72 inch table', () =>
    expect(discoveryConflict('Wooden Dining Table 48 x 72 inch', 'table 4 by 6')).toBe(false));
  it('GUARD D3 a different storage variant is still rejected', () =>
    expect(discoveryConflict('Samsung Galaxy S24 256GB', 'samsung galaxy s24 128gb')).toBe(true));
});

describe('price parser: specs are not budgets', () => {
  it('RED N1 "pro max 256 gb" is not a ₹256 budget', () =>
    expect(parseQueryIntent('iphone 15 pro max 256 gb').maxPaise ?? null).toBeNull());
  it('RED N1b "pro max 1 tb" is not a ₹1 budget', () =>
    expect(parseQueryIntent('iphone 16 pro max 1 tb').maxPaise ?? null).toBeNull());
  it('RED N2 "above 55 inch" is not a ₹55 minimum', () =>
    expect(parseQueryIntent('sony tv above 55 inch').minPaise ?? null).toBeNull());
  it('RED N3 "up to 30 hours" is not a ₹30 budget', () =>
    expect(parseQueryIntent('earbuds up to 30 hours').maxPaise ?? null).toBeNull());
  it('RED N3b "less than 1 kg" is not a ₹1 budget', () =>
    expect(parseQueryIntent('laptop less than 1 kg').maxPaise ?? null).toBeNull());
  it('GUARD N5 "under 2000" is still ₹2,000', () =>
    expect(parseQueryIntent('phone under 2000').maxPaise).toBe(200000));
  it('GUARD N6 "under 1 lakh" is still ₹1,00,000', () =>
    expect(parseQueryIntent('laptop under 1 lakh').maxPaise).toBe(10000000));
});

describe('ranking words are intent, not product words', () => {
  for (const q of [
    'cheapest phone under 2000',
    'lowest price phone under 2000',
    'top phones under 2000',
  ])
    it(`RED N4 "${q}" leaves no ranking word in text`, () =>
      expect(parseQueryIntent(q).text).toBe(''));
  it('RED N4b "cheapest phone under 2000" finds the phones under ₹2,000', () =>
    expect(
      applyIntent(products, offers, parseQueryIntent('cheapest phone under 2000'), matchesQuery)
        .length,
    ).toBe(3));
});

describe('never dead-end: keep category + budget before brand', () => {
  it('RED R1 "Sony phones under 2000" leads with an in-budget phone', () => {
    const intent = parseQueryIntent('Sony phones under 2000');
    const near = nearMisses(products, offers, intent, matchesQuery);
    expect(near[0]?.price?.paise ?? Infinity).toBeLessThanOrEqual(200000);
  });
  it('RED R2 nearest list for "Sony phones under 2000" leads with an in-budget phone', () => {
    const { items } = findNearestProducts(products, offers, 'Sony phones under 2000');
    expect(items[0]?.price?.paise ?? Infinity).toBeLessThanOrEqual(200000);
  });
  it('RED R3 "sony phones" never returns Sony headphones as phones', () => {
    const rows = applyIntent(products, offers, parseQueryIntent('sony phones'), matchesQuery);
    expect(rows.filter((r) => r.p.category === 'audio').length).toBe(0);
  });
});
```

## Appendix B: live API checks (4 Dec 2026, about 23:20 IST)

| Request (`/api/v1/suggestions?q=…`)                     |          Total | Notes                                                                                                                      |
| :------------------------------------------------------ | -------------: | :------------------------------------------------------------------------------------------------------------------------- |
| `table 4 by 6`                                          |              0 | —                                                                                                                          |
| `sony phones under 2000`                                |              0 | —                                                                                                                          |
| `phones under 2000`                                     |              0 | —                                                                                                                          |
| `best phone under 10000` / `cheapest phone under 10000` |          0 / 0 | —                                                                                                                          |
| `iphone 15 pro max 256 gb`                              |              0 | Read as a ₹256 budget                                                                                                      |
| `ai server`                                             |             27 | All are CCTV/DVR rack cabinets                                                                                             |
| `sony phones`                                           |             38 | The first 24 returned are all headphones (category `audio`)                                                                |
| `nokia phones`                                          |              0 | —                                                                                                                          |
| `phones` sorted by price, category phones               |            122 | Cheapest is ₹11,999 (Motorola g06 power, Flipkart). The same phone in each color is a separate product.                    |
| `/api/v1/catalog/status`                                | 3,036 products | 608 in `other`, 4 monitors. Expansion: 349 of 2,500 base products, lastError `blocked`, next attempt about 4 days overdue. |

## Sources

- Amazon Creators API requirements (10 qualifying sales in 30 days): https://affiliate-program.amazon.in/creatorsapi/docs/en-us/introduction
- Flipkart Affiliate API overview and product feeds: https://affiliate.flipkart.com/api-docs/af_overview.html
- Baymard, "no results" pages (68% are dead ends): https://baymard.com/ecommerce-design-examples/35-no-search-results-page
- Algolia `removeWordsIfNoResults` (loosening the query step by step): https://algolia.com/doc/api-reference/api-parameters/removeWordsIfNoResults
- Amazon Shopping Queries Dataset (ESCI labels): https://github.com/amazon-science/esci-data
- Verga et al. 2024, "Replacing Judges with Juries" (panel of LLM judges): https://arxiv.org/abs/2404.18796
