'use client';
import { SlidersHorizontal } from 'lucide-react';
import { money } from '@domain/index';
import type { BudgetExplorerStep } from '../../../packages/domain/relaxation';

export function BudgetExplorer({
  steps,
  activeBudgetPaise,
  onSelectBudget,
}: {
  steps?: BudgetExplorerStep[];
  activeBudgetPaise?: number | null;
  onSelectBudget: (rupees: number) => void;
}) {
  if (!steps || !steps.length) return null;

  const sorted = [...steps].sort((a, b) => a.budgetPaise - b.budgetPaise);
  const currentPaise = activeBudgetPaise || sorted[0].budgetPaise;
  const minBucket = sorted[0].budgetPaise;
  const maxBucket = sorted[sorted.length - 1].budgetPaise;
  const activeStep = sorted.find((b) => b.budgetPaise >= currentPaise) || sorted[sorted.length - 1];

  const lowerRupees = Math.max(500, Math.round((currentPaise - 50000) / 100));
  const higherRupees = Math.round((currentPaise + 50000) / 100);

  return (
    <section
      className="budget-explorer"
      aria-label="Budget optimizer and price difference explorer"
    >
      <div className="budget-explorer-head">
        <div>
          <span className="eyebrow">BUDGET EXPLORER · WHAT IF YOU ADJUST YOUR BUDGET?</span>
          <h3>
            At {activeStep.label}: {activeStep.count}{' '}
            {activeStep.count === 1 ? 'option' : 'options'} available ({activeStep.deltaLabel})
          </h3>
        </div>
        <div className="budget-delta-pills">
          {currentPaise > 50000 && (
            <button
              type="button"
              className="outline-button"
              onClick={() => onSelectBudget(lowerRupees)}
            >
              −₹500 ({money(lowerRupees * 100)})
            </button>
          )}
          <button
            type="button"
            className="outline-button"
            onClick={() => onSelectBudget(higherRupees)}
          >
            +₹500 ({money(higherRupees * 100)})
          </button>
        </div>
      </div>

      <div className="budget-slider-row">
        <SlidersHorizontal size={16} />
        <span className="budget-bound">{money(minBucket)}</span>
        <input
          type="range"
          min={Math.round(minBucket / 100)}
          max={Math.round(maxBucket / 100)}
          step={250}
          value={Math.min(
            Math.round(maxBucket / 100),
            Math.max(Math.round(minBucket / 100), Math.round(currentPaise / 100)),
          )}
          aria-label="Adjust target budget in rupees"
          onChange={(e) => onSelectBudget(Number(e.target.value))}
        />
        <span className="budget-bound">{money(maxBucket)}</span>
      </div>

      <div className="budget-buckets">
        {sorted.map((bucket) => {
          const rupees = Math.round(bucket.budgetPaise / 100);
          const isActive = activeStep.budgetPaise === bucket.budgetPaise;
          return (
            <button
              key={bucket.budgetPaise}
              type="button"
              className={`budget-bucket-chip ${isActive ? 'active' : ''}`}
              aria-pressed={isActive}
              onClick={() => onSelectBudget(rupees)}
            >
              <strong>{bucket.label}</strong>
              <span>
                {bucket.count} {bucket.count === 1 ? 'option' : 'options'} · {bucket.deltaLabel}
              </span>
              {bucket.highlights[0] && <em>{bucket.highlights[0].slice(0, 32)}</em>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
