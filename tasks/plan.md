# Price Atlas: implementation plan for the finished product

> Built with: agent-protocols:plan, planning-and-task-breakdown, zizi-skills:planning, claude-code-toolkit:plan, skillquiver:writing-plans, superpowers:writing-plans, wave-planning:wave-plan and wave-design, product-management:sprint-planning, agentic-council deployment-plan, small-business:inventory-planner (bent), engineering:testing-strategy, agentic-workflow-planner, agent-army, mattpocock research, codebase-design, diagnosing-bugs and code-review, unlazy, superpowers, the-one-above-all. What each of them changed stands at the end.

**Goal:** a stranger types any product, sees real products and prices from the stores arrive within seconds, names his price, and his phone buzzes when it is met. On 30 December 2026, on stage, with a product nobody prepared.

**Architecture:** one deep module asks one store and hides five roads behind one honest answer. The search asks all fitting stores through it at once, saves what arrives, and tells the page once a second what there is. The page shows it on his circle.

**Tech stack:** Node 24, Next 16.3.8, React 19.3, TypeScript 7, Three.js r149, Postgres at Supabase, Upstash Redis, Firecrawl, Gemini, Telegram, Discord, Vitest 5.

**Spec:** `PLAN.md` beside this folder (what finished means, every store, every screen, the fallback table, all of his words). Where both differ, his newest words win, then PLAN.md, then this file.

**Complexity:** complex. 29 tasks, 13 waves, 6 checkpoints. No database change. One step needs him (T29).

## What I found, reading only

| Fact, measured 29 December 23:30 to 23:50 | Meaning |
|---|---|
| The live search works, but only 7 of 25 stores gave products for "air fryer" | most were asked at an old address |
| With the right address Croma, IKEA, Poorvika, Bookswagon, PrimeABGB and Urban Ladder answer in 0.5 to 3.5 s, Reliance Digital, Myntra, AJIO and Nykaa carry price and picture in the same page | no second request needed, ten times faster |
| Results are shown only when the last store has answered, 19.7 s | the first could be shown after 3 |
| 5 new searches a minute, 2 at once, 12 requests per store and minute | one class breaks it |
| `atlas.tsx` has 3,695 lines, `discovery.ts` holds one function of 500 lines | new code goes into small new files, not into these |
| His home on `53c73f1`: circle, categories, six sections, four products, three promises | it comes back |
| Four stores refuse robots (Meesho, Wakefit, MDComputers, and Tata CLiQ gives an error) | they get the later roads, nobody breaks in |

## Assumptions

He said: no more questions about search or APIs. So these are my decisions. One word from him changes them.

1. Use of all his keys includes the Gemini key of his Astra project, handed over while the site runs, never copied.
2. Tomorrow may cost up to 2,500 Firecrawl credits. 6,083 are there.
3. The laptop is the stage. The public address is the second leg.
4. His circle and his sections are the home page. The 3D price map leaves.
5. The lotus is replaced by his circle.
6. Nothing is pushed or put online before a second maker has read the exact difference. That was his rule.
7. Out of scope tonight: a new database, a move to another host or engine, a native app, payments, stores outside the 28.

## The order of dependencies

```
T1 loop   T2 addresses   T3 readers            T12 his sections
   \          \            /                         |
    \          T4 five roads                          |
     \              |                                 |
      '------> T5 the search -----+-----+-----+       |
                 |     |     |    |     |     |       |
                T6    T7    T8   T9    T14   T16      |
              right  same  crowd  |     AI   phone    |
                       |         T10 circle           |
                      T17         |                   |
                    compare      T11 hero circle      |
                                  '------ T13 home ---'
                                            |
                             T19 looked at, 12 pages
                   +---------+--------+--------+--------+
                  T20      T21      T22      T24      T25
                 tidy   one click  security  poster   pitch
                             \        |
                              T26 T27 attack   T23 public address prepared
                                   \            /
                                    T28 freeze
                                        |
                                    T29 online (needs him)
```

## Waves

Tasks in one wave do not wait for each other and do not write the same files. A program has checked this (see "Checked by a program").

| Wave | Tasks | What works afterwards |
|---|---|---|
| 1 | T1, T2, T3 | the fault can be measured, stores can be read |
| 2 | T4 | one store answers one question |
| 3 | T5 | any typed product brings products |
| 4 | T6, T7, T8, T9, T14, T16 | right things, many people, AI, phone |
| 5 | T10, T15, T17, T18 | the circle shows the search |
| 6 | T11, T12 | the hero is his circle again, his sections stand |
| 7 | T13 | his home page |
| 8 | T19 | everything looked at |
| 9 | T20, T21, T22, T24, T25 | one click, poster, pitch, security |
| 10 | T23 | the public address is ready to be switched on |
| 11 | T26, T27 | attacked |
| 12 | T28 | frozen |
| 13 | T29 | online |

## Capacity

One builder. Minutes are my own working time, written at the speed I really have, with tests and live checks in it. They are estimates. He sleeps, so there is no waiting for answers, but his usage limit can stop me at any time: therefore the most important tasks come first and every task ends in a commit on his laptop.

