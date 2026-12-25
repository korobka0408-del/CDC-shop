import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminView } from './components/AdminView';
import { CartDrawer } from './components/CartDrawer';
import { CatalogDrawer, type CatalogDrawerSelection } from './components/CatalogDrawer';
import { CustomerAuthModal } from './components/CustomerAuthModal';
import { CustomerCabinetModal, type CustomerCabinetTab } from './components/CustomerCabinetModal';
import { Header } from './components/Header';
import { ProductModal } from './components/ProductModal';
import { SeoHead } from './components/SeoHead';
import { StoBookingModal } from './components/StoBookingModal';
import type { StickySearchMode } from './components/StickySearchDock';
import { StorefrontView } from './components/StorefrontView';
import {
  CATEGORIES,
  withDiscountedProduct,
  type ActiveVinVehicle,
  type CartItem,
  type CategoryId,
  type CustomerGarageCar,
  type CustomerOrderSummary,
  type CustomerProfile,
  type PublicProduct,
  type StorefrontConfig,
  type VinDecodeResult,
} from './types';
import { formatSelectedCarLabel, type SelectedCar } from './utils/carCatalog';
import { getShippingCutoffStatus } from './utils/shippingCutoff';
import type { DynamicCatalogGroup, WarehouseGroupId } from './utils/dynamicCatalog';
import {
  loadCachedProductPhotos,
  mergeProductPhotos,
  saveCachedProductPhotos,
} from './utils/productPhotos';
import {
  MAX_SEARCH_HISTORY,
  SEARCH_HISTORY_KEY,
  loadSearchHistory,
  saveSearchHistory,
} from './utils/searchHistory';
import {
  hasForbiddenVinLetters,
  isValidVinInput,
  normalizeVinInput,
  vinInfoToActiveVehicle,
} from './utils/vinClient';
import { searchAutotechnicsDb } from './utils/autotechnicsDb';

const DEFAULT_CONFIG: StorefrontConfig = {
  storeName: 'Car Dream Custom',
  shortLogo: 'CDC',
  logoUrl: '',
  phonePrimary: '+38 (067) 412-88-30',
  phoneSecondary: '+38 (093) 204-15-70',
  email: 'sales@cardreamcustom.ua',
  city: 'Черкаси',
  pickupAddress: 'м. Черкаси, вул. Благовісна, 370',
  workHours: 'Пн–Сб: 09:00–15:00',
  ibanRecipient: 'ФОП Коробка Андрій Анатолійович',
  ibanCode: 'UA723052990000026006030212070',
  ibanEdrpou: '3301814731',
  heroTitle: 'Точний підбір автозапчастин за артикулом та VIN-кодом',
  heroSubtitle:
    'Власний склад СТО у Черкасах із відправкою в день замовлення та швидкою доставкою по всій Україні.',
  heroCta: 'Знайти запчастину',
};

const CART_STORAGE_KEY = 'cdc_cart_v1';
const ACTIVE_VIN_STORAGE_KEY = 'cdc_active_vin_v1';
const SELECTED_CAR_STORAGE_KEY = 'cdc_selected_car_v1';
const STOREFRONT_STORAGE_KEY = 'cdc_shop_settings';
const LEGACY_STOREFRONT_STORAGE_KEY = 'cdc_storefront_v1';
const GOOGLE_CLIENT_ID_STORAGE_KEY = 'cdc_google_oauth_client_id';
const CUSTOMER_TOKEN_STORAGE_KEY = 'cdc_customer_token_v1';
const CUSTOMER_PROFILE_STORAGE_KEY = 'cdc_customer_profile_v1';
const WAREHOUSE_ITEMS_STORAGE_KEY = 'cdc_warehouse_items';
const WAREHOUSE_LAST_SYNC_STORAGE_KEY = 'cdc_warehouse_last_sync';
const MANUAL_PRICES_STORAGE_KEY = 'cdc_manual_prices';

function applyCachedManualPrices(items: PublicProduct[]): PublicProduct[] {
  try {
    const raw = localStorage.getItem(MANUAL_PRICES_STORAGE_KEY);
    if (!raw) return items;
    const map = JSON.parse(raw) as Record<string, number>;
    if (!map || typeof map !== 'object' || Array.isArray(map)) return items;
    return items.map((it) => {
      const manual = map[it.id] ?? map[it.sku.trim().toUpperCase()];
      if (typeof manual !== 'number' || !Number.isFinite(manual) || manual <= 0) {
        return it;
      }
      const rounded = Math.round(manual * 100) / 100;
      const pct = it.discountPercent && it.discountPercent > 0 && it.discountPercent < 100 ? it.discountPercent : 0;
      if (pct > 0) {
        const oldPrice = Math.round((rounded / (1 - pct / 100)) * 100) / 100;
        return {
          ...it,
          price: rounded,
          baseSalePrice: oldPrice > rounded ? oldPrice : undefined,
        };
      }
      return {
        ...it,
        price: rounded,
        baseSalePrice: undefined,
      };
    });
  } catch {
    return items;
  }
}

