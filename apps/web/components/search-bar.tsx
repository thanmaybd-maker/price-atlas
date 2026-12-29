'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Camera, Link2, Loader2, Search, X } from 'lucide-react';
import { money, type Category, type Product } from '@domain/index';

type Suggestion = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: Category;
  minPaise: number | null;
};

export function SearchBar({
  hero = false,
  query,
  setQuery,
  search,
  products,
  onVisualResults,
}: {
  hero?: boolean;
  query: string;
  setQuery: (value: string) => void;
  search: (e: FormEvent) => void;
  products: Product[];
  onVisualResults?: (hint: string, matches: { product: Product; reason: string }[]) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [hintText, setHintText] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [visualOpen, setVisualOpen] = useState(false);
  const [visualHint, setVisualHint] = useState('');
  const [visualBusy, setVisualBusy] = useState(false);
  const [visualStatus, setVisualStatus] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevQueryRef = useRef(query);

  useEffect(() => {
    // Sync external updates (URL change, chip removal) while preserving pre-hydration input.
    if (inputRef.current) {
      if (prevQueryRef.current === query) {
        if (inputRef.current.value && !query) {
          setQuery(inputRef.current.value);
        }
      } else if (inputRef.current.value !== query) {
        inputRef.current.value = query;
      }
    }
    prevQueryRef.current = query;
  }, [query, setQuery]);

  const isUrl = /^https?:\/\//i.test(query.trim());

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2 || isUrl) {
      setSuggestions([]);
      setHintText('');
      return;
    }
    const timer = setTimeout(() => {
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setBusy(true);
      fetch(`/api/v1/autocomplete?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data || ctrl.signal.aborted) return;
          setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
          const interp = data.interpreted;
          const parts: string[] = [];
          if (interp?.productType) parts.push(interp.productType.replace(/-/g, ' '));
          if (interp?.brand) parts.push(interp.brand);
          if (interp?.maxPaise) parts.push(`under ${money(interp.maxPaise)}`);
          if (interp?.dimension)
            parts.push(
              `${interp.dimension.displayA} × ${interp.dimension.displayB} ${interp.dimension.unit}`,
            );
          setHintText(parts.length ? `Understood: ${parts.join(' · ')}` : '');
          setActiveIndex(-1);
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setBusy(false);
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [query, isUrl]);

  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

  async function handleVisualUpload(file: File | null, customHint: string) {
    if (!file && !customHint.trim()) return;
    setVisualBusy(true);
    setVisualStatus('Matching colors, shape & specs across verified catalog…');
    try {
      let imageBase64: string | undefined;
      if (file) {
        imageBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Could not read file'));
          reader.readAsDataURL(file);
        });
      }
      const res = await fetch('/api/v1/visual-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: file?.name,
          imageBase64,
          hint: customHint.trim() || undefined,
        }),
      });
      const data = await res.json();
      const matches = Array.isArray(data.matches) ? data.matches : [];
      if (matches.length) {
        setVisualStatus(`Found ${matches.length} visually similar catalog products.`);
        onVisualResults?.(customHint.trim() || file?.name || '', matches);
        setVisualOpen(false);
      } else {
        setVisualStatus(
          'No close visual catalog match yet. Add a keyword hint (e.g. "black bluetooth speaker").',
        );
      }
    } catch {
      setVisualStatus('Could not inspect image. Add a keyword description to search.');
    } finally {
      setVisualBusy(false);
    }
  }

  return (
    <div className="search-bar-wrap" ref={wrapRef}>
      <form
        className={`search-box ${hero ? 'hero-search' : ''}`}
        onSubmit={(e) => {
          setOpen(false);
          search(e);
        }}
      >
        {isUrl ? <Link2 size={20} /> : <Search size={20} />}
        <input
          ref={inputRef}
          name="q"
          aria-label="Search products or paste a retailer link"
          placeholder={hero ? 'Search or ask anything' : 'Search a product, ask a question or paste a store link'}
          defaultValue={query}
          onFocus={() => {
            if (inputRef.current && inputRef.current.value !== query) {
              setQuery(inputRef.current.value);
            }
            setOpen(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open || !suggestions.length) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((i) => Math.min(suggestions.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((i) => Math.max(-1, i - 1));
            } else if (e.key === 'Escape') {
              setOpen(false);
            } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
              e.preventDefault();
              setOpen(false);
              router.push(`/p/${suggestions[activeIndex].slug}`);
            }
          }}
          list={hero ? 'hero-suggestions' : 'search-suggestions'}
        />
        <datalist id={hero ? 'hero-suggestions' : 'search-suggestions'}>
          {products.slice(0, 12).map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
        <button
          type="button"
          className="icon-button visual-search-trigger"
          aria-label="Visual product search"
          title="Upload product image to find matches"
          onClick={() => setVisualOpen((v) => !v)}
        >
          <Camera size={17} />
        </button>
        <button
          className="primary"
          type="submit"
          aria-label={isUrl ? 'Import and track product' : 'Search'}
        >
          {hero ? isUrl ? 'Import & track' : 'Find my price' : <Search size={18} />}{' '}
          {hero && <ArrowRight size={17} />}
        </button>
      </form>

      {open && (suggestions.length > 0 || busy || isUrl) && (
        <div className="autocomplete-menu" role="listbox" aria-label="Search suggestions">
          {isUrl ? (
            <div className="autocomplete-hint">
              <Link2 size={14} /> Retailer product link detected — press Enter to resolve variant
              &amp; compare stores.
            </div>
          ) : (
            <>
              {hintText && (
                <div className="autocomplete-hint">
                  <span>{hintText}</span>
                  {busy && <Loader2 size={13} className="spin" />}
                </div>
              )}
              {suggestions.map((s, idx) => (
                <Link
                  key={s.id}
                  prefetch={false}
                  href={`/p/${s.slug}`}
                  role="option"
                  aria-selected={activeIndex === idx}
                  className={`autocomplete-item ${activeIndex === idx ? 'active' : ''}`}
                  onClick={() => setOpen(false)}
                >
                  <div className="autocomplete-item-main">
                    <strong>{s.name}</strong>
                    <span>
                      {s.brand} · {s.category.replace(/-/g, ' ')}
                    </span>
                  </div>
                  <span className="autocomplete-price">
                    {s.minPaise != null ? money(s.minPaise) : 'Check'}
                  </span>
                </Link>
              ))}
            </>
          )}
        </div>
      )}

      {visualOpen && (
        <div className="visual-search-popover" role="dialog" aria-label="Visual product search">
          <div className="visual-search-head">
            <strong>Visual Product Search</strong>
            <button
              type="button"
              className="icon-button"
              aria-label="Close visual search"
              onClick={() => setVisualOpen(false)}
            >
              <X size={15} />
            </button>
          </div>
          <p className="muted small">
            Upload a product photo or describe what you see to find matching catalog listings.
          </p>
          <input
            type="text"
            value={visualHint}
            onChange={(e) => setVisualHint(e.target.value)}
            placeholder="Optional description (e.g. black bluetooth speaker)"
            aria-label="Visual search description"
          />
          <div className="visual-search-actions">
            <label className="outline-button visual-upload-label">
              {visualBusy ? <Loader2 size={14} className="spin" /> : <Camera size={14} />}
              {visualBusy ? 'Analyzing…' : 'Choose image'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => void handleVisualUpload(e.target.files?.[0] || null, visualHint)}
              />
            </label>
            <button
              type="button"
              className="primary"
              disabled={visualBusy || !visualHint.trim()}
              onClick={() => void handleVisualUpload(null, visualHint)}
            >
              Search visual match
            </button>
          </div>
          {visualStatus && (
            <p className="small muted" role="status">
              {visualStatus}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
