'use client';
import { useState } from 'react';
import { Globe, Ruler, ShieldCheck, SlidersHorizontal, Smartphone, X } from 'lucide-react';
import { money, STORE_NAMES } from '@domain/index';
import type { DimUnit } from '../../../packages/domain/dimensions';
import { retailers } from '../../../packages/domain/retailer-registry';

export function FilterSidebar({
  demo,
  category,
  searchText,
  searchStore,
  brand,
  sort,
  selectedMax,
  budgetSteps,
  budgetCount,
  brandOptions,
  brandPoolCount,
  storePoolCount,
  storeCount,
  resultSummary,
  filtersActive,
  budgetBasis,
  phoneFilter,
  includeInternational,
  dimUnit,
  mustFit,
  hasDimension,
  onNavigateFilter,
  onClearFilters,
  onPhoneFilterChange,
}: {
  demo: boolean;
  category: string;
  searchText: string;
  searchStore: string;
  brand: string;
  sort: string;
  selectedMax: number;
  budgetSteps: number[];
  budgetCount: (rupees: number) => number;
  brandOptions: readonly (readonly [string, number])[];
  brandPoolCount: number;
  storePoolCount: number;
  storeCount: (store: string) => number;
  resultSummary: string;
  filtersActive: boolean;
  budgetBasis: 'item' | 'delivered';
  phoneFilter: 'all' | 'smartphone' | 'feature-phone' | '4g' | 'dual-sim';
  includeInternational: boolean;
  dimUnit?: DimUnit;
  mustFit: boolean;
  hasDimension: boolean;
  onNavigateFilter: (key: string, value: string) => void;
  onClearFilters: () => void;
  onPhoneFilterChange: (next: 'all' | 'smartphone' | 'feature-phone' | '4g' | 'dual-sim') => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const showPhoneControls =
    category === 'phones' ||
    /\b(?:mobile|mobiles|phone|phones|smartphone|feature|keypad)\b/i.test(searchText);

  const featuredRetailers = STORE_NAMES.filter(
    (s) =>
      (!retailers[s]?.international || includeInternational) &&
      (!retailers[s]?.agent || storeCount(s) > 0),
  );

  const extra = [
    budgetBasis === 'delivered',
    phoneFilter !== 'all',
    includeInternational,
    mustFit,
  ].filter(Boolean).length;
  const subRow = (
    <details className="more-filters">
      <summary>More filters{extra ? ` (${extra})` : ''}</summary>
    <div
      className="filter-sub-row quick-segment-row"
      role="group"
      aria-label="Search precision and budget mode"
    >
      <div className="basis-toggle" role="group" aria-label="Budget basis">
        <button
          type="button"
          className={`sub-chip ${budgetBasis === 'item' ? 'active' : ''}`}
          aria-pressed={budgetBasis === 'item'}
          onClick={() => onNavigateFilter('budgetBasis', '')}
        >
          <ShieldCheck size={13} /> Budget for the item
        </button>
        <button
          type="button"
          className={`sub-chip ${budgetBasis === 'delivered' ? 'active' : ''}`}
          aria-pressed={budgetBasis === 'delivered'}
          onClick={() => onNavigateFilter('budgetBasis', 'delivered')}
        >
          Budget with delivery
        </button>
      </div>

      {showPhoneControls && (
        <div className="phone-filter-chips" role="group" aria-label="Phone segment filter">
          {(
            [
              ['all', 'All phones'],
              ['smartphone', 'Smartphones'],
              ['feature-phone', 'Feature phones'],
              ['4g', '4G'],
              ['dual-sim', 'Dual SIM'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`sub-chip ${phoneFilter === key ? 'active' : ''}`}
              aria-pressed={phoneFilter === key}
              onClick={() => onPhoneFilterChange(key)}
            >
              <Smartphone size={12} /> {label}
            </button>
          ))}
        </div>
      )}

      {hasDimension && (
        <div className="dim-filter-chips" role="group" aria-label="Measurement units">
          {(['ft', 'in', 'cm'] as DimUnit[]).map((u) => (
            <button
              key={u}
              type="button"
              className={`sub-chip ${dimUnit === u ? 'active' : ''}`}
              onClick={() => onNavigateFilter('unit', u)}
            >
              <Ruler size={12} /> {u}
            </button>
          ))}
          <button
            type="button"
            className={`sub-chip ${mustFit ? 'active' : ''}`}
            aria-pressed={mustFit}
            onClick={() => onNavigateFilter('fit', mustFit ? '' : '1')}
          >
            Must fit space
          </button>
        </div>
      )}

      <button
        type="button"
        className={`sub-chip ${includeInternational ? 'active' : ''}`}
        aria-pressed={includeInternational}
        onClick={() => onNavigateFilter('intl', includeInternational ? '' : '1')}
      >
        <Globe size={12} />{' '}
        Stores outside India
      </button>
    </div>
    </details>
  );

  const coreSelects = (
    <div className="filter-controls-stack">
      <div className="filter-bar">
        <div className="filter-controls">
          <SlidersHorizontal size={18} />
          {!demo && (
            <>
              <label className="sr-only" htmlFor="retailer">
                Retailer
              </label>
              <select
                id="retailer"
                value={searchStore}
                onChange={(e) =>
                  onNavigateFilter('store', e.target.value === 'all' ? '' : e.target.value)
                }
              >
                <option value="all">All stores ({storePoolCount})</option>
                {featuredRetailers.map((store) => (
                  <option key={store} value={store}>
                    {store} ({storeCount(store)})
                  </option>
                ))}
              </select>
            </>
          )}
          <label className="sr-only" htmlFor="brand">
            Brand
          </label>
          <select
            id="brand"
            value={brand}
            onChange={(e) => onNavigateFilter('brand', e.target.value)}
          >
            <option value="">All brands ({brandPoolCount})</option>
            {brandOptions.map(([name, count]) => (
              <option key={name} value={name}>
                {name} ({count})
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="budget">
            Budget
          </label>
          <select
            id="budget"
            value={selectedMax || ''}
            onChange={(e) => onNavigateFilter('max', e.target.value || (selectedMax ? '0' : ''))}
          >
            <option value="">Any budget</option>
            {budgetSteps.map((rupees) => (
              <option key={rupees} value={rupees}>
                Under {money(rupees * 100)} ({budgetCount(rupees)})
              </option>
            ))}
          </select>
          <span aria-live="polite" className="filter-result-summary">
            {resultSummary}
          </span>
          {filtersActive && (
            <button type="button" className="clear-filters" onClick={onClearFilters}>
              Clear filters
            </button>
          )}
        </div>
        <label className="sort-label">
          Sort by{' '}
          <select value={sort} onChange={(e) => onNavigateFilter('sort', e.target.value)}>
            <option value="recommended">Recommended</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
          </select>
        </label>
      </div>
    </div>
  );

  return (
    <div className="filter-shell">
      <div className="mobile-filter-trigger-row">
        <button
          type="button"
          className="outline-button mobile-filter-btn"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
        >
          <SlidersHorizontal size={16} /> Filters &amp; budget
        </button>
        <span className="filter-result-summary mobile-summary">{resultSummary}</span>
      </div>

      <div className="desktop-filter-body">{coreSelects}</div>
      {subRow}

      {mobileOpen && (
        <div
          className="mobile-filter-sheet-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div
            className="mobile-filter-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Search filters"
          >
            <div className="mobile-sheet-head">
              <strong>Filters &amp; budget mode</strong>
              <button
                type="button"
                className="icon-button"
                aria-label="Close filters"
                onClick={() => setMobileOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            {coreSelects}
            <button
              type="button"
              className="primary full-width"
              onClick={() => setMobileOpen(false)}
            >
              Apply filters
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