| Priority | Tasks | Minutes | If the night ends here |
|---|---|---|---|
| P0, must | T1, T2, T3, T4, T5, T6, T8, T9, T10, T11, T12, T13, T14, T16, T19, T21, T22 | 181 | the stage works: any product, his circle, crowd, phone, one click |
| P1, should | T7, T15, T17, T23, T24, T25, T26, T27, T28, T29 | 112 | poster, pitch, public address, attack rounds |
| P2, could | T18, T20 | 17 | tidy code, account details |

The dependency order decides inside a priority. P1 tasks start only when no P0 task can start.

## Global constraints

- Prices are whole paise inside, rupees in page addresses and on screen. No price is shown that nobody saw, and every price has its store and its day.
- `ScrapedProduct` is the only shape a store reader returns. `Product`, `Offer`, `Rule` stay as they are.
- No robot test is solved, no key is taken out of a store page, a store that refuses is not pushed.
- Keys stay in his `.env`. They are never printed, copied into the code or sent to the browser.
- New logic goes into a new small file with a test that was red first. `atlas.tsx` only gets calls.
- Branch `feat/showdown-final`. Author thanmaybd-maker. Main, his original folder and the running worker stay untouched.
- Files on Windows keep their line endings. Text on screen is plain Indian English without "verified", "petal", "tier" or "fixture".

## Review focus

Five kinds of input that nobody planned for and that will bite on stage. Each has its test in the named task.

1. A whole sentence or Hindi and English mixed: "mujhe 500 ke andar earphones chahiye". It must find earphones under ₹500 (T1, T14).
2. A monthly rate, "from ₹", a price per litre or a struck-out price read as the price (T3).
3. Somebody types the next product while the first still runs, or goes back (T9).
4. A store that answers with something else, because it has nothing: search "Yonex racket" at a mattress shop (T2, T6).
5. An old phone without 3D, slow network, a product name with 160 letters, no picture (T10, T19).


## Phase 1: A typed product brings real products

### T1: The loop: sixty questions an audience would type

Before anything is repaired there must be one command that goes red on the real fault. It types sixty products into the running site the way a visitor does, forty of them never saved, and writes for each: seconds to the first result, seconds to the end, stores that answered, number of results, and the first three names. It runs today, on the unrepaired version, so that everybody can see from where we started.

- **Size, time, priority:** S, 6 min, P0, wave 1
- **Blocked by:** nothing
- **Files:** `scripts/any-product.ts`, `exhibition/questions.json`
- **Gives:** `node --import tsx scripts/any-product.ts [--first N] [--times] [--without gemini,firecrawl,redis] [--at URL]`, ends with ANY-PRODUCT-OK or ANY-PRODUCT-FAILED and a table
- **Accepted when:**
  - [ ] It fails today and names the questions that brought nothing
  - [ ] The questions cover brands, kinds, needs, budgets, sizes, spelling mistakes, Hinglish, books, clothes, tools, toys, sport, kitchen, beauty and computers
  - [ ] It never prints a key and never sends more than two questions at the same time
- **Proof:** `node --import tsx scripts/any-product.ts --first 10`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T2: Every store is asked at the right address

Most stores gave nothing because the site asked at an address that no longer exists. Each store gets the address its own search box uses today, the kinds of things it sells, and an off switch, so that a store that misbehaves on stage is switched off within seconds without a new build. The link a visitor taps stays separate from the address the machine reads.

- **Size, time, priority:** S, 4 min, P0, wave 1
- **Blocked by:** nothing
- **Files:** `packages/domain/retailer-registry.ts`, `tests/store-address.test.ts`
- **Gives:** `storeSearchAddress(store, question): string`, `storesFor(kind): Store[]`, setting `ATLAS_STORES_OFF="Croma,Myntra"`
- **Accepted when:**
  - [ ] A test holds the exact address of all 25 Indian stores for "air fryer 4l"
  - [ ] A mattress shop is not asked for a phone
  - [ ] A store named in ATLAS_STORES_OFF is not asked and says "switched off"
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/store-address.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T3: One reader for every store page

A store page goes in, finished products come out: name with brand, price in whole paise, picture, link, in stock or not, and the barcode where the store prints it. Croma, IKEA, Poorvika, Reliance Digital, Myntra, AJIO, Nykaa, Urban Ladder, Pepperfry, Bookswagon and PrimeABGB carry all of this in one answer, so no second request is needed. A monthly rate, a struck-out price or a price per litre is never taken for the price. What has no price becomes a link and not a product.

- **Size, time, priority:** M, 10 min, P0, wave 1
- **Blocked by:** nothing
- **Files:** `packages/providers/store-cards.ts`, `tests/store-cards.test.ts`, `tests/fixtures/stores/*.json`
- **Gives:** `readStorePage(store: Store, body: string, now?: number): { cards: ScrapedProduct[]; links: SearchCandidate[] }`, a pure function without network
- **Accepted when:**
  - [ ] For each of the 13 stores a small saved piece of its page gives the right first name, price, picture and link
  - [ ] "₹2,900/month", a struck-out price and an empty page give no product
  - [ ] Every link passes the existing link guard `canonicalRetailUrl`
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/store-cards.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T4: Five roads to one store