function loadCachedWarehouseSnapshot(): {
  items: PublicProduct[];
  lastSync: string | null;
  ts: number;
} {
  try {
    const rawSync = (localStorage.getItem(WAREHOUSE_LAST_SYNC_STORAGE_KEY) || '').trim();
    const rawItems = localStorage.getItem(WAREHOUSE_ITEMS_STORAGE_KEY);
    if (!rawItems) return { items: [], lastSync: rawSync || null, ts: 0 };
    const parsed = JSON.parse(rawItems);
    if (!Array.isArray(parsed)) return { items: [], lastSync: rawSync || null, ts: 0 };
    const valid = parsed.filter(
      (it): it is PublicProduct =>
        Boolean(it) &&
        typeof it === 'object' &&
        typeof it.id === 'string' &&
        typeof it.sku === 'string' &&
        typeof it.price === 'number' &&
        it.inWarehouseNow === true
    );
    const ts = rawSync ? Date.parse(rawSync) : 0;
    return {
      items: applyCachedManualPrices(valid),
      lastSync: rawSync || null,
      ts: Number.isFinite(ts) ? ts : 0,
    };
  } catch {
    return { items: [], lastSync: null, ts: 0 };
  }
}

function loadInitialCustomerToken(): string | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_TOKEN_STORAGE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

