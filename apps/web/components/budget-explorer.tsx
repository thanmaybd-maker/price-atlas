'use client';
import { useEffect, useRef, useState } from 'react';
import { money } from '@domain/index';
import type { BudgetExplorerStep } from '../../../packages/domain/relaxation';

const BARS = 32;

/** "What if my budget moves?", drawn from the real prices behind this search. */
export function BudgetExplorer({
  prices,
  steps,
  budgetPaise,
  onSelectBudget,
}: {
  /** Every match's known price with the budget lifted, lowest first, in paise. */
  prices: number[];
  steps: BudgetExplorerStep[];
  budgetPaise: number;
  onSelectBudget: (rupees: number) => void;
}) {
  const [draft, setDraft] = useState(budgetPaise);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => setDraft(budgetPaise), [budgetPaise]);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!steps.length) return null;

  // One ₹2 lakh item would squash every bar, so the axis stops soon after most prices.
  const most = prices[Math.min(prices.length - 1, Math.floor(prices.length * 0.9))] ?? 0;
  const top = Math.max(budgetPaise * 1.6, Math.min(most * 1.1, budgetPaise * 4));
  const bars = Array.from({ length: BARS }, () => 0);
  let beyond = 0;
  for (const paise of prices) {
    const bar = Math.floor((paise / top) * BARS);
    if (bar < BARS) bars[bar]++;
    else beyond++;
  }
  const tallest = Math.max(1, ...bars);
  const within = (paise: number) => prices.filter((p) => p <= paise).length;
  const now = within(draft);
  const next = steps.find((s) => s.budgetPaise > budgetPaise && s.count > within(budgetPaise));
  const gain = next ? next.count - within(budgetPaise) : 0;

  function drag(rupees: number) {
    setDraft(rupees * 100);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onSelectBudget(rupees), 350);
  }

  return (
    <section className="budget-explorer" aria-label="Budget explorer">
      <div className="budget-explorer-head">
        <div>
          <span className="eyebrow">Budget explorer</span>
          <h3 aria-live="polite">
            {now} of {prices.length} {prices.length === 1 ? 'match costs' : 'matches cost'}{' '}
            {money(draft)} or less
          </h3>
        </div>
        {next && gain > 0 && (
          <button
            type="button"
            className="budget-nudge"
            onClick={() => onSelectBudget(Math.round(next.budgetPaise / 100))}
          >
            {money(next.budgetPaise - budgetPaise)} more shows <strong>{gain} more</strong>
          </button>
        )}
      </div>

      <div className="budget-chart">
        <div className="budget-bars" aria-hidden="true">
          {bars.map((count, i) => (
            <i
              key={i}
              className={((i + 0.5) / BARS) * top <= draft ? 'in' : ''}
              style={{ height: count ? `${12 + (count / tallest) * 88}%` : '3px' }}
            />
          ))}
        </div>
        <input
          type="range"
          min={500}
          max={Math.round(top / 100)}
          step={top > 5_000_000 ? 1000 : top > 1_000_000 ? 500 : 100}
          value={Math.round(draft / 100)}
          aria-label="Budget in rupees"
          aria-valuetext={`${money(draft)}, ${now} matches`}
          onChange={(e) => drag(Number(e.target.value))}
        />
        <div className="budget-axis" aria-hidden="true">
          <span>₹0</span>
          <span>
            {money(Math.round(top / 100_000) * 100_000)}
            {beyond > 0 ? ` · ${beyond} cost more` : ''}
          </span>
        </div>
      </div>

      <div className="budget-buckets">
        {steps.map((step) => {
          const active = step.budgetPaise === budgetPaise;
          return (
            <button
              key={step.budgetPaise}
              type="button"
              className={`budget-bucket-chip ${active ? 'active' : ''}`}
              aria-pressed={active}
              onClick={() => onSelectBudget(Math.round(step.budgetPaise / 100))}
            >
              <strong>Up to {step.label}</strong>
              <span>
                {step.count} {step.count === 1 ? 'option' : 'options'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
