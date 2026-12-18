# Gates for the Price Atlas judge review

Scope is a repository-grounded planning guide and copy-ready model handoff for the next Price Atlas build.

- [x] G1. Record the current search path and a fresh baseline with evidence for the professor's scenarios or a specific limit on reproduction.  
      EVIDENCE: Guide section 1 has browser and API findings, owning code paths and limits. `pnpm test` exited 0 with `37 passed (37)` files and `348 passed (348)` tests at `298d756`. A temporary Vitest run of Claude's Appendix A returned `23 failed | 6 passed (29)`, as expected for the documented baseline. The smaller documented example returned `2 failed | 2 passed (4)`. These reproduction cases are outside the existing suite.
- [x] G2. Validate public sources for retail search recovery, ranking evaluation, and cross-retailer evidence. Record what each source supports.  
      EVIDENCE: Guide sections 2 and 9 cite the usability research, original evaluation work, source documentation, and dated observations. The Google guest browser checks hit a traffic challenge. Amazon and Flipkart spot checks were limited to search results.
- [x] G3. Deliver 14 critical and 14 constructive judge cards with distinct remits, tests, and pass evidence.  
      EVIDENCE: Sections 3–5. A Node assertion verified ordered, unique identifiers N01–N14 and P01–P14. Manual review checked each row's failure probe or preservation target and its proof column.
- [x] G4. Deliver staged behavior and implementation contracts, measurable release gates, and a repeatable comparison protocol that can cover 14 retailer checks.  
      EVIDENCE: Sections 6–10. Node assertions verified ordered identifiers for 14 acceptance cases, 14 benchmark surfaces and six proposed release gates. The guide includes measurement denominators, evidence fields and pass criteria. Running the full benchmark and passing product release gates belong to the build phase.
- [x] G5. Deliver a copy-ready Codex, Claude, and Antigravity handoff with independent evidence, ownership, and disagreement rules.  
      EVIDENCE: Node assertions verified three role briefs, four review and build rounds, one copy-ready prompt, a dissent section and resolvable local Markdown links. Prettier checks passed for the authored Markdown files.

All five gates measure planning deliverables.