function loadInitialCustomerProfile(): CustomerProfile | null {
  try {
    const raw = localStorage.getItem(CUSTOMER_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CustomerProfile;
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.firstName !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function persistCustomerSession(token: string | null, profile: CustomerProfile | null) {
  try {
    if (token) {
      localStorage.setItem(CUSTOMER_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(CUSTOMER_TOKEN_STORAGE_KEY);
    }
    if (profile) {
      localStorage.setItem(CUSTOMER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } else {
      localStorage.removeItem(CUSTOMER_PROFILE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function loadInitialGoogleClientId(): string {
  try {
    return (localStorage.getItem(GOOGLE_CLIENT_ID_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function persistGoogleClientId(clientId: string) {
  try {
    if (clientId.trim()) {
      localStorage.setItem(GOOGLE_CLIENT_ID_STORAGE_KEY, clientId.trim());
    } else {
      localStorage.removeItem(GOOGLE_CLIENT_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedStorefront(): Partial<StorefrontConfig> | null {
  try {
    const raw =
      localStorage.getItem(STOREFRONT_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_STOREFRONT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StorefrontConfig> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const emblemAlias = (parsed as { emblemUrl?: unknown }).emblemUrl;
    const logoUrl =
      typeof parsed.logoUrl === 'string' && parsed.logoUrl.trim()
        ? parsed.logoUrl.trim()
        : typeof emblemAlias === 'string' && emblemAlias.trim()
          ? emblemAlias.trim()
          : '';
    return {
      ...parsed,
      logoUrl,
    };
  } catch {
    return null;
  }
}

function normalizeLegacyWorkHours(hours?: string): string {
  const clean = (hours || '').trim();
  if (!clean || clean === 'Пн–Пт: 08:30–18:30 · Сб: 09:00–15:00') {
    return DEFAULT_CONFIG.workHours;
  }
  return clean;
}

function normalizeLegacyPickupAddress(address?: string): string {
  const clean = (address || '').trim();
  if (!clean || clean === 'м. Черкаси, вул. Смілянська, 144/2') {
    return DEFAULT_CONFIG.pickupAddress;
  }
  return clean;
}

function loadInitialStorefront(): StorefrontConfig {
  const cached = readCachedStorefront();
  if (!cached) return DEFAULT_CONFIG;
  return {
    ...DEFAULT_CONFIG,
    ...cached,
    pickupAddress: normalizeLegacyPickupAddress(cached.pickupAddress),
    workHours: normalizeLegacyWorkHours(cached.workHours),
    logoUrl: typeof cached.logoUrl === 'string' ? cached.logoUrl : '',
  };
}

function mergeStorefrontPreservingSaved(incoming: StorefrontConfig): StorefrontConfig {
  const cached = readCachedStorefront();
  if (!cached) {
    return { ...incoming, logoUrl: (incoming.logoUrl || '').trim() };
  }
  const merged: StorefrontConfig = { ...incoming };
  const keys = Object.keys(DEFAULT_CONFIG) as Array<keyof StorefrontConfig>;
  for (const key of keys) {
    const incomingVal = typeof incoming[key] === 'string' ? incoming[key].trim() : '';
    const cachedVal = typeof cached[key] === 'string' ? (cached[key] as string).trim() : '';
    const defaultVal = DEFAULT_CONFIG[key].trim();
    if (!incomingVal && cachedVal) {
      merged[key] = cachedVal;
    } else if (key !== 'logoUrl' && incomingVal === defaultVal && cachedVal && cachedVal !== defaultVal) {
      // Prevent cold-start default server values from wiping customized settings in localStorage
      merged[key] = cachedVal;
    } else {
      merged[key] = incomingVal || defaultVal;
    }
  }
  merged.pickupAddress = normalizeLegacyPickupAddress(merged.pickupAddress);
  merged.workHours = normalizeLegacyWorkHours(merged.workHours);
  return merged;
}

function persistStorefrontCache(config: StorefrontConfig) {
  try {
    localStorage.setItem(STOREFRONT_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

function loadInitialCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartItem[]) : [];
  } catch {
    return [];
  }
}

function loadInitialActiveVin(): ActiveVinVehicle | null {
  try {
    const raw = localStorage.getItem(ACTIVE_VIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveVinVehicle;
    if (!parsed || typeof parsed.vin !== 'string' || !isValidVinInput(parsed.vin)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function loadInitialSelectedCar(): SelectedCar | null {
  try {
    const raw = localStorage.getItem(SELECTED_CAR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SelectedCar;
    if (!parsed || typeof parsed.make !== 'string' || typeof parsed.model !== 'string' || !parsed.year) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [storefront, setStorefront] = useState<StorefrontConfig>(loadInitialStorefront);
  const [productPhotos, setProductPhotos] = useState<Record<string, string>>(loadCachedProductPhotos);
  const [googleOAuthClientId, setGoogleOAuthClientId] = useState<string>(loadInitialGoogleClientId);
  const [laximoCatalogConfigured, setLaximoCatalogConfigured] = useState<boolean>(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [cutoff, setCutoff] = useState(() => getShippingCutoffStatus());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | 'all'>('all');
  const [selectedGroup, setSelectedGroup] = useState<WarehouseGroupId | 'all'>('all');
  const [activeGroups, setActiveGroups] = useState<DynamicCatalogGroup[]>([]);
  const [warehouseTotalInStock, setWarehouseTotalInStock] = useState(0);
  const [activeHeading, setActiveHeading] = useState<string | null>(null);
  const [activeQuickChips, setActiveQuickChips] = useState<Array<{ label: string; query: string }> | null>(null);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [vinInfo, setVinInfo] = useState<VinDecodeResult | null>(null);
  const [activeVin, setActiveVin] = useState<ActiveVinVehicle | null>(loadInitialActiveVin);
  const [vinDecoding, setVinDecoding] = useState(false);
  const [vinError, setVinError] = useState<string | null>(null);
  const [vinPanelOpen, setVinPanelOpen] = useState(false);
  const [activeSearchMode, setActiveSearchMode] = useState<StickySearchMode>(null);
  const [selectedCar, setSelectedCar] = useState<SelectedCar | null>(loadInitialSelectedCar);
  const [searchHistory, setSearchHistory] = useState<string[]>(loadSearchHistory);
  const [loading, setLoading] = useState(true);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeProduct, setActiveProduct] = useState<PublicProduct | null>(null);
  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);

  // Customer session persisted in localStorage (JWT token + public profile only, never passwords)
  const [customerToken, setCustomerToken] = useState<string | null>(loadInitialCustomerToken);
  const [customer, setCustomer] = useState<CustomerProfile | null>(loadInitialCustomerProfile);
  const [customerOrders, setCustomerOrders] = useState<CustomerOrderSummary[]>([]);
  const [cabinetOpen, setCabinetOpen] = useState(false);
  const [cabinetInitialTab, setCabinetInitialTab] = useState<CustomerCabinetTab>('orders');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [stoModalOpen, setStoModalOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const vinInputRef = useRef<HTMLInputElement>(null);
  const stickyVinInputRef = useRef<HTMLInputElement>(null);
  const lastDecodedVinRef = useRef<string>('');
  const activeVinRef = useRef<ActiveVinVehicle | null>(activeVin);
  const selectedCarRef = useRef<SelectedCar | null>(selectedCar);
  const serverWarehouseLastSyncRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  activeVinRef.current = activeVin;
  selectedCarRef.current = selectedCar;

  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  // Keep 16:00 shipping cutoff live
  useEffect(() => {
    const id = window.setInterval(() => setCutoff(getShippingCutoffStatus()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      if (activeVin) {
        localStorage.setItem(ACTIVE_VIN_STORAGE_KEY, JSON.stringify(activeVin));
      } else {
        localStorage.removeItem(ACTIVE_VIN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [activeVin]);

  useEffect(() => {
    try {
      if (selectedCar) {
        localStorage.setItem(SELECTED_CAR_STORAGE_KEY, JSON.stringify(selectedCar));
      } else {
        localStorage.removeItem(SELECTED_CAR_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [selectedCar]);

  // Silently refresh customer profile & orders when a saved JWT token exists
  useEffect(() => {
    const token = loadInitialCustomerToken();
    if (!token) return;
    fetch('/api/customer/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (res.status === 401) {
          setCustomerToken(null);
          setCustomer(null);
          setCustomerOrders([]);
          persistCustomerSession(null, null);
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((data) => {
        if (data?.customer) {
          const profile = data.customer as CustomerProfile;
          setCustomer(profile);
          setCustomerOrders((data.orders || []) as CustomerOrderSummary[]);
          persistCustomerSession(token, profile);
        }
      })
      .catch(() => {});
  }, []);

  const recordSearchHistory = useCallback((raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const lower = trimmed.toLowerCase();
      const next = [trimmed, ...prev.filter((item) => item.toLowerCase() !== lower)].slice(
        0,
        MAX_SEARCH_HISTORY
      );
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const handleRemoveHistoryItem = useCallback((target: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((item) => item !== target);
      saveSearchHistory(next);
      return next;
    });
  }, []);

  const handleClearHistory = useCallback(() => {
    setSearchHistory([]);
    try {
      localStorage.removeItem(SEARCH_HISTORY_KEY);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const navigate = useCallback((to: string) => {
    window.history.pushState({}, '', to);
    setPathname(new URL(to, window.location.origin).pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loadStorefrontConfig = useCallback(() => {
    fetch('/api/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.storefront) {
          const merged = mergeStorefrontPreservingSaved(data.storefront as StorefrontConfig);
          setStorefront(merged);
          persistStorefrontCache(merged);
        }
        if (data?.productPhotos && typeof data.productPhotos === 'object') {
          const mergedPhotos = mergeProductPhotos(
            loadCachedProductPhotos(),
            data.productPhotos as Record<string, unknown>
          );
          setProductPhotos(mergedPhotos);
          saveCachedProductPhotos(mergedPhotos);
        }
        if (typeof data?.googleOAuthClientId === 'string' && data.googleOAuthClientId.trim()) {
          const cid = data.googleOAuthClientId.trim();
          setGoogleOAuthClientId(cid);
          persistGoogleClientId(cid);
        }
        if (typeof data?.laximoCatalogConfigured === 'boolean') {
          setLaximoCatalogConfigured(data.laximoCatalogConfigured);
        }
        if (Array.isArray(data?.activeGroups)) {
          setActiveGroups(data.activeGroups as DynamicCatalogGroup[]);
        }
        if (typeof data?.warehouseLastSync === 'string' && data.warehouseLastSync.trim()) {
          serverWarehouseLastSyncRef.current = data.warehouseLastSync.trim();
        }
        if (typeof data?.warehouseTotalInStock === 'number') {
          const cached = loadCachedWarehouseSnapshot();
          const serverTs = serverWarehouseLastSyncRef.current
            ? Date.parse(serverWarehouseLastSyncRef.current)
            : 0;
          if (cached.items.length > 0 && cached.ts > (Number.isFinite(serverTs) ? serverTs : 0)) {
            setWarehouseTotalInStock(cached.items.length);
          } else {
            setWarehouseTotalInStock(data.warehouseTotalInStock);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setIsLoadingSettings(false);
      });
  }, []);

  const dismissActiveVin = useCallback(() => {
    lastDecodedVinRef.current = '';
    setActiveVin(null);
    setVinInfo(null);
    setVinError(null);
  }, []);

  const isClientOemArticle = useCallback((raw: string): boolean => {
    const cleaned = raw.trim().replace(/^[«»"']+|[«»"']+$/g, '').trim();
    if (!cleaned || /[а-яіїєґёыэъ]/i.test(cleaned) || !/\d/.test(cleaned)) return false;
    if (!/^[A-Za-z0-9][A-Za-z0-9\-_./\s]*$/.test(cleaned)) return false;
    const compact = cleaned.replace(/[\s\-_./]+/g, '');
    if (compact.length < 3 || compact.length > 28) return false;
    const words = cleaned.split(/\s+/).filter(Boolean);
    return words.length === 1 || (words.length <= 4 && words.every((w) => /^[A-Za-z0-9\-_./]{1,6}$/.test(w)));
  }, []);

  const fetchSearch = useCallback(
    async (
      q: string,
      category: CategoryId | 'all',
      group: WarehouseGroupId | 'all' = 'all',
      options?: {
        preserveVin?: boolean;
        vehicle?: { make?: string; model?: string } | null;
      }
    ) => {
      const trimmedQ = q.trim();
      const isVinSearch = isValidVinInput(trimmedQ);
      if (isVinSearch) {
        setVinDecoding(true);
        setVinError(null);
      } else if (!options?.preserveVin) {
        // Automatically close the VIN selection workspace on normal article/name/catalog searches
        lastDecodedVinRef.current = '';
        setActiveVin(null);
        setVinInfo(null);
        setVinError(null);
      }

      // Resolve vehicle make/model ONLY (never year or "· Електро") for text queries
      const isArticleQuery = isClientOemArticle(trimmedQ);
      let activeVehicle: { make?: string; model?: string } | null = null;
      if (!isVinSearch && !isArticleQuery && trimmedQ) {
        if (options?.vehicle !== undefined) {
          activeVehicle = options.vehicle;
        } else if (options?.preserveVin && activeVinRef.current?.make) {
          activeVehicle = {
            make: activeVinRef.current.make,
            model: activeVinRef.current.model,
          };
        } else if (selectedCarRef.current?.make) {
          activeVehicle = {
            make: selectedCarRef.current.make,
            model: selectedCarRef.current.model,
          };
        }
      }

      setLoading(true);
      setSearchError(null);
      try {
        const params = new URLSearchParams();
        const searchQueryForApi = isArticleQuery ? trimmedQ.toUpperCase() : trimmedQ;
        if (searchQueryForApi) params.set('q', searchQueryForApi);
        if (category !== 'all') params.set('category', category);
        if (group !== 'all') params.set('group', group);
        if (activeVehicle?.make?.trim()) params.set('make', activeVehicle.make.trim());
        if (activeVehicle?.model?.trim()) params.set('model', activeVehicle.model.trim());

        const shouldQueryIdb = !isVinSearch && Boolean(trimmedQ || category !== 'all');
        const idbDirectPromise = shouldQueryIdb
          ? searchAutotechnicsDb({
              query: searchQueryForApi,
              categoryId: category,
              strictArticle: isArticleQuery,
            }).catch(() => [] as PublicProduct[])
          : Promise.resolve([] as PublicProduct[]);

        const [res, directIdbItems] = await Promise.all([
          fetch(`/api/search?${params.toString()}`),
          idbDirectPromise,
        ]);
        if (!res.ok) throw new Error('search_failed');
        const data = await res.json();
        const serverItems = (data.items || []) as PublicProduct[];
        const analogueCodes = Array.isArray(data.analogueCodes)
          ? (data.analogueCodes as string[])
          : [];
        if (!trimmedQ && category === 'all' && group === 'all') {
          const cached = loadCachedWarehouseSnapshot();
          const serverTs = serverWarehouseLastSyncRef.current
            ? Date.parse(serverWarehouseLastSyncRef.current)
            : 0;
          if (cached.items.length > 0 && cached.ts > (Number.isFinite(serverTs) ? serverTs : 0)) {
            setProducts(cached.items);
          } else {
            setProducts(serverItems);
          }
        } else {
          const norm = (s: string) =>
            (s || '').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '');
          const targetArticleNorm = isArticleQuery ? norm(searchQueryForApi) : '';

          let idbItems = directIdbItems;
          if (shouldQueryIdb && !isArticleQuery && analogueCodes.length > 0) {
            const crossIdbItems = await searchAutotechnicsDb({
              query: searchQueryForApi,
              analogueCodes,
              categoryId: category,
              strictArticle: false,
            }).catch(() => [] as PublicProduct[]);
            if (crossIdbItems.length > 0) {
              const seenIdb = new Set(idbItems.map((it) => it.id));
              idbItems = [
                ...idbItems,
                ...crossIdbItems.filter((it) => !seenIdb.has(it.id)),
              ];
            }
          }

          let mergedItems = serverItems;
          if (isArticleQuery && targetArticleNorm.length >= 3) {
            mergedItems = serverItems.filter((it) => {
              if (it.inWarehouseNow) return true;
              const skuN = norm(it.sku);
              const oemN = norm(it.oem);
              return (
                skuN === targetArticleNorm ||
                oemN === targetArticleNorm ||
                skuN.includes(targetArticleNorm) ||
                oemN.includes(targetArticleNorm)
              );
            });
          }

          if (idbItems.length > 0) {
            const photoBySku = new Map<string, string>();
            const byKey = new Map<string, PublicProduct>();
            const warehouseItems: PublicProduct[] = [];
            const supplierItems: PublicProduct[] = [];
            for (const item of mergedItems) {
              const skuKey = norm(item.sku);
              if (item.image && skuKey && !photoBySku.has(skuKey)) {
                photoBySku.set(skuKey, item.image);
              }
              if (item.inWarehouseNow) {
                warehouseItems.push(item);
                byKey.set(`${norm(item.brand)}|${skuKey}`, item);
              } else {
                supplierItems.push(item);
                byKey.set(`${norm(item.brand)}|${skuKey}`, item);
              }
            }
            const addedFromIdb: PublicProduct[] = [];
            for (const local of idbItems) {
              const skuKey = norm(local.sku);
              const oemKey = norm(local.oem);
              if (
                isArticleQuery &&
                targetArticleNorm.length >= 3 &&
                skuKey !== targetArticleNorm &&
                oemKey !== targetArticleNorm &&
                !skuKey.includes(targetArticleNorm) &&
                !oemKey.includes(targetArticleNorm)
              ) {
                continue;
              }
              const key = `${norm(local.brand)}|${skuKey}`;
              const existing = byKey.get(key);
              if (existing) {
                const localFaster =
                  local.deliveryDaysMin <= 1 && existing.deliveryDaysMin > 1;
                if (
                  !existing.inWarehouseNow &&
                  !localFaster &&
                  existing.deliveryDaysMin <= 1 &&
                  local.deliveryDaysMin > 1
                ) {
                  continue;
                }
                if (
                  !existing.inWarehouseNow &&
                  local.price > 0 &&
                  (localFaster || local.price < existing.price)
                ) {
                  const img = local.image || existing.image || photoBySku.get(skuKey);
                  const updated: PublicProduct = {
                    ...local,
                    image: img,
                    imageUrl: img,
                  };
                  const idx = supplierItems.indexOf(existing);
                  if (idx !== -1) supplierItems[idx] = updated;
                  byKey.set(key, updated);
                }
                continue;
              }
              const img = local.image || photoBySku.get(skuKey);
              const withImg: PublicProduct = img ? { ...local, image: img, imageUrl: img } : local;
              byKey.set(key, withImg);
              addedFromIdb.push(withImg);
            }
            if (addedFromIdb.length > 0 || supplierItems.length > 0) {
              const getRank = (item: PublicProduct) => {
                if (!isArticleQuery || !targetArticleNorm) return 2;
                if (norm(item.sku) === targetArticleNorm) return 0;
                if (norm(item.oem) === targetArticleNorm) return 1;
                return 2;
              };
              const combinedSuppliers = [...supplierItems, ...addedFromIdb].sort((a, b) => {
                if (isArticleQuery && targetArticleNorm) {
                  const rA = getRank(a);
                  const rB = getRank(b);
                  if (rA !== rB) return rA - rB;
                  if (rA === 0 && a.deliveryDaysMin !== b.deliveryDaysMin) {
                    return a.deliveryDaysMin - b.deliveryDaysMin;
                  }
                }
                if (a.price !== b.price) return a.price - b.price;
                return a.deliveryDaysMin - b.deliveryDaysMin;
              });
              mergedItems = [...warehouseItems, ...combinedSuppliers];
            }
          } else if (isArticleQuery && targetArticleNorm.length >= 3) {
            const warehouseItems = mergedItems.filter((i) => i.inWarehouseNow);
            const supplierItems = mergedItems.filter((i) => !i.inWarehouseNow);
            const getRank = (item: PublicProduct) => {
              if (norm(item.sku) === targetArticleNorm) return 0;
              if (norm(item.oem) === targetArticleNorm) return 1;
              return 2;
            };
            supplierItems.sort((a, b) => {
              const rA = getRank(a);
              const rB = getRank(b);
              if (rA !== rB) return rA - rB;
              if (rA === 0 && a.deliveryDaysMin !== b.deliveryDaysMin) {
                return a.deliveryDaysMin - b.deliveryDaysMin;
              }
              if (a.price !== b.price) return a.price - b.price;
              return a.deliveryDaysMin - b.deliveryDaysMin;
            });
            mergedItems = [...warehouseItems, ...supplierItems];
          }
          setProducts(mergedItems);
        }
        const decoded = (data.vinInfo || null) as VinDecodeResult | null;
        if (isVinSearch) {
          setVinInfo(decoded);
          if (decoded && decoded.valid) {
            const vehicle = vinInfoToActiveVehicle(decoded);
            if (vehicle) {
              lastDecodedVinRef.current = vehicle.vin;
              setActiveVin(vehicle);
              setVinError(null);
            }
          }
        }
      } catch {
        setSearchError('Не вдалося завантажити результати пошуку. Спробуйте оновити сторінку.');
      } finally {
        setLoading(false);
        if (isVinSearch) setVinDecoding(false);
      }
    },
    [isClientOemArticle]
  );

  const handleDecodeVin = useCallback(async (rawVin: string) => {
    const clean = normalizeVinInput(rawVin);
    if (!clean) {
      setVinError('Введіть 17-значний VIN-код (без літер I, O, Q).');
      return;
    }
    if (hasForbiddenVinLetters(clean)) {
      setVinError('VIN-код не може містити літери I, O або Q.');
      return;
    }
    if (!isValidVinInput(clean)) {
      setVinError('VIN-код має містити рівно 17 латинських символів або цифр (без I, O, Q).');
      return;
    }
    if (lastDecodedVinRef.current === clean && activeVin?.vin === clean) {
      return;
    }
    lastDecodedVinRef.current = clean;
    setVinDecoding(true);
    setVinError(null);
    try {
      const res = await fetch(`/api/vin/decode?vin=${encodeURIComponent(clean)}`);
      const data = await res.json();
      if (!res.ok || !data.vinInfo?.valid) {
        setVinError(data.error || 'Не вдалося розшифрувати VIN-код.');
        lastDecodedVinRef.current = '';
        return;
      }
      const decoded = data.vinInfo as VinDecodeResult;
      setVinInfo(decoded);
      const vehicle = vinInfoToActiveVehicle(decoded);
      if (vehicle) {
        setActiveVin(vehicle);
        showToast(
          `Розшифровано: ${[vehicle.make, vehicle.model, vehicle.year ? `(${vehicle.year})` : ''].filter(Boolean).join(' ') || vehicle.vin}`
        );
      }
    } catch {
      lastDecodedVinRef.current = '';
      setVinError('Помилка зʼєднання під час розшифровки VIN. Спробуйте ще раз.');
    } finally {
      setVinDecoding(false);
    }
  }, [activeVin?.vin, showToast]);

  // Auto-decode when a valid 17-char VIN is typed or pasted into the main search bar
  useEffect(() => {
    if (isAdminRoute) return;
    const clean = normalizeVinInput(searchQuery);
    if (!isValidVinInput(clean)) return;
    if (lastDecodedVinRef.current === clean) return;
    const timer = window.setTimeout(() => {
      handleDecodeVin(clean);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchQuery, isAdminRoute, handleDecodeVin]);

  const handleUpdateVinDetails = useCallback(
    (patch: Partial<Pick<ActiveVinVehicle, 'make' | 'model' | 'engine' | 'customNote'>>) => {
      setActiveVin((prev) => (prev ? { ...prev, ...patch } : prev));
      showToast('Дані автомобіля оновлено.');
    },
    [showToast]
  );

  const handleClearVin = useCallback(() => {
    const prevVin = activeVin?.vin || '';
    lastDecodedVinRef.current = '';
    setActiveVin(null);
    setVinInfo(null);
    setVinError(null);
    if (prevVin && normalizeVinInput(searchQuery) === prevVin) {
      setSearchQuery('');
      fetchSearch('', selectedCategory);
    }
  }, [activeVin?.vin, searchQuery, selectedCategory, fetchSearch]);

  useEffect(() => {
    loadStorefrontConfig();

    const params = new URLSearchParams(window.location.search);
    const catParam = params.get('category');
    const matchedCat = catParam
      ? CATEGORIES.find((c) => c.slug === catParam || c.id === catParam)?.id ?? 'all'
      : 'all';
    const qParam = params.get('q') || '';
    const productParam = params.get('product');

    setSelectedCategory(matchedCat);
    setSearchQuery(qParam);
    fetchSearch(qParam, matchedCat, 'all');

    if (productParam) {
      fetch(`/api/products/${encodeURIComponent(productParam)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.product) setActiveProduct(data.product as PublicProduct);
        })
        .catch(() => {});
    }
  }, [fetchSearch, loadStorefrontConfig]);

  const handleAddToCart = useCallback(
    (rawProduct: PublicProduct) => {
      const product = withDiscountedProduct(rawProduct);
      setCart((prev) => {
        const idx = prev.findIndex((it) => it.product.id === product.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], product, quantity: next[idx].quantity + 1 };
          return next;
        }
        return [...prev, { product, quantity: 1 }];
      });
      showToast(`Додано до кошика: ${product.brand} ${product.sku}`);
    },
    [showToast]
  );

  const handleUpdateQty = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((it) =>
          it.product.id === productId ? { ...it, quantity: it.quantity + delta } : it
        )
        .filter((it) => it.quantity > 0)
    );
  }, []);

  const handleRemoveItem = useCallback((productId: string) => {
    setCart((prev) => prev.filter((it) => it.product.id !== productId));
  }, []);

  const scrollToCatalogResults = useCallback(() => {
    setTimeout(() => {
      const el = document.getElementById('catalog');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 90);
  }, []);

  const handleRunStickyArticleSearch = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed) recordSearchHistory(trimmed);
      if (isAdminRoute) {
        navigate('/');
      }
      setActiveHeading(null);
      setActiveQuickChips(null);
      setSelectedCategory('all');
      setSelectedGroup('all');
      setSearchQuery(trimmed);
      fetchSearch(trimmed, 'all', 'all');
      scrollToCatalogResults();
    },
    [recordSearchHistory, isAdminRoute, navigate, fetchSearch, scrollToCatalogResults]
  );

  const handleDecodeVinFromSticky = useCallback(
    (rawVin: string) => {
      const clean = normalizeVinInput(rawVin);
      if (clean) recordSearchHistory(clean);
      if (isAdminRoute) {
        navigate('/');
      }
      handleDecodeVin(clean);
      scrollToCatalogResults();
    },
    [recordSearchHistory, isAdminRoute, navigate, handleDecodeVin, scrollToCatalogResults]
  );

  const handleSelectCar = useCallback(
    (car: SelectedCar, partQuery: string) => {
      setSelectedCar(car);
      const trimmedPart = partQuery.trim();
      if (trimmedPart) recordSearchHistory(trimmedPart);
      if (isAdminRoute) {
        navigate('/');
      }
      const isArticle = isClientOemArticle(trimmedPart);
      setActiveHeading(
        trimmedPart
          ? isArticle
            ? `Результати пошуку «${trimmedPart}»`
            : `«${trimmedPart}» для ${formatSelectedCarLabel(car)}`
          : `Підбір для ${formatSelectedCarLabel(car)}`
      );
      setActiveQuickChips(null);
      setSelectedCategory('all');
      setSelectedGroup('all');
      setSearchQuery(trimmedPart);
      fetchSearch(trimmedPart, 'all', 'all', {
        preserveVin: false,
        vehicle: isArticle ? null : { make: car.make, model: car.model },
      });
      showToast(`Обрано авто: ${formatSelectedCarLabel(car)}`);
      scrollToCatalogResults();
    },
    [
      recordSearchHistory,
      isAdminRoute,
      navigate,
      isClientOemArticle,
      fetchSearch,
      showToast,
      scrollToCatalogResults,
    ]
  );

  const handleClearCar = useCallback(() => {
    setSelectedCar(null);
    setActiveHeading(null);
  }, []);

  const handleSelectCatalogItem = useCallback(
    ({ query, group, heading, chips }: CatalogDrawerSelection) => {
      dismissActiveVin();
      setSearchQuery(query);
      setSelectedCategory('all');
      setSelectedGroup(group);
      setActiveHeading(heading || null);
      setActiveQuickChips(chips || null);
      if (isAdminRoute) {
        navigate('/');
      }
      fetchSearch(query, 'all', group);
      setTimeout(() => {
        const el = document.getElementById('catalog');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    },
    [dismissActiveVin, isAdminRoute, navigate, fetchSearch]
  );

  const handleNavigateHomeReset = useCallback(() => {
    dismissActiveVin();
    setActiveSearchMode(null);
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedGroup('all');
    setActiveHeading(null);
    setActiveQuickChips(null);
    navigate('/');
    fetchSearch('', 'all', 'all');
  }, [dismissActiveVin, navigate, fetchSearch]);

  const handleOpenCatalogMenu = useCallback(() => {
    dismissActiveVin();
    setCatalogOpen(true);
  }, [dismissActiveVin]);

  const handleResetCategoryMeta = useCallback(() => {
    setActiveHeading(null);
    setActiveQuickChips(null);
  }, []);

  const handleProductPhotosUpdated = useCallback((next: Record<string, string>) => {
    setProductPhotos(next);
    saveCachedProductPhotos(next);
  }, []);

  const handleGoogleOAuthClientIdUpdated = useCallback((cid: string) => {
    setGoogleOAuthClientId(cid);
    persistGoogleClientId(cid);
  }, []);

  const handleStorefrontUpdated = useCallback((next: StorefrontConfig) => {
    setStorefront(next);
    persistStorefrontCache(next);
    setIsLoadingSettings(false);
  }, []);

  const handleCatalogMutated = useCallback(() => {
    loadStorefrontConfig();
    fetchSearch(searchQuery, selectedCategory, selectedGroup);
  }, [loadStorefrontConfig, fetchSearch, searchQuery, selectedCategory, selectedGroup]);

  const cartCount = cart.reduce((sum, it) => sum + it.quantity, 0);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#111827]">
      <SeoHead
        storefront={storefront}
        selectedCategory={selectedCategory}
        searchQuery={searchQuery}
        activeProduct={activeProduct}
        visibleProducts={products}
        isAdminRoute={isAdminRoute}
      />

      <Header
        storefront={storefront}
        isLoadingSettings={isLoadingSettings}
        isSearching={loading}
        cutoff={cutoff}
        cartCount={cartCount}
        customer={customer}
        onOpenCatalog={handleOpenCatalogMenu}
        onOpenStoBooking={() => setStoModalOpen(true)}
        onOpenCart={() => setCartOpen(true)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenCabinet={(tab) => {
          setCabinetInitialTab(tab);
          setCabinetOpen(true);
        }}
        onLogout={() => {
          setCustomerToken(null);
          setCustomer(null);
          setCustomerOrders([]);
          persistCustomerSession(null, null);
          showToast('Ви вийшли з кабінету покупця.');
        }}
        onNavigateHome={handleNavigateHomeReset}
        isAdminRoute={isAdminRoute}
        activeSearchMode={activeSearchMode}
        onChangeSearchMode={setActiveSearchMode}
        searchHistory={searchHistory}
        onRunArticleSearch={handleRunStickyArticleSearch}
        onRemoveHistoryItem={handleRemoveHistoryItem}
        onClearHistory={handleClearHistory}
        onDecodeVin={handleDecodeVinFromSticky}
        vinDecoding={vinDecoding}
        vinError={vinError}
        selectedCar={selectedCar}
        onSelectCar={handleSelectCar}
        onClearCar={handleClearCar}
        stickyVinInputRef={stickyVinInputRef}
      />

      <CatalogDrawer
        open={catalogOpen}
        groups={activeGroups}
        totalInStock={warehouseTotalInStock}
        onClose={() => setCatalogOpen(false)}
        onSelect={handleSelectCatalogItem}
      />

      {isAdminRoute ? (
        <AdminView
          productPhotos={productPhotos}
          onProductPhotosUpdated={handleProductPhotosUpdated}
          onGoogleOAuthClientIdUpdated={handleGoogleOAuthClientIdUpdated}
          onStorefrontUpdated={handleStorefrontUpdated}
          onCatalogMutated={handleCatalogMutated}
        />
      ) : (
        <StorefrontView
          storefront={storefront}
          productPhotos={productPhotos}
          isLoadingSettings={isLoadingSettings}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onRunSearch={(q, cat, grp, options) =>
            fetchSearch(q, cat ?? selectedCategory, grp ?? selectedGroup, options)
          }
          selectedCategory={selectedCategory}
          onSelectCategory={setSelectedCategory}
          selectedGroup={selectedGroup}
          onSelectGroup={setSelectedGroup}
          activeGroups={activeGroups}
          activeHeading={activeHeading}
          activeQuickChips={activeQuickChips}
          onResetCategoryMeta={handleResetCategoryMeta}
          products={products}
          vinInfo={vinInfo}
          activeVin={activeVin}
          vinDecoding={vinDecoding}
          vinError={vinError}
          vinPanelOpen={vinPanelOpen}
          onToggleVinPanel={setVinPanelOpen}
          onDecodeVin={handleDecodeVin}
          onUpdateVinDetails={handleUpdateVinDetails}
          onClearVin={handleClearVin}
          laximoCatalogConfigured={laximoCatalogConfigured}
          loading={loading}
          searchError={searchError}
          onOpenProduct={setActiveProduct}
          onAddToCart={handleAddToCart}
          onNavigateAdmin={() => navigate('/admin')}
          searchInputRef={searchInputRef}
          vinInputRef={vinInputRef}
          searchHistory={searchHistory}
          onRecordSearchHistory={recordSearchHistory}
          onRemoveHistoryItem={handleRemoveHistoryItem}
          onClearHistory={handleClearHistory}
        />
      )}

      <ProductModal
        product={activeProduct}
        productPhotos={productPhotos}
        onClose={() => setActiveProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cart}
        storefront={storefront}
        productPhotos={productPhotos}
        googleOAuthClientId={googleOAuthClientId}
        cutoff={cutoff}
        activeVin={activeVin}
        customer={customer}
        customerToken={customerToken}
        onCustomerAuthenticated={(tok, profile, orders) => {
          setCustomerToken(tok);
          setCustomer(profile);
          setCustomerOrders(orders);
          persistCustomerSession(tok, profile);
          showToast(`Вітаємо, ${profile.firstName}!`);
        }}
        onOrderCreated={(profile, orders) => {
          setCustomer(profile);
          setCustomerOrders(orders);
          persistCustomerSession(customerToken, profile);
        }}
        onOpenCabinet={() => {
          setCabinetInitialTab('orders');
          setCabinetOpen(true);
        }}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCart([])}
      />

      <CustomerAuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        googleOAuthClientId={googleOAuthClientId}
        onAuthenticated={(tok, profile, orders) => {
          setCustomerToken(tok);
          setCustomer(profile);
          setCustomerOrders(orders);
          persistCustomerSession(tok, profile);
          showToast(`Вітаємо, ${profile.firstName}!`);
        }}
      />

      <StoBookingModal
        open={stoModalOpen}
        onClose={() => setStoModalOpen(false)}
        storefront={storefront}
        customer={customer}
        selectedCar={selectedCar}
        activeVin={activeVin}
      />

      <CustomerCabinetModal
        open={cabinetOpen}
        initialTab={cabinetInitialTab}
        onClose={() => setCabinetOpen(false)}
        customer={customer}
        customerToken={customerToken}
        orders={customerOrders}
        onProfileUpdated={(profile) => {
          setCustomer(profile);
          persistCustomerSession(customerToken, profile);
        }}
        onTokenRefreshed={(newTok) => {
          setCustomerToken(newTok);
          persistCustomerSession(newTok, customer);
        }}
        onSelectGarageCar={(car: CustomerGarageCar) => {
          if (car.vin && isValidVinInput(car.vin)) {
            handleDecodeVinFromSticky(car.vin);
          } else {
            handleSelectCar(
              {
                year: car.year || new Date().getFullYear(),
                make: car.make,
                model: car.model,
                engine: car.engine || '',
              },
              ''
            );
          }
        }}
        onLogout={() => {
          setCustomerToken(null);
          setCustomer(null);
          setCustomerOrders([]);
          persistCustomerSession(null, null);
          showToast('Ви вийшли з кабінету покупця.');
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 bg-[#12161C] text-white text-sm font-medium rounded-lg shadow-lg border border-white/10"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
