'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDown,
  Search,
  Bookmark,
  Bell,
  Check,
  Plus,
  X,
  Smartphone,
  Laptop,
  Headphones,
  Tablet,
  Monitor,
  ShieldCheck,
  Link2,
  LayoutGrid,
  LogOut,
  Settings,
  Menu,
  Sparkles,
  Droplets,
  House,
  Plug,
  Mouse,
  Shirt,
  BookOpen,
  Pencil,
  Sun,
  Moon,
  Target,
  Watch,
  Armchair,
  Server,
  Tv,
  CheckCheck,
  Activity,
} from 'lucide-react';
import {
  money,
  rank,
  eligible,
  STORE_NAMES,
  type Product,
  type Offer,
  type Rule,
  type Category,
  type Store,
} from '@domain/index';
import { retailerSearchHint } from '../../../packages/domain/retailer-search-hint';
import { ProductArt } from './product-art';
import { LiveLogin } from './live-login';
import { Operations } from './operations';
import { Mfa } from './mfa';
import { TelegramSettings } from './telegram-settings';
import { DiscordSettings } from './discord-settings';
import dynamic from 'next/dynamic';
import { RingHero, type HeroTag } from './ring-hero';
import { DepthLines, TurnObject, Waterline } from './objects';
import { ShopsSaid, StoreRing } from './store-ring';
import { liveSearch, type LiveAnswer } from '../lib/live-search';
import { CategoriesBoard } from './categories-board';
import { ProductPage } from './product-page';
import type { Related } from '../../../packages/domain/related';
import { narrowing, type VariantGroup } from '../../../packages/domain/variants';
import { RecentHistory } from './recent-history';
import { matchesQuery, normalizeQuery } from '../../../packages/domain/search';
import { retailers } from '../../../packages/domain/retailers';
import type { SearchCandidate } from '../../../packages/providers/search';
import { localState, sessionState } from '../lib/browser-storage';
import { visiblePoll } from '../lib/visible-poll';
import { fetchJson } from '../lib/fetch-json';
import type { LookupSource } from '../../../packages/domain/retailer-outcomes';
import {
  anotherModel,
  discoveryConflict,
  isExtraFor,
  isImageOf,
  namesItself,
} from '../../../packages/domain/discovery-guard';
import {
  otherRetailerListings,
  retailerComparisonQuery,
} from '../../../packages/domain/retailer-comparison';
import { retailerSearchUrl } from '../../../packages/domain/retailers';
import {
  applyIntent,
  knownPrice,
  nearMisses,
  parseQueryIntent,
  sameBrand,
  soldAt,
  storeCounts,
} from '../../../packages/domain/query-intent';
import { maxPaiseFromUrl } from '../../../packages/domain/budget-param';
import {
  buildNearestQuery,
  findNearestProducts,
  nearestStoresFor,
  type NearestMatch,
} from '../../../packages/domain/nearest';
import {
  alertSent,
  dedupeOffers,
  matchingRule,
  mergeOffers,
  ruleNow,
} from '../../../packages/domain/offer-rules';
import { FxNote } from './fx-note';
import { GeminiBadge, GeminiFinds } from './gemini-finds';
import { SearchIntelligence } from './search-intelligence';
import { AtlasPicks } from './atlas-picks';
import { SearchBar } from './search-bar';
import { BudgetExplorer } from './budget-explorer';
import { ProductCard } from './product-card';
import { FilterSidebar } from './filter-sidebar';
import { CompareTray, CompareToolsBar } from './compare-tray';
import { SavedSearchesPanel } from './saved-searches';
import { RetailerCoverage } from './retailer-coverage';
import { matchesPhoneType, phoneTypeFrom, type TopPick } from '../../../packages/domain/ranking';
import { resolveSearchDecision } from '../../../packages/domain/relaxation';
import type { DimUnit } from '../../../packages/domain/dimensions';
type User = {
  id: string;
  name: string;
  notifications: number;
  email?: string;
  email_enabled?: boolean;
};
type Session = {
  user: User | null;
  delivery?: { emailAvailable: boolean };
  watches: { id: string; product_id: string; collection: string }[];
  rules: Rule[];
  notifications: {
    id: string;
    rule_id?: string;
    ruleVersion?: number;
    productId: string;
    price: number;
    store: string;
    state: string;
    created_at: number;
    title: string;
  }[];
};
type Admin = {
  providers: { store: string; paused: number }[];
  runs: { id: string; started_at: number; status: string; observations: number }[];
  counts: { products: number; observations: number; rules: number };
  listings?: {
    id: string;
    product_id: string;
    store: string;
    match_state: string;
    failures: number;
  }[];
  quarantine?: { id: string; listing_id: string; reason: string }[];
  jobs?: { id: string; last_error: string; attempts: number }[];
  telegram?: { notification_id: string; state: string; last_error: string; attempts: number }[];
  capabilities?: {
    source: string;
    history: boolean;
    alerts: boolean;
    agreementReference: string | null;
  }[];
};
const categories: { id: Category; name: string; icon: typeof Smartphone }[] = [
  { id: 'phones', name: 'Phones', icon: Smartphone },
  { id: 'laptops', name: 'Laptops', icon: Laptop },
  { id: 'audio', name: 'Audio', icon: Headphones },
  { id: 'tablets', name: 'Tablets', icon: Tablet },
  { id: 'wearables', name: 'Smartwatches', icon: Watch },
  { id: 'monitors', name: 'Monitors', icon: Monitor },
  { id: 'tvs', name: 'TVs', icon: Tv },
  { id: 'beauty', name: 'Beauty & cosmetics', icon: Sparkles },
  { id: 'personal-care', name: 'Skin & hair care', icon: Droplets },
  { id: 'home-kitchen', name: 'Home & kitchen', icon: House },
  { id: 'furniture', name: 'Furniture', icon: Armchair },
  { id: 'appliances', name: 'Appliances', icon: Plug },
  { id: 'computers', name: 'Servers & computers', icon: Server },
  { id: 'accessories', name: 'Computer accessories', icon: Mouse },
  { id: 'fashion', name: 'Fashion', icon: Shirt },
  { id: 'books', name: 'Books', icon: BookOpen },
  { id: 'stationery', name: 'Stationery', icon: Pencil },
  { id: 'services', name: 'Warranty & services', icon: ShieldCheck },
  { id: 'other', name: 'Other products', icon: LayoutGrid },
];
const empty: Session = { user: null, watches: [], rules: [], notifications: [] };
async function api(path: string, method = 'GET', body?: unknown, headers?: Record<string, string>) {
  return fetchJson(
    `/api/v1/${path}`,
    {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    method === 'GET' ? 15000 : 30000,
  );
}
import type { ServerSearchResult } from '../../../packages/database/hybrid-search';
// The home sections sit below the fold; loading them after the page is interactive keeps the
// search box responsive on first paint.
const HomeWorlds = dynamic(() => import('./home-worlds').then((m) => m.HomeWorlds), {
  ssr: false,
});

export default function Atlas({
  route,
  mode = 'demo',
  recordedAt = null,
  initialProducts,
  initialOffers,
  initialHistory,
  initialSearch = null,
  initialCategoryCounts = [],
  initialShortlist = null,
  heroTags = [],
  shopCount = 0,
  initialSiblings = [],
  initialVariants = [],
  initialRelated = [],
  modelQuestion = '',
}: {
  route: string[];
  mode?: 'demo' | 'live' | 'recorded';
  /** When a recorded copy of the real catalogue was taken. */
  recordedAt?: number | null;
  initialProducts: Product[];
  initialOffers: Offer[];
  initialHistory: Offer[];
  initialSearch?: ServerSearchResult | null;
  initialCategoryCounts?: { id: string; count: number }[];
  /** Real products with their prices for the turning circle. */
  heroTags?: HeroTag[];
  /** Shops that can be asked today. */
  shopCount?: number;
  /** Recorded prices of other listings of the same model, for the product page. */
  initialSiblings?: Offer[];
  /** Storage, colour or size to choose from, on the product page. */
  initialVariants?: VariantGroup[];
  initialRelated?: Related[];
  /** The model without its version, to ask every shop for the others. */
  modelQuestion?: string;
  initialShortlist?: {
    id: string;
    title: string;
    query?: string | null;
    productIds: string[];
    createdAt: number;
  } | null;
}) {
  /** Made-up fixtures. */
  const demo = mode === 'demo';
  /** Real data as it was at one moment: nothing here can ask a store. */
  const recorded = mode === 'recorded';
  const offline = demo || recorded;
  const copyDate = recordedAt
    ? new Date(recordedAt).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })
    : '';
  const sourceNote = demo
    ? 'You’re exploring the demo. All prices and products are synthetic fixtures.'
    : recorded
      ? `Real prices as recorded up to ${copyDate}. This copy works without internet, so it checks no store.`
      : 'Live retailer tracking. Prices and stock can change at checkout.';
  const compareStorageKey = demo ? 'atlas-compare' : 'atlas-compare-live';
  const router = useRouter();
  const params = useSearchParams();
  const page = route[0] || 'home';
  const [products, setProducts] = useState(initialProducts);
  const [offers, setOffers] = useState(() => dedupeOffers(initialOffers));
  const [extraProducts, setExtraProducts] = useState<Product[]>([]);
  const [extraOffers, setExtraOffers] = useState<Offer[]>([]);
  const hydratedIdsRef = useRef<Set<string>>(new Set());
  const [hydrateTry, setHydrateTry] = useState(0);
  const [serverSearch, setServerSearch] = useState<ServerSearchResult | null>(initialSearch);
  const [searchLoading, setSearchLoading] = useState(false);
  const [visualMatches, setVisualMatches] = useState<{ hint: string; items: Product[] } | null>(
    null,
  );
  const [session, setSession] = useState<Session>(empty);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [themeReady, setThemeReady] = useState(false);
  const [query, setQuery] = useState(params.get('q') || '');
  const [toast, setToast] = useState('');
  const [auth, setAuth] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lookup, setLookup] = useState<{
    query: string;
    busy: boolean;
    ids: string[];
    message: string;
    candidates: SearchCandidate[];
    sources?: LookupSource[];
    searchLinks?: { store: Store; url: string }[];
    /** Every shop that is asked, and the place in the line while the site is full. */
    asked?: Store[];
    place?: number;
    /** Right, but above the budget. */
    overIds?: string[];
    extras?: LiveAnswer['extras'];
    /** The nearest real things, when (almost) nobody sells exactly this. */
    near?: LiveAnswer['near'];
    guess?: LiveAnswer['guess'];
    meant?: string;
  }>({ query: '', busy: false, ids: [], message: '', candidates: [] });
  const [compare, setCompare] = useState<string[]>([]);
  const [history, setHistory] = useState(initialHistory);
  const [adminError, setAdminError] = useState('');
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [menu, setMenu] = useState(false);
  const [collection, setCollection] = useState('All collections');
  const [reportProduct, setReportProduct] = useState<Product | null>(null);
  const [heroStore, setHeroStore] = useState('all');
  /** The search whose circle has finished its show. */
  const [ringDone, setRingDone] = useState('');
  const orderRef = useRef<{ key: string; ids: string[]; kept: boolean }>({
    key: '',
    ids: [],
    kept: false,
  });
  const [lookupVersion, setLookupVersion] = useState(0);
  const visibleCountRef = useRef(0);
  const exactCountRef = useRef(0);
  const productsRef = useRef(products);
  const allKnownProducts = (() => {
    if (!extraProducts.length) return products;
    const seen = new Set(products.map((p) => p.id));
    return [...products, ...extraProducts.filter((p) => !seen.has(p.id))];
  })();
  const allKnownOffers = extraOffers.length ? mergeOffers(offers, extraOffers) : offers;
  productsRef.current = allKnownProducts;
  const pending = useRef<(() => void) | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const current = products.find((p) => p.slug === route[1] || p.id === route[1]);
  const category = page === 'category' ? route[1] : params.get('category') || '';
  const sort = params.get('sort') || 'recommended';
  const brand = params.get('brand') || '';
  // Rupees in the address, paise everywhere else. "0" means "any budget" was chosen.
  const urlMaxPaise = maxPaiseFromUrl(params.get('max'));
  const anyBudget = urlMaxPaise === null;
  const maximum = urlMaxPaise ? urlMaxPaise / 100 : 0;
  const phoneType = phoneTypeFrom(params.get('type'));
  const searchText = params.get('q') || '';
  const searchStore = params.get('store') || 'all';
  const exactSearch = params.get('exact') === '1';
  const unitParam = params.get('unit');
  const dimUnit: DimUnit | undefined =
    unitParam === 'ft' || unitParam === 'in' || unitParam === 'cm' || unitParam === 'mm'
      ? unitParam
      : undefined;
  const mustFit = params.get('fit') === '1';
  const budgetBasis: 'item' | 'delivered' =
    params.get('budgetBasis') === 'delivered' ? 'delivered' : 'item';
  const includeInternational = params.get('intl') === '1';
  const resultPage = Math.max(1, Math.floor(Number(params.get('page')) || 1));
  /** Everything that decides which results the server sends. */
  const searchKey = JSON.stringify([
    searchText,
    category,
    brand,
    searchStore,
    sort,
    anyBudget ? 'any' : (urlMaxPaise ?? ''),
    dimUnit || '',
    mustFit,
    budgetBasis,
    includeInternational,
    phoneType || '',
    resultPage,
  ]);
  /** The search the held server result answers. Its counts are only used while they match. */
  const [serverKey, setServerKey] = useState(initialSearch ? searchKey : '');
  const serverFetchKeyRef = useRef<string | null>(null);
  const collectionLimited =
    lookup.query === searchText &&
    lookup.sources?.some((s) => ['daily_budget', 'monthly_budget'].includes(s.status));
  useEffect(() => {
    const ready = (event: Event) => {
      if ((event as CustomEvent<{ query: string }>).detail?.query === searchText)
        setLookupVersion((v) => v + 1);
    };
    window.addEventListener('atlas:research-ready', ready);
    return () => window.removeEventListener('atlas:research-ready', ready);
  }, [searchText]);
  // Gemini search assist: a validated spelling/intent fix of the shopper's own words.
  const [assist, setAssist] = useState<{
    for: string;
    available: boolean;
    refined?: string;
    guess?: string;
    also?: string[];
  } | null>(null);
  useEffect(() => {
    if (page !== 'search' || searchText.trim().length < 2 || exactSearch) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    fetch(`/api/v1/assist?q=${encodeURIComponent(searchText)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) =>
        setAssist({
          for: searchText,
          available: Boolean(j?.available),
          refined: typeof j?.refined === 'string' ? j.refined : undefined,
          guess: typeof j?.guess === 'string' ? j.guess : undefined,
          also: Array.isArray(j?.also) ? j.also.filter((t: unknown) => typeof t === 'string') : [],
        }),
      )
      .catch(() => setAssist({ for: searchText, available: false }));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [page, searchText, exactSearch]);
  const assistedQuery =
    !exactSearch && assist?.for === searchText && assist.refined ? assist.refined : '';
  // Optional AI may suggest words, but must never hold or restart the retailer lookup.
  const discoveryText = searchText;
  useEffect(() => {
    if (offline || page !== 'search' || searchText.trim().length < 2) return;
    const controller = new AbortController();
    const link = /^https?:\/\//i.test(searchText);
    setLookup({ query: searchText, busy: true, ids: [], message: '', candidates: [] });
    setRingDone('');
    const take = (answer: LiveAnswer, busy: boolean) => {
      if (controller.signal.aborted) return;
      const found = [
        ...answer.products,
        ...answer.over,
        ...answer.nearProducts,
        ...answer.guessProducts,
      ];
      if (found.length) {
        const ids = new Set(found.map((p) => p.id));
        setProducts((prior) => [...found, ...prior.filter((p) => !ids.has(p.id))]);
        setOffers((prior) => mergeOffers(prior, answer.offers));
      }
      // The best order comes once, at the end, and not while somebody reads further down.
      if (!busy) orderRef.current.kept = window.scrollY > 240;
      setLookup({
        query: searchText,
        busy,
        ids: answer.products.map((p) => p.id),
        overIds: answer.over.map((p) => p.id),
        message: answer.message || '',
        candidates: answer.candidates.filter(
          (candidate) => link || !discoveryConflict(candidate.title, searchText),
        ),
        searchLinks: answer.searchLinks,
        sources: answer.sources,
        asked: answer.asked,
        place: answer.place,
        extras: answer.extras,
        near: answer.near,
        guess: answer.guess,
        meant: answer.meant,
      });
    };
    liveSearch(
      {
        query: discoveryText,
        store: searchStore,
        searchMore: params.get('verify') === '1' || lookupVersion > 0,
        exact: exactSearch,
      },
      controller.signal,
      (answer) => take(answer, true),
    )
      .then((answer) => {
        take(answer, false);
        if (link && answer.products[0] && !controller.signal.aborted)
          router.push(`/p/${answer.products[0].slug}`);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLookup((prior) => ({
          ...(prior.query === searchText ? prior : { ids: [], candidates: [] }),
          query: searchText,
          busy: false,
          message: error instanceof Error ? error.message : 'The shops could not be asked.',
        }));
      });
    return () => controller.abort();
  }, [
    demo,
    page,
    searchText,
    discoveryText,
    searchStore,
    params.get('verify'),
    lookupVersion,
    exactSearch,
    router,
  ]);
  // Product page: look up the same product at the other stores in the background, so their
  // prices can sit next to this one. They stay separate listings until the variant matches.
  const [compareLookup, setCompareLookup] = useState<{
    id: string;
    busy: boolean;
    sources: LookupSource[];
  }>({ id: '', busy: false, sources: [] });
  useEffect(() => {
    if (offline || page !== 'p' || !current) return;
    if (otherRetailerListings(current, products, offers).length >= 2) return;
    const query = retailerComparisonQuery(current);
    if (query.trim().length < 2) return;
    const id = current.id;
    const controller = new AbortController();
    setCompareLookup({ id, busy: true, sources: [] });
    const take = (answer: LiveAnswer, busy: boolean) => {
      if (controller.signal.aborted) return;
      if (answer.products.length) {
        setProducts((prior) => [
          ...prior,
          ...answer.products.filter((f) => !prior.some((p) => p.id === f.id)),
        ]);
        setOffers((prior) => mergeOffers(prior, answer.offers));
      }
      setCompareLookup({ id, busy, sources: answer.sources });
    };
    liveSearch({ query }, controller.signal, (answer) => take(answer, true))
      .then((answer) => take(answer, false))
      .catch(() => {
        if (!controller.signal.aborted) setCompareLookup({ id, busy: false, sources: [] });
      });
    return () => controller.abort();
    // once per product page: catalog updates from this lookup must not restart it
  }, [demo, page, current?.id]);
  async function refresh() {
    const result = await api('session');
    setSession(result);
    if (result.user && !pending.current) {
      const raw = sessionState.getItem('atlas-pending-intent');
      if (raw) {
        sessionState.removeItem('atlas-pending-intent');
        try {
          const intent = JSON.parse(raw);
          if (intent.type === 'pin' || intent.type === 'target') {
            let product = productsRef.current.find((p) => p.id === intent.productId);
            if (!product) {
              try {
                const loaded = await api(`products/${intent.productId}`);
                if (loaded?.product) {
                  product = loaded.product as Product;
                  setExtraProducts((prev) =>
                    prev.some((p) => p.id === product!.id) ? prev : [...prev, product!],
                  );
                }
              } catch {}
            }
            if (product) {
              if (route[0] !== 'p') router.push(`/p/${product.slug}#price-map`);
              if (intent.type === 'pin')
                await commitPin(
                  product,
                  Number(intent.target),
                  intent.scope || 'all',
                  intent.basis === 'delivered' ? 'delivered' : 'item',
                  intent.id,
                );
            }
          } else if (intent.type === 'import') {
            setQuery(intent.url);
            notify('You’re signed in. Submit the product link to import it.');
          } else if (intent.type === 'watch') {
            await api('watches', 'POST', { productId: intent.productId });
            setSession(await api('session'));
          }
        } catch {}
      }
    }
  }
  useEffect(() => {
    void refresh().catch(() => setToast('Unable to load your session. Check your connection.'));
    const stored = localState.getItem(compareStorageKey);
    if (stored)
      try {
        const selected = JSON.parse(stored);
        if (Array.isArray(selected))
          setCompare(
            selected
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .slice(0, 4),
          );
      } catch {}
    {
      const saved = localState.getItem('atlas-theme');
      changeTheme(
        saved === 'dark' || saved === 'light'
          ? saved
          : window.matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light',
      );
    }
    setThemeReady(true);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(id);
  }, [toast]);
  // Server data resets only when the server sends new data (a new page or search). Sorting
  // and filtering change only the URL, so they must not throw away products and offers that
  // a live store lookup added on this page.
  useEffect(() => {
    setHistory(initialHistory);
    setProducts(initialProducts);
    setOffers(dedupeOffers(initialOffers));
    setServerSearch(initialSearch);
    setServerKey(initialSearch ? searchKey : '');
    if (initialSearch) serverFetchKeyRef.current = searchKey;
    setVisualMatches(null);
  }, [initialProducts, initialOffers, initialHistory, initialSearch]);
  useEffect(() => {
    if (page !== 'search' && page !== 'category') return;
    if (serverFetchKeyRef.current === searchKey) return;
    serverFetchKeyRef.current = searchKey;
    const ctrl = new AbortController();
    setSearchLoading(true);
    const qs = new URLSearchParams();
    if (searchText) qs.set('q', searchText);
    if (category) qs.set('category', category);
    if (brand) qs.set('brand', brand);
    if (searchStore && searchStore !== 'all') qs.set('store', searchStore);
    if (sort && sort !== 'recommended') qs.set('sort', sort);
    if (params.get('max') === '0') qs.set('max', '0');
    else if (maximum > 0) qs.set('max', String(maximum * 100));
    if (dimUnit) qs.set('unit', dimUnit);
    if (mustFit) qs.set('fit', '1');
    if (budgetBasis === 'delivered') qs.set('budgetBasis', 'delivered');
    if (includeInternational) qs.set('intl', '1');
    if (phoneType) qs.set('type', phoneType);
    const pageNum = resultPage;
    if (pageNum > 1) qs.set('cursor', String((pageNum - 1) * 24));
    fetch(`/api/v1/search?${qs}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((res: ServerSearchResult | null) => {
        if (!res || ctrl.signal.aborted) return;
        setServerSearch(res);
        setServerKey(searchKey);
        setProducts((prior) =>
          pageNum > 1
            ? res.products
            : [...res.products, ...prior.filter((p) => !res.products.some((np) => np.id === p.id))],
        );
        setOffers((prior) => mergeOffers(prior, res.offers));
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setSearchLoading(false);
      });
    // Only a different search may cancel this one; other address changes leave it running.
    return () => ctrl.abort();
  }, [page, searchKey, initialSearch]);
  // When Gemini Assist refines a conversational/typo query that returned 0 catalog items,
  // fetch matching catalog items for the refined query (never restarting live /discovery).
  useEffect(() => {
    if (
      page !== 'search' ||
      exactSearch ||
      !assistedQuery ||
      normalizeQuery(assistedQuery) === normalizeQuery(searchText) ||
      visibleCountRef.current > 0
    )
      return;
    const ctrl = new AbortController();
    const qs = new URLSearchParams({ q: assistedQuery });
    if (category) qs.set('category', category);
    if (brand) qs.set('brand', brand);
    if (searchStore && searchStore !== 'all') qs.set('store', searchStore);
    if (sort && sort !== 'recommended') qs.set('sort', sort);
    if (params.get('max') === '0') qs.set('max', '0');
    else if (maximum > 0) qs.set('max', String(maximum * 100));
    if (dimUnit) qs.set('unit', dimUnit);
    if (mustFit) qs.set('fit', '1');
    if (budgetBasis === 'delivered') qs.set('budgetBasis', 'delivered');
    if (includeInternational) qs.set('intl', '1');
    fetch(`/api/v1/search?${qs}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((res: ServerSearchResult | null) => {
        if (!res || ctrl.signal.aborted || !res.products.length) return;
        setProducts((prior) => [
          ...res.products,
          ...prior.filter((p) => !res.products.some((np) => np.id === p.id)),
        ]);
        setOffers((prior) => mergeOffers(prior, res.offers));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [
    page,
    exactSearch,
    assistedQuery,
    searchText,
    category,
    brand,
    searchStore,
    sort,
    maximum,
    dimUnit,
    mustFit,
    budgetBasis,
    includeInternational,
    params,
  ]);
  const prevParamsRef = useRef<string | null>(null);
  useEffect(() => {
    const nextStr = params.toString();
    if (prevParamsRef.current !== null && prevParamsRef.current !== nextStr) {
      setQuery(params.get('q') || '');
    }
    prevParamsRef.current = nextStr;
    setMenu(false);
  }, [params]);
  useEffect(() => {
    if (page === 'admin')
      void api('admin')
        .then(setAdmin)
        .catch((e) => {
          setAdminError(e.message);
          setToast(e.message);
        });
  }, [page]);
  // Pinned targets or an open product detail page refresh selectively via scoped IDs (never polling full catalog offers).
  const livePins = session.rules.some((r) => r.enabled);
  useEffect(() => {
    if (!current && !livePins && !session.user) return;
    let active = true;
    const stop = visiblePoll(
      async () => {
        if (current) {
          const result = await api(`products/${current.id}?days=90`);
          if (!active) return;
          setHistory(result.history);
          setOffers((prior) => [
            ...result.offers,
            ...prior.filter((o) => o.productId !== current.id),
          ]);
        } else if (livePins) {
          const ids = session.rules
            .filter((r) => r.enabled)
            .map((r) => r.productId)
            .slice(0, 24);
          if (ids.length) {
            const result = await api(`offers?ids=${encodeURIComponent(ids.join(','))}`);
            if (!active) return;
            setOffers((prior) => mergeOffers(prior, result.offers));
          }
        }
        if (session.user) {
          const next = await api('session');
          if (active) setSession(next);
        }
      },
      livePins ? 20000 : 60000,
    );
    return () => {
      active = false;
      stop();
    };
  }, [current?.id, session.user?.id, livePins, session.rules]);
  const compareParamItems =
    page === 'compare' ? params.get('items')?.split(',').filter(Boolean) || [] : [];
  const neededHydrateKey = [
    ...compare,
    ...compareParamItems,
    ...session.watches.map((w) => w.product_id),
    ...session.rules.map((r) => r.productId),
    ...session.notifications.map((n) => n.productId),
  ]
    .filter(Boolean)
    .sort()
    .join(',');
  useEffect(() => {
    if (!neededHydrateKey) return;
    const present = new Set([...products.map((p) => p.id), ...extraProducts.map((p) => p.id)]);
    const missing = [...new Set(neededHydrateKey.split(','))]
      .filter((id) => id && !present.has(id) && !hydratedIdsRef.current.has(id))
      .slice(0, 50);
    if (!missing.length) return;
    for (const id of missing) hydratedIdsRef.current.add(id);
    let active = true;
    fetchJson(`/api/v1/products?ids=${encodeURIComponent(missing.join(','))}`, {}, 15000)
      .then((res: { products?: Product[]; offers?: Offer[] }) => {
        if (!active) return;
        const incomingP = Array.isArray(res.products) ? res.products : [];
        const incomingO = Array.isArray(res.offers) ? res.offers : [];
        if (incomingP.length) {
          setExtraProducts((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            return [...prev, ...incomingP.filter((p) => !seen.has(p.id))];
          });
        }
        if (incomingO.length) {
          setExtraOffers((prev) => mergeOffers(prev, incomingO));
        }
      })
      .catch(() => {
        for (const id of missing) hydratedIdsRef.current.delete(id);
        if (active && hydrateTry < 4)
          setTimeout(() => active && setHydrateTry((n) => n + 1), 1500 * 2 ** hydrateTry);
      });
    return () => {
      active = false;
    };
  }, [neededHydrateKey, products, extraProducts, hydrateTry]);
  useEffect(() => {
    if (!(auth || reportProduct)) return;
    const previous = document.activeElement as HTMLElement;
    const id = setTimeout(
      () => modalRef.current?.querySelector<HTMLElement>('input,button')?.focus(),
      30,
    );
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAuth(false);
        sessionState.removeItem('atlas-pending-intent');
        setReportProduct(null);
        pending.current = null;
      }
      if (e.key === 'Tab') {
        const elements = modalRef.current?.querySelectorAll<HTMLElement>(
          'button,input,select,textarea,a[href]',
        );
        if (!elements?.length) return;
        const first = elements[0],
          last = elements[elements.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    const old = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(id);
      document.removeEventListener('keydown', key);
      document.body.style.overflow = old;
      previous?.focus();
    };
  }, [auth, reportProduct]);
  function notify(message: string) {
    setToast(message);
  }
  function changeTheme(value: 'light' | 'dark') {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    document.documentElement.style.colorScheme = value;
    localState.setItem('atlas-theme', value);
  }
  function requireUser(action: () => void) {
    if (session.user) action();
    else {
      pending.current = action;
      setAuth(true);
    }
  }
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to complete action.');
    } finally {
      setBusy(false);
    }
  }
  function saved(id: string) {
    return session.watches.some((w) => w.product_id === id);
  }
  function save(p: Product) {
    if (!offline && !session.user)
      sessionState.setItem(
        'atlas-pending-intent',
        JSON.stringify({ type: 'watch', productId: p.id }),
      );
    requireUser(
      () =>
        void perform(async () => {
          await api(saved(p.id) ? `watches/${p.id}` : 'watches', saved(p.id) ? 'DELETE' : 'POST', {
            productId: p.id,
          });
          const wasSaved = saved(p.id);
          setSession((prior) => ({
            ...prior,
            watches: wasSaved
              ? prior.watches.filter((watch) => watch.product_id !== p.id)
              : [...prior.watches, { id: p.id, product_id: p.id, collection: 'My shortlist' }],
          }));
          notify(wasSaved ? 'Removed from your shortlist.' : 'Saved to your shortlist.');
        }),
    );
  }
  function openTarget(p: Product, rule?: Rule) {
    router.push(`/p/${p.slug}${rule ? `?rule=${encodeURIComponent(rule.id)}` : ''}#price-map`);
  }
  async function commitPin(
    p: Product,
    rupees: number,
    store: string,
    priceBasis: 'delivered' | 'item',
    requestedRuleId?: string,
  ) {
    // Same product, store and price basis: that target changes. Anything else is a new one,
    // so asking for the delivered price never overwrites an item-price target.
    const existing =
      session.rules.find((rule) => rule.id === requestedRuleId) ??
      matchingRule(session.rules, { productId: p.id, store, basis: priceBasis });
    const ruleId = existing?.id;
    const result = await api('rules', ruleId ? 'PATCH' : 'POST', {
      ...(ruleId ? { id: ruleId } : {}),
      productId: p.id,
      target: Math.round(rupees * 100),
      store,
      basis: priceBasis,
      operator: 'lte',
      enabled: existing?.enabled ?? true,
    });
    setSession((prior) => ({
      ...prior,
      rules: [...prior.rules.filter((rule) => rule.id !== result.rule.id), result.rule],
      watches: prior.watches.some((watch) => watch.product_id === p.id)
        ? prior.watches
        : [...prior.watches, { id: p.id, product_id: p.id, collection: 'My shortlist' }],
    }));
    sessionState.removeItem('atlas-pending-intent');
    const c = result.check as
      | {
          checked: boolean;
          alerted: boolean;
          price: number | null;
          inStock: boolean | null;
          store: string | null;
        }
      | undefined;
    const target = Math.round(rupees * 100);
    notify(
      !result.rule.enabled
        ? 'Changed. This one is still paused.'
        : !c
          ? offline
            ? 'Kept on this device. This copy asks no store, so it can only judge recorded prices.'
            : 'We check it every hour and tell you once.'
        : c.alerted
          ? `Live check: ${money(c.price)} at ${c.store}. Target met, alert sent to your channels.`
          : !c.checked && c.price == null
            ? 'Target pinned. The store did not answer just now; we keep checking hourly.'
            : c.price == null
              ? 'Target pinned. No price on the store page right now; watching.'
              : c.inStock === false
                ? `Live check: ${money(c.price)} at ${c.store}, out of stock. Watching; you'll be alerted when it's back.`
                : `Live check: ${money(c.price)} at ${c.store}, ${money(Math.max(0, c.price - target))} above your target. Now watching.`,
    );
    void refresh();
  }
  async function pinTarget(
    p: Product,
    rupees: number,
    store: string,
    priceBasis: 'delivered' | 'item',
    ruleId?: string,
  ) {
    if (!Number.isFinite(rupees) || rupees < 1 || rupees > 100000000)
      throw new Error('Enter a target between ₹1 and ₹10,00,00,000.');
    if (!session.user) {
      sessionState.setItem(
        'atlas-pending-intent',
        JSON.stringify({
          type: 'pin',
          productId: p.id,
          target: rupees,
          scope: store,
          basis: priceBasis,
          id: ruleId,
        }),
      );
      pending.current = () =>
        void commitPin(p, rupees, store, priceBasis, ruleId).catch((error) =>
          notify(error.message),
        );
      setAuth(true);
      return false;
    }
    await commitPin(p, rupees, store, priceBasis, ruleId);
    return true;
  }
  function toggleCompare(id: string) {
    setCompare((prev) => {
      if (!prev.includes(id) && prev.length >= 4) {
        queueMicrotask(() => notify('Compare up to four exact variants at a time.'));
        return prev;
      }
      const next = prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id];
      localState.setItem(compareStorageKey, JSON.stringify(next));
      return next;
    });
  }
  function navigateFilter(key: string, value: string) {
    const p = new URLSearchParams(params.toString());
    p.delete('page');
    if (value) p.set(key, value);
    else p.delete(key);
    // Filters and sort only change client-side view state: update the URL in place
    // (Next syncs useSearchParams with history.pushState) instead of a server round trip.
    window.history.pushState(
      null,
      '',
      `/${page === 'category' ? `category/${category}` : 'search'}?${p}`,
    );
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    const formEl = e.currentTarget instanceof HTMLFormElement ? e.currentTarget : null;
    const rawFromInput = formEl?.querySelector<HTMLInputElement>('input')?.value;
    const activeQuery = (
      rawFromInput !== undefined && rawFromInput !== '' ? rawFromInput : query
    ).trim();
    if (rawFromInput && rawFromInput !== query) setQuery(rawFromInput);
    const storeParam =
      page === 'home' && heroStore !== 'all' ? `&store=${encodeURIComponent(heroStore)}` : '';
    if (!demo) {
      router.push(`/search?q=${encodeURIComponent(activeQuery)}${storeParam}`);
      return;
    }
    if (/^https?:\/\//i.test(activeQuery)) {
      if (!demo && !session.user) {
        sessionState.setItem(
          'atlas-pending-intent',
          JSON.stringify({ type: 'import', url: activeQuery }),
        );
        setAuth(true);
        return;
      }
      await perform(async () => {
        const result = await api('imports', 'POST', { url: activeQuery });
        if (result.product) router.push(`/p/${result.product.slug}`);
      });
    } else router.push(`/search?q=${encodeURIComponent(activeQuery)}`);
  }

  // Budget, category, store and spelling understood from the query itself
  // ("laptop under 1 lakh", "foxtail dewy on nykaa"); Gemini's validated rewrite and
  // fresh retailer lookups are added on top.
  const assistedIntent = assistedQuery ? parseQueryIntent(assistedQuery) : null;
  const textMatch = (p: Product, text: string) =>
    matchesQuery(p, text) ||
    (lookup.query === searchText && lookup.ids.includes(p.id)) ||
    Boolean(assistedIntent?.text && matchesQuery(p, assistedIntent.text));
  const rawIntent = parseQueryIntent(searchText);
  const effectiveStore = searchStore !== 'all' ? searchStore : rawIntent.store || 'all';
  const decision = resolveSearchDecision({
    products: visualMatches ? visualMatches.items : products,
    offers,
    rawQuery: assistedQuery || searchText,
    category: category || undefined,
    brand: brand || undefined,
    store: effectiveStore,
    sort,
    maxPaiseOverride: urlMaxPaise,
    unitOverride: dimUnit,
    mustFit,
    budgetBasis,
    extraTextMatch: textMatch,
    phoneType,
  });
  const intent = decision.intent;
  const matchesPhoneFilter = (p: Product) => matchesPhoneType(p, phoneType);
  const locallyOrdered = (
    visualMatches
      ? visualMatches.items
      : decision.tier === 'exact'
        ? (decision.groups[0]?.items ?? []).map((row) => row.p)
        : applyIntent(
            products.filter(
              (p) =>
                (!category || p.category === category) && (!brand || sameBrand(p.brand, brand)),
            ),
            offers,
            { ...intent, category: intent.category || assistedIntent?.category },
            textMatch,
            { store: effectiveStore, sort, budgetBasis },
          ).map((row) => row.p)
  ).filter(matchesPhoneFilter);
  const serverNow = serverSearch && serverKey === searchKey && !visualMatches ? serverSearch : null;
  // The server ranks every match; this page holds 24 of them. Its order wins unless a live
  // store check has just added something the server has not ranked yet.
  const serverOrder = new Map(
    serverNow?.decision.tier === 'exact'
      ? serverNow.decision.groups[0]?.productIds.map((id, i) => [id, i] as const)
      : [],
  );
  const settled = locallyOrdered.length > 0 && locallyOrdered.every((p) => serverOrder.has(p.id));
  const filtered = settled
    ? [...locallyOrdered].sort((a, b) => serverOrder.get(a.id)! - serverOrder.get(b.id)!)
    : locallyOrdered;
  const exactBadgeById = new Map(
    decision.tier === 'exact'
      ? (decision.groups[0]?.items ?? []).filter((i) => i.badge).map((i) => [i.p.id, i.badge!])
      : [],
  );
  const reasonById = new Map<string, string[]>(
    decision.groups.flatMap((g) => g.items.map((item) => [item.p.id, item.reasons] as const)),
  );
  visibleCountRef.current = filtered.length;
  exactCountRef.current = filtered.length;
  /** The corrected question, whoever noticed first. */
  const meantNow =
    (lookup.query === searchText && !exactSearch && lookup.meant) || assistedQuery || '';
  const guessNow =
    !exactSearch && lookup.query === searchText
      ? lookup.guess || (assist?.for === searchText && assist.guess ? { words: assist.guess, ids: [] } : undefined)
      : undefined;
  const guessRows = (guessNow?.ids || []).flatMap((id) => products.find((p) => p.id === id) || []);
  const alsoNow = assist?.for === searchText ? assist.also || [] : [];
  const nearNow = !offline && lookup.query === searchText ? lookup.near : undefined;
  const nearRows = (nearNow?.ids || []).flatMap((id) => products.find((p) => p.id === id) || []);
  /** Is something on the page exactly what was asked for? If not, the nearest things stand first. */
  const nearFirst =
    Boolean(nearNow) &&
    !filtered.some(
      (p) =>
        !isExtraFor(p.name, searchText) &&
        !isImageOf(p.name, searchText) &&
        !anotherModel(p.name, searchText) &&
        namesItself(p.name, searchText),
    );
  const near = filtered.length || nearNow || (lookup.query === searchText && lookup.overIds?.length)
    ? []
    : nearMisses(
        products.filter((p) => !brand || sameBrand(p.brand, brand)),
        offers,
        {
          ...intent,
          category: intent.category || category || assistedIntent?.category,
        } as typeof intent,
        textMatch,
        { store: effectiveStore },
      );
  const nearestResult =
    !filtered.length &&
    !near.length &&
    !nearNow &&
    searchText &&
    !(lookup.query === searchText && lookup.overIds?.length) &&
    !/^https?:\/\//i.test(searchText)
      ? findNearestProducts(products, offers, assistedQuery || searchText, {
          store: effectiveStore,
          category: category || undefined,
          brand: brand || undefined,
          limit: 12,
        })
      : null;
  const nearestPlan =
    nearestResult?.nearest ||
    (searchText && !/^https?:\/\//i.test(searchText)
      ? buildNearestQuery(assistedQuery || searchText)
      : null);
  const nearestItems: NearestMatch[] = (() => {
    if (!nearestResult) return [];
    const base = [...nearestResult.items];
    const seen = new Set(base.map((item) => item.p.id));
    const liveIds = lookup.query === searchText ? lookup.ids : [];
    if (liveIds.length) {
      for (const id of liveIds) {
        if (seen.has(id)) continue;
        const p = products.find((item) => item.id === id);
        if (!p) continue;
        seen.add(id);
        base.push({
          p,
          price: knownPrice(p.id, offers, effectiveStore, Date.now(), true),
          score: 1,
          sameBrand: true,
          sameCategory: true,
          reason: 'Closest available option',
        });
      }
    }
    return base.filter((item) => matchesPhoneFilter(item.p)).slice(0, 16);
  })();
  // A bare "4 by 6" has no list of its own; the server sends a few of each possible kind.
  const choices: typeof decision.groups =
    decision.groups.length || !serverNow
      ? []
      : serverNow.decision.groups.map((g) => ({
          id: g.id,
          label: g.label,
          description: g.description,
          query: g.query,
          items: g.productIds.flatMap((id) => {
            const p = products.find((item) => item.id === id);
            if (!p) return [];
            return [
              {
                p,
                price: knownPrice(id, offers, effectiveStore, Date.now(), true),
                deliveredTotal: null,
                score: 0,
                storeCount: 1,
                reasons: g.reasons[id] ?? [],
                badge: g.badges[id],
              },
            ];
          }),
        }));
  const visibleDecisionGroups =
    decision.tier === 'exact' || nearRows.length
      ? []
      : (decision.groups.length ? decision.groups : choices)
          .map((grp) => ({
            ...grp,
            items: grp.items.filter((item) => matchesPhoneFilter(item.p)),
          }))
          .filter((grp) => grp.items.length > 0);
  /** Shops are being asked for what stands in the search box. */
  const searching =
    !offline &&
    page === 'search' &&
    searchText.trim().length >= 2 &&
    (lookup.query !== searchText || lookup.busy);
  const live = !offline && page === 'search' && lookup.query === searchText;
  const overBudget =
    live && !filtered.length && !nearRows.length
      ? (lookup.overIds || []).flatMap((id) => products.find((p) => p.id === id) || [])
      : [];
  const hasImmediateResults =
    filtered.length > 0 ||
    guessRows.length > 0 ||
    nearRows.length > 0 ||
    overBudget.length > 0 ||
    visibleDecisionGroups.length > 0 ||
    near.length > 0 ||
    nearestItems.length > 0;
  visibleCountRef.current =
    filtered.length ||
    guessRows.length ||
    nearRows.length ||
    overBudget.length ||
    visibleDecisionGroups.reduce((s, g) => s + g.items.length, 0) ||
    near.length ||
    nearestItems.length;
  /** Nothing to show yet, but shops are still answering. */
  const bloom = searching && !hasImmediateResults;
  // While shops answer, what is on the page keeps its place and new things join below it. When
  // the last one has answered, the order of the search counts: the right model first.
  if (orderRef.current.key !== searchKey) orderRef.current = { key: searchKey, ids: [], kept: false };
  const ownOrder =
    live && resultPage === 1 && sort === 'recommended' && !intent.rankingMode && !visualMatches;
  const ordered = (() => {
    if (!ownOrder) return filtered;
    const place = new Map(lookup.ids.map((id, i) => [id, i]));
    // A cookbook for an air fryer stands behind the air fryers.
    const rank = (p: Product, at: number) =>
      (isExtraFor(p.name, searchText) ? 1e6 : 0) +
      (namesItself(p.name, searchText) ? 0 : 1e5) +
      (at < 0 ? 9999 : at);
    const best = [...filtered].sort(
      (a, b) => rank(a, place.get(a.id) ?? -1) - rank(b, place.get(b.id) ?? -1),
    );
    const held = orderRef.current;
    if (!lookup.busy && !held.kept) return best;
    for (const p of best) if (!held.ids.includes(p.id)) held.ids.push(p.id);
    return best.sort((a, b) => rank(a, held.ids.indexOf(a.id)) - rank(b, held.ids.indexOf(b.id)));
  })();
  /** The picture on each shop's tag: its cheapest thing that fits. */
  const shopPictures = new Map(
    (live ? lookup.sources || [] : []).flatMap((s) => {
      const paise = s.best || s.over;
      const theirs = paise ? offers.filter((o) => o.store === s.store) : [];
      const pictureOf = (o?: Offer) => products.find((p) => p.id === o?.productId)?.imageUrl;
      const picture =
        pictureOf(theirs.find((o) => o.itemPrice === paise)) ||
        pictureOf(theirs.find((o) => lookup.ids.includes(o.productId) && pictureOf(o)));
      return picture ? [[s.store as string, picture] as const] : [];
    }),
  );
  const ringShown =
    page === 'search' &&
    !/^https?:\/\//i.test(searchText) &&
    (searching || (live && ringDone !== searchText));
  const nearestExternalStores = nearestStoresFor(nearestPlan?.category);
  const externalSearchPhrase = nearestPlan?.query || assistedQuery || searchText;
  // Budget searches also list matches that fit the budget but are sold out right now,
  // so a shopper sees the product exists (e.g. MacBook Neo) and can set a target on it.
  const shownIds = new Set(filtered.map((p) => p.id));
  const soldOut =
    filtered.length && intent.maxPaise != null
      ? nearMisses(
          products.filter((p) => !shownIds.has(p.id) && (!brand || sameBrand(p.brand, brand))),
          offers,
          {
            ...intent,
            category: intent.category || category || assistedIntent?.category,
          } as typeof intent,
          textMatch,
          { store: effectiveStore },
        ).filter(
          ({ price }) => price && !price.inStock && price.paise <= (intent.maxPaise ?? Infinity),
        )
      : [];
  // Every filter option is counted against the results the other filters leave, so the
  // brand list only names brands in these results, store chips say how many each holds,
  // and budget steps come from the real prices on the page.
  const listingPage = page === 'search' || page === 'category';
  const typedMax = anyBudget ? undefined : parseQueryIntent(searchText).maxPaise;
  const offersByProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = offersByProduct.get(o.productId);
    if (list) list.push(o);
    else offersByProduct.set(o.productId, [o]);
  }
  const resultsWith = (opts: { brand: string; store: string; ignoreMax?: boolean }) =>
    listingPage
      ? applyIntent(
          products.filter(
            (p) =>
              (!category || p.category === category) &&
              (!opts.brand || sameBrand(p.brand, opts.brand)) &&
              matchesPhoneFilter(p),
          ),
          offers,
          {
            ...intent,
            maxPaise: opts.ignoreMax ? typedMax : intent.maxPaise,
            category: intent.category || assistedIntent?.category,
          },
          textMatch,
          { store: opts.store, budgetBasis },
        )
      : [];
  const exactBrandPool = resultsWith({ brand: '', store: effectiveStore });
  const recoveryBaseItems = (() => {
    if (!listingPage || exactBrandPool.length > 0) return [] as Product[];
    const hasFilterOverride = Boolean(brand || effectiveStore !== 'all' || maximum > 0);
    const sourceItems: Product[] = !hasFilterOverride
      ? decision.groups.flatMap((g) => g.items.map((i) => i.p))
      : resolveSearchDecision({
          products: visualMatches ? visualMatches.items : products,
          offers,
          rawQuery: assistedQuery || searchText,
          category: category || undefined,
          brand: undefined,
          store: 'all',
          sort,
          maxPaiseOverride: anyBudget ? null : undefined,
          unitOverride: dimUnit,
          mustFit,
          budgetBasis,
          extraTextMatch: textMatch,
        }).groups.flatMap((g) => g.items.map((i) => i.p));
    const fallbackItems = sourceItems.length
      ? sourceItems
      : !hasFilterOverride
        ? nearestItems.map((n) => n.p)
        : searchText && !/^https?:\/\//i.test(searchText)
          ? findNearestProducts(products, offers, assistedQuery || searchText, {
              store: 'all',
              category: category || undefined,
              brand: undefined,
              limit: 16,
            }).items.map((n) => n.p)
          : [];
    const seen = new Set<string>();
    return fallbackItems.filter((p) => {
      if (seen.has(p.id) || !matchesPhoneFilter(p)) return false;
      seen.add(p.id);
      return true;
    });
  })();
  const recoveryWith = (opts: { brand: string; store: string; ignoreMax?: boolean }) =>
    recoveryBaseItems
      .filter((p) => {
        if (opts.brand && !sameBrand(p.brand, opts.brand)) return false;
        const po = offersByProduct.get(p.id) || [];
        if (!soldAt(p, po, opts.store)) return false;
        if (!opts.ignoreMax && maximum > 0) {
          const pr = knownPrice(p.id, po, opts.store, Date.now(), true);
          if (!pr || pr.paise > maximum * 100) return false;
        }
        return true;
      })
      .map((p) => ({
        p,
        price: knownPrice(p.id, offersByProduct.get(p.id) || [], opts.store, Date.now(), true),
      }));
  const usingRecoveryPools = exactBrandPool.length === 0 && recoveryBaseItems.length > 0;
  const brandPool = usingRecoveryPools
    ? recoveryWith({ brand: '', store: effectiveStore })
    : exactBrandPool;
  // Brands are counted case-insensitively ("SONY" and "Sony" are one option).
  const brandCounts = new Map<string, { name: string; count: number }>();
  for (const { p } of brandPool) {
    if (!p.brand || /^unknown brand$/i.test(p.brand)) continue;
    const key = p.brand.trim().toLowerCase();
    const entry = brandCounts.get(key) || { name: p.brand.trim(), count: 0 };
    entry.count++;
    brandCounts.set(key, entry);
  }
  for (const { name, count } of serverNow?.facets.brands ?? []) {
    const held = brandCounts.get(name.toLowerCase());
    if (held) held.count = Math.max(held.count, count);
    else brandCounts.set(name.toLowerCase(), { name, count });
  }
  const brandPoolCount = Math.max(brandPool.length, serverNow?.facets.allBrands ?? 0);
  if (brand && !brandCounts.has(brand.toLowerCase()))
    brandCounts.set(brand.toLowerCase(), { name: brand, count: 0 });
  const brandOptions = [...brandCounts.values()]
    .map(({ name, count }) => [name, count] as const)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const storePool = usingRecoveryPools
    ? recoveryWith({ brand, store: 'all' })
    : resultsWith({ brand, store: 'all' });
  const storePoolCount = Math.max(storePool.length, serverNow?.facets.allStores ?? 0);
  const localStores =
    listingPage && !usingRecoveryPools
      ? storeCounts(
          products.filter(
            (p) =>
              (!category || p.category === category) &&
              (!brand || sameBrand(p.brand, brand)) &&
              matchesPhoneFilter(p),
          ),
          offers,
          { ...intent, category: intent.category || assistedIntent?.category },
          textMatch,
          { budgetBasis },
        )
      : null;
  // A chip's number is what choosing it shows, at that store's own price. The server counts
  // every match; a live check on this page can only add to that.
  const storeCount = (store: string) =>
    Math.max(
      localStores
        ? (localStores.get(store)?.within ?? 0)
        : storePool.filter(({ p }) => soldAt(p, offersByProduct.get(p.id) || [], store)).length,
      serverNow?.facets.stores.find((s) => s.name === store)?.count ?? 0,
    );
  // Same price rule as the budget filter (knownPrice), so "Under ₹X (N)" shows exactly N.
  const localPrices = (
    usingRecoveryPools
      ? recoveryWith({ brand, store: effectiveStore, ignoreMax: true })
      : resultsWith({ brand, store: effectiveStore, ignoreMax: true })
  )
    .map(({ price }) => price?.paise ?? null)
    .filter((v): v is number => v != null && v > 0)
    .sort((a, b) => a - b);
  const serverPrices = serverNow?.facets.prices ?? [];
  const pricePool = serverPrices.length >= localPrices.length ? serverPrices : localPrices;
  const niceCeil = (rupees: number) => {
    const scale = 10 ** Math.floor(Math.log10(Math.max(1, rupees)));
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * scale >= rupees) || 10;
    return Math.round(step * scale);
  };
  const budgetSteps = [
    ...new Set(
      [0.25, 0.5, 0.75, 0.9]
        .map((q) => pricePool[Math.min(pricePool.length - 1, Math.floor(q * pricePool.length))])
        .filter((v): v is number => v != null)
        .map((paise) => niceCeil(paise / 100)),
    ),
  ];
  const selectedMax = maximum || (typedMax != null ? Math.round(typedMax / 100) : 0);
  if (selectedMax && !budgetSteps.includes(selectedMax)) budgetSteps.push(selectedMax);
  budgetSteps.sort((a, b) => a - b);
  const budgetCount = (rupees: number) => pricePool.filter((paise) => paise <= rupees * 100).length;
  const filtersActive = Boolean(
    brand ||
    maximum ||
    searchStore !== 'all' ||
    sort !== 'recommended' ||
    phoneType ||
    budgetBasis === 'delivered' ||
    includeInternational,
  );
  function clearFilters() {
    const p = new URLSearchParams(params.toString());
    for (const key of [
      'brand',
      'max',
      'store',
      'sort',
      'page',
      'budgetBasis',
      'intl',
      'fit',
      'unit',
      'type',
    ])
      p.delete(key);
    setVisualMatches(null);
    window.history.pushState(
      null,
      '',
      `/${page === 'category' ? `category/${category}` : 'search'}${p.size ? `?${p}` : ''}`,
    );
  }
  const effectiveTotalCount = Math.max(filtered.length, serverNow?.exactTotal ?? 0);
  const pageCount =
    ownOrder && effectiveTotalCount <= 60 ? 1 : Math.max(1, Math.ceil(effectiveTotalCount / 24));
  const currentPage = Math.min(pageCount, resultPage);
  const onThisPage = (rank: number) => rank >= (currentPage - 1) * 24 && rank < currentPage * 24;
  const besides = new Set([...(nearFirst ? nearRows : []), ...guessRows].map((p) => p.id));
  const displayedExact = ownOrder
    ? ordered.filter((p) => !besides.has(p.id)).slice(0, 60)
    : filtered.filter((p, i) => onThisPage(settled ? serverOrder.get(p.id)! : i));
  /** "iPhone 15" is on sale in three sizes and five colours: offer them as the next question. */
  const versionsNow =
    page === 'search' && searchText
      ? narrowing(
          searchText,
          displayedExact.filter((p) => !isExtraFor(p.name, searchText)),
        )
      : [];
  // Picks and budget steps look at every match, not only at the ones loaded here.
  const picks: TopPick[] =
    currentPage > 1
      ? []
      : !serverNow || !settled
        ? decision.topPicks
        : serverNow.decision.topPicks.flatMap((t) => {
            const product = products.find((p) => p.id === t.productId);
            const price =
              product &&
              knownPrice(
                product.id,
                offersByProduct.get(product.id) || [],
                effectiveStore,
                Date.now(),
                true,
              );
            return product && price
              ? [
                  {
                    slot: t.slot as TopPick['slot'],
                    label: t.label,
                    product,
                    price,
                    reason: t.reason,
                  },
                ]
              : [];
          });
  const budgetChoices = (serverNow?.decision ?? decision).budgetExplorer;
  /** What comes closest to a wish that nobody sells: real things, real prices, nearest first. */
  function Nearest() {
    return (
      <section aria-label="What comes closest" className="nearest-section near-real">
        <div className="nearest-banner">
          <div className="nearest-header">
            <h3>{nearFirst ? 'What comes closest' : 'Close to it as well'}</h3>
            <p>{nearNow!.note}</p>
          </div>
        </div>
        <div className="product-grid">
          {nearRows.map((p, i) => Card({ p, index: i, badge: nearNow!.why[p.id] || undefined }))}
        </div>
      </section>
    );
  }
  function Card({
    p,
    index = 0,
    badge,
    reasons,
  }: {
    p: Product;
    index?: number;
    badge?: string;
    reasons?: string[];
  }) {
    return (
      <ProductCard
        key={p.id}
        p={p}
        products={products}
        offers={offers}
        categoryLabel={categories.find((c) => c.id === p.category)?.name || 'Other'}
        effectiveStore={effectiveStore}
        demo={demo}
        index={index}
        badge={badge}
        reasons={reasons ?? reasonById.get(p.id)}
        saved={saved(p.id)}
        compared={compare.includes(p.id)}
        onSave={save}
        onToggleCompare={toggleCompare}
      />
    );
  }
  const homeFeaturedStores = [
    'all',
    'Amazon',
    'Flipkart',
    'Croma',
    'Reliance Digital',
    'Vijay Sales',
    'Myntra',
    'Nykaa',
    'JioMart',
    'Dell India',
  ] as const;
  const countForCat = (id: Category) => initialCategoryCounts.find((c) => c.id === id)?.count ?? 0;
  return (
    <>
      <div className="demo-bar">
        <span className="demo-dot" />{' '}
        {sourceNote}{' '}
        <Link prefetch={false} href="/help">
          How it works <ArrowUpRight size={12} />
        </Link>
      </div>
      <header className="site-header">
        <div className="header-inner">
          <Link prefetch={false} className="wordmark" href="/" aria-label="Price Atlas home">
            <span className="brand-mark">
              <span />
              <span />
              <span />
            </span>
            PRICE<span className="atlas-word">ATLAS</span>
            <span className="brand-period">.</span>
          </Link>
          <nav className={menu ? 'main-nav open' : 'main-nav'} aria-label="Main navigation">
            <Link
              prefetch={false}
              className={['home', 'search', 'category', 'p'].includes(page) ? 'active' : ''}
              href="/search"
            >
              Discover
            </Link>
            <Link
              prefetch={false}
              className={page === 'watchlist' ? 'active' : ''}
              href="/watchlist"
            >
              Watchlist{' '}
              {session.watches.length > 0 && (
                <span className="nav-count">{session.watches.length}</span>
              )}
            </Link>
            <Link
              prefetch={false}
              className={page === 'compare' ? 'active' : ''}
              href={`/compare?items=${compare.join(',')}`}
            >
              Compare
            </Link>
          </nav>
          <div className="header-actions">
            <button
              className="icon-button appearance-toggle"
              aria-label={theme === 'dark' ? 'Use Light theme' : 'Use Dark theme'}
              disabled={!themeReady}
              onClick={() => changeTheme(theme === 'dark' ? 'light' : 'dark')}
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <Link
              prefetch={false}
              className="icon-button notification-link"
              href="/alerts"
              aria-label="Price alerts"
            >
              <Bell size={20} />
              {session.notifications.some((n) => n.state === 'delivered') && <i />}
            </Link>
            <span className="header-divider" />
            {session.user ? (
              <Link
                prefetch={false}
                className="avatar"
                href="/settings"
                aria-label="Account settings"
              >
                {session.user.name.slice(0, 1).toUpperCase()}
              </Link>
            ) : (
              <button className="sign-in" onClick={() => setAuth(true)}>
                {offline ? 'Create profile' : 'Sign in'} <ArrowUpRight size={15} />
              </button>
            )}
            <button
              className="mobile-menu icon-button"
              aria-label="Toggle navigation"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Menu size={22} />
            </button>
          </div>
        </div>
      </header>
      <main id="main-content">
        {!demo && (
          <RecentHistory
            query={searchText}
            product={page === 'p' ? current : undefined}
            show={page === 'search' && !searchText}
          />
        )}
        {page === 'home' ? (
          <>
            <section className="v2-hero">
              <DepthLines />
              <div className="v2-copy">
                <h1>
                  The right product. <span>The better price.</span>
                </h1>
                <p className="v2-lede">
                  Type any product. Price Atlas asks the shops while you watch, keeps every price it
                  sees, and tells you when yours is there.
                </p>
                <SearchBar
                  hero
                  query={query}
                  setQuery={setQuery}
                  search={search}
                  products={products}
                  onVisualResults={(hint, matches) => {
                    setVisualMatches({ hint, items: matches.map((m) => m.product) });
                    router.push(`/search?q=${encodeURIComponent(hint)}`);
                  }}
                />
                <div className="v2-stores" role="group" aria-label="Retailer scope">
                  {homeFeaturedStores.map((st) => (
                    <button
                      key={st}
                      type="button"
                      className={`v2-store${heroStore === st ? ' on' : ''}`}
                      aria-pressed={heroStore === st}
                      onClick={() => setHeroStore(st)}
                    >
                      {st === 'all' ? 'All' : st === 'Amazon' ? 'Amazon.in' : st}
                    </button>
                  ))}
                  {shopCount >= homeFeaturedStores.length && (
                    <Link prefetch={false} href="/help#retailers" className="v2-store">
                      +{shopCount - (homeFeaturedStores.length - 1)} more
                    </Link>
                  )}
                </div>
                <p className="v2-hint">
                  {offline ? sourceNote : 'Costs nothing and needs no account.'}
                </p>
              </div>
              <div className="v2-art">
                <RingHero
                  theme={theme}
                  tags={heroTags}
                  onOpen={(slug) => router.push(`/p/${slug}`)}
                />
              </div>
              <Waterline />
            </section>
            <section className="v2-cats page-width" aria-labelledby="v2-cats-title">
              <div className="v2-cats-head">
                <h2 id="v2-cats-title">Shop by category</h2>
                <Link prefetch={false} href="/categories">
                  See every category
                </Link>
              </div>
              <div className="v2-cat-grid">
                {categories.map((c, i) => {
                  const cnt = countForCat(c.id);
                  return (
                    <Link
                      prefetch={false}
                      className={`v2-cat c-${c.id}`}
                      key={c.id}
                      href={`/category/${c.id}`}
                    >
                      <TurnObject name={c.id} delay={(i % 7) * 110} />
                      <span className="v2-cat-name">
                        {c.name}
                        {cnt > 0 && (
                          <small className="cat-count">
                            {cnt.toLocaleString('en-IN')} {cnt === 1 ? 'product' : 'products'}
                          </small>
                        )}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
            <HomeWorlds
              products={products}
              offers={offers}
              watches={session.watches}
              rules={session.rules}
              notifications={session.notifications}
              emailAvailable={Boolean(session.delivery?.emailAvailable)}
              onSave={save}
              onPin={pinTarget}
              onRemoveTarget={(id) =>
                perform(async () => {
                  await api(`rules/${id}`, 'DELETE');
                  await refresh();
                  notify('Target removed.');
                })
              }
              initialTarget={
                params.get('pin')
                  ? {
                      productId: params.get('pin')!,
                      ...session.rules.find((rule) => rule.id === params.get('rule')),
                    }
                  : undefined
              }
            />
            <section className="discovery-section page-width">
              <div className="section-heading">
                <div>
                  <h2>A little closer to your next upgrade.</h2>
                </div>
                <Link prefetch={false} className="text-link" href="/search">
                  Explore all products <ArrowUpRight size={17} />
                </Link>
              </div>
              <div className="product-grid">
                {products.slice(0, 4).map((p, i) => Card({ p, index: i }))}
                {!products.length && (
                  <p>No imported products yet. Add a supported retailer link to begin.</p>
                )}
              </div>
              <div className="catalog-note">
                <ShieldCheck size={14} /> Item prices as the shops showed them. Bank and exchange
                offers never influence the order.
              </div>
            </section>
            <section className="manifesto page-width">
              <div className="manifesto-intro">
                <h2>
                  Your next purchase.
                  <br />
                  With the full picture.
                </h2>
                <p>We make the details clear, so the decision can be yours.</p>
                <Link prefetch={false} href="/help" className="text-link">
                  The Price Atlas approach <ArrowUpRight size={16} />
                </Link>
              </div>
              <div className="benefit">
                <TurnObject name="services" />
                <h3>Apples to apples.</h3>
                <p>
                  Same model. Same storage. Same color. We compare the details that actually matter.
                </p>
              </div>
              <div className="benefit">
                <TurnObject name="monitors" delay={150} />
                <h3>See the bigger picture.</h3>
                <p>
                  A price is a moment. Recorded history gives it context, with every gap made
                  visible.
                </p>
              </div>
              <div className="benefit">
                <TurnObject name="bell" delay={300} />
                <h3>Let your price come to you.</h3>
                <p>
                  Set a target, step away. Get an in-app reminder when a fresh matching offer
                  qualifies.
                </p>
              </div>
            </section>
          </>
        ) : page === 'categories' ? (
          <CategoriesBoard />
        ) : page === 'search' || page === 'category' ? (
          <section className="page-width results-page">
            <div className="results-heading">
              <div>
                <h1>
                  {category
                    ? categories.find((c) => c.id === category)?.name
                    : searchText || 'Everything in the atlas'}
                </h1>
                {searchText && exactSearch && (
                  <p className="assist-note">Only what you typed, nothing corrected.</p>
                )}
                {searchText && (meantNow || guessNow) && (
                  <p className="assist-note" role="status">
                    <span>
                      Did you mean{' '}
                      <Link
                        prefetch={false}
                        className="meant"
                        href={`/search?q=${encodeURIComponent(guessNow?.words || meantNow)}`}
                      >
                        {guessNow?.words || meantNow}
                      </Link>
                      ? It is shown here as well.{' '}
                      <Link
                        prefetch={false}
                        href={`/search?q=${encodeURIComponent(searchText)}&exact=1`}
                      >
                        Only “{searchText}”
                      </Link>
                    </span>
                    {assist?.for === searchText && assist.available && <GeminiBadge />}
                  </p>
                )}
              </div>
              <SearchBar
                query={query}
                setQuery={setQuery}
                search={search}
                products={products}
                onVisualResults={(hint, matches) => {
                  setVisualMatches({ hint, items: matches.map((m) => m.product) });
                  setProducts((prior) => [
                    ...matches.map((m) => m.product),
                    ...prior.filter((p) => !matches.some((m) => m.product.id === p.id)),
                  ]);
                }}
              />
            </div>
            {ringShown ? (
              <StoreRing
                key={`${searchText}:${searchStore}`}
                busy={searching}
                asked={live ? lookup.asked || [] : []}
                sources={live ? lookup.sources || [] : []}
                place={live ? lookup.place : undefined}
                pictures={shopPictures}
                onDone={() => setRingDone(searchText)}
              />
            ) : (
              live &&
              !lookup.busy && <ShopsSaid question={searchText} sources={lookup.sources || []} />
            )}
            {!searchText && <div className="category-tabs">
              <Link
                prefetch={false}
                className={`category-tab ${!category ? 'selected' : ''}`}
                href="/search"
              >
                <LayoutGrid size={17} />
                All products
              </Link>
              {categories.map((c) => (
                <Link
                  prefetch={false}
                  className={`category-tab ${category === c.id ? 'selected' : ''}`}
                  key={c.id}
                  href={`/category/${c.id}`}
                >
                  <c.icon size={17} />
                  {c.name}
                </Link>
              ))}
            </div>}
            {!demo && (
              <div className="retailer-chips-row" role="group" aria-label="Filter by retailer">
                {(
                  [
                    'all',
                    ...homeFeaturedStores.filter((s) => s !== 'all'),
                    ...(searchStore !== 'all' &&
                    !homeFeaturedStores.includes(searchStore as (typeof homeFeaturedStores)[number])
                      ? [searchStore]
                      : []),
                  ] as const
                ).map((store) => {
                  const count = store === 'all' ? storePoolCount : storeCount(store);
                  const empty = store !== 'all' && count === 0 && searchStore !== store;
                  return (
                    <button
                      key={store}
                      type="button"
                      className={`retailer-chip ${searchStore === store ? 'active' : ''} ${empty ? 'empty' : ''}`}
                      onClick={() => navigateFilter('store', store === 'all' ? '' : store)}
                      aria-pressed={searchStore === store}
                      disabled={empty && !searchText}
                      title={
                        empty
                          ? searchText
                            ? `Nothing saved from ${store} for this yet. Choose it to check ${store} now.`
                            : `No ${store} listings in this view yet.`
                          : undefined
                      }
                    >
                      {store === 'all' ? 'All stores' : store}
                      <span className="chip-count" aria-hidden="true">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <FilterSidebar
              demo={demo}
              category={category}
              searchText={searchText}
              searchStore={searchStore}
              brand={brand}
              sort={sort}
              selectedMax={selectedMax}
              budgetSteps={budgetSteps}
              budgetCount={budgetCount}
              brandOptions={brandOptions}
              brandPoolCount={brandPoolCount}
              storePoolCount={storePoolCount}
              storeCount={storeCount}
              resultSummary={(() => {
                if (filtered.length > 0) {
                  return `${effectiveTotalCount} ${effectiveTotalCount === 1 ? 'product' : 'products'}`;
                }
                const recoveredCount = visibleDecisionGroups.reduce(
                  (s, g) => s + g.items.length,
                  0,
                );
                if (recoveredCount > 0) {
                  return `0 exact · ${recoveredCount} ${recoveredCount === 1 ? 'alternative' : 'alternatives'}`;
                }
                if (nearRows.length || nearestItems.length > 0) {
                  return `0 exact · ${nearRows.length || nearestItems.length} closest`;
                }
                return '0 products';
              })()}
              filtersActive={filtersActive}
              budgetBasis={budgetBasis}
              phoneFilter={phoneType || 'all'}
              includeInternational={includeInternational}
              dimUnit={dimUnit}
              mustFit={mustFit}
              hasDimension={Boolean(decision.dimension)}
              onNavigateFilter={navigateFilter}
              onClearFilters={clearFilters}
              onPhoneFilterChange={(next) => navigateFilter('type', next === 'all' ? '' : next)}
            />
            {searchText && !/^https?:\/\//i.test(searchText) && (
              <SearchIntelligence
                rawQuery={searchText}
                decision={decision}
                mustFit={mustFit}
                onSelectQuery={(nextQ) =>
                  router.push(
                    `/search?q=${encodeURIComponent(nextQ)}${searchStore !== 'all' ? `&store=${encodeURIComponent(searchStore)}` : ''}`,
                  )
                }
                onToggleUnit={(unit) => navigateFilter('unit', unit)}
                onToggleMustFit={() => navigateFilter('fit', mustFit ? '' : '1')}
                onClearBudget={() => navigateFilter('max', '0')}
                onWatchSearch={() => {
                  if (!session.user) {
                    setAuth(true);
                    return;
                  }
                  void perform(async () => {
                    await api('saved-searches', 'POST', {
                      query: searchText,
                      maxPaise: decision.intent.maxPaise ?? null,
                    });
                    notify(`Watching search "${searchText}" for matching drops.`);
                  });
                }}
              />
            )}
            {!ringShown && !nearFirst && !guessRows.length && picks.length > 0 && <AtlasPicks picks={picks} />}
            {!ringShown &&
              currentPage === 1 &&
              intent.maxPaise != null &&
              budgetChoices.length > 1 && (
                <BudgetExplorer
                  prices={pricePool}
                  steps={budgetChoices}
                  budgetPaise={intent.maxPaise}
                  onSelectBudget={(rupees) => navigateFilter('max', String(rupees))}
                />
              )}
            {searchLoading && !bloom && !hasImmediateResults && (
              <div
                className="skeleton-grid"
                aria-busy="true"
                aria-label="Updating filtered results"
              >
                {[0, 1, 2, 3].map((k) => (
                  <div key={k} className="skeleton-card" />
                ))}
              </div>
            )}
            {!ringShown && nearNow?.busy && !nearRows.length && (
              <p className="near-line" role="status">
                Nobody has exactly this so far. Looking for what comes closest…
              </p>
            )}
            {!ringShown && guessRows.length > 0 && (
              <section aria-label={`Results for ${guessNow!.words}`} className="nearest-section">
                <div className="nearest-banner">
                  <div className="nearest-header">
                    <h3>{guessNow!.words}</h3>
                    <p>This is what your words sound like.</p>
                  </div>
                  <Link
                    prefetch={false}
                    className="outline-button"
                    href={`/search?q=${encodeURIComponent(guessNow!.words)}`}
                  >
                    See all <ArrowRight size={13} />
                  </Link>
                </div>
                <div className="product-grid">
                  {guessRows.slice(0, 8).map((p, i) => Card({ p, index: i }))}
                </div>
                {displayedExact.length > 0 && (
                  <h3 className="near-rest">For “{searchText}”, word for word</h3>
                )}
              </section>
            )}
            {nearFirst && nearRows.length > 0 && Nearest()}
            {nearFirst && nearRows.length > 0 && displayedExact.length > 0 && (
              <h3 className="near-rest">Other things the shops showed for these words</h3>
            )}
            {!ringShown && !nearFirst && currentPage === 1 && versionsNow.length > 0 && (
              <div className="versions" aria-label="Choose your version">
                {versionsNow.map((g) => (
                  <p key={g.name}>
                    <span>{g.name}</span>
                    {g.options.map((o) => (
                      <Link
                        prefetch={false}
                        key={o.label}
                        href={`/search?q=${encodeURIComponent(o.ask)}${searchStore !== 'all' ? `&store=${encodeURIComponent(searchStore)}` : ''}`}
                      >
                        {o.label}
                      </Link>
                    ))}
                  </p>
                ))}
              </div>
            )}
            {displayedExact.length ? (
              <>
                <div className="product-grid">
                  {displayedExact.map((p, i) =>
                    Card({ p, index: i, badge: exactBadgeById.get(p.id) }),
                  )}
                  {soldOut.length > 0 && (
                    <section aria-label="Sold out right now" className="near-misses sold-out">
                      <p className="assist-note">
                        Also under {money(intent.maxPaise)} but out of stock right now:
                      </p>
                      <ul className="near-list">
                        {soldOut.map(({ p, price }) => (
                          <li key={p.id}>
                            <Link prefetch={false} href={`/p/${p.slug}`}>
                              {p.name}
                            </Link>
                            <span>
                              {money(price!.paise)} · {price!.store} · out of stock{' '}
                              {new Date(price!.observedAt).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                timeZone: 'Asia/Kolkata',
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
                {decision.tier === 'exact' &&
                  decision.groups
                    .slice(1)
                    .map((grp) => ({
                      ...grp,
                      items: grp.items.filter((item) => matchesPhoneFilter(item.p)),
                    }))
                    .filter((grp) => grp.items.length > 0)
                    .map((grp) => (
                      <section
                        key={grp.id}
                        aria-label={grp.label}
                        className="nearest-section secondary-group"
                      >
                        <div className="nearest-banner">
                          <div className="nearest-header">
                            <h3>{grp.label}</h3>
                            <p>{grp.description}</p>
                          </div>
                        </div>
                        <div className="product-grid">
                          {grp.items.map((item, i) =>
                            Card({ p: item.p, index: i, badge: item.badge }),
                          )}
                        </div>
                      </section>
                    ))}
              </>
            ) : bloom || nearRows.length > 0 || guessRows.length > 0 ? null : overBudget.length > 0 ? (
              <section aria-label="Just above the budget" className="nearest-section">
                <div className="nearest-banner">
                  <div className="nearest-header">
                    <h3>
                      Nothing{' '}
                      {intent.maxPaise != null ? `under ${money(intent.maxPaise)}` : 'in the budget'}{' '}
                      at these shops today
                    </h3>
                    <p>The closest ones, cheapest first. Set a target and we tell you when one drops.</p>
                  </div>
                </div>
                <div className="product-grid">
                  {overBudget.map((p, i) => Card({ p, index: i }))}
                </div>
              </section>
            ) : visibleDecisionGroups.length > 0 ? (
              <section aria-label="Closest matching options" className="nearest-section">
                {visibleDecisionGroups.map((grp, grpIdx) => (
                  <div key={`${grp.id}-${grpIdx}`} className="nearest-group">
                    <div className="nearest-banner">
                      <div className="nearest-header">
                        <h3>
                          {grpIdx === 0 &&
                          (grp.id === 'near_spec' || grp.id === 'category_fallback')
                            ? `Nothing matches “${searchText}” exactly. ${grp.label}`
                            : grp.label}
                        </h3>
                        <p>{grp.description}</p>
                      </div>
                      {grp.query && (
                        <Link
                          prefetch={false}
                          className="outline-button"
                          href={`/search?q=${encodeURIComponent(grp.query)}`}
                        >
                          See all <ArrowRight size={13} />
                        </Link>
                      )}
                      {grpIdx === 0 &&
                        (grp.id === 'near_spec' || grp.id === 'category_fallback') && (
                          <div className="nearest-actions">
                            {nearestPlan?.relaxed && nearestPlan.query && (
                              <Link
                                prefetch={false}
                                className="outline-button store-ext-link"
                                href={`/search?q=${encodeURIComponent(nearestPlan.query)}${searchStore !== 'all' ? `&store=${encodeURIComponent(searchStore)}` : ''}`}
                              >
                                Search “{nearestPlan.query}” <ArrowRight size={13} />
                              </Link>
                            )}
                            {nearestExternalStores.map((store) => (
                              <a
                                key={store}
                                className="outline-button store-ext-link"
                                href={retailerSearchUrl(store, externalSearchPhrase)}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {store} <ArrowUpRight size={13} />
                              </a>
                            ))}
                          </div>
                        )}
                    </div>
                    <div className="product-grid">
                      {grp.items.map((item, i) => Card({ p: item.p, index: i, badge: item.badge }))}
                    </div>
                  </div>
                ))}
              </section>
            ) : filtersActive && (brandPoolCount || storePoolCount) ? (
              <div className="empty-state compact" role="status">
                <h3>No results with these filters</h3>
                <p>
                  {[
                    brand && `brand ${brand}`,
                    searchStore !== 'all' && `store ${searchStore}`,
                    maximum && `under ${money(maximum * 100)}`,
                  ]
                    .filter(Boolean)
                    .join(', ') || 'The current filters'}{' '}
                  leave nothing from {brandPoolCount || storePoolCount} matching products.
                </p>
                <button type="button" className="clear-filters" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            ) : near.length ? (
              <section aria-label="Closest products" className="near-misses">
                <p className="assist-note" role="status">
                  Nothing in stock fits{' '}
                  {intent.maxPaise != null ? `under ${money(intent.maxPaise)}` : 'that budget'}{' '}
                  right now. Closest tracked products, with their last checked price and stock:
                </p>
                <ul className="near-list">
                  {near.map(({ p, price }) => (
                    <li key={p.id}>
                      <Link prefetch={false} href={`/p/${p.slug}`}>
                        {p.name}
                      </Link>
                      <span>
                        {price
                          ? `${money(price.paise)} · ${price.store} · ${price.inStock ? (price.fresh ? 'in stock' : 'last checked') : 'out of stock'} ${new Date(price.observedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}`
                          : 'no recent price'}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : nearestItems.length ? (
              <section aria-label="Closest matching products" className="nearest-section">
                <div className="nearest-banner">
                  <div className="nearest-header">
                    <h3>No exact match for “{searchText}”</h3>
                    <p>
                      {nearestResult?.brandFallback && nearestPlan?.brand
                        ? `No ${nearestPlan.brand} listings match this right now. Showing closest alternatives in the same category.`
                        : `Showing closest ${
                            nearestPlan?.category
                              ? categories
                                  .find((c) => c.id === nearestPlan.category)
                                  ?.name.toLowerCase() || 'options'
                              : 'options'
                          } available. Specs or variants differ from your search.`}
                    </p>
                  </div>
                  <div className="nearest-actions">
                    {nearestPlan?.relaxed && nearestPlan.query && (
                      <Link
                        prefetch={false}
                        className="outline-button store-ext-link"
                        href={`/search?q=${encodeURIComponent(nearestPlan.query)}${searchStore !== 'all' ? `&store=${encodeURIComponent(searchStore)}` : ''}`}
                      >
                        Search “{nearestPlan.query}” <ArrowRight size={13} />
                      </Link>
                    )}
                    {nearestExternalStores.map((store) => (
                      <a
                        key={store}
                        className="outline-button store-ext-link"
                        href={retailerSearchUrl(store, externalSearchPhrase)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {store} <ArrowUpRight size={13} />
                      </a>
                    ))}
                  </div>
                </div>
                <div className="product-grid">
                  {nearestItems.map((item, i) => Card({ p: item.p, index: i, badge: item.reason }))}
                </div>
              </section>
            ) : searchText &&
              !/^https?:\/\//i.test(searchText) &&
              !decision.disambiguation?.blockExactOnAmbiguity &&
              decision.interpreted.ambiguousNumbers.length === 0 &&
              (!lookup.busy || lookup.query !== searchText) ? (
              <div className="track-unknown-card">
                <div className="track-unknown-header">
                  <h3>No exact matches for “{searchText}” yet</h3>
                  <p>
                    No matching product or closest option is saved for this search yet. Try a
                    broader query below, check stores directly, or paste a product’s store URL above
                    to start tracking it.
                  </p>
                </div>
                <div className="track-unknown-actions">
                  {nearestPlan?.relaxed && nearestPlan.query && (
                    <Link
                      prefetch={false}
                      className="outline-button store-ext-link"
                      href={`/search?q=${encodeURIComponent(nearestPlan.query)}${searchStore !== 'all' ? `&store=${encodeURIComponent(searchStore)}` : ''}`}
                    >
                      Search “{nearestPlan.query}” <ArrowRight size={13} />
                    </Link>
                  )}
                  {nearestExternalStores.map((store) => (
                    <a
                      key={store}
                      className="outline-button store-ext-link"
                      href={retailerSearchUrl(store, externalSearchPhrase)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {store} <ArrowUpRight size={13} />
                    </a>
                  ))}
                </div>
                <p className="track-unknown-tip">
                  Found it on a store? Paste its direct URL into the search box above to add it to
                  your tracking list immediately.
                </p>
              </div>
            ) : (
              <Empty
                icon={Search}
                title={
                  !offline && lookup.query === searchText && lookup.busy
                    ? 'Checking products…'
                    : collectionLimited
                      ? 'Collection allowance reached'
                      : /^https?:\/\//i.test(searchText)
                        ? 'Couldn’t read that store page this time.'
                        : searchText
                          ? `“${searchText}” isn’t tracked yet.`
                          : 'No exact match this time.'
                }
                text={
                  offline
                    ? /^https?:\/\//i.test(searchText)
                      ? 'Links are read live from the store, and this copy checks no store. Search by product name instead.'
                      : 'Try a model name, clear a filter, or explore another category.'
                    : lookup.query === searchText && lookup.busy
                      ? 'Searching supported retailers and verifying product details. This can take a few seconds.'
                      : lookup.query === searchText &&
                          lookup.message &&
                          (!/^https?:\/\//i.test(searchText) || collectionLimited)
                        ? lookup.message
                        : /^https?:\/\//i.test(searchText)
                          ? 'This store page could not be verified. Open the retailer to check its price, retry the link, or search by product name to check other stores. A retry may still be blocked.'
                          : searchText
                            ? 'Paste its product link from Amazon, Flipkart, Nykaa, Myntra, Croma or another supported store into the search box and Price Atlas starts tracking it, so you can pin a target. Or open it on a store:'
                            : 'Try a more specific model name, clear a filter, or paste a direct supported retailer product URL.'
                }
                action={
                  <div className="empty-actions">
                    {/^https?:\/\//i.test(searchText) && !offline && !lookup.busy && (
                      <div className="store-search-links">
                        <button
                          className="primary"
                          onClick={() => {
                            if (params.get('verify') === '1') setLookupVersion((v) => v + 1);
                            else navigateFilter('verify', '1');
                          }}
                        >
                          Try this link again
                        </button>
                        {retailerSearchHint(searchText) && (
                          <Link
                            className="outline-button"
                            prefetch={false}
                            href={`/search?q=${encodeURIComponent(retailerSearchHint(searchText)!)}`}
                          >
                            Search this product at other stores
                          </Link>
                        )}
                        <a
                          className="outline-button"
                          href={searchText}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Open on the store <ArrowUpRight size={13} />
                        </a>
                      </div>
                    )}
                    {searchText && !/^https?:\/\//i.test(searchText) && (
                      <ul className="store-search-links">
                        {(['Amazon', 'Flipkart', 'Nykaa', 'Myntra', 'Croma'] as const).map(
                          (store) => (
                            <li key={store}>
                              <a
                                className="outline-button"
                                href={retailerSearchUrl(store, assistedQuery || searchText)}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Search {store} <ArrowUpRight size={13} />
                              </a>
                            </li>
                          ),
                        )}
                      </ul>
                    )}
                    {!lookup.busy && !/^https?:\/\//i.test(searchText) && (
                      <Link prefetch={false} className="primary" href="/search">
                        Clear filters <ArrowRight size={16} />
                      </Link>
                    )}
                  </div>
                }
              />
            )}
            {!nearFirst && nearRows.length > 0 && Nearest()}
            {!bloom && pageCount > 1 && (
              <nav aria-label="Product pages" className="filter-bar">
                <button
                  className="outline-button"
                  disabled={currentPage === 1}
                  onClick={() => navigateFilter('page', String(currentPage - 1))}
                >
                  Previous page
                </button>
                <span>
                  Page {currentPage} of {pageCount}
                </span>
                <button
                  className="outline-button"
                  disabled={currentPage === pageCount}
                  onClick={() => navigateFilter('page', String(currentPage + 1))}
                >
                  Next page
                </button>
              </nav>
            )}
            {!ringShown && alsoNow.length > 0 && (
              <nav className="also" aria-label="People also look for">
                <h3>People also look for</h3>
                <ul>
                  {alsoNow.map((t) => (
                    <li key={t}>
                      <Link prefetch={false} href={`/search?q=${encodeURIComponent(t)}`}>
                        {t}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {!offline && searchText && (
              <section aria-label="Live product lookup" className="post-grid-lookup">
                {lookup.query === searchText &&
                  !lookup.busy &&
                  !hasImmediateResults &&
                  lookup.message && (
                    <p role="status" aria-live="polite">
                      {lookup.message}
                    </p>
                  )}
                {live && !lookup.busy && Boolean(lookup.extras?.length) && (
                  <details>
                    <summary>Goes with it: {lookup.extras!.length} accessories and parts</summary>
                    <ul>
                      {lookup.extras!.map((x) => (
                        <li key={x.url}>
                          <a href={x.url} target="_blank" rel="noopener noreferrer">
                            {x.title}
                          </a>{' '}
                          · {money(x.itemPrice)} at {x.store}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {lookup.query === searchText && lookup.candidates.length > 0 && (
                  <details>
                    <summary>More pages found, price not read yet</summary>
                    <ul>
                      {lookup.candidates.map((c) => (
                        <li key={c.url}>
                          <Link prefetch={false} href={`/search?q=${encodeURIComponent(c.url)}`}>
                            Read its price: {c.title}
                          </Link>{' '}
                          · {c.store}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {lookup.query === searchText && !lookup.busy && (
                  <div className="detail-actions">
                    {/^https?:\/\//i.test(searchText) && (
                      <button
                        className="outline-button"
                        onClick={() => {
                          if (params.get('verify') === '1') setLookupVersion((v) => v + 1);
                          else navigateFilter('verify', '1');
                        }}
                      >
                        Read this page again
                      </button>
                    )}
                    <button
                      className="text-button"
                      onClick={() => {
                        const url = new URL(location.href);
                        url.searchParams.delete('verify');
                        void navigator.clipboard
                          .writeText(url.href)
                          .then(() => notify('Shareable link copied.'))
                          .catch(() => notify('Copy the link from your address bar.'));
                      }}
                    >
                      Copy a link to this search
                    </button>
                    {Boolean(lookup.searchLinks?.length) && (
                      <details>
                        <summary>Look at the shops yourself</summary>
                        <ul>
                          {lookup.searchLinks?.map((link) => (
                            <li key={link.store}>
                              <a href={link.url} target="_blank" rel="noopener noreferrer">
                                Search {link.store}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
              </section>
            )}
            {searchText && !/^https?:\/\//i.test(searchText) && effectiveStore === 'all' && (
              <GeminiFinds
                key={searchText}
                query={searchText}
                hasResults={Boolean(hasImmediateResults)}
              />
            )}
          </section>
        ) : page === 'p' && current ? (
          <ProductPage
            key={current.id}
            product={current}
            products={products}
            offers={offers}
            history={history}
            siblings={initialSiblings}
            variants={initialVariants}
            related={initialRelated}
            modelQuestion={modelQuestion}
            category={categories.find((c) => c.id === current.category)?.name ?? 'Products'}
            rules={session.rules}
            saved={saved(current.id)}
            compared={compare.includes(current.id)}
            demo={demo}
            offline={offline}
            sources={compareLookup.sources}
            checking={compareLookup.busy && compareLookup.id === current.id}
            stores={nearestStoresFor(current.category)}
            wantedTarget={Number(params.get('target')) >= 1 ? Number(params.get('target')) * 100 : null}
            wantedRule={params.get('rule')}
            onSave={() => save(current)}
            onCompare={() => toggleCompare(current.id)}
            onPin={(rupees, store, basis, ruleId) => pinTarget(current, rupees, store, basis, ruleId)}
            onToggleRule={async (rule) => {
              const { id, productId, target, store, basis, operator, enabled } = rule;
              const result = await api('rules', 'PATCH', {
                id,
                productId,
                target,
                store,
                basis,
                operator,
                enabled: !enabled,
              });
              setSession((prior) => ({
                ...prior,
                rules: prior.rules.map((r) => (r.id === id ? result.rule : r)),
              }));
              notify(enabled ? 'Paused. No messages until you resume it.' : 'Watching again.');
            }}
            onRemoveRule={async (rule) => {
              await api(`rules/${rule.id}`, 'DELETE');
              setSession((prior) => ({
                ...prior,
                rules: prior.rules.filter((r) => r.id !== rule.id),
              }));
              notify('Removed.');
            }}
            onReport={() => setReportProduct(current)}
            notify={notify}
          />
        ) : page === 's' && initialShortlist ? (
          <section className="page-width utility-page">
            <PageHeading
              eyebrow="SHARED COMPARISON SHORTLIST"
              title={initialShortlist.title}
              description={
                initialShortlist.query
                  ? `Saved from search “${initialShortlist.query}” · ${products.length} products`
                  : `${products.length} products shortlisted for comparison`
              }
            />
            <div className="product-grid">{products.map((p, i) => Card({ p, index: i }))}</div>
          </section>
        ) : page === 'compare' ? (
          ComparePage()
        ) : page === 'watchlist' ? (
          <section className="page-width utility-page">
            <PageHeading
              object="tag"
              title="Your shortlist"
              description="A thoughtful purchase starts with a little patience."
            />
            <div className="filter-bar">
              <span>{session.watches.length} saved products</span>
              <label>
                Collection{' '}
                <select value={collection} onChange={(e) => setCollection(e.target.value)}>
                  <option>All collections</option>
                  {[...new Set(session.watches.map((w) => w.collection))].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            {session.watches.length ? (
              <div className="watch-grid">
                {session.watches
                  .filter((w) => collection === 'All collections' || w.collection === collection)
                  .map((w) => {
                    const p = allKnownProducts.find((p) => p.id === w.product_id);
                    if (!p) return null;
                    // Same price rule as product cards: most stores never show delivery fees, so a
                    // delivered-only price would read "Unavailable" for almost everything.
                    const known = knownPrice(p.id, allKnownOffers);
                    const rule = session.rules.find((r) => r.productId === p.id);
                    return (
                      <article className="watch-card" key={w.id}>
                        <Link prefetch={false} className="watch-art" href={`/p/${p.slug}`}>
                          <ProductArt product={p} />
                        </Link>
                        <div className="watch-main">
                          <span className="eyebrow">{w.collection}</span>
                          <Link prefetch={false} className="product-name" href={`/p/${p.slug}`}>
                            {p.name}
                          </Link>
                          <p className="variant">{p.subtitle}</p>
                          <strong className="card-price">{money(known?.paise)}</strong>
                          {known && !known.fresh && (
                            <p className="muted small">
                              Last checked{' '}
                              {new Date(known.observedAt).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                timeZone: 'Asia/Kolkata',
                              })}
                            </p>
                          )}
                          <p className="muted small">
                            {rule
                              ? `Target ${money(rule.target)} · ${rule.enabled ? 'Active' : 'Paused'}`
                              : 'A good find. Set a target to keep an eye on it.'}
                          </p>
                          <div className="watch-actions">
                            <button className="outline-button" onClick={() => openTarget(p, rule)}>
                              <Bell size={15} />
                              {rule ? 'Edit target' : 'Set target'}
                            </button>
                            <button className="text-button" onClick={() => save(p)}>
                              Remove
                            </button>
                          </div>
                          <label className="collection-edit">
                            Move to collection
                            <input
                              aria-label={`Collection for ${p.name}`}
                              defaultValue={w.collection}
                              onBlur={(e) => {
                                if (e.target.value.trim() && e.target.value !== w.collection)
                                  void perform(async () => {
                                    await api('watches', 'POST', {
                                      productId: p.id,
                                      collection: e.target.value,
                                    });
                                    await refresh();
                                    notify('Collection updated.');
                                  });
                              }}
                            />
                          </label>
                        </div>
                      </article>
                    );
                  })}
              </div>
            ) : (
              <Empty
                icon={Bookmark}
                title="Make room for your next good find."
                text="Save products as you explore. They’ll stay here, along with your targets and fresh offer prices."
                action={
                  <Link prefetch={false} className="primary" href="/search">
                    Discover products <ArrowRight size={16} />
                  </Link>
                }
              />
            )}
            <SavedSearchesPanel
              signedIn={Boolean(session.user)}
              onRequireAuth={() => setAuth(true)}
            />
          </section>
        ) : page === 'alerts' ? (
          <section className="page-width utility-page">
            <PageHeading
              object="bell"
              title="Your price, on your terms"
              description="Every target is checked each hour against fresh offers. When one reaches your price, you hear it here and on Telegram."
            />
            {session.rules.length ? (
              <div className="alert-layout">
                <div>
                  <h2>
                    Active targets <span className="count-badge">{session.rules.length}</span>
                  </h2>
                  {session.rules.map((rule) => {
                    const p = allKnownProducts.find((p) => p.id === rule.productId);
                    if (!p) return null;
                    // Same inputs as the alert engine (alert-eligible offers, the rule's own
                    // basis), so this card can never claim an alert the engine did not send.
                    const now = ruleNow(rule, allKnownOffers);
                    const sent = alertSent(rule, session.notifications);
                    const basisWord = rule.basis === 'delivered' ? 'delivered' : 'item';
                    const status =
                      now.price != null && now.met
                        ? sent
                          ? `Target met: ${money(now.price)} ${basisWord} at ${now.store}. Your alert has been sent.`
                          : `Target met: ${money(now.price)} ${basisWord} at ${now.store}. Your alert is on its way.`
                        : now.price != null
                          ? `Now ${money(now.price)} ${basisWord} at ${now.store}, ${money(now.price - rule.target)} above your target.`
                          : now.last
                            ? now.last.inStock
                              ? `Last seen at ${money(now.last.price)} ${now.last.basis} at ${now.last.store}; waiting for a fresh check${rule.basis === 'delivered' && now.last.basis === 'item' ? ' with a known delivery fee' : ''} before alerting.`
                              : `${money(now.last.price)} at ${now.last.store}, out of stock. You’ll get an alert when it is back at or below ${money(rule.target)}.`
                            : `No price right now. You’ll get an alert as soon as it is at or below ${money(rule.target)}.`;
                    return (
                      <div className="rule-card" key={rule.id}>
                        <div className="rule-icon">
                          <Bell size={21} />
                        </div>
                        <div>
                          <Link prefetch={false} className="product-name" href={`/p/${p.slug}`}>
                            {p.name}
                          </Link>
                          <p className="muted small">
                            At or below {money(rule.target)} ·{' '}
                            {rule.store === 'all'
                              ? demo
                                ? 'Both demo sources'
                                : 'All matching stores'
                              : rule.store}
                          </p>
                          <span className={`status-pill ${!rule.enabled ? 'paused' : ''}`}>
                            {rule.enabled ? 'Watching' : 'Paused'}
                          </span>
                          {rule.enabled && <p className="small rule-status">{status}</p>}
                        </div>
                        <div className="rule-actions">
                          <button className="text-button" onClick={() => openTarget(p, rule)}>
                            Edit
                          </button>
                          <button
                            className="text-button"
                            onClick={() =>
                              void perform(async () => {
                                await api('rules', 'PATCH', { ...rule, enabled: !rule.enabled });
                                await refresh();
                              })
                            }
                          >
                            {rule.enabled ? 'Pause' : 'Resume'}
                          </button>
                          <button
                            aria-label={`Delete target for ${p.name}`}
                            className="icon-button"
                            onClick={() =>
                              void perform(async () => {
                                await api(`rules/${rule.id}`, 'DELETE');
                                await refresh();
                              })
                            }
                          >
                            <X size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div>
                  <h2>Notification history</h2>
                  {session.notifications.length ? (
                    session.notifications.map((n) => (
                      <article className="notification-card" key={n.id}>
                        <span className="check-round">
                          <Check size={13} />
                        </span>
                        <div>
                          <h3>{n.title}</h3>
                          <p>
                            {allKnownProducts.find((p) => p.id === n.productId)?.name} at{' '}
                            {money(n.price)}
                          </p>
                          <span className="muted small">
                            {n.store} ·{' '}
                            {new Date(n.created_at).toLocaleString('en-IN', {
                              timeZone: 'Asia/Kolkata',
                            })}
                            <br />
                            {n.state} · {demo ? 'demo in-app alert' : 'price alert'}
                          </span>
                        </div>
                      </article>
                    ))
                  ) : (
                    <p className="panel muted">Nothing yet. A qualifying check will appear here.</p>
                  )}
                </div>
              </div>
            ) : (
              <Empty
                icon={Bell}
                title="Good things are worth waiting for."
                text="Choose a product and set the price that feels right. We’ll keep your target here."
                action={
                  <Link prefetch={false} className="primary" href="/search">
                    Find a product <ArrowRight size={16} />
                  </Link>
                }
              />
            )}
            <SavedSearchesPanel
              signedIn={Boolean(session.user)}
              onRequireAuth={() => setAuth(true)}
            />
          </section>
        ) : page === 'settings' ? (
          SettingsPage()
        ) : page === 'admin' ? (
          AdminPage()
        ) : page === 'help' || page === 'about' ? (
          HelpPage()
        ) : (
          <section className="page-width utility-page">
            <Empty
              icon={Search}
              title="This page isn’t on the map."
              text="Head back to the catalog to find your next good purchase."
              action={
                <Link prefetch={false} className="primary" href="/">
                  Back to home
                </Link>
              }
            />
          </section>
        )}
      </main>
      <footer
        className={`footer${compare.length > 0 && page !== 'compare' ? ' has-compare-tray' : ''}`}
      >
        <div className="page-width footer-top">
          <div>
            <Link prefetch={false} className="wordmark" href="/">
              PRICE<span className="atlas-word">ATLAS</span>
              <span className="brand-period">.</span>
            </Link>
            <p>Good research. Better decisions.</p>
          </div>
          <div className="footer-links">
            <Link prefetch={false} href="/about">
              Our approach
            </Link>
            <Link prefetch={false} href="/help">
              Help & methodology
            </Link>
            <Link prefetch={false} href="/admin">
              Source status
            </Link>
            <Link prefetch={false} href="/settings">
              Your preferences
            </Link>
          </div>
        </div>
        <div className="page-width footer-bottom">
          <span>© 2026 Price Atlas · Made for the considered buyer.</span>
          <span>
            India · INR ₹ <span className="footer-separator">/</span>{' '}
            {demo
              ? 'Synthetic demo · Illustrative artwork'
              : 'Imported observations · prices may change'}
          </span>
        </div>
      </footer>
      <CompareTray
        compare={compare}
        products={allKnownProducts}
        visible={compare.length > 0 && page !== 'compare'}
        onRemove={toggleCompare}
      />
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button aria-label="Dismiss message" onClick={() => setToast('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {(auth || reportProduct) && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setAuth(false);
              sessionState.removeItem('atlas-pending-intent');
              setReportProduct(null);
              pending.current = null;
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            ref={modalRef}
          >
            <button
              className="modal-close icon-button"
              aria-label="Close dialog"
              onClick={() => {
                setAuth(false);
                sessionState.removeItem('atlas-pending-intent');
                setReportProduct(null);
                pending.current = null;
              }}
            >
              <X size={20} />
            </button>
            {auth ? (
              <>
                <div className="auth-art" aria-hidden="true" data-turn>
                  <DepthLines />
                  <TurnObject name="tag" />
                  <p>Your prices, on every device.</p>
                </div>
                <h2 id="modal-title">Make yourself at home</h2>
                <p className="muted">
                  {offline
                    ? 'Create a profile on this device to save products and set price targets. No email or password needed.'
                    : 'Sign in with a verified email to keep your shortlist and targets across devices.'}
                </p>
                {!offline ? (
                  <LiveLogin
                    returnTo={`/${route.join('/')}${params.toString() ? '?' + params.toString() : ''}`}
                  />
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = new FormData(e.currentTarget);
                      void perform(async () => {
                        await api('session', 'POST', { name: form.get('name') });
                        await refresh();
                        setAuth(false);
                        notify('Your profile is ready.');
                        const action = pending.current;
                        pending.current = null;
                        action?.();
                      });
                    }}
                  >
                    <label>
                      Your name
                      <input
                        name="name"
                        required
                        maxLength={60}
                        placeholder="What should we call you?"
                        autoComplete="given-name"
                      />
                    </label>
                    <button className="primary full-width" disabled={busy}>
                      Create profile <ArrowRight size={17} />
                    </button>
                  </form>
                )}
                {offline && (
                  <p className="fine-print">
                    This profile stays in this browser. The live version signs in with Google or a
                    verified email.
                  </p>
                )}
              </>
            ) : reportProduct ? (
              <>
                <h2 id="modal-title">Help keep the details right.</h2>
                <p className="muted">Report an issue with {reportProduct.name}.</p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    requireUser(
                      () =>
                        void perform(async () => {
                          const result = await api('reports', 'POST', {
                            productId: reportProduct.id,
                            reason: f.get('reason'),
                          });
                          setReportProduct(null);
                          notify(`Report saved. Reference: ${result.reference.slice(0, 8)}`);
                        }),
                    );
                  }}
                >
                  <label>
                    What looks wrong?
                    <textarea name="reason" minLength={5} maxLength={1000} required rows={4} />
                  </label>
                  <button className="primary" disabled={busy}>
                    Send report
                  </button>
                </form>
              </>
            ) : null}
          </div>
        </div>
      )}
    </>
  );

  function ComparePage() {
    const ids = params.get('items')?.split(',').filter(Boolean) || compare;
    const selected = allKnownProducts.filter((p) => ids.includes(p.id)).slice(0, 4);
    const keys = [...new Set(selected.flatMap((p) => Object.keys(p.attributes)))];
    return (
      <section className="page-width utility-page">
        <PageHeading
          object="laptops"
          title="A clearer side by side"
          description="Compare up to four exact variants. Each price belongs to that product’s own matching offers."
        />
        {selected.length ? (
          <>
            <CompareToolsBar selected={selected} query={searchText} onNotify={notify} />
            <div className="table-scroll comparison-table">
              <table>
                <thead>
                  <tr>
                    <th>At a glance</th>
                    {selected.map((p) => (
                      <th key={p.id}>
                        <ProductArt product={p} />
                        <Link prefetch={false} className="product-name" href={`/p/${p.slug}`}>
                          {p.name}
                        </Link>
                        <p className="variant">{p.subtitle}</p>
                        <button
                          className="text-button"
                          onClick={() => {
                            const next = selected.filter((x) => x.id !== p.id).map((x) => x.id);
                            setCompare(next);
                            localState.setItem(compareStorageKey, JSON.stringify(next));
                            router.replace(`/compare?items=${next.join(',')}`);
                          }}
                        >
                          Remove
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="price-compare-row">
                    <th>Lowest item price</th>
                    {selected.map((p) => {
                      const lowest = knownPrice(p.id, allKnownOffers)?.paise ?? null;
                      return (
                        <td key={p.id}>
                          {money(lowest)}
                          {lowest === null &&
                            p.attributes['Source price'] &&
                            p.attributes['Source currency'] &&
                            p.attributes['Source currency'] !== 'INR' && (
                              <div>
                                <span className="muted small">{p.attributes['Source price']}</span>
                                <FxNote
                                  minor={Math.round(
                                    Number(
                                      String(p.attributes['Source price']).replace(/[^0-9.]/g, ''),
                                    ) * 100,
                                  )}
                                  currency={p.attributes['Source currency']}
                                />
                              </div>
                            )}
                        </td>
                      );
                    })}
                  </tr>
                  {keys.map((k) => (
                    <tr
                      className={
                        new Set(selected.map((p) => p.attributes[k] || 'Not specified')).size > 1
                          ? 'different'
                          : ''
                      }
                      key={k}
                    >
                      <th>{k}</th>
                      {selected.map((p) => (
                        <td key={p.id}>{p.attributes[k] || 'Not specified'}</td>
                      ))}
                    </tr>
                  ))}
                  <tr>
                    <th>Keep an eye on it</th>
                    {selected.map((p) => (
                      <td key={p.id}>
                        <button className="outline-button" onClick={() => openTarget(p)}>
                          <Bell size={15} />
                          Set target
                        </button>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
              <p className="fine-print">
                Tinted rows show differences. Unspecified fields are never assumed to match.
              </p>
            </div>
          </>
        ) : (
          <Empty
            icon={LayoutGrid}
            title="Find your contenders."
            text="Use the Compare button on any product to add it here. Pick up to four."
            action={
              <Link prefetch={false} href="/search" className="primary">
                Explore the catalog <ArrowRight size={16} />
              </Link>
            }
          />
        )}
      </section>
    );
  }
  function SettingsPage() {
    return (
      <section className="page-width utility-page narrow">
        <PageHeading
          object="services"
          title="A few personal details"
          description="Your profile, notification preferences, and data controls."
        />
        <div className="settings-panel">
          <div className="setting-row">
            <div>
              <strong>Appearance</strong>
              <p className="muted small">
                Light paper or dark paper. Available without signing in.
              </p>
            </div>
            <select
              aria-label="Color theme"
              disabled={!themeReady}
              value={theme}
              onChange={(event) => changeTheme(event.target.value as 'light' | 'dark')}
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>
        {session.user ? (
          <>
            <div className="settings-panel">
              <h2>Hello, {session.user.name}.</h2>
              <p className="muted">
                {offline ? 'Profile on this device' : session.user.email}
              </p>
              {!offline && <TelegramSettings />}
              {!offline && <DiscordSettings />}
              {!offline && (
                <div className="setting-row">
                  <div>
                    <strong>Email price alerts</strong>
                    <p className="muted small">
                      {session.delivery?.emailAvailable
                        ? 'Send eligible alerts to your verified email.'
                        : 'Price-alert email is not configured. Google sign-in and login emails are separate. Use Telegram and in-app alerts.'}
                    </p>
                  </div>
                  <button
                    className={`toggle ${session.user.email_enabled ? 'on' : ''}`}
                    role="switch"
                    aria-checked={!!session.user.email_enabled}
                    aria-label="Email price alerts"
                    disabled={!session.delivery?.emailAvailable}
                    onClick={() =>
                      void perform(async () => {
                        await api('preferences', 'PATCH', {
                          enabled: !!session.user?.notifications,
                          emailEnabled: !session.user?.email_enabled,
                        });
                        await refresh();
                      })
                    }
                  >
                    <span />
                  </button>
                </div>
              )}
              <div className="setting-row">
                <div>
                  <strong>{offline ? 'In-app price notifications' : 'Price notifications'}</strong>
                  <p className="muted small">
                    Turning these off suppresses pending in-app, email, and Telegram alerts.
                  </p>
                </div>
                <button
                  className={`toggle ${session.user.notifications ? 'on' : ''}`}
                  role="switch"
                  aria-checked={!!session.user.notifications}
                  aria-label={offline ? 'In-app price notifications' : 'Price notifications'}
                  onClick={() =>
                    void perform(async () => {
                      await api('preferences', 'PATCH', { enabled: !session.user?.notifications });
                      await refresh();
                    })
                  }
                >
                  <span />
                </button>
              </div>
              <div className="setting-row">
                <div>
                  <strong>Email & Google sign-in</strong>
                  <p className="muted small">
                    {offline
                      ? 'This profile stays in this browser. The live version signs in with Google or a verified email.'
                      : 'Your identity is verified by Supabase. Google requires its provider configuration.'}
                  </p>
                </div>
                <span className="status-pill paused">
                  {offline ? 'On this device' : 'Verified account'}
                </span>
              </div>
              {!offline && (
                <>
                  <p className="fine-print">Account ID: {session.user.id}</p>
                  <Mfa />
                </>
              )}
              <div className="setting-row">
                <div>
                  <strong>Time zone</strong>
                  <p className="muted small">Dates display in your browser’s local time.</p>
                </div>
                <span className="small" suppressHydrationWarning>
                  {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </span>
              </div>
            </div>
            <div className="settings-panel">
              <h2>Your data belongs to you.</h2>
              <div className="setting-row">
                <div>
                  <strong>Export your data</strong>
                  <p className="muted small">Download your profile, saved products, and targets.</p>
                </div>
                <a
                  className="outline-button"
                  href="/api/v1/export"
                  download="price-atlas-export.json"
                >
                  Export JSON <ArrowDown size={15} />
                </a>
              </div>
              <div className="setting-row">
                <div>
                  <strong>Sign out</strong>
                  <p className="muted small">
                    {offline
                      ? 'A new profile starts empty.'
                      : 'You can sign back in with the same email.'}
                  </p>
                </div>
                <button
                  className="text-button"
                  onClick={() =>
                    void perform(async () => {
                      await api('session', 'DELETE');
                      await refresh();
                      notify('Signed out.');
                    })
                  }
                >
                  <LogOut size={16} /> Sign out
                </button>
              </div>
              <details className="delete-account">
                <summary>Delete this account</summary>
                <p>
                  This permanently removes this profile, its targets, notifications, and saved
                  products.
                </p>
                <button
                  className="danger-button"
                  onClick={() =>
                    void perform(async () => {
                      await api('account', 'DELETE');
                      await refresh();
                      notify('Account data deleted.');
                    })
                  }
                >
                  Delete account and data
                </button>
              </details>
            </div>
          </>
        ) : (
          <Empty
            icon={Settings}
            title="A little space of your own."
            text={
              offline
                ? 'Create a profile to manage saved products and preferences.'
                : 'Sign in to manage saved products and preferences.'
            }
            action={
              <button className="primary" onClick={() => setAuth(true)}>
                {offline ? 'Create profile' : 'Sign in'}
              </button>
            }
          />
        )}
      </section>
    );
  }
  function AdminPage() {
    return (
      <section className="page-width utility-page">
        <PageHeading
          eyebrow="BEHIND THE COMPARISON"
          title="The health of the atlas."
          description={
            demo
              ? 'Local demo operations.'
              : 'Private source operations. An approved account with MFA is required.'
          }
        />
        {admin ? (
          <>
            {!demo && (
              <Operations state={admin} reload={async () => setAdmin(await api('admin'))} />
            )}
            <div className="admin-stats">
              {Object.entries(admin.counts).map(([k, v]) => (
                <div className="panel" key={k}>
                  <span className="eyebrow">{k}</span>
                  <strong>{v.toLocaleString('en-IN')}</strong>
                </div>
              ))}
              <div className="panel">
                <span className="eyebrow">ENVIRONMENT</span>
                <strong className="mode-label">{demo ? 'Demo' : 'Live preview'}</strong>
              </div>
            </div>
            <h2>Source connections</h2>
            <div className="source-cards">
              {admin.providers.map((p) => (
                <div className="panel" key={p.store}>
                  <div className="section-heading">
                    <h3>{p.store}</h3>
                    <span className={`status-pill ${p.paused ? 'paused' : ''}`}>
                      {p.paused ? 'Paused' : demo ? 'Demo adapter' : 'Retailer collection'}
                    </span>
                  </div>
                  <p className="muted">
                    {demo
                      ? 'Synthetic catalog and observations. No live retailer requests.'
                      : 'Live retailer HTML collection. Failed observations never replace valid prices.'}
                  </p>
                  <div className="capabilities">
                    <span>
                      <Check size={13} />
                      {demo ? 'Demo prices' : 'Retailer observations'}
                    </span>
                    <span>
                      <Check size={13} />
                      {demo ? 'Demo history' : 'Source-controlled history'}
                    </span>
                    <span>
                      <Check size={13} />
                      {demo ? 'In-app alerts' : 'Configured alert channels'}
                    </span>
                  </div>
                  <p className="fine-print">
                    {demo
                      ? 'Live integrations remain separate from this demo.'
                      : 'Check source capabilities before enabling retained history and alerts. Direct purchase links have no affiliate attribution.'}
                  </p>
                </div>
              ))}
            </div>
            <h2 className="section-gap">Collection ledger</h2>
            <div className="table-scroll panel">
              <table>
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Started</th>
                    <th>Status</th>
                    <th>Observations</th>
                  </tr>
                </thead>
                <tbody>
                  {admin.runs.length ? (
                    admin.runs.map((r) => (
                      <tr key={r.id}>
                        <td>{r.id}</td>
                        <td>
                          {new Date(r.started_at).toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                          })}
                        </td>
                        <td>
                          <span className="status-pill">{r.status}</span>
                        </td>
                        <td>{r.observations}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4}>
                        No worker runs yet. Start the local worker to collect synthetic
                        observations.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="notice">
              <ShieldCheck size={21} />
              <span>
                {demo
                  ? 'Demo operator mutations require a server-configured ADMIN_TOKEN.'
                  : 'All operator mutations require an approved Supabase identity with MFA and leave an audit record.'}
              </span>
            </div>
          </>
        ) : (
          <p role="status">{adminError || 'Loading source status…'}</p>
        )}
      </section>
    );
  }
  function HelpPage() {
    return (
      <section className="page-width utility-page narrow">
        <PageHeading
          object="lens"
          title="A considered way to buy"
          description="Price Atlas brings the product, the price, and the context into one clear view."
        />
        <div className="help-intro">
          <ShieldCheck size={38} />
          <p>
            Every comparison should answer one question honestly:{' '}
            <strong>is this the same product, at a better eligible price?</strong>
          </p>
        </div>
        {[
          [
            demo ? 'What am I seeing in this demo?' : 'Where do prices come from?',
            demo
              ? 'Eight synthetic catalog fixtures, illustrative artwork, and simulated prices for two familiar store names. These are not live retailer prices or purchase recommendations. The local background worker creates new synthetic observations every minute.'
              : 'Direct imported retailer pages, with recorded timestamps and source details. Missing stock and delivery information remains unknown. This development preview does not establish source permissions for a commercial tracking service.',
          ],
          [
            'How do you decide the lowest price?',
            'We compare fresh, accepted, in-stock offers for the exact variant in INR. Delivered totals include item price, known mandatory shipping and charges, minus confirmed unconditional discounts. A missing shipping charge is unknown, never silently zero.',
          ],
          [
            'Are bank offers included?',
            'Card discounts, exchange estimates, membership deals and coupons that need an action are excluded from the default ranking and target. They require separate, explicit conditions.',
          ],
          [
            'What makes a match exact?',
            'Model, memory, storage, color, condition, quantity and category-specific identity must agree. A cheaper different-storage phone is a different variant. Missing decisive evidence goes to review rather than automatic acceptance.',
          ],
          [
            'How do price alerts work?',
            'Set an at-or-below target. A fresh qualifying observation from a source that permits alerts creates a notification. Repeated low prices do not send a new event every check. Stale periods do not reset an episode. Two fresh above-target observations and a 24-hour cooldown are required to re-arm.',
          ],
          [
            'Can I get alerts on Telegram?',
            demo
              ? 'Telegram connects to verified accounts in the live app. This demo only creates local in-app notifications.'
              : 'Yes. Sign in, open Settings, choose Connect Telegram, open the private link and press Start in the bot. The link expires in ten minutes. Eligible alerts go to that chat without needing an email domain. Send /stop or disconnect in Settings to stop them. API limits, blocked bots and collection delays can affect delivery; it is not guaranteed.',
          ],
          [
            'What does the chart tell me?',
            demo
              ? 'The chart shows synthetic recorded checks in this demo. Gaps are not filled with invented prices, and a limited history never establishes an all-time low.'
              : 'The chart shows permitted retained retailer observations. If the source does not allow retention, no history is displayed. Gaps are not filled with invented prices, and a limited history never establishes an all-time low.',
          ],
          [
            'Can I paste a retailer link?',
            demo
              ? 'Direct product links are validated in demo mode. Live resolution runs in the separate live catalog.'
              : `Paste a direct product URL from ${STORE_NAMES.join(', ')}. Collection errors are shown explicitly. Short links and unsupported hosts are not fetched.`,
          ],
          [
            'How are purchases and affiliate links handled?',
            demo
              ? 'Purchases take place at the retailer. This demo has no purchase destinations.'
              : 'Visit the retailer using the product offer link. Price Atlas does not process orders. Direct links have no affiliate attribution, and commission never influences ranking.',
          ],
          [
            'What is needed for the live service?',
            demo
              ? 'The live app needs real source connections, verified accounts, a database and an operating collection worker. This demo runs separately with synthetic observations.'
              : 'The hosted app uses PostgreSQL and verified accounts. Source policies control comparison, history and alert capabilities. Reliable alerts need an operating collection worker. Telegram needs a configured bot; email to other users needs a verified sender domain. Account connection and delivery status are shown in Settings.',
          ],
        ].map(([q, a]) => (
          <details className="faq" key={q}>
            <summary>
              {q}
              <Plus size={17} />
            </summary>
            <p>{a}</p>
          </details>
        ))}
        <div className="notice">
          <Link2 size={20} />
          <span>
            Found an incorrect match or price? Open the product and choose “Report a price or match
            issue.” Your report is stored with a support reference.
          </span>
        </div>
        <RetailerCoverage />
      </section>
    );
  }
}
function PageHeading({
  title,
  description,
  object,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  /** One of our own 3D objects beside the title. */
  object?: string;
}) {
  return (
    <div className={object ? 'page-heading with-object' : 'page-heading'} data-turn>
      <h1>{title}</h1>
      <p className="muted">{description}</p>
      {object && <TurnObject name={object} />}
    </div>
  );
}
function Empty({
  object = 'lens',
  title,
  text,
  action,
}: {
  icon?: typeof Search;
  /** Which of our own 3D objects stands above the words. */
  object?: string;
  title: string;
  text: string;
  action: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <TurnObject name={object} />
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}
