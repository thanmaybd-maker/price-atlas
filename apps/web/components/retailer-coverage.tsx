'use client';
import { useEffect, useState } from 'react';
import { Check, ExternalLink, Globe, ShieldAlert } from 'lucide-react';

type RetailerCapability = {
  name: string;
  searchLinks: boolean;
  verifiedPrices: boolean;
  priceHistory: boolean;
  alerts: boolean;
  quoteOnly: boolean;
  international: boolean;
  statusLabel: string;
};

export function RetailerCoverage() {
  const [rows, setRows] = useState<RetailerCapability[]>([]);

  useEffect(() => {
    fetch('/api/v1/retailers')
      .then((r) => (r.ok ? r.json() : { retailers: [] }))
      .then((d) => setRows(Array.isArray(d.retailers) ? d.retailers : []))
      .catch(() => {});
  }, []);

  if (!rows.length) return null;

  return (
    <section
      id="retailers"
      className="retailer-coverage"
      aria-label="Retailer capabilities and integration status"
    >
      <div className="retailer-coverage-head">
        <p className="eyebrow">RETAILER NETWORK · {rows.length} INTEGRATIONS</p>
        <h2>Verified comparisons vs quote &amp; search-link sources</h2>
        <p className="muted">
          Only retailers with authorized product parsing count toward verified price comparisons.
          Enterprise quote sites and international shippers are labeled separately.
        </p>
      </div>
      <div className="table-scroll">
        <table className="retailer-cap-table">
          <thead>
            <tr>
              <th>Retailer</th>
              <th>Status</th>
              <th>Verified Prices</th>
              <th>History &amp; Alerts</th>
              <th>Search Links</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>
                  <strong>{r.name}</strong>
                  {r.international && (
                    <span className="cap-tag intl">
                      <Globe size={11} /> International
                    </span>
                  )}
                  {r.quoteOnly && (
                    <span className="cap-tag quote">
                      <ShieldAlert size={11} /> Quote / Config
                    </span>
                  )}
                </td>
                <td>{r.statusLabel}</td>
                <td>{r.verifiedPrices ? <Check size={15} /> : 'Link only'}</td>
                <td>{r.priceHistory && r.alerts ? <Check size={15} /> : '—'}</td>
                <td>{r.searchLinks ? <ExternalLink size={14} /> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