This is the one deep module of the night. Outside it is one question to one store and one honest answer. Inside are the five roads: the store page itself, the same page through Firecrawl, one web search that all stores share, the memory, and a plain link. A store that shows a robot test or refuses is not pushed: it goes to the next road. Every road has its own time limit and the whole answer is there before the limit of the search.

- **Size, time, priority:** M, 8 min, P0, wave 2
- **Blocked by:** T2, T3
- **Files:** `packages/jobs/ask-store.ts`, `packages/jobs/web-search.ts`, `tests/ask-store.test.ts`
- **Takes:** `storeSearchAddress` from T2, `readStorePage` from T3
- **Gives:** `askStore(store, question, help): Promise<StoreAnswer>` with `StoreAnswer = { store, end: "found"|"nothing"|"no_answer"|"link_only"|"busy"|"off", road: 1|2|3|4|5, cards, links, ms }`; `help` brings the fetchers, the clock and the shared web search, so tests need no network
- **Accepted when:**
  - [ ] A refusal, a timeout, an empty page, an empty Firecrawl account and a switched-off store each end in the right word
  - [ ] The shared web search runs once per question, however many stores need it
  - [ ] No answer takes longer than its limit, measured with a fake clock
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/ask-store.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T5: The search uses it, saves as it goes and tells what it has so far

The existing search keeps its name and its callers, but asks every fitting store through T4 at the same time. Each product is saved when it arrives, and a second address tells what a running search has found until now. Two people with the same question share one search. If the database is slow, the visitor still sees what the stores said, with the note that it is not saved.

- **Size, time, priority:** M, 10 min, P0, wave 3
- **Blocked by:** T4
- **Files:** `packages/jobs/discovery.ts`, `apps/web/app/api/v1/[...path]/route.ts`, `tests/postgres.test.ts`
- **Takes:** `askStore` from T4
- **Gives:** `discoverProducts` unchanged for callers; `lookupStatus` while running returns `{ state: "pending", asked: Store[], sources, products, offers }`
- **Accepted when:**
  - [ ] A half-finished search already returns its first products
  - [ ] The same question twice at once sends each store one request
  - [ ] A database that does not answer for 8 s does not stop the results
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/postgres.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint A

- [ ] The loop of T1: at least 54 of 60 with a right result, at least 40 with two stores
- [ ] First result within 4 s in the middle, all finished within 16 s
- [ ] All older tests green, types clean, saved in git

## Phase 2: Only the right things, visible at once, for a full hall

### T6: A spare filter never stands above the vacuum cleaner

Words such as "for", "compatible", "replacement", "pack of filters", a kind that differs from the kind of the question, and a price far below the group are signs of a spare part. Two signs move a thing out of the results into "Goes with it". A question that asks for the spare part itself still finds it. Each rule is measured over the sixty questions before and after, and stays only if no right result is lost.

- **Size, time, priority:** M, 10 min, P0, wave 4
- **Blocked by:** T5
- **Files:** `packages/domain/discovery-guard.ts`, `packages/domain/ranking.ts`, `tests/any-product-rules.test.ts`
- **Takes:** the result table of T1
- **Gives:** `isExtraFor(title, question, group): { extra: boolean; why: string[] }`
- **Accepted when:**
  - [ ] "Dyson V12 Detect Slim" shows the cleaner first, "filter for Dyson V12" shows the filter first
  - [ ] Over sixty questions no spare part stands first
  - [ ] Nine of the first ten results are right on average, read by eye and written down
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/any-product-rules.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T7: The same product from three stores stands together

Poorvika, Reliance Digital and Croma tell the barcode or the maker number. When two stores tell the same one, it is the same product and needs no guessing. Without it, model, memory, size and colour decide as before, and what is not certain stays "similar".

- **Size, time, priority:** S, 5 min, P1, wave 4
- **Blocked by:** T5
- **Files:** `packages/matching/index.ts`, `tests/entity-resolution.test.ts`
- **Gives:** `matchCrossStoreProduct` prefers equal GTIN, then maker number; result carries `confidence`
- **Accepted when:**
  - [ ] Two listings with one barcode become one product with two prices
  - [ ] Equal names with different memory stay apart
  - [ ] No existing matching test changes
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/entity-resolution.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T8: Thirty phones at the same minute

Today one network may start five new searches a minute, two may run, and each store may be asked twelve times a minute. The limits stay for normal days and get a show-day value from the start file. The ninth search waits in a line and shows its place, instead of being refused. Answers are kept for six hours. Every store keeps a pause between two requests, so that nobody is flooded.

- **Size, time, priority:** M, 10 min, P0, wave 4
- **Blocked by:** T5
- **Files:** `packages/jobs/index.ts`, `packages/jobs/credit-budget.ts`, `packages/providers/live.ts`, `scripts/crowd.ts`, `tests/crowd-limits.test.ts`
- **Gives:** settings `ATLAS_SEARCHES_PER_MINUTE`, `ATLAS_SEARCHES_AT_ONCE`, `ATLAS_STORE_REQUESTS_PER_MINUTE`, all with a hard upper bound; `pending` answers carry `place`
- **Accepted when:**
  - [ ] Thirty different questions within 10 s: no error, everybody has a first result within 10 s
  - [ ] Without the settings the old limits hold
  - [ ] A wrong value in a setting falls back to the normal one
