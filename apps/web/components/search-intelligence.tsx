'use client';
import { AlertTriangle, Bell, Check, Ruler, Sparkles, X } from 'lucide-react';
import { money } from '@domain/index';
import type { SearchDecision } from '../../../packages/domain/relaxation';
import { formatDimension, type DimUnit } from '../../../packages/domain/dimensions';
import { categoryLabels } from '../../../packages/domain/categories';

export function SearchIntelligence({
  rawQuery,
  decision,
  mustFit,
  onSelectQuery,
  onToggleUnit,
  onToggleMustFit,
  onClearBudget,
  onWatchSearch,
}: {
  rawQuery: string;
  decision: SearchDecision;
  mustFit: boolean;
  onSelectQuery: (query: string) => void;
  onToggleUnit: (unit: DimUnit) => void;
  onToggleMustFit: () => void;
  onClearBudget?: () => void;
  onWatchSearch?: () => void;
}) {
  const { intent, interpreted, dimension, impossibleSpec, disambiguation } = decision;
  const hasPills =
    Boolean(interpreted.brand) ||
    Boolean(interpreted.ramGB) ||
    Boolean(interpreted.storageGB) ||
    intent.maxPaise != null ||
    intent.minPaise != null ||
    Boolean(intent.rankingMode && intent.rankingMode !== 'default') ||
    Boolean(intent.category) ||
    Boolean(dimension);

  if (!rawQuery.trim() || (!hasPills && !impossibleSpec && !disambiguation)) return null;

  const altUnit: DimUnit = dimension?.unit === 'ft' ? 'in' : 'ft';
  const activeBrand = interpreted.brand;

  function removeQueryTerm(pattern: RegExp) {
    const next = rawQuery.replace(pattern, ' ').replace(/\s+/g, ' ').trim();
    onSelectQuery(next || interpreted.productType || '');
  }

  return (
    <section className="search-intel" aria-label="Search interpretation and refinements">
      {hasPills && (
        <div className="intel-pills">
          {intent.category && (
            <span className="intel-pill">
              Category: <strong>{categoryLabels[intent.category]}</strong>
            </span>
          )}
          {activeBrand && (
            <span className="intel-pill">
              Brand: <strong>{activeBrand}</strong>
              <button
                type="button"
                className="intel-pill-x"
                aria-label={`Remove brand ${activeBrand}`}
                onClick={() => removeQueryTerm(new RegExp(`\\b${activeBrand}\\b`, 'ig'))}
              >
                <X size={12} />
              </button>
            </span>
          )}
          {interpreted.ramGB && (
            <span className="intel-pill">
              RAM: <strong>{interpreted.ramGB} GB</strong>
              <button
                type="button"
                className="intel-pill-x"
                aria-label="Remove RAM requirement"
                onClick={() => removeQueryTerm(/\b\d+\s*(?:gb|tb)\s*(?:of\s*)?(?:ram|memory)\b/gi)}
              >
                <X size={12} />
              </button>
            </span>
          )}
          {interpreted.storageGB && (
            <span className="intel-pill">
              Storage:{' '}
              <strong>
                {interpreted.storageGB >= 1024
                  ? `${interpreted.storageGB / 1024} TB`
                  : `${interpreted.storageGB} GB`}
              </strong>
              <button
                type="button"
                className="intel-pill-x"
                aria-label="Remove storage requirement"
                onClick={() =>
                  removeQueryTerm(/\b\d+\s*(?:gb|tb)\s*(?:of\s*)?(?:storage|rom|ssd|hdd)\b/gi)
                }
              >
                <X size={12} />
              </button>
            </span>
          )}
          {intent.maxPaise != null && (
            <span className="intel-pill">
              Up to <strong>{money(intent.maxPaise)}</strong>
              {onClearBudget && (
                <button
                  type="button"
                  className="intel-pill-x"
                  aria-label="Clear budget constraint"
                  onClick={onClearBudget}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          )}
          {intent.minPaise != null && (
            <span className="intel-pill">
              Min <strong>{money(intent.minPaise)}</strong>
            </span>
          )}
          {intent.rankingMode && intent.rankingMode !== 'default' && (
            <span className="intel-pill">
              Mode:{' '}
              <strong>
                {intent.rankingMode === 'cheapest'
                  ? 'Lowest verified price'
                  : intent.rankingMode === 'cheapest-and-best'
                    ? 'Cheapest + Best Value'
                    : 'Best overall fit'}
              </strong>
            </span>
          )}
          {/* While we still ask what kind of thing it is, the unit is an open question too. */}
          {dimension && !disambiguation && (
            <>
              <span className="intel-pill">
                <Ruler size={12} />
                Size: <strong>{formatDimension(dimension)}</strong>
              </span>
              {!dimension.unitExplicit && (
                <button
                  type="button"
                  className="intel-action-pill"
                  onClick={() => onToggleUnit(altUnit)}
                >
                  Switch to {dimension.displayA} × {dimension.displayB} {altUnit}
                </button>
              )}
              <button
                type="button"
                className={`intel-action-pill ${mustFit ? 'active' : ''}`}
                aria-pressed={mustFit}
                onClick={onToggleMustFit}
              >
                {mustFit && <Check size={12} />} Must fit max size
              </button>
            </>
          )}
          {onWatchSearch && decision.canWatchSearch && (
            <button type="button" className="intel-action-pill" onClick={onWatchSearch}>
              <Bell size={12} /> Watch this search
            </button>
          )}
        </div>
      )}

      {interpreted.ambiguousNumbers.length > 0 && !disambiguation && (
        <div className="intel-alert" role="status">
          <div className="intel-alert-head">
            <Sparkles size={15} />
            <strong>{interpreted.ambiguousNumbers[0].heading}</strong>
          </div>
          <div className="intel-chips">
            {interpreted.ambiguousNumbers[0].choices.map((opt) => (
              <button
                key={opt.query}
                type="button"
                className="intel-chip"
                title={opt.meaning}
                onClick={() => onSelectQuery(opt.query)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {impossibleSpec && (
        <div className="intel-alert" role="status">
          <div className="intel-alert-head">
            <AlertTriangle size={16} />
            <strong>Unusual specification detected ({impossibleSpec.raw})</strong>
          </div>
          <p>{impossibleSpec.reason}</p>
          <div className="intel-chips">
            {impossibleSpec.suggestedRewrites.map((rw) => (
              <button
                key={rw.query}
                type="button"
                className="intel-chip"
                onClick={() => onSelectQuery(rw.query)}
              >
                {rw.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {disambiguation && (
        <div className="intel-disambig">
          <div className="intel-disambig-head">
            <Sparkles size={15} />
            <strong>{disambiguation.heading}</strong>
          </div>
          {disambiguation.note && <p className="intel-note">{disambiguation.note}</p>}
          <div className="intel-chips">
            {disambiguation.chips
              .filter((chip) => !chip.unitOverride)
              .map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="intel-chip"
                  title={chip.reason}
                  onClick={() => onSelectQuery(chip.query)}
                >
                  {chip.label}
                </button>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}
