'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, Search, Trash2 } from 'lucide-react';
import { money } from '@domain/index';

type SavedSearchItem = {
  id: string;
  query: string;
  maxPaise: number | null;
  constraints: Record<string, unknown>;
  createdAt: number;
};

export function SavedSearchesPanel({
  signedIn,
  onRequireAuth,
}: {
  signedIn: boolean;
  onRequireAuth: () => void;
}) {
  const [items, setItems] = useState<SavedSearchItem[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    setBusy(true);
    fetch('/api/v1/saved-searches')
      .then((r) => (r.ok ? r.json() : { savedSearches: [] }))
      .then((d) => setItems(Array.isArray(d.savedSearches) ? d.savedSearches : []))
      .catch(() => {})
      .finally(() => setBusy(false));
  }, [signedIn]);

  async function remove(id: string) {
    await fetch(`/api/v1/saved-searches/${id}`, { method: 'DELETE' });
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  return (
    <section className="saved-searches-panel" aria-label="Requirement-based saved searches">
      <div className="saved-searches-head">
        <div>
          <p className="eyebrow">SMART SEARCH ALERTS</p>
          <h3>Watched requirements</h3>
        </div>
        <Bell size={18} />
      </div>
      {!signedIn ? (
        <div className="saved-searches-empty">
          <p className="muted small">
            Watch requirement searches like &ldquo;16 GB laptop under ₹40,000&rdquo; or &ldquo;Sony
            mobiles under ₹2,000&rdquo;.
          </p>
          <button type="button" className="outline-button" onClick={onRequireAuth}>
            Sign in to watch searches
          </button>
        </div>
      ) : busy ? (
        <p className="muted small">Loading saved search watches…</p>
      ) : !items.length ? (
        <p className="muted small">
          No watched searches yet. Click &ldquo;Watch this search&rdquo; on any search results page.
        </p>
      ) : (
        <ul className="saved-search-list">
          {items.map((item) => (
            <li key={item.id} className="saved-search-row">
              <div>
                <Link
                  prefetch={false}
                  href={`/search?q=${encodeURIComponent(item.query)}`}
                  className="saved-search-link"
                >
                  <Search size={14} /> <strong>{item.query}</strong>
                </Link>
                <span className="muted small">
                  {item.maxPaise ? `Budget ≤ ${money(item.maxPaise)} · ` : ''}
                  Added {new Date(item.createdAt).toLocaleDateString('en-IN')}
                </span>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove saved search ${item.query}`}
                onClick={() => void remove(item.id)}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
