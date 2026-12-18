# BCS501 Syllabus Mapping, Process Comparison & Viva Evidence

This document maps BCS501 (_Software Engineering and Project Management_) textbook concepts from **Pressman `[P]`** (7th ed., McGraw-Hill, 2010) and **Hughes, Cotterell & Mall `[H]`** (6th ed., McGraw Hill Education, 2018) directly to implemented code, tests, and diagrams in **Price Atlas**.

---

## 1. BCS501 Syllabus Coverage Matrix

| Module | Syllabus Topic `[Textbook Section]`                                    | Where It Appears in Report & Codebase                                                                                                                                                             |
| ------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**  | Nature of software; WebApps `[P §1.1–1.2]`                             | Report §1 (network-intensive, concurrent, fast-response, data-driven, continuously evolving WebApp).                                                                                              |
| **1**  | Generic process model & umbrella activities `[P §2.1]`                 | Report §5.1 (communication = guide reviews, planning = Scrum backlog, modelling = SRS & UML/DFDs, construction = Next.js/TS + Vitest, deployment = preview/Render/CI).                            |
| **1**  | Prescriptive vs Agile & Unified Process `[P §2.3, §2.5]`               | Report §4 and Section 2 Comparison Table below.                                                                                                                                                   |
| **1**  | Process assessment; PSP/TSP `[P §2.2, §2.6]`                           | Not used formally; sprint retrospectives serve as the team improvement mechanism.                                                                                                                 |
| **2**  | Requirements engineering, QFD, negotiation & validation `[P §5.1–5.7]` | Report §2.1–2.2 (`Normal` / `Expected` / `Exciting` QFD classes `[P §5.3.2]`, ISO 9126 table `[H §13.5]`).                                                                                        |
| **2**  | Scenario modelling & Activity diagrams `[P §6.2–6.3]`                  | Report §6.1 Use Case, §6.2 Activity diagram, and `docs/diagrams/search-activity.png` `[P §6.3.1]`.                                                                                                |
| **2**  | Data modelling `[P §6.4]`                                              | Report §6.7–6.10 ERD and PostgreSQL `atlas` schema with cardinalities (`Retailer 1..* Offer`, `Product 1..* Offer`, `Offer 1..* PriceSnapshot`, `User 1..* PriceAlert`).                          |
| **2**  | Class-based modelling & CRC cards `[P §6.5, §6.5.4]`                   | Report §6.6 Class diagrams + 5-class CRC table (`QueryParser`, `RetailerAdapter`, `SearchEngine`, `Product`, `Offer`).                                                                            |
| **2**  | Flow-oriented modelling: DFDs `[P §7.2]`                               | Report §3.3 + `docs/diagrams/dfd-level-0.png` and `docs/diagrams/dfd-level-1.png`.                                                                                                                |
| **2**  | Behavioural modelling: Sequence & State diagrams `[P §7.3]`            | Report §6.3–6.4 Event Sequence diagrams + §6.5 `Offer` (`Fetched -> Fresh -> Stale -> Refreshed / Unavailable`) and `PriceAlert` (`Active -> Triggered -> Notified -> Closed`) state transitions. |
| **3**  | Agility, cost of change & principles `[P §3.1–3.3]`                    | Report §4 (low late-stage cost of change when adding stores or fixing query parsing after guide feedback).                                                                                        |
| **3**  | XP `[P §3.4]`, Scrum `[P §3.5]`, Agile toolset `[P §3.6]`              | Report §4 (`docs/diagrams/agile-scrum-xp.png`), `docs/PRODUCT_BACKLOG_AND_SPRINTS.md` (user stories, spikes), `.github/workflows/ci.yml`, `tests/golden-bcs501-queries.test.ts`.                  |
| **3**  | Principles that guide practice `[P ch. 4]`                             | CI verification, separation of concerns (`domain`, `database`, `providers`, `jobs`, `web`), formatting/type gates.                                                                                |
| **4**  | Project management, stakeholders, objectives & life cycle `[H ch. 1]`  | Report §2.1 stakeholders (`[H §1.9]`), §7 SMART objectives (`[H §1.10]`), adaptive planning (`[H §1.15]`).                                                                                        |
| **4**  | Contract management `[H §1.5]`                                         | Not applicable to an academic student project.                                                                                                                                                    |
| **4**  | Risk evaluation                                                        | `docs/RISK_REGISTER.md` (`R-01` to `R-07` with Probability, Impact 1–4, Mitigation).                                                                                                              |
| **5**  | Software quality, ISO 9126, product vs process metrics `[H ch. 13]`    | Report §2.2 ISO 9126 table (`[H §13.5]`), `packages/providers/adapters/metrics.ts` + `/api/v1/retailers` (`[H §13.6]`).                                                                           |
| **5**  | Empirical estimation: COCOMO II `[P ch. 26]`                           | `docs/PRODUCT_BACKLOG_AND_SPRINTS.md` Object Points model (`OP = 71`, `NOP = 50`, `~7.1 person-months`).                                                                                          |