- **Proof:** `node --import tsx scripts/crowd.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T9: Results arrive while stores are still answering

The page asks once a second what there is and adds it below what is already shown, so nothing jumps under a finger. Leaving the page, going back or typing something new stops the old search on the page and never mixes two questions.

- **Size, time, priority:** M, 10 min, P0, wave 4
- **Blocked by:** T5
- **Files:** `apps/web/lib/live-search.ts`, `apps/web/components/atlas.tsx`, `tests/live-search.test.ts`
- **Takes:** the running answer of T5
- **Gives:** `useLiveSearch(question, store): { asked, sources, ids, busy, place, done }`
- **Accepted when:**
  - [ ] First card within 4 s for a product that is not saved
  - [ ] No card changes its place while new ones arrive
  - [ ] A second question typed during the first shows only its own results
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/live-search.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T10: His circle shows who answered

The lotus goes. The ring of the home page does the work: one tag for each asked store, grey while asked, turned over with its lowest price when it answers, thin when it has nothing. The middle counts: "5 of 8 stores answered". It stands 220 px high above the results and folds into one line when all is done. Without 3D, with "reduce motion" and on small phones the same facts are a row of chips.

- **Size, time, priority:** M, 14 min, P0, wave 5
- **Blocked by:** T9
- **Files:** `apps/web/lib/ring-scene.ts`, `apps/web/components/store-ring.tsx`, `apps/web/components/ring-hero.tsx`, `apps/web/app/showdown.css`
- **Takes:** `useLiveSearch` from T9
- **Gives:** `createRing(canvas, tags, options): { set(id, face), stop() }` shared by hero and search; `<StoreRing asked sources offers busy place />`
- **Accepted when:**
  - [ ] Each asked store ends as found, nothing, no answer or link only
  - [ ] Works with 3D switched off and with "reduce motion"
  - [ ] Leaving the page frees its memory: ten times in and out, no growth
- **Proof:** `node scripts/look.mjs http://localhost:3000 --only search`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint B

- [ ] In the browser: three products he never saved, typed by hand, with a picture of each
- [ ] Thirty questions at once without an error
- [ ] He gets a picture of the live search

## Phase 3: His circle, his home

### T11: The hero circle carries real products and prices

The same three rings, the same turning, the same four words in the middle. Only the grey bars on the tags become what they stood for: a real product, its store and its recorded price with its day. Touching a tag stops the ring and shows the product, a second touch opens it.

- **Size, time, priority:** M, 10 min, P0, wave 6
- **Blocked by:** T10
- **Files:** `apps/web/components/ring-hero.tsx`, `packages/database/story.ts`, `tests/price-story.test.ts`
- **Takes:** `createRing` from T10
- **Gives:** `ringTags(): { name, store, paise, at, slug }[]`, only from recorded prices, none thrown out as doubtful
- **Accepted when:**
  - [ ] Every price on a tag equals the price on its product page
  - [ ] The circle turns, can be dragged, paused and used by keyboard
  - [ ] Without 3D the hero still looks finished
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/price-story.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T12: His sections are back, with their four faults repaired

Every offer side by side, the fridge, pin a target, recorded history, this week day by day, and we will ping you return as he built them. Repaired are: the timer that deleted a target after six seconds, the editor that changed the product, the store that silently became "All", and the price kind that was overwritten. "Pin a target" gets the price line that can be dragged and the number of messages he would have received.

- **Size, time, priority:** M, 12 min, P0, wave 6
- **Blocked by:** nothing
- **Files:** `apps/web/components/home-worlds.tsx`, `apps/web/app/home-sketch.css`, `packages/domain/pin-draft.ts`, `tests/pin-draft.test.ts`
- **Gives:** `nextDraft(draft, change)`: a change of one thing never changes another
- **Accepted when:**
  - [ ] Ten seconds on the page change no saved target
  - [ ] Opening a target of Flipkart keeps product, store, price and kind
  - [ ] Every section of 53c73f1 exists, list with places
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/pin-draft.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T13: One home page from top to bottom

His headline, one line that says what happens, the search box, six searches to tap, his circle on the right. Then his categories in one line each, his sections in his order, one short new one ("Too cheap to be true? It doesn’t win"), and the honest end. The 3D price map leaves. Sections below the first screen load when they come near.

- **Size, time, priority:** M, 12 min, P0, wave 7
- **Blocked by:** T11, T12
- **Files:** `apps/web/components/home-story.tsx`, `apps/web/components/atlas.tsx`, `apps/web/components/search-bar.tsx`, `apps/web/app/showdown.css`
- **Gives:** the home page as described in PLAN.md under "Every screen"
- **Accepted when:**
  - [ ] A stranger can say in five seconds what the page does
  - [ ] No sideways scroll at 360, 390, 768 and 1440, no wrapped category
  - [ ] The first screen is there within 2.5 s
- **Proof:** `node scripts/look.mjs http://localhost:3000 --only home`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint C

- [ ] Side by side with his version 53c73f1: nothing of his is missing
- [ ] Pictures at 390 and 1440, light and dark

## Phase 4: AI, phone, account

### T14: The AI helps and never blocks

