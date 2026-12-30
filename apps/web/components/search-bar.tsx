'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Camera, Link2, Loader2, Search, X } from 'lucide-react';
import { money, type Category, type Product } from '@domain/index';
import { knownBrand } from '../../../packages/domain/tidy';

type Suggestion = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: Category;
  minPaise: number | null;
};

/** Small enough to travel fast, large enough to read a label. */
async function smallPicture(file: File) {
  const picture = await createImageBitmap(file);
  const k = Math.min(1, 1024 / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * k);
  canvas.height = Math.round(picture.height * k);
  const x = canvas.getContext('2d')!;
  x.fillStyle = '#fff';
  x.fillRect(0, 0, canvas.width, canvas.height);
  x.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function SearchBar({
  hero = false,
  query,
  setQuery,
  search,
  products,
}: {
  hero?: boolean;
  query: string;
  setQuery: (value: string) => void;
  search: (e: FormEvent) => void;
  products: Product[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [hintText, setHintText] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const [visualOpen, setVisualOpen] = useState(false);
  const [photo, setPhoto] = useState('');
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

  /** A photo becomes words, and the words become an ordinary search at the shops. */
  async function readPhoto(file: File | undefined) {
    if (!file) return;
    setVisualBusy(true);
    setVisualStatus('Looking at your photo…');
    try {
      const image = await smallPicture(file);
      setPhoto(image);
      const res = await fetch('/api/v1/visual-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image }),
      });
      const said = await res.json().catch(() => null);
      if (said?.words) {
        setVisualStatus(`This looks like: ${said.words}`);
        setQuery(said.words);
        router.push(`/search?q=${encodeURIComponent(said.words)}`);
        setTimeout(() => {
          setVisualOpen(false);
          setVisualStatus('');
          setPhoto('');
        }, 900);
      } else
        setVisualStatus(
          res.status === 429
            ? 'That was quick. Try again in a minute, or type what you see.'
            : said?.reason === 'nothing'
              ? 'Nothing a shop sells is easy to see here. Go closer, or type what it is.'
              : said?.reason === 'unconfigured'
                ? 'Photos need the internet. Type what you see instead.'
                : 'The photo could not be read. Try another one, or type what it is.',
        );
    } catch {
      setVisualStatus('The photo could not be read. Try another one, or type what it is.');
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
          placeholder={
            hero
              ? 'Search or ask anything'
              : 'Search a product, ask a question or paste a store link'
          }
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
          aria-label="Search with a photo"
          title="Search with a photo"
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
                      {[knownBrand(s.brand), s.category.replace(/-/g, ' ')].filter(Boolean).join(' · ')}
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
        <div className="visual-search-popover" role="dialog" aria-label="Search with a photo">
          <div className="visual-search-head">
            <strong>Search with a photo</strong>
            <button
              type="button"
              className="icon-button"
              aria-label="Close the photo search"
              onClick={() => setVisualOpen(false)}
            >
              <X size={15} />
            </button>
          </div>
          <p className="muted small">
            Photograph anything. Google Gemini says what it is, and we ask the shops for it. We keep no
            copy.
          </p>
          <label className={`photo-drop${visualBusy ? ' busy' : ''}`}>
            {photo ? (
              <img src={photo} alt="Your photo" />
            ) : (
              <span>
                <Camera size={22} /> Take or choose a photo
              </span>
            )}
            <input
              type="file"
              accept="image/*"
              disabled={visualBusy}
              onChange={(e) => {
                void readPhoto(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {visualStatus && (
            <p className="photo-said" role="status">
              {visualBusy && <Loader2 size={15} className="spin" />} {visualStatus}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
