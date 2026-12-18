'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Share2, ShoppingBag, X } from 'lucide-react';
import { money, type Product } from '@domain/index';

export function CompareTray({
  compare,
  products,
  visible,
  onRemove,
}: {
  compare: string[];
  products: Product[];
  visible: boolean;
  onRemove: (id: string) => void;
}) {
  if (!visible || !compare.length) return null;
  return (
    <div className="compare-tray">
      <div className="compare-tray-items">
        <span className="compare-count">{compare.length}</span>
        <span>in your comparison</span>
        <div className="compare-mini-names">
          {compare.map((id) => {
            const name = products.find((p) => p.id === id)?.name || 'Saved item';
            return (
              <span key={id}>
                {name}
                <button aria-label={`Remove ${name} from comparison`} onClick={() => onRemove(id)}>
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      </div>
      <Link prefetch={false} href={`/compare?items=${compare.join(',')}`} className="primary">
        Compare now <ArrowRight size={16} />
      </Link>
    </div>
  );
}

type BasketPlanResult = {
  bestSingleStore: {
    store?: string;
    totalKnownPaise: number;
    coveredCount: number;
    missingProductIds: string[];
    hasUnknownShipping: boolean;
  } | null;
  optimalSplit: {
    totalKnownPaise: number;
    coveredCount: number;
    hasUnknownShipping: boolean;
    lines: { productName: string; store: string; lineTotalPaise: number | null }[];
  } | null;
  recommended: 'single-store' | 'split-stores' | 'partial';
  savingsPaise: number;
  explanation: string;
};

export function CompareToolsBar({
  selected,
  query,
  onNotify,
}: {
  selected: Product[];
  query?: string;
  onNotify: (msg: string) => void;
}) {
  const [shareUrl, setShareUrl] = useState('');
  const [sharing, setSharing] = useState(false);
  const [basket, setBasket] = useState<BasketPlanResult | null>(null);
  const [optimizing, setOptimizing] = useState(false);

  if (!selected.length) return null;

  async function createShortlist() {
    setSharing(true);
    try {
      const res = await fetch('/api/v1/shortlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: query ? `Shortlist: ${query}` : `${selected[0].name} comparison`,
          query,
          productIds: selected.map((p) => p.id),
        }),
      });
      const data = await res.json();
      if (data.url) {
        const fullUrl = `${location.origin}${data.url}`;
        setShareUrl(data.url);
        await navigator.clipboard?.writeText(fullUrl).catch(() => {});
        onNotify('Shareable shortlist link created and copied.');
      }
    } catch {
      onNotify('Could not create shortlist link right now.');
    } finally {
      setSharing(false);
    }
  }

  async function runBasketOptimizer() {
    setOptimizing(true);
    try {
      const res = await fetch('/api/v1/basket-optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: selected.map((p) => ({ productId: p.id, qty: 1 })),
        }),
      });
      if (res.ok) setBasket(await res.json());
    } finally {
      setOptimizing(false);
    }
  }

  return (
    <div className="compare-tools-bar">
      <div className="compare-tools-actions">
        <button
          type="button"
          className="outline-button"
          disabled={sharing}
          onClick={() => void createShortlist()}
        >
          {shareUrl ? <Check size={15} /> : <Share2 size={15} />}
          {sharing ? 'Creating shortlist…' : 'Create shareable shortlist'}
        </button>
        {selected.length >= 2 && (
          <button
            type="button"
            className="outline-button"
            disabled={optimizing}
            onClick={() => void runBasketOptimizer()}
          >
            <ShoppingBag size={15} />
            {optimizing ? 'Calculating basket…' : 'Optimize multi-item basket'}
          </button>
        )}
        {shareUrl && (
          <Link prefetch={false} href={shareUrl} className="text-link">
            Open shared shortlist ({shareUrl})
          </Link>
        )}
      </div>

      {basket && (
        <div className="basket-optimizer-card" role="region" aria-label="Basket optimizer result">
          <strong>Basket Cost Verdict: {basket.explanation}</strong>
          <div className="basket-plans-grid">
            {basket.bestSingleStore && (
              <div className="basket-plan-box">
                <span className="eyebrow">SINGLE STORE ({basket.bestSingleStore.store})</span>
                <strong>{money(basket.bestSingleStore.totalKnownPaise)}</strong>
                <span className="muted small">
                  Covers {basket.bestSingleStore.coveredCount} item(s)
                  {basket.bestSingleStore.hasUnknownShipping ? ' · shipping unconfirmed on 1+' : ''}
                </span>
              </div>
            )}
            {basket.optimalSplit && (
              <div className="basket-plan-box">
                <span className="eyebrow">SPLIT ACROSS BEST STORES</span>
                <strong>{money(basket.optimalSplit.totalKnownPaise)}</strong>
                <span className="muted small">
                  {basket.optimalSplit.lines.map((l) => `${l.store}`).join(' + ')}
                  {basket.savingsPaise > 0 ? ` · Saves ${money(basket.savingsPaise)}` : ''}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