With his key Gemini reads needs in plain words and finds store pages. Without it, the web search of T4 does the finding and our own rules do the reading. Until now a missing key also threw away the web results that had arrived. The start file hands over the key from his Astra project while the site runs, without copying or showing it.

- **Size, time, priority:** S, 7 min, P0, wave 4
- **Blocked by:** T5
- **Files:** `packages/providers/gemini-discover.ts`, `apps/web/components/gemini-finds.tsx`, `scripts/exhibition.mjs`, `tests/gemini-discover.test.ts`
- **Gives:** the answer of `ai-discover` has the same shape with and without a key
- **Accepted when:**
  - [ ] Ten needs in plain words give a sensible kind of thing with the key
  - [ ] The same ten give no error without the key
  - [ ] A price said by the AI is never shown as a price
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/gemini-discover.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T15: A photo becomes a live search

The guess from a photo is shown as a guess that can be corrected, and then searched live like typed words, with prices and filters. A bad picture gets a clear sentence and not "no match".

- **Size, time, priority:** S, 7 min, P1, wave 5
- **Blocked by:** T9, T14
- **Files:** `apps/web/components/search-bar.tsx`, `apps/web/app/api/v1/[...path]/route.ts`, `tests/photo-search.test.ts`
- **Gives:** photo answers `{ guess, sure: boolean }`, then the normal search
- **Accepted when:**
  - [ ] Results after a photo have prices, stores and filters
  - [ ] A broken file, a huge file and a picture without a product give three different clear messages
  - [ ] The photo is not stored
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/photo-search.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T16: The phone buzzes, once

Naming a price checks the store at once and sends the message when it already fits. Telegram cannot reach a laptop, so the laptop asks Telegram for new messages itself; that needs no public address. One real message goes to his own Telegram and Discord tonight, as he allowed, and the seconds are written down.

- **Size, time, priority:** M, 14 min, P0, wave 4
- **Blocked by:** T5
- **Files:** `packages/jobs/pin-check.ts`, `packages/notifications/telegram.ts`, `scripts/telegram-listen.ts`, `tests/alerts-once.test.ts`
- **Gives:** a message carries product, store, price, his target, time and link; each alert has one key and is sent once
- **Accepted when:**
  - [ ] One real message on his Telegram and on his Discord within 60 s
  - [ ] The same alert twice, or a restart in between, sends one message
  - [ ] `/start` in the bot answers within 3 s
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/alerts-once.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T17: Compare and basket tell the truth

The cheapest way to buy several things, with delivery, and with what is missing said plainly. The saving and the convenience are two different sentences. A verdict disappears when the list changes. Findings 02, 13 to 18, 29 and 30.

- **Size, time, priority:** M, 10 min, P1, wave 5
- **Blocked by:** T7
- **Files:** `packages/domain/basket-optimizer.ts`, `apps/web/components/compare-tray.tsx`, `apps/web/components/atlas.tsx`, `tests/basket.test.ts`
- **Gives:** `BasketPlan` as it is, plus `missing` and `changedSince`
- **Accepted when:**
  - [ ] A basket with one missing thing never calls itself complete
  - [ ] The ₹610 and the ₹330 against ₹360 cases from the review pass
  - [ ] An old delivery fee is shown with its day
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/basket.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T18: He comes back and everything is there

What somebody wanted to do before signing in is done after signing in, and only then forgotten. A shared list keeps its things, says how long it lives and can be taken back. A report says what happened to it. A download holds what the page promised. Findings 06, 07, 08, 31 to 34.

- **Size, time, priority:** M, 10 min, P2, wave 5
- **Blocked by:** T16
- **Files:** `apps/web/components/auth-modal.tsx`, `apps/web/components/atlas.tsx`, `packages/database/postgres.ts`, `tests/account.test.ts`
- **Gives:** pending wish `{ kind, productId, target?, at }`, removed only after success
- **Accepted when:**
  - [ ] A target named before signing in exists after signing in
  - [ ] A shared list opens in another browser with the same number of things
  - [ ] A download opens in a sheet program and starts no formula
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/account.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint D

- [ ] A real message has reached his phone
- [ ] The search answers with Gemini, Firecrawl and Redis switched off one after the other

## Phase 5: Ready for the stage

### T19: Looked at on twelve pages, three sizes, day and night

One command opens twelve pages at phone, tablet and laptop size, light and dark, takes pictures and counts red lines, sideways scroll, unreadable text, buttons without a name and pictures that failed. Then the pictures are looked at by eye, because a program does not see ugly.

- **Size, time, priority:** M, 18 min, P0, wave 8
- **Blocked by:** T10, T13, T14
- **Files:** `scripts/look.mjs`, `apps/web/app/showdown.css`, `apps/web/app/atlas-v2.css`
- **Gives:** `node scripts/look.mjs URL [--only home|search|product]`, ends with LOOK-OK or a list
- **Accepted when:**
  - [ ] 0 red lines, 0 sideways scroll, 0 text under 4.5 to 1
  - [ ] Long names, no picture, no price, one store, twelve stores and an empty list are among the pictures
  - [ ] No page shows a word that means nothing to a visitor
- **Proof:** `node scripts/look.mjs http://localhost:3000`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T20: Fast and tidy