---

## 2. Why Agile (Scrum with XP) Instead of Other Process Models `[P §2.3–2.5]`

| Process Model                      | Fit for Price Atlas | Technical Reason                                                                                                                                        |
| ---------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Waterfall**                      | Poor                | Assumes frozen requirements upfront; retailer markup changes and late guide search-quality feedback would be expensive to absorb after coding.          |
| **Prototyping**                    | Partial             | Helpful for early comparison UI mockups, but lacks backlog governance and quality gates for steady incremental delivery.                                |
| **Spiral**                         | Partial             | Strong risk analysis, but formal per-loop risk contracts add overhead beyond a 10-week student project.                                                 |
| **Unified Process**                | Partial             | Iterative inception-to-transition phases expect heavyweight artifact templates disproportionate to a 4-person team.                                     |
| **Incremental Agile (Scrum + XP)** | **Best**            | Two-week timeboxed sprints deliver working increments for guide demos, keeping cost of change low via XP spikes, refactoring, acceptance tests, and CI. |

---

## 3. CRC Cards Model `[P §6.5.4]`

| Class / Module                                                  | Responsibilities                                                                                                                                                                    | Collaborators                                        | Code Location                                                           |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| `QueryParser` (`interpretQuery`, `parseQuery`)                  | Convert raw search text into brand, category, budget range (`minPrice`/`maxPrice`), RAM/storage GB, physical dimensions (`4x6 in` / `10x15 cm`), spelling fixes, and keywords.      | None                                                 | [query-interpreter.ts](../packages/domain/query-interpreter.ts)         |
| `RetailerAdapter`                                               | Search one store (`Amazon`, `Flipkart`, `Croma`, `Reliance Digital`, `Vijay Sales`, `Tata CLiQ`, `JioMart`, etc.) with 4s timeout and return candidate links/offers plus telemetry. | `Offer`, telemetry metrics                           | [packages/providers/adapters/](../packages/providers/adapters/index.ts) |
| `SearchEngine` (`resolveSearchDecision`, `searchCatalogServer`) | Retrieve indexed/live candidates in parallel, compute composite relevance score (`0.40/0.25/0.20/0.15`), and apply the 6-stage relaxation ladder.                                   | `QueryParser`, `RetailerAdapter`, `Product`, `Offer` | [relaxation.ts](../packages/domain/relaxation.ts)                       |
| `Product`                                                       | Store canonical variant identity, normalized brand, category, and extracted physical specs/dimensions.                                                                              | `Offer`                                              | [packages/domain/index.ts](../packages/domain/index.ts)                 |
| `Offer`                                                         | Store retailer-specific item price, shipping/charges, stock state, checkout URL, freshness (`observedAt`/`validUntil`), and permissions.                                            | `Product`, `RetailerAdapter`                         | [packages/domain/index.ts](../packages/domain/index.ts)                 |

---

## 4. Reference Mermaid Diagrams

All four diagrams below are rendered to high-DPI PNGs in [docs/diagrams/](./diagrams/):

- [agile-scrum-xp.png](./diagrams/agile-scrum-xp.png)
- [search-activity.png](./diagrams/search-activity.png)
- [dfd-level-0.png](./diagrams/dfd-level-0.png)
- [dfd-level-1.png](./diagrams/dfd-level-1.png)

### Agile (Scrum with XP) Cycle

```mermaid
flowchart LR
  PB["Product Backlog<br/>(user stories)"] --> SP["Sprint Planning"]
  SP --> SB["Sprint Backlog"]
  SB --> SPR
  subgraph SPR["Sprint: ~2 weeks (XP activities)"]
    direction TB
    P1["Planning<br/>(stories, acceptance tests)"] --> D1["Design<br/>(simple design, CRC cards, spike)"]
    D1 --> C1["Coding<br/>(refactoring, continuous integration)"]
    C1 --> T1["Testing<br/>(unit + acceptance tests)"]
  end
  SPR --> INC["Working Increment"]
  INC --> REV["Demo to guide"]
  REV --> RET["Retrospective"]
  RET -->|"feedback becomes new stories"| PB
  DS(("Daily Scrum meeting")) -.-> SPR
```

### Search & Relaxation Activity `[P §6.3.1]`

```mermaid
flowchart TD
  S((Start)) --> A["Shopper enters a search"]
  A --> B["Parse query: brand, category, budget, specs, size"]
  B --> C["Query hybrid index / fetch retailer adapters in parallel"]
  C --> D{"Exact matches?"}
  D -- Yes --> E["Rank by relevance, constraint fit, category & price"]
  E --> F["Show results with each store's delivered cost"]
  D -- No --> G["Relax brand: keep category and budget"]
  G --> H{"Any results?"}
  H -- Yes --> I["Show labeled 'Closest options' with diff badges"]
  H -- No --> J["Relax budget & sort by nearest log2 spec distance"]
  J --> I
  F --> X((End))
  I --> X
```
