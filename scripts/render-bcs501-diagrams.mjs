// Render high-DPI PNG architectural & Agile methodology diagrams via Playwright Chromium.
// Zero CDN dependency: uses self-contained HTML + inline SVG at 2x DPI.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const OUT_DIR = path.resolve('docs/diagrams');

function htmlWrap(title, width, height, svgBody) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${width}px;
    height: ${height}px;
    background: #ffffff;
    font-family: "Segoe UI", Inter, system-ui, -apple-system, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  svg { width: ${width}px; height: ${height}px; display: block; }
  .title { font-size: 16px; font-weight: 700; fill: #0f172a; }
  .subtitle { font-size: 11.5px; fill: #475569; }
  .box { fill: #f8fafc; stroke: #334155; stroke-width: 1.6; rx: 8; }
  .box-accent { fill: #eff6ff; stroke: #1d4ed8; stroke-width: 1.8; rx: 8; }
  .box-green { fill: #ecfdf5; stroke: #047857; stroke-width: 1.8; rx: 8; }
  .box-amber { fill: #fffbeb; stroke: #b45309; stroke-width: 1.7; rx: 8; }
  .cluster { fill: #f1f5f9; stroke: #64748b; stroke-width: 1.6; stroke-dasharray: 6 4; rx: 10; }
  .store { fill: #eef2ff; stroke: #4338ca; stroke-width: 1.6; }
  .circle-node { fill: #f8fafc; stroke: #1d4ed8; stroke-width: 1.8; }
  .lbl { font-size: 12.5px; font-weight: 600; fill: #0f172a; text-anchor: middle; }
  .sub { font-size: 10.5px; font-weight: 400; fill: #475569; text-anchor: middle; }
  .edge { stroke: #334155; stroke-width: 1.6; fill: none; }
  .edge-dash { stroke: #b45309; stroke-width: 1.6; stroke-dasharray: 5 4; fill: none; }
  .edge-lbl { font-size: 10.5px; font-weight: 600; fill: #1e293b; background: #fff; }
</style>
</head>
<body>
<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${title}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#334155" />
    </marker>
    <marker id="arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#b45309" />
    </marker>
  </defs>
  ${svgBody}
</svg>
</body>
</html>`;
}

const DIAGRAMS = [
  {
    file: 'agile-scrum-xp.png',
    width: 1040,
    height: 410,
    html: htmlWrap(
      'Agile (Scrum with XP) development cycle for Price Atlas',
      1040,
      410,
      `
      <rect x="0" y="0" width="1040" height="410" fill="#ffffff" />
      <!-- Header -->
      <text x="520" y="28" class="title" text-anchor="middle">Agile (Scrum with XP) Development Cycle for Price Atlas [P §3.4, §3.5.2]</text>

      <!-- Left Scrum chain -->
      <rect x="26" y="138" width="146" height="58" class="box-accent" />
      <text x="99" y="163" class="lbl">Product Backlog</text>
      <text x="99" y="180" class="sub">(prioritized user stories)</text>

      <rect x="200" y="144" width="112" height="46" class="box" />
      <text x="256" y="171" class="lbl">Sprint Planning</text>

      <rect x="200" y="232" width="112" height="46" class="box" />
      <text x="256" y="259" class="lbl">Sprint Backlog</text>

      <!-- Sprint Subgraph -->
      <rect x="348" y="64" width="280" height="310" class="cluster" />
      <text x="488" y="88" class="lbl">Sprint: ~2 weeks (XP activities)</text>

      <rect x="378" y="106" width="220" height="48" class="box" />
      <text x="488" y="127" class="lbl">1. Planning</text>
      <text x="488" y="143" class="sub">(stories, golden acceptance criteria)</text>

      <rect x="378" y="174" width="220" height="48" class="box" />
      <text x="488" y="195" class="lbl">2. Design</text>
      <text x="488" y="211" class="sub">(simple design, CRC cards, spikes)</text>

      <rect x="378" y="242" width="220" height="48" class="box" />
      <text x="488" y="263" class="lbl">3. Coding</text>
      <text x="488" y="279" class="sub">(refactoring, GitHub Actions CI)</text>

      <rect x="378" y="310" width="220" height="48" class="box" />
      <text x="488" y="331" class="lbl">4. Testing</text>
      <text x="488" y="347" class="sub">(unit + acceptance + Playwright E2E)</text>

      <!-- Daily Scrum pill above sprint -->
      <rect x="664" y="54" width="170" height="40" rx="20" fill="#fffbeb" stroke="#b45309" stroke-width="1.6" />
      <text x="749" y="78" class="lbl">Daily Scrum Standup</text>

      <!-- Right Scrum cadence -->
      <rect x="664" y="144" width="160" height="50" class="box-green" />
      <text x="744" y="166" class="lbl">Working Increment</text>
      <text x="744" y="182" class="sub">(tag &amp; changelog)</text>

      <rect x="854" y="144" width="156" height="50" class="box-accent" />
      <text x="932" y="166" class="lbl">Demo to Guide</text>
      <text x="932" y="182" class="sub">(customer review)</text>

      <rect x="854" y="246" width="156" height="48" class="box-amber" />
      <text x="932" y="268" class="lbl">Retrospective</text>
      <text x="932" y="284" class="sub">(inspect &amp; adapt)</text>

      <!-- Edges -->
      <line x1="172" y1="167" x2="196" y2="167" class="edge" marker-end="url(#arrow)" />
      <line x1="256" y1="190" x2="256" y2="228" class="edge" marker-end="url(#arrow)" />
      <path d="M 312 255 L 330 255 L 330 130 L 344 130" class="edge" marker-end="url(#arrow)" />

      <line x1="488" y1="154" x2="488" y2="170" class="edge" marker-end="url(#arrow)" />
      <line x1="488" y1="222" x2="488" y2="238" class="edge" marker-end="url(#arrow)" />
      <line x1="488" y1="290" x2="488" y2="306" class="edge" marker-end="url(#arrow)" />

      <path d="M 664 74 L 628 74 L 628 112" class="edge-dash" marker-end="url(#arrow-amber)" />
      <path d="M 628 169 L 660 169" class="edge" marker-end="url(#arrow)" />
      <line x1="824" y1="169" x2="850" y2="169" class="edge" marker-end="url(#arrow)" />
      <line x1="932" y1="194" x2="932" y2="242" class="edge" marker-end="url(#arrow)" />

      <!-- Feedback loop back to Product Backlog -->
      <path d="M 932 294 L 932 392 L 99 392 L 99 200" class="edge-dash" marker-end="url(#arrow-amber)" />
      <rect x="370" y="380" width="290" height="20" fill="#ffffff" />
      <text x="515" y="394" class="sub" style="fill:#b45309;font-weight:600">Guide &amp; metric feedback becomes new user stories</text>
      `,
    ),
  },
  {
    file: 'search-activity.png',
    width: 820,
    height: 545,
    html: htmlWrap(
      'Activity diagram of a search [P §6.3.1]',
      820,
      545,
      `
      <rect x="0" y="0" width="820" height="545" fill="#ffffff" />
      <text x="410" y="28" class="title" text-anchor="middle">Search &amp; Recovery Activity Diagram [P §6.3.1]</text>

      <!-- Start Node -->
      <circle cx="240" cy="64" r="11" fill="#0f172a" />

      <rect x="115" y="96" width="250" height="40" class="box" />
      <text x="240" y="121" class="lbl">Shopper enters search query</text>

      <rect x="85" y="158" width="310" height="44" class="box-accent" />
      <text x="240" y="178" class="lbl">Parse query: brand, category, budget,</text>
      <text x="240" y="194" class="sub">RAM/storage specs &amp; normalized dimensions</text>

      <rect x="85" y="224" width="310" height="44" class="box-accent" />
      <text x="240" y="244" class="lbl">Query hybrid index &amp; fetch offers</text>
      <text x="240" y="260" class="sub">(parallel RetailerAdapters with 4s timeout)</text>

      <!-- Diamond 1: Exact matches? -->
      <polygon points="240,288 318,324 240,360 162,324" class="box-amber" />
      <text x="240" y="328" class="lbl">Exact matches?</text>

      <!-- Left branch: Yes -->
      <rect x="44" y="392" width="230" height="48" class="box-green" />
      <text x="159" y="413" class="lbl">Rank by composite score</text>
      <text x="159" y="429" class="sub">(relevance, fit, category, price)</text>

      <!-- Right branch: Relax brand -->
      <rect x="455" y="300" width="290" height="48" class="box-amber" />
      <text x="600" y="321" class="lbl">Relax brand: keep category &amp; budget</text>
      <text x="600" y="337" class="sub">(also isolate over-budget brand offers)</text>

      <!-- Diamond 2: Budget substitutes? -->
      <polygon points="600,372 678,408 600,444 522,408" class="box-amber" />
      <text x="600" y="412" class="lbl">Any in budget?</text>

      <!-- Right lower: Nearest spec -->
      <rect x="455" y="464" width="290" height="42" class="box" />
      <text x="600" y="489" class="lbl">Sort by log2 nearest spec distance</text>

      <!-- Display Output -->
      <rect x="44" y="464" width="280" height="42" class="box-green" />
      <text x="184" y="489" class="lbl">Display labelled groups &amp; diff badges</text>

      <!-- Clean End node below Display box -->
      <circle cx="184" cy="528" r="11" fill="none" stroke="#0f172a" stroke-width="2" />
      <circle cx="184" cy="528" r="6" fill="#0f172a" />

      <!-- Arrows -->
      <line x1="240" y1="75" x2="240" y2="92" class="edge" marker-end="url(#arrow)" />
      <line x1="240" y1="136" x2="240" y2="154" class="edge" marker-end="url(#arrow)" />
      <line x1="240" y1="202" x2="240" y2="220" class="edge" marker-end="url(#arrow)" />
      <line x1="240" y1="268" x2="240" y2="284" class="edge" marker-end="url(#arrow)" />

      <!-- Exact Yes -->
      <path d="M 196 342 L 159 342 L 159 388" class="edge" marker-end="url(#arrow)" />
      <text x="142" y="366" class="edge-lbl">Yes</text>

      <!-- Exact No -->
      <line x1="318" y1="324" x2="451" y2="324" class="edge" marker-end="url(#arrow)" />
      <text x="380" y="316" class="edge-lbl">No</text>

      <line x1="600" y1="348" x2="600" y2="368" class="edge" marker-end="url(#arrow)" />
      <line x1="600" y1="444" x2="600" y2="460" class="edge" marker-end="url(#arrow)" />
      <text x="612" y="456" class="edge-lbl">No</text>

      <path d="M 522 408 L 304 408 L 304 460" class="edge" marker-end="url(#arrow)" />
      <text x="410" y="400" class="edge-lbl">Yes</text>

      <line x1="455" y1="485" x2="328" y2="485" class="edge" marker-end="url(#arrow)" />
      <line x1="159" y1="440" x2="159" y2="460" class="edge" marker-end="url(#arrow)" />
      <line x1="184" y1="506" x2="184" y2="515" class="edge" marker-end="url(#arrow)" />
      `,
    ),
  },
  {
    file: 'dfd-level-0.png',
    width: 820,
    height: 290,
    html: htmlWrap(
      'Context Level 0 Data Flow Diagram [P §7.2]',
      820,
      290,
      `
      <rect x="0" y="0" width="820" height="290" fill="#ffffff" />
      <text x="410" y="28" class="title" text-anchor="middle">Level 0 Context Data Flow Diagram [P §7.2]</text>

      <rect x="34" y="106" width="150" height="62" class="box-accent" />
      <text x="109" y="142" class="lbl">Shopper</text>

      <circle cx="410" cy="148" r="68" class="circle-node" />
      <text x="410" y="136" class="lbl">0.0</text>
      <text x="410" y="155" class="lbl">Price Atlas</text>
      <text x="410" y="172" class="sub">System</text>

      <rect x="636" y="106" width="154" height="62" class="box-amber" />
      <text x="713" y="134" class="lbl">Retailer Sites</text>
      <text x="713" y="151" class="sub">&amp; Feeds / APIs</text>

      <rect x="335" y="228" width="150" height="44" class="box" />
      <text x="410" y="254" class="lbl">Operator / Admin</text>

      <!-- Flows -->
      <line x1="184" y1="124" x2="338" y2="124" class="edge" marker-end="url(#arrow)" />
      <text x="261" y="114" class="edge-lbl" text-anchor="middle">search query, target price</text>

      <line x1="342" y1="168" x2="188" y2="168" class="edge" marker-end="url(#arrow)" />
      <text x="263" y="186" class="edge-lbl" text-anchor="middle">compared results, alerts</text>

      <line x1="478" y1="124" x2="632" y2="124" class="edge" marker-end="url(#arrow)" />
      <text x="555" y="114" class="edge-lbl" text-anchor="middle">product &amp; search checks</text>

      <line x1="636" y1="168" x2="482" y2="168" class="edge" marker-end="url(#arrow)" />
      <text x="558" y="186" class="edge-lbl" text-anchor="middle">verified prices, stock, specs</text>

      <line x1="410" y1="228" x2="410" y2="219" class="edge" marker-end="url(#arrow)" />
      <text x="495" y="218" class="edge-lbl">retailer &amp; anomaly controls</text>
      `,
    ),
  },
  {
    file: 'dfd-level-1.png',
    width: 960,
    height: 468,
    html: htmlWrap(
      'Level 1 Data Flow Diagram [P §7.2]',
      960,
      468,
      `
      <rect x="0" y="0" width="960" height="468" fill="#ffffff" />
      <text x="480" y="28" class="title" text-anchor="middle">Level 1 Data Flow Diagram for Price Atlas [P §7.2]</text>

      <!-- External Entities -->
      <rect x="26" y="114" width="120" height="54" class="box-accent" />
      <text x="86" y="145" class="lbl">Shopper</text>

      <rect x="810" y="114" width="126" height="54" class="box-amber" />
      <text x="873" y="139" class="lbl">Retailers</text>
      <text x="873" y="155" class="sub">(sites &amp; APIs)</text>

      <!-- Processes -->
      <circle cx="250" cy="141" r="46" class="circle-node" />
      <text x="250" y="137" class="lbl">1.0</text>
      <text x="250" y="153" class="sub">Parse query</text>

      <circle cx="465" cy="141" r="46" class="circle-node" />
      <text x="465" y="137" class="lbl">2.0</text>
      <text x="465" y="153" class="sub">Fetch offers</text>

      <circle cx="675" cy="141" r="46" class="circle-node" />
      <text x="675" y="137" class="lbl">3.0</text>
      <text x="675" y="153" class="sub">Match &amp; rank</text>

      <circle cx="465" cy="309" r="46" class="circle-node" />
      <text x="465" y="305" class="lbl">4.0</text>
      <text x="465" y="321" class="sub">Record prices</text>

      <circle cx="250" cy="309" r="46" class="circle-node" />
      <text x="250" y="305" class="lbl">5.0</text>
      <text x="250" y="321" class="sub">Manage alerts</text>

      <!-- Data Stores -->
      <line x1="600" y1="234" x2="760" y2="234" stroke="#334155" stroke-width="2" />
      <line x1="600" y1="270" x2="760" y2="270" stroke="#334155" stroke-width="2" />
      <text x="680" y="257" class="lbl">D1  Products &amp; Index</text>

      <line x1="590" y1="392" x2="760" y2="392" stroke="#334155" stroke-width="2" />
      <line x1="590" y1="428" x2="760" y2="428" stroke="#334155" stroke-width="2" />
      <text x="675" y="415" class="lbl">D2  Price Observations</text>

      <line x1="170" y1="392" x2="340" y2="392" stroke="#334155" stroke-width="2" />
      <line x1="170" y1="428" x2="340" y2="428" stroke="#334155" stroke-width="2" />
      <text x="255" y="415" class="lbl">D3  Watches &amp; Rules</text>

      <!-- Arrows -->
      <line x1="146" y1="141" x2="200" y2="141" class="edge" marker-end="url(#arrow)" />
      <text x="173" y="130" class="sub">raw text</text>

      <line x1="296" y1="141" x2="415" y2="141" class="edge" marker-end="url(#arrow)" />
      <text x="355" y="130" class="sub">structured query</text>

      <line x1="511" y1="141" x2="625" y2="141" class="edge" marker-end="url(#arrow)" />
      <text x="568" y="130" class="sub">raw offers</text>

      <!-- Clear overhead arc between 2.0 and Retailers -->
      <path d="M 485 98 C 565 44, 755 44, 835 110" class="edge" marker-end="url(#arrow)" />
      <path d="M 806 164 C 735 204, 585 204, 505 164" class="edge" marker-end="url(#arrow)" />

      <!-- 3.0 ranked results to Shopper -->
      <path d="M 675 95 L 675 56 L 86 56 L 86 110" class="edge" marker-end="url(#arrow)" />
      <text x="360" y="49" class="edge-lbl" text-anchor="middle">ranked alternatives &amp; comparisons</text>

      <!-- D1 <-> 3.0 & 4.0 -->
      <line x1="675" y1="234" x2="675" y2="191" class="edge" marker-end="url(#arrow)" />
      <path d="M 511 299 L 600 252" class="edge" marker-end="url(#arrow)" />

      <!-- 2.0 -> 4.0 -> D2 -->
      <line x1="465" y1="187" x2="465" y2="259" class="edge" marker-end="url(#arrow)" />
      <text x="415" y="227" class="sub">verified prices</text>

      <path d="M 495 344 L 586 406" class="edge" marker-end="url(#arrow)" />
      <line x1="590" y1="410" x2="298" y2="322" class="edge" marker-end="url(#arrow)" />
      <text x="450" y="386" class="sub">latest offers</text>

      <!-- Shopper <-> 5.0 <-> D3 -->
      <path d="M 86 168 L 86 309 L 200 309" class="edge" marker-end="url(#arrow)" />
      <text x="142" y="298" class="sub">target price</text>

      <line x1="250" y1="355" x2="250" y2="388" class="edge" marker-end="url(#arrow)" />
      <path d="M 225 269 L 116 172" class="edge" marker-end="url(#arrow)" />
      <text x="132" y="229" class="sub">price alert</text>
      `,
    ),
  },
];

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const d of DIAGRAMS) {
      const context = await browser.newContext({
        viewport: { width: d.width, height: d.height },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await page.setContent(d.html, { waitUntil: 'load' });
      const outPath = path.join(OUT_DIR, d.file);
      await page.screenshot({ path: outPath });
      await context.close();
      console.log(`Rendered ${outPath}`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