What nobody uses is removed, git keeps it. Saved pages answer in under 200 ms, and "4 by 6", the slowest question, is asked once before the doors open.

- **Size, time, priority:** S, 7 min, P2, wave 9
- **Blocked by:** T19
- **Files:** `packages/database/hybrid-search.ts`, `apps/web/components/chart.tsx`, `apps/web/components/relief.tsx`
- **Gives:** no new names
- **Accepted when:**
  - [ ] Eight saved pages under 200 ms on the second call
  - [ ] No file without a user in apps/web/components
  - [ ] All tests stay green
- **Proof:** `node node_modules/vitest/vitest.mjs run`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T21: One double-click

SHOW opens the live site and the offline copy, warm, and says what is ready. OFFLINE needs no internet. MORNING checks the show products, takes a new copy and its pictures. TEST runs twelve checks in a minute. LAST GOOD starts the version that worked before. The file looks at power, ports, internet and database first and says in words what is wrong.

- **Size, time, priority:** M, 14 min, P0, wave 9
- **Blocked by:** T8, T14, T16, T19
- **Files:** `START_EXHIBITION.bat`, `scripts/exhibition.mjs`, `scripts/refresh-showcase.ts`, `scripts/export-exhibition.ts`
- **Gives:** the show-day settings of T8, the key of T14 and the bot of T16 start from here
- **Accepted when:**
  - [ ] Wi-Fi off: search, product and history work with pictures
  - [ ] Wi-Fi on: a product nobody saved is found
  - [ ] A taken port, no internet and a sleeping database each give one clear sentence
- **Proof:** `node scripts/exhibition.mjs test`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T22: Security pass and the exact difference

His own rule: before anything goes online I check pasted links against inner addresses, database questions, page and download text, the admin second factor and secrets in the browser files, and hand the exact difference to a second maker. Each point is written down with the command that proved it.

- **Size, time, priority:** S, 12 min, P0, wave 9
- **Blocked by:** T19
- **Files:** `docs/exhibition/SECURITY-PASS.md`, `ATTRIBUTION-AND-DATA-NOTICE.md`
- **Gives:** `docs/exhibition/changes-for-second-maker.diff` and the pass as one page
- **Accepted when:**
  - [ ] Six inner addresses pasted as links are refused
  - [ ] No secret name or value in the files the browser gets
  - [ ] Each finding is repaired or told
- **Proof:** `node node_modules/vitest/vitest.mjs run tests/security.test.ts`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T23: The public address is prepared

A free web service in his Render workspace that takes its keys from the running worker by reference, so nobody types or sees them. It is written and tried in a container-like start on the laptop, not created.

- **Size, time, priority:** S, 10 min, P1, wave 10
- **Blocked by:** T22
- **Files:** `render.yaml`, `Dockerfile`
- **Gives:** `price-atlas-web` in render.yaml with `fromService` for each key
- **Accepted when:**
  - [ ] The production start works with only the variables the service will have
  - [ ] Main and the running worker stay untouched
  - [ ] A page with six lines tells him what to press in the morning
- **Proof:** `node scripts/exhibition.mjs test --public`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T24: The A3 poster

Five parts as the notice asks, his circle as the picture, one real price story from the database, names, USN and guide exactly as given, and a QR. As A3 PDF, as 300 dpi picture, as two A4 pages, and as a clean drawing sheet with a grid.

- **Size, time, priority:** M, 14 min, P1, wave 9
- **Blocked by:** T19
- **Files:** `docs/exhibition/poster/poster.html`, `scripts/make-poster.mjs`, `scripts/verify-poster.mjs`
- **Gives:** files in the folder "Price Atlas - Carnival Final"
- **Accepted when:**
  - [ ] A program reads the finished PDF: A3, one page, margin 12 mm or more, all names, every number equal to the database
  - [ ] Readable from two metres and in grey
  - [ ] The QR is read by a program
- **Proof:** `node scripts/verify-poster.mjs`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T25: Pitch, hard questions, founder numbers, loop

One A4 card, two sides: the sentence for people who pass by, the three-minute show with what to type, ten hard questions with short answers, five differences to Google Shopping and Buyhatke, and how it earns. And a loop of 20 seconds that runs without internet.

- **Size, time, priority:** M, 12 min, P1, wave 9
- **Blocked by:** T19
- **Files:** `docs/exhibition/STAND.md`, `docs/exhibition/loop.html`
- **Gives:** card as PDF, loop as one file
- **Accepted when:**
  - [ ] The spoken show fits in three minutes
  - [ ] Every number has its source or its command
  - [ ] The loop runs from a USB stick
- **Proof:** `node scripts/verify-poster.mjs --card`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint E

- [ ] Double-click, Wi-Fi on and Wi-Fi off
- [ ] The exact difference lies ready for Antigravity

## Phase 6: Attack it, then freeze

### T26: Two fresh pairs of eyes on the code

One helper reads only the difference and the rules of the project, the other only the difference and this plan. They do not know why I did something. What is wrong and heavy is repaired, the rest is told.

- **Size, time, priority:** S, 12 min, P1, wave 11
- **Blocked by:** T21, T22
- **Files:** `docs/exhibition/REVIEW.md`
- **Gives:** two lists, not mixed
- **Accepted when:**
  - [ ] Both have answered
  - [ ] Every heavy point has a repair or a reason
  - [ ] Tests green after the repairs
