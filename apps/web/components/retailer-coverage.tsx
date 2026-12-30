'use client';
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';

type RetailerCapability = {
  store: string;
  verifiedPrices: boolean;
  history: boolean;
  alerts: boolean;
  quoteOnly: boolean;
  international: boolean;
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
        <h2>The shops</h2>
        <p className="muted">
          A price counts only when it was read on the shop’s own page. Shops that sell on request
          show a link instead.
        </p>
      </div>
      <div className="table-scroll">
        <table className="retailer-cap-table">
          <thead>
            <tr>
              <th>Shop</th>
              <th>Prices</th>
              <th>History and alerts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.store}>
                <td>
                  <strong>{r.store}</strong>
                  {r.international && <span className="cap-tag intl">Outside India</span>}
                  {r.quoteOnly && <span className="cap-tag quote">Price on request</span>}
                </td>
                <td>{r.verifiedPrices ? <Check size={16} aria-label="Yes" /> : 'Link only'}</td>
                <td>{r.history && r.alerts ? <Check size={16} aria-label="Yes" /> : 'No'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
