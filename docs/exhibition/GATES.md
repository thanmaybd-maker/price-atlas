# Gates: Price Atlas, finished product for 30 December 2026
Scope: one visitor, from typing any product to the message on his phone. Branch feat/showdown-final on his laptop.
Every command runs on the laptop in C:\Users\skc\Documents\Codex\price-atlas-showdown. Its deciding lines are pasted here.

- [ ] A1: A stranger says in five seconds what the page does; his circle stands in the hero with real products and prices
  EVIDENCE: pending
- [ ] A2: No sideways scroll at 360, 390, 768 and 1440, largest picture under 2.5 s, 0 red lines in the console on 12 addresses, light and dark
  CHECK: node scripts/look.mjs http://localhost:3000
  EXPECT: LOOK-OK
  EVIDENCE: pending
- [ ] A3: Visiting Home for ten seconds changes no saved target (browser, older gate G4)
  EVIDENCE: pending
- [ ] A4: A shared 40,000 rupee search shows the same products after reload (browser, older gate G5)
  EVIDENCE: pending
- [ ] B1: 60 typed products, 40 never saved: at least 54 with a right result, at least 40 with two stores or more
  CHECK: node --import tsx scripts/any-product.ts
  EXPECT: ANY-PRODUCT-OK
  EVIDENCE: pending
- [ ] B2: First result within 4 s in the middle, every search finished within 16 s
  CHECK: node --import tsx scripts/any-product.ts --times
  EXPECT: TIMES-OK
  EVIDENCE: pending
- [ ] B3: Every asked store ends in one of four words on the page: found, nothing, no answer, link only
  EVIDENCE: pending
- [ ] C1: 9 of the first 10 results are right on average, 0 spare parts on place 1, read by eye over the 60 questions
  EVIDENCE: pending
- [ ] C2: The same product from several stores stands together, unknown delivery stays unknown
  CHECK: node node_modules/vitest/vitest.mjs run tests/any-product-rules.test.ts
  EXPECT: /Tests\s+\d+ passed/
  EVIDENCE: pending
- [ ] C3: Every section and function of his version 53c73f1 exists, list with places
  EVIDENCE: pending
- [ ] C4: A price far below the other stores never wins (older gate G6)
  CHECK: node node_modules/vitest/vitest.mjs run tests/second-pass.test.ts -t "far below"
  EXPECT: /passed/
  EVIDENCE: pending
- [ ] D1: A real message reaches his Telegram and his Discord, time measured, under 60 s
  EVIDENCE: pending
- [ ] D2: The same alert is never sent twice
  CHECK: node node_modules/vitest/vitest.mjs run tests/alerts-once.test.ts
  EXPECT: /Tests\s+\d+ passed/
  EVIDENCE: pending
- [ ] D3: List, targets and messages are there after signing in on a second browser
  EVIDENCE: pending
- [ ] E1: 30 different searches within 10 s: 0 errors, everyone has a first result within 10 s
  CHECK: node --import tsx scripts/crowd.ts
  EXPECT: CROWD-OK
  EVIDENCE: pending
- [ ] E2: Wi-Fi off: the offline copy searches, compares and shows history, with pictures
  EVIDENCE: pending
- [ ] E3: Without Gemini, without Firecrawl and without Redis the search still answers
  CHECK: node --import tsx scripts/any-product.ts --without gemini,firecrawl,redis --first 10
  EXPECT: ANY-PRODUCT-OK
  EVIDENCE: pending
- [ ] F1: Security pass written down with the command behind each point; a second maker has checked the exact difference
  EVIDENCE: pending
- [ ] F2: All tests green, types clean, production build works
  CHECK: node node_modules/vitest/vitest.mjs run && node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json && node node_modules/next/dist/bin/next build apps/web && echo HEALTH-OK
  EXPECT: HEALTH-OK
  EVIDENCE: pending
- [ ] G1: Poster proven: size, margin, names, USN, guide, every number asked from the database, QR read by a program
  CHECK: node scripts/verify-poster.mjs
  EXPECT: POSTER-OK
  EVIDENCE: pending
- [ ] G2: Pitch, runbook, hard questions, founder numbers and loop are in his folder; the pitch fits in three minutes
  EVIDENCE: pending
- [ ] H1: A public address opens from mobile data and finds a new product under 20 s
  EVIDENCE: pending
- [ ] H2: Eternity check, run, look and brief done; every heavy fault repaired or told
  EVIDENCE: pending
