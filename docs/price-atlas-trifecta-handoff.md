# Price Atlas handoff for Codex, Claude and Antigravity

Paste the same block into all three chats for an independent first pass. Attach the Markdown files below if an agent lacks workspace access. Ask each agent to name its role in its first response. Share their reports after the first pass so each reviewer can form an independent view. [Judge guide](price-atlas-judge-review.md) · [Repository dossier](PRICE_ATLAS_AI_CONTEXT_AND_JUDGE_MASTER.md) · [Claude's regression plan](PRICE_ATLAS_FIX_PLAN_VERIFIED.md)

## Copy-ready prompt

```text
Project: Price Atlas, an Indian shopping search and exact-variant price comparison site.
Workspace: C:\Users\skc\Documents\Codex\price atlas
Read the acceptance contract in docs/price-atlas-judge-review.md. Use docs/PRICE_ATLAS_AI_CONTEXT_AND_JUDGE_MASTER.md as a repository map and Appendix A of docs/PRICE_ATLAS_FIX_PLAN_VERIFIED.md as a bank of regression cases. Verify material conclusions against the owning code and fresh observations. The public build may differ from the checkout. Confirm the phase owner before making changes because earlier docs proposed different assignments.

Review objective
Help a shopper recover from a difficult query, identify the right product, and choose the best evidenced purchase among the exact offers Price Atlas actually checked. Treat a live result or price claim as a claim to verify. The professor is free to enter unseen variants of each query and open the underlying store pages.

Current round: independent review and an executable implementation plan.
Capture read-only evidence and design tests. Start production work only when a build phase is explicitly assigned. Preserve active workspace edits and keep test fixtures and recorded demo data visibly labelled.

Shopper journeys to challenge
1. 64 GB storage, 128 TB RAM laptop. Preserve the values and their roles, show meaningful laptop alternatives and explain the spec gap. Test realistic RAM/SSD, reversals, and typos as well.
2. AI server. Keep complete compute hardware distinct from empty enclosures, CCTV cabinets, parts, cloud services and GPU workstations. Provide evidence-backed interpretations or a quote route if retail offers are absent.
3. Sony phones under 2000. Keep the budget and product type while offering explicitly labelled other-brand substitutes as appropriate. Show feature phones and smartphones clearly. Present over-budget or previously recorded Sony candidates with their actual status, and keep explicit brand-only, condition and product-type locks.
4. table 4 by 6, table 4 into 6, table 4 × 6 ft, and 72 x 48 in. Establish units, use assembled dimensions, show both-axis deltas for near matches and protect the purchase from covers, tablets, generic side tables and package measurements.
5. best phone under 2000 versus cheapest phone under 2000. Give cheapest a verified stated price basis and best fit a factual reason. Include delivery unknown, PIN, stock, fees, condition, stale observations, and optional offers. Challenge the budget boundary. Check that iPhone 15 Pro Max 256 GB keeps its model and storage without inferring ₹256.
6. Multi-retailer. Prove exact model, variant and condition using source evidence. Reconcile retailer counts and distinguish checked results, blocked sources, candidate-only links, possible matches, dated observations and current verified offers.

Independent assignments
- Codex / implementation integration. Trace parser, indexed or catalog retrieval, discovery admission and ranking to the actual UI and API. Specify the shared decision schema and backwards compatibility. Design the smallest safe technical change and a staged rollout. Bring three short reproductions or tests tied to actual entry points. Own the integration decision and final verification when the build is authorized.
- Claude / search adversary and evaluation. Falsify the category, lexical, size, budget and ranking hypotheses with boundary cases and unseen paraphrases. Produce the first labelled holdout cases, grade leading candidates, and challenge the prior reports and Codex wherever the evidence is weak. Own the independent expected results and the release-blocking search regressions.
- Antigravity / shopper and retailer validation. Capture real mobile and desktop outcomes, compare public retailer surfaces, verify listing identity and delivery context where visible, and draw the minimum useful recovery and comparison layouts. Measure checkout uncertainty, store overlap, benchmark denominators and why a shopper would choose this workflow. Own the browser proof and source access evidence. Treat TinyFish or any other provider as optional and record what access was actually available.

How to judge
Start from the 14 critical and 14 constructive cards in the guide. Pick three findings in your assigned role and two outside it. Include at least one thing to preserve with proof and one serious failure that could invalidate the apparent success. Score consulted cards with the guide rubric. Research claims are leads until verified. The attached dossier's per-store quota theory and fixed score weights are examples to challenge. A passing fixture and a dated live observation answer different questions.

Return one Markdown report with these headings
## Verdict
## Findings and counterexamples
## Behaviors worth preserving
## First three test-first work items
## Claims requiring more evidence
## Recommended decision and dissent

For each finding give severity, user harm, observed behavior, proposed expected behavior, reproduction, source file and line or dated public evidence, confidence, and test or acceptance gate. Say explicitly when a source was blocked, a fee was unknown, a checkout claim was unverified or a test was only proposed. For work items include owner, files, dependency, exact command or Playwright action, and expected output. Protect original user work, paid search credits and real notification targets.

Review and build sequence
Round 1: submit independent reports before reading the other reports.
Round 2: each model attempts to disprove at least one peer claim with an independent case. Preserve disagreement and state what test would resolve it. Codex integrates the evidence, freezes the scope and establishes file ownership before parallel edits.
Round 3, after build authorization: owner writes failing tests, verifies intended failure, makes the smallest complete change, reruns targeted checks, and posts the diff and command output. A different model checks the result in the browser or against a holdout fixture and records any remaining gap.
Round 4: repeat the site's original journeys, inspect 30 sentinel exact variants across the selected categories, and report the release gate result with denominators. Keep source-policy claims and production readiness tied to direct evidence. A useful zero-result recovery passes when the shopper has an honest action. Unsupported commercial or coverage claims stay out of release copy.

First-session output is a review and plan using the six headings above. Include the single highest-priority test or measurement you would execute next and why.
```

## Integration ownership when a build phase is assigned

| Owner       | Initial implementation area                                                                            | Independent evidence owner                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Codex       | Shared intent, result grouping, identity and price contracts, API compatibility and integration        | Claude challenges ranking and boundary semantics. Antigravity verifies browser/API parity and visible outcomes.    |
| Claude      | Frozen judgement data and search regression cases, plus agreed domain changes when assigned            | Codex reruns tests and inspects changed domain behavior. Antigravity tries hidden queries in the UI.               |
| Antigravity | Search recovery and comparison UI, browser fixtures and retailer evidence after the contract is agreed | Claude checks whether copy and list order preserve the judging rules. Codex verifies package and data integration. |

Give each shared file a single named writer during parallel work. The integration owner resolves contract changes before new edits begin. Use the versioned test outputs, source ledger and unresolved findings as the handoff between phases.