- **Proof:** `node node_modules/vitest/vitest.mjs run`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T27: A teacher, a senior and a founder try to break it

Three rounds in the real browser with questions that were never used while building. First everything is written down, then it is repaired, then the same round runs again. At most three rounds.

- **Size, time, priority:** M, 20 min, P1, wave 11
- **Blocked by:** T21
- **Files:** `docs/exhibition/MISTAKE-LOG.md`
- **Gives:** faults with place, picture and repair
- **Accepted when:**
  - [ ] Twenty new questions, two at the same time, one with the Wi-Fi off
  - [ ] No fault left that a visitor meets in ten minutes
  - [ ] What is left is told in one list
- **Proof:** `node --import tsx scripts/any-product.ts --questions exhibition/attack.json`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T28: Eternity, freeze, message for the morning

Three columns: promised, delivered, proof. Eternity judges, and an honest NOT YET is told as NOT YET. After that nothing changes any more. In the morning he finds one short message: what works, what does not, and the three things only he can do.

- **Size, time, priority:** S, 12 min, P1, wave 12
- **Blocked by:** T26, T27
- **Files:** `docs/exhibition/PROMISED-DELIVERED.md`, `docs/exhibition/LESSONS-EXHIBITION.md`
- **Gives:** the last commit and its number
- **Accepted when:**
  - [ ] Eternity has run on this very version
  - [ ] All 23 gates have proof or a plain reason
  - [ ] The laptop holds everything, nothing lives only in this chat
- **Proof:** `node scripts/exhibition.mjs test`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### T29: Online, after the second maker has checked

This one needs him: Antigravity or Codex reads the exact difference, he says go. Then the branch is pushed, the service is created, tried from mobile data, and the QR of the poster leads there.

- **Size, time, priority:** S, 10 min, P1, wave 13
- **Blocked by:** T23, T28
- **Files:** `docs/exhibition/ONLINE.md`
- **Gives:** the public address
- **Accepted when:**
  - [ ] The second maker has answered
  - [ ] A product nobody saved is found from mobile data within 20 s
  - [ ] The laptop show works even if this step fails
- **Proof:** `node --import tsx scripts/any-product.ts --at PUBLIC_ADDRESS --first 5`
- **Steps:** write the test or the check, see it fail for the right reason, build, see it pass, run what depends on it, commit.

### Checkpoint F

- [ ] Nothing changes any more. The message for the morning is written

## Where it runs, and how to go back

| Place | For | Address | How it gets there | Who decides |
|---|---|---|---|---|
| Laptop, live | stage and seminar | localhost:3000 | start file, button 1 | he |
| Laptop, offline copy | Wi-Fi is dead | localhost:3001 | same button | he |
| Same Wi-Fi | a second device at the stand | the laptop's own address, shown by the start file | same button | he |
| Render, public | visitors' phones, QR | comes with T29 | branch, after the second maker | he |
| Vercel | nothing until 11 January | blocked by its limit | stays as it is | nobody |

Before each new build the last good one is kept as `.next-good`. Going back: start file, button "LAST GOOD", under 10 seconds, no internet needed. Code goes back with `git checkout` of the commit named in the morning message. The database does not change its shape, so there is nothing to undo there.

| Switch, without a new build | What it does |
|---|---|
| `ATLAS_STORES_OFF` | leaves out a store that misbehaves |
| `ATLAS_RING=off` | flat instead of 3D |
| `ATLAS_SEARCHES_PER_MINUTE` and two more | opens or closes the door for a crowd |

Health: `/api/v1/health` every 5 s from the start window, three failures show a red line. Smoke test after each start: home, one saved search, one product, one new search.

## The stock for 30 December

Credits and requests are cash that is already paid. There is no history of a carnival, so I state no date on which something runs out, only how many new searches each stock carries. Repeated questions cost nothing.

| Stock | There now | Used per new search | Carries | What to do |
|---|---|---|---|---|
| Our own request limit | 3,000 a day | 10 to 15 | 200 to 300 | **runs out first.** T8 raises it to 9,000 |
| Our own credit limit | 200 a day | 1 to 3 | 65 to 200 | **runs out second.** T8 raises it to 2,500 |
| Firecrawl credits | 6,083 in 4 accounts | 1 to 3 | 2,000 and more | fine |
| ScrapingBee credits | about 4,000 in 4 working accounts, 2 accounts do not work | 0, only when Firecrawl is empty | reserve | fine |
| Gemini | our own limit 150 a day | 1 | 150 | then the web search takes over |
| Telegram, Discord | free | 0 | enough | fine |
| E-mail | limited per hour | 0 | not for the stage | only as the last channel |
| Battery and hotspot | unknown | | | he brings charger, phone and data |

## How it is tested

| Layer | What | How many | When |
|---|---|---|---|
| Rules | readers, addresses, spare parts, limits, once-only alerts, baskets | about 120 new, beside 1,586 old | after every change |
| Together | search, saving and progress in a test database without network | about 12 new | after every task |
| Against the world | the sixty questions at the real stores | 60, in the morning 10 | checkpoints A, B, E |
| Drift | each store page still has the shape the reader expects | 13, inside button TEST | in the morning |
| Crowd | thirty questions at once | 1 | checkpoint B |
| Breaking things | no Wi-Fi, no Firecrawl, no Gemini, no Redis, slow database, no 3D | 6 | checkpoints D, E |
| Eyes | twelve pages, three sizes, day and night | 72 pictures | T19, T27 |

Gaps today: no test has ever typed an unknown product, none asked with many people, and the browser tests still expect old words. The first two are closed by T1 and T8. The third is closed by `look.mjs`; the old browser tests are repaired or removed in T20.

## Workflows, with an owner and an off switch

| Workflow | Starts | Leaves behind | Human gate | Off switch |
|---|---|---|---|---|
| Any search | a visitor types | products, prices with day, which store answered how | none, it only reads | store by store, or offline copy |
| Alert | a visitor names a price | one message, one line in his list | he names the price himself | pause at each target |
| Morning refresh | button 3 | a new dated copy and a table old against new | he presses it | the old copy stays |
| Going online | he says go | the public address | the second maker, then he | switch the service off at Render |

## Helpers

`agent-army` is made for six or more independent pieces of work, and says itself that small or connected work is done better directly. The readers look like such pieces, but each is about ten lines in one shared file. So no army writes code. Helpers are used where fresh or parallel eyes are worth more than one mind: one for research about rivals and founder numbers (T25), two for the review of the code (T26). They read, they do not change the product.

## Risks

| Risk | How bad | What we do |
|---|---|---|
| A store changes its page over night | one store silent | drift test in the morning, later roads, off switch |
| A store closes the door for the laptop after many requests | two big stores silent | a pause per store, answers kept 6 h, Firecrawl instead |
| My usage limit ends the night | work stops in the middle | P0 first, commit after each task, plan in his folder for any other AI |
| The college network blocks something | live search weak | phone hotspot, tested before the doors open |
| Something indecent or dangerous is typed on stage | embarrassing | a polite no for weapons and indecent words, no advice for medicines |
| Too many good ideas | a full page that says nothing | his rule: polish what is there, connect the new, do not add everything |

## Decisions

| Decision | Chosen | Why |
|---|---|---|
| Who leads the search | the stores' own public pages | today's price, 0 credits, 1 second. An AI first would be slow and quote old prices |
| One big reader or one per store | one function, one small part per store | the caller learns one thing, a broken store is repaired in one place |
| Show results at the end or as they come | as they come, added below | the wait feels like work being done, and nothing jumps |
| Refuse or queue a crowd | queue with a place | a refusal on stage is a failure, a place in the line is not |
| 3D map or his circle | his circle | his words, and it needs no explanation |
| Where to ask for a yes | only before going online | he said so, and everything else can be undone |

## Not yet known

- JioMart, Vijay Sales, Tata CLiQ, Purplle, Dell India: their pages are empty shells for a plain reader. Whether Firecrawl's browser gets the products out is tried in T4. If not, they stay on roads 3 and 5.
- How many stores answer a data centre instead of a home line. Tried in T29.
- When exactly his turn on stage is. The morning needs about 30 minutes before it.

## Always, never

Always: his words first, a number with its source, a commit after each task, a plain sentence when something failed.
Never: an invented price, a new feature after the freeze, "should work", a change to main, a public step without him.

## What each skill changed

| Skill | What it changed here |
|---|---|
| agent-protocols: plan, planning-and-task-breakdown | dependency picture, tasks with at most three conditions, a checkpoint after each phase |
| zizi-skills: planning | "blocked by", assumptions said aloud, decisions with reasons, "not yet known" named as such |
| claude-code-toolkit: plan | what I found before what I want, and the word "complex" with its reason |
| skillquiver and superpowers: writing-plans | what each task takes and gives by exact name, and the review focus of five nasty inputs |
| wave-planning: wave-plan | waves, one owner per file, and a program that checks both |
| wave-planning: wave-design | the design is fixed before it is built: his version 53c73f1 plus the page descriptions in PLAN.md |
| product-management: sprint-planning | P0, P1, P2, and what works if the night ends early |
| agentic-council: deployment-plan | the table of places, LAST GOOD, switches without a new build |
| small-business: inventory-planner, bent | credits as stock. It showed that our own limits run out first, not the accounts |
| engineering: testing-strategy | the drift test and the six ways to break it on purpose |
| agentics-beyond-code: workflow planner | an off switch for each store and each workflow |
| agent-army | the decision against an army, with the reason |
| mattpocock: diagnosing-bugs | the loop comes first (T1), before any repair |
| mattpocock: codebase-design | one deep module, `askStore`, instead of more code in a 500-line function |
| mattpocock: research | store pages are read at the source, and a helper for rivals and founder numbers |
| mattpocock: code-review | T26, two lists that are not mixed |
| unlazy | proof as a command for every task |
| the-one-above-all | one skill in the hand per task, visible in the product |

**Did not run:** `mattpocock-skills:wayfinder`, `mattpocock-skills:implement` and `mattpocock-skills:improve-codebase-architecture`. Their author allows only a person to start them, each as its own message. Nothing in this plan claims to come from them.
