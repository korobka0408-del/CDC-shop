import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Car,
  Check,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  MapPin,
  Search,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  CATEGORY_QUICK_CHIPS,
  formatPriceUAH,
  getProductDiscountInfo,
  type ActiveVinVehicle,
  type CategoryId,
  type PublicProduct,
  type StorefrontConfig,
  type VinDecodeResult,
} from '../types';
import type { DynamicCatalogGroup, WarehouseGroupId } from '../utils/dynamicCatalog';
import { hasForbiddenVinLetters, isValidVinInput, normalizeVinInput } from '../utils/vinClient';
import { buildGoogleMapsUrl } from '../utils/maps';
import { resolveProductPhotoSrc } from '../utils/productPhotos';
import { CdcMark } from './CdcMark';
import { ProductVisual } from './ProductVisual';
import { SearchHistoryDropdown } from './SearchHistoryDropdown';
import { VinCatalogWorkspace } from './VinCatalogWorkspace';

interface StorefrontViewProps {
  storefront: StorefrontConfig;
  productPhotos: Record<string, string>;
  isLoadingSettings?: boolean;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onRunSearch: (
    query: string,
    category?: CategoryId | 'all',
    group?: WarehouseGroupId | 'all',
    options?: { preserveVin?: boolean }
  ) => void;
  selectedCategory: CategoryId | 'all';
  onSelectCategory: (cat: CategoryId | 'all') => void;
  selectedGroup: WarehouseGroupId | 'all';
  onSelectGroup: (group: WarehouseGroupId | 'all') => void;
  activeGroups: DynamicCatalogGroup[];
  activeHeading: string | null;
  activeQuickChips: Array<{ label: string; query: string }> | null;
  onResetCategoryMeta: () => void;
  products: PublicProduct[];
  vinInfo: VinDecodeResult | null;
  activeVin: ActiveVinVehicle | null;
  vinDecoding: boolean;
  vinError: string | null;
  vinPanelOpen: boolean;
  onToggleVinPanel: (open: boolean) => void;
  onDecodeVin: (rawVin: string) => void;
  onUpdateVinDetails: (patch: Partial<Pick<ActiveVinVehicle, 'make' | 'model' | 'engine' | 'customNote'>>) => void;
  onClearVin: () => void;
  laximoCatalogConfigured?: boolean;
  loading: boolean;
  searchError: string | null;
  onOpenProduct: (product: PublicProduct) => void;
  onAddToCart: (product: PublicProduct) => void;
  onNavigateAdmin: () => void;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  vinInputRef: React.RefObject<HTMLInputElement | null>;
  searchHistory: string[];
  onRecordSearchHistory: (query: string) => void;
  onRemoveHistoryItem: (query: string) => void;
  onClearHistory: () => void;
}

const HERO_IMAGE = '/src/assets/images/hero_auto_parts_1798017961373.jpg';
const QUICK_EXAMPLES = ['GS7Z19E616C', 'OSR2825-2BL', 'LED-лампи', 'Гальмівні колодки'];

export function StorefrontView({
  storefront,
  productPhotos,
  isLoadingSettings = false,
  searchQuery,
  onSearchQueryChange,
  onRunSearch,
  selectedCategory,
  onSelectCategory,
  selectedGroup,
  onSelectGroup,
  activeGroups,
  activeHeading,
  activeQuickChips,
  onResetCategoryMeta,
  products,
  vinInfo,
  activeVin,
  vinDecoding,
  vinError,
  vinPanelOpen,
  onToggleVinPanel,
  onDecodeVin,
  onUpdateVinDetails,
  onClearVin,
  laximoCatalogConfigured = false,
  loading,
  searchError,
  onOpenProduct,
  onAddToCart,
  onNavigateAdmin,
  searchInputRef,
  vinInputRef,
  searchHistory,
  onRecordSearchHistory,
  onRemoveHistoryItem,
  onClearHistory,
}: StorefrontViewProps) {
  const [heroImgError, setHeroImgError] = useState(false);
  const [footerLogoFailed, setFooterLogoFailed] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [openHistorySlot, setOpenHistorySlot] = useState<'hero' | 'catalog' | null>(null);
  const [vinDraft, setVinDraft] = useState('');
  const resultsRef = useRef<HTMLElement>(null);
  const heroSearchWrapRef = useRef<HTMLDivElement>(null);
  const catalogSearchWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFooterLogoFailed(false);
  }, [storefront.logoUrl]);

  const normalizedVinDraft = normalizeVinInput(vinDraft);
  const draftHasForbidden = hasForbiddenVinLetters(vinDraft);
  const draftReady = isValidVinInput(vinDraft);

  // Close history dropdown on outside click or Escape
  useEffect(() => {
    if (!openHistorySlot) return;
    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        openHistorySlot === 'hero' &&
        heroSearchWrapRef.current &&
        !heroSearchWrapRef.current.contains(target)
      ) {
        setOpenHistorySlot(null);
      }
      if (
        openHistorySlot === 'catalog' &&
        catalogSearchWrapRef.current &&
        !catalogSearchWrapRef.current.contains(target)
      ) {
        setOpenHistorySlot(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenHistorySlot(null);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openHistorySlot]);

  // Auto-decode when user types/pastes a valid 17-char VIN into the search input
  useEffect(() => {
    const clean = normalizeVinInput(searchInput);
    if (!isValidVinInput(clean)) return;
    const timer = window.setTimeout(() => {
      onDecodeVin(clean);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput, onDecodeVin]);

  const recordSearchHistory = (raw: string) => {
    onRecordSearchHistory(raw);
  };

  const handleRemoveHistoryItem = (target: string) => {
    onRemoveHistoryItem(target);
  };

  const handleClearHistory = () => {
    onClearHistory();
    setOpenHistorySlot(null);
  };

  const scrollToResults = () => {
    setTimeout(() => {
      resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const executeQueryAndClearInput = (
    raw: string,
    cat: CategoryId | 'all',
    resetMeta = true,
    group: WarehouseGroupId | 'all' = 'all',
    preserveVin = false
  ) => {
    const trimmed = raw.trim();
    if (resetMeta) onResetCategoryMeta();
    if (trimmed) {
      recordSearchHistory(trimmed);
    }
    onSelectGroup(group);
    onSearchQueryChange(trimmed);
    onRunSearch(trimmed, cat, group, { preserveVin });
    setSearchInput('');
    setOpenHistorySlot(null);
    scrollToResults();
  };

  const handleVinFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onDecodeVin(vinDraft);
    recordSearchHistory(normalizeVinInput(vinDraft));
    scrollToResults();
  };

  const handleVehiclePartSearch = (query: string) => {
    onSelectCategory('all');
    executeQueryAndClearInput(query, 'all', true, 'all', true);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const typed = searchInput.trim();
    if (!typed) {
      executeQueryAndClearInput('', 'all', true, 'all');
      return;
    }
    // Global search by OEM article, part name, or VIN searches across ALL warehouse + supplier items
    onSelectCategory('all');
    executeQueryAndClearInput(typed, 'all', true, 'all');
  };

  const handleQuickExample = (value: string) => {
    onSelectCategory('all');
    executeQueryAndClearInput(value, 'all', true, 'all');
  };

  const handleHistorySelect = (value: string) => {
    onSelectCategory('all');
    executeQueryAndClearInput(value, 'all', true, 'all');
  };

  const handleGroupPick = (group: DynamicCatalogGroup) => {
    onResetCategoryMeta();
    onSelectCategory('all');
    onSelectGroup(group.id);
    onSearchQueryChange('');
    setSearchInput('');
    setOpenHistorySlot(null);
    onRunSearch('', 'all', group.id);
    scrollToResults();
  };

  const handleClearFilters = () => {
    onResetCategoryMeta();
    setSearchInput('');
    setOpenHistorySlot(null);
    onSearchQueryChange('');
    onSelectCategory('all');
    onSelectGroup('all');
    onRunSearch('', 'all', 'all', { preserveVin: false });
  };

  const selectedGroupMeta =
    selectedGroup !== 'all' ? activeGroups.find((g) => g.id === selectedGroup) ?? null : null;

  const resultsTitle =
    activeHeading ||
    (selectedGroupMeta
      ? selectedGroupMeta.label
      : selectedCategory !== 'all'
        ? CATEGORY_MAP[selectedCategory].title
        : searchQuery.trim()
          ? `Результати пошуку «${searchQuery.trim()}»`
          : 'Товари в наявності на нашому складі');

  const chipsToShow =
    activeQuickChips && activeQuickChips.length > 0
      ? activeQuickChips
      : selectedGroupMeta && selectedGroupMeta.subcategories.length > 0
        ? selectedGroupMeta.subcategories.map((s) => ({ label: s.label, query: s.query }))
        : CATEGORY_QUICK_CHIPS[selectedCategory];

  const warehouseCount = products.filter((p) => p.inWarehouseNow).length;
  const orderCount = products.length - warehouseCount;

  return (
    <div className="min-h-screen flex flex-col">
      {/* 1. Hero + Omnibox Search */}
      <section className="relative bg-[#151921] text-white">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          {!heroImgError && (
            <img
              src={HERO_IMAGE}
              alt="Автозапчастини преміальної якості"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgError(true)}
              className="w-full h-full object-cover object-right opacity-85"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#11151C] via-[#11151C]/90 to-[#11151C]/35" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 md:py-20 lg:py-24">
          <div className="max-w-2xl">
            <h1
              className="text-3xl sm:text-4xl lg:text-[46px] font-extrabold leading-[1.12] tracking-tight text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {storefront.heroTitle}
            </h1>
            <p className="mt-4 text-base sm:text-lg text-[#CBD5E1] leading-relaxed max-w-xl">
              {storefront.heroSubtitle}
            </p>

            {/* Primary Search Bar with 15-item history dropdown */}
            <div ref={heroSearchWrapRef} className="relative mt-8">
              <form
                onSubmit={handleSearchSubmit}
                className="bg-white rounded-xl p-1.5 shadow-xl flex flex-col sm:flex-row gap-1.5"
                role="search"
              >
                <div className="relative flex-1 flex items-center">
                  <Search className="w-5 h-5 text-[#64748B] ml-3.5 shrink-0 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchInput}
                    onFocus={() => {
                      if (!searchInput.trim() && searchHistory.length > 0) {
                        setOpenHistorySlot('hero');
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchInput(val);
                      if (!val.trim() && searchHistory.length > 0) {
                        setOpenHistorySlot('hero');
                      } else {
                        setOpenHistorySlot(null);
                      }
                    }}
                    placeholder="Пошук автозапчастин за OEM-артикулом, назвою або 17-значним VIN-кодом"
                    aria-label="Пошук автозапчастин за OEM-артикулом, назвою або 17-значним VIN-кодом"
                    className="w-full py-3 pl-3 pr-9 text-sm sm:text-base text-[#111827] placeholder:text-[#64748B] bg-transparent focus:outline-none"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        if (searchHistory.length > 0) setOpenHistorySlot('hero');
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Очистити поле введення"
                      className="absolute right-2.5 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="px-6 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
                >
                  {storefront.heroCta}
                </button>
              </form>

              {openHistorySlot === 'hero' && !searchInput.trim() && (
                <SearchHistoryDropdown
                  items={searchHistory}
                  onSelect={handleHistorySelect}
                  onRemoveItem={handleRemoveHistoryItem}
                  onClearAll={handleClearHistory}
                />
              )}
            </div>

            {/* Clear hint for ordering any part by OEM or VIN */}
            <p className="mt-3.5 text-xs sm:text-sm text-[#E2E8F0] leading-relaxed">
              Потрібна інша деталь під замовлення? Введіть OEM-артикул деталі або VIN-код авто у пошук вище — підберемо з доставкою 1–3 дні
            </p>

            {/* Quiet example queries + dedicated VIN lookup toggle */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-[#94A3B8]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Наприклад:</span>
                {QUICK_EXAMPLES.map((ex, idx) => (
                  <span key={ex} className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuickExample(ex)}
                      className="font-mono text-[#E2E8F0] hover:text-white underline decoration-[#475569] hover:decoration-white underline-offset-4 transition-colors cursor-pointer"
                    >
                      {ex}
                    </button>
                    {idx < QUICK_EXAMPLES.length - 1 && (
                      <span aria-hidden="true" className="text-[#475569]">·</span>
                    )}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  onToggleVinPanel(!vinPanelOpen);
                  if (!vinPanelOpen) {
                    setTimeout(() => vinInputRef.current?.focus(), 80);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-[#93C5FD] hover:text-white font-semibold underline decoration-[#3B82F6] underline-offset-4 cursor-pointer whitespace-nowrap"
              >
                <Car className="w-3.5 h-3.5" />
                <span>{vinPanelOpen ? 'Сховати підбір за VIN' : 'Підбір за 17-значним VIN'}</span>
              </button>
            </div>

            {/* Dedicated "Підбір за VIN" panel */}
            {vinPanelOpen && (
              <div
                id="vin-lookup"
                className="mt-5 p-4 bg-[#0F172A]/85 backdrop-blur-sm border border-[#3B82F6]/50 rounded-xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="vin-panel-input" className="text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                    <Car className="w-4 h-4 text-[#93C5FD]" />
                    <span>Підбір за VIN-кодом (усі авто, включно з 2023–2026 р.в.)</span>
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      draftHasForbidden
                        ? 'text-[#FCA5A5]'
                        : draftReady
                          ? 'text-[#86EFAC]'
                          : 'text-[#CBD5E1]'
                    }`}
                  >
                    {normalizedVinDraft.length} / 17
                  </span>
                </div>
                <form onSubmit={handleVinFormSubmit} className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="vin-panel-input"
                    ref={vinInputRef}
                    type="text"
                    maxLength={22}
                    value={vinDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVinDraft(val);
                      if (isValidVinInput(val)) {
                        onDecodeVin(val);
                      }
                    }}
                    placeholder="Введіть 17 символів VIN (без I, O, Q)"
                    className="flex-1 px-3.5 py-2.5 text-sm font-mono uppercase tracking-wider text-[#111827] bg-white rounded-lg placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#60A5FA]"
                  />
                  <button
                    type="submit"
                    disabled={vinDecoding}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[42px]"
                  >
                    {vinDecoding && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{vinDecoding ? 'Розшифровка...' : 'Розшифрувати VIN'}</span>
                  </button>
                </form>
                {draftHasForbidden ? (
                  <p className="text-xs text-[#FCA5A5]">
                    У VIN-коді не використовуються літери I, O та Q (замість них зазвичай 1 або 0).
                  </p>
                ) : (
                  <p className="text-[11px] text-[#CBD5E1]">
                    Автоматична розшифровка марки, моделі, року та двигуна з техпаспорта (працює також безпосередньо у головному рядку пошуку вище).
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Dynamic In-Stock Categories Catalog (strictly non-empty groups from STO warehouse) */}
      {activeGroups.length > 0 && (
        <section id="categories" className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-7">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#111827] tracking-tight">
                Категорії в наявності на складі
              </h2>
              <p className="mt-1 text-sm text-[#5B6472]">
                Показані лише розділи з актуальними товарами в наявності. Будь-яку іншу деталь знайдете через пошук за артикулом або VIN вище.
              </p>
            </div>
            {(selectedGroup !== 'all' || selectedCategory !== 'all' || searchQuery) && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="text-sm font-medium text-[#1D4ED8] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer self-start sm:self-auto"
              >
                Показати всі позиції
              </button>
            )}
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              activeGroups.length >= 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
            } gap-5`}
          >
            {activeGroups.map((group) => {
              const isActive = selectedGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => handleGroupPick(group)}
                  className={`group text-left bg-white rounded-xl border transition-all duration-200 overflow-hidden flex flex-col cursor-pointer hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                    isActive ? 'border-[#1D4ED8] ring-1 ring-[#1D4ED8]' : 'border-[#E2E6EC]'
                  }`}
                >
                  <div className="aspect-[4/3] bg-[#EAEFF4] overflow-hidden">
                    <ProductVisual
                      image={group.image}
                      categoryId={group.categoryId}
                      alt={group.label}
                      isCategoryCard
                      className="group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-[#111827] leading-snug group-hover:text-[#1D4ED8] transition-colors">
                        {group.label}
                      </h3>
                      <ArrowRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#1D4ED8] group-hover:translate-x-0.5 transition-all shrink-0 mt-0.5" />
                    </div>
                    <p className="mt-1.5 text-xs text-[#5B6472] leading-relaxed">{group.examples}</p>
                    <p className="mt-auto pt-2.5 text-xs font-semibold text-[#15803D] tabular-nums">
                      В наявності: {group.count} поз.
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Catalog / Search Results */}
      <section
        id="catalog"
        ref={resultsRef}
        className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-16 scroll-mt-44"
      >
        {/* Always-visible active search bar at top of results section */}
        <div ref={catalogSearchWrapRef} className="relative mb-5">
          <form
            onSubmit={handleSearchSubmit}
            className="bg-white border border-[#CBD5E1] rounded-xl p-1.5 shadow-sm flex flex-col sm:flex-row gap-1.5"
            role="search"
            aria-label="Пошук у результатах каталогу"
          >
            <div className="relative flex-1 flex items-center">
              <Search className="w-4 h-4 text-[#64748B] ml-3 shrink-0 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onFocus={() => {
                  if (!searchInput.trim() && searchHistory.length > 0) {
                    setOpenHistorySlot('catalog');
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchInput(val);
                  if (!val.trim() && searchHistory.length > 0) {
                    setOpenHistorySlot('catalog');
                  } else {
                    setOpenHistorySlot(null);
                  }
                }}
                placeholder="Пошук за OEM-артикулом, назвою деталі або VIN-кодом"
                aria-label="Пошук за OEM-артикулом, назвою деталі або VIN-кодом"
                className="w-full py-2.5 pl-2.5 pr-9 text-sm text-[#111827] placeholder:text-[#64748B] bg-transparent focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    if (searchHistory.length > 0) setOpenHistorySlot('catalog');
                  }}
                  aria-label="Очистити поле введення"
                  className="absolute right-2 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
            >
              Знайти
            </button>
          </form>

          {openHistorySlot === 'catalog' && !searchInput.trim() && (
            <SearchHistoryDropdown
              items={searchHistory}
              onSelect={handleHistorySelect}
              onRemoveItem={handleRemoveHistoryItem}
              onClearAll={handleClearHistory}
            />
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#E2E6EC]">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
              {resultsTitle}
            </h2>
            {!loading && (
              <p className="text-xs text-[#5B6472] mt-1 tabular-nums">
                {products.length === 0
                  ? 'Знайдено актуальних позицій: 0'
                  : orderCount > 0 && warehouseCount > 0
                    ? `У наявності на складі CDC: ${warehouseCount} · Під замовлення: ${orderCount}`
                    : warehouseCount > 0
                      ? `У наявності на складі CDC: ${warehouseCount}`
                      : `Знайдено актуальних позицій під замовлення: ${orderCount}`}
              </p>
            )}
          </div>

          {/* Dynamic quick filter tabs — strictly non-empty groups from our warehouse */}
          <div className="flex items-center gap-1 p-1 bg-[#EAECEF] rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={handleClearFilters}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedGroup === 'all' && selectedCategory === 'all' && !activeHeading
                  ? 'bg-white text-[#111827] shadow-sm'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              Усі
            </button>
            {activeGroups.map((group) => (
              <button
                key={group.id}
                type="button"
                onClick={() => handleGroupPick(group)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedGroup === group.id
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {group.shortLabel}{' '}
                <span className="tabular-nums opacity-65">({group.count})</span>
              </button>
            ))}
          </div>
        </div>

        {/* Category-specific quick search hint buttons */}
        <div className="mt-5 p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-xl flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#334155] shrink-0">
            <Search className="w-4 h-4 text-[#1D4ED8] shrink-0" />
            <span>
              {activeHeading || selectedCategory !== 'all'
                ? 'Популярні вузли в цій категорії:'
                : 'Швидкі підказки пошуку (за артикулом або назвою):'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {chipsToShow.map((hint) => (
              <button
                key={`${hint.label}-${hint.query}`}
                type="button"
                onClick={() => handleQuickExample(hint.query)}
                className="px-3 py-1.5 text-xs font-medium text-[#1E3A8A] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg transition-colors cursor-pointer"
              >
                {hint.label}
              </button>
            ))}
          </div>
        </div>

        {/* VIN decoding status / error */}
        {vinDecoding && (
          <div className="mt-5 p-4 bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl flex items-center gap-2.5 text-sm font-medium text-[#1E3A8A]">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>Розшифровуємо 17-значний VIN-код...</span>
          </div>
        )}

        {vinError && !vinDecoding && (
          <div className="mt-5 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl flex items-center justify-between gap-3 text-sm text-[#B91C1C]">
            <span>{vinError}</span>
            <button
              type="button"
              onClick={onClearVin}
              className="text-xs font-semibold text-[#991B1B] hover:underline whitespace-nowrap cursor-pointer"
            >
              Очистити
            </button>
          </div>
        )}

        {/* Active decoded VIN two-column B2B workspace */}
        {activeVin ? (
          <VinCatalogWorkspace
            vehicle={activeVin}
            products={products}
            productPhotos={productPhotos}
            searchQuery={searchQuery}
            loading={loading}
            laximoCatalogConfigured={laximoCatalogConfigured}
            onUpdateVehicleDetails={onUpdateVinDetails}
            onClearVin={() => {
              setVinDraft('');
              onClearVin();
            }}
            onSearchForVehicle={handleVehiclePartSearch}
            onOpenProduct={onOpenProduct}
            onAddToCart={onAddToCart}
          />
        ) : (
          <>
            {vinInfo && !vinInfo.valid && (
              <div className="mt-5 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#991B1B]">
                    VIN <span className="font-mono">{vinInfo.vin}</span>
                  </p>
                  <p className="text-xs text-[#B91C1C] mt-0.5">{vinInfo.note}</p>
                </div>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="text-xs font-medium text-[#991B1B] hover:underline whitespace-nowrap cursor-pointer self-start sm:self-auto"
                >
                  Скинути VIN
                </button>
              </div>
            )}

            {searchError && (
              <div className="mt-6 p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-sm text-[#B91C1C]">
                {searchError}
              </div>
            )}

            {loading ? (
              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="bg-white rounded-xl border border-[#E2E6EC] overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-[#EAECEF]" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 w-28 bg-[#EAECEF] rounded" />
                      <div className="h-5 w-3/4 bg-[#EAECEF] rounded" />
                      <div className="h-4 w-1/2 bg-[#EAECEF] rounded" />
                      <div className="h-10 w-full bg-[#EAECEF] rounded-lg mt-4" />
                    </div>
                  </div>
                ))}
              </div>
            ) : products.length === 0 ? (
              <div className="mt-8 bg-white rounded-xl border border-[#E2E6EC] p-10 text-center">
                <p className="text-base font-bold text-[#111827]">
                  {searchQuery.trim()
                    ? 'За вашим запитом нічого не знайдено'
                    : 'У цій категорії на складі зараз немає позицій у наявності'}
                </p>
                <p className="text-sm text-[#5B6472] mt-1.5 max-w-md mx-auto">
                  {searchQuery.trim()
                    ? 'Спробуйте ввести коротший OEM-артикул без пробілів або перевірити іншу назву деталі.'
                    : 'Скористайтеся рядком пошуку за OEM-артикулом, назвою або 17-значним VIN-кодом, щоб перевірити актуальні пропозиції під замовлення.'}
                </p>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="mt-5 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer"
                >
                  {selectedCategory !== 'all' || searchQuery.trim() ? 'Показати товари зі складу' : 'Оновити список'}
                </button>
              </div>
            ) : (
              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((product) => {
                  const photoSrc = resolveProductPhotoSrc(product, productPhotos);
                  const discount = getProductDiscountInfo(product);
                  const badgeLabel =
                    discount.percent > 0
                      ? discount.title
                        ? `-${discount.percent}% · ${discount.title}`
                        : `-${discount.percent}%`
                      : discount.title;
                  return (
              <article
                key={product.id}
                className="relative bg-white rounded-xl border border-[#E2E6EC] overflow-hidden flex flex-col hover:shadow-md hover:-translate-y-0.5 transition-all duration-200"
              >
                <button
                  type="button"
                  onClick={() => onOpenProduct(product)}
                  className="relative w-full bg-white overflow-hidden text-left cursor-pointer"
                >
                  {discount.hasDiscount && badgeLabel && (
                    <span className="absolute top-2.5 left-2.5 z-10 max-w-[calc(100%-20px)] truncate bg-red-600 text-white text-[11px] font-bold px-2 py-1 rounded-md shadow-sm leading-none tabular-nums">
                      {badgeLabel}
                    </span>
                  )}
                  <ProductVisual
                    image={photoSrc}
                    categoryId={product.categoryId}
                    alt={`${product.brand} ${product.title}`}
                    brand={product.brand}
                    sku={product.sku}
                    variant="card"
                  />
                </button>

                <div className="p-5 flex-1 flex flex-col">
                  {/* Unboxed quiet metadata */}
                  <div className="flex items-center gap-1.5 text-xs text-[#5B6472] min-w-0">
                    <span className="font-semibold text-[#334155] truncate">{product.brand}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums truncate">{product.sku}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="mt-1.5 text-left text-base font-semibold text-[#111827] hover:text-[#1D4ED8] transition-colors leading-snug line-clamp-2 cursor-pointer"
                  >
                    {product.title}
                  </button>

                  <p className="mt-1.5 text-xs text-[#64748B] truncate">
                    OEM: <span className="font-mono">{product.oem}</span>
                  </p>

                  {/* Availability / Delivery line — strictly customer-safe */}
                  <div
                    className={`mt-3 inline-flex items-center gap-1.5 text-xs font-semibold ${
                      product.inWarehouseNow ? 'text-[#15803D]' : 'text-[#1D4ED8]'
                    }`}
                  >
                    {product.inWarehouseNow ? (
                      <Check className="w-4 h-4 shrink-0" />
                    ) : (
                      <Truck className="w-4 h-4 shrink-0" />
                    )}
                    <span>{product.deliveryLabel}</span>
                  </div>

                  {/* Price & Buy row aligned across cards */}
                  <div className="mt-auto pt-4 flex items-end justify-between gap-3 border-t border-[#F1F5F9]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        {discount.hasDiscount && discount.oldPrice > 0 && (
                          <span className="line-through text-slate-400 text-xs tabular-nums whitespace-nowrap">
                            {formatPriceUAH(discount.oldPrice)}
                          </span>
                        )}
                        <span
                          className={`text-xl font-bold tabular-nums leading-tight whitespace-nowrap ${
                            discount.hasDiscount ? 'text-red-600' : 'text-[#111827]'
                          }`}
                        >
                          {formatPriceUAH(product.price)}
                        </span>
                      </div>
                      {discount.hasDiscount && discount.title && (
                        <span className="block text-xs font-medium text-red-600 mt-0.5 leading-snug">
                          {discount.title}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onAddToCart(product)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
                    >
                      <ShoppingCart className="w-3.5 h-3.5" />
                      <span>В кошик</span>
                    </button>
                  </div>
                </div>
              </article>
              );
              })}
              </div>
            )}
          </>
        )}
      </section>

      {/* 4. Delivery & Payment Trust Strip */}
      <section id="delivery" className="bg-white border-t border-[#E2E6EC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="flex items-start gap-3.5">
              <Truck className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#111827]">Доставка по всій Україні</h3>
                <p className="text-sm text-[#5B6472] mt-1 leading-relaxed">
                  Нова Пошта, Укрпошта (за індексом) та Meest Пошта. Товари в наявності відправляємо в день оплати (до 16:00), під замовлення — за 1–3 дні.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <MapPin className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#111827]">Самовивіз у м. {storefront.city}</h3>
                <p className="text-sm text-[#5B6472] mt-1 leading-relaxed">
                  <a
                    href={buildGoogleMapsUrl(storefront.pickupAddress)}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Відкрити на Google Картах"
                    className="inline-flex items-center gap-1 text-[#1D4ED8] hover:text-[#1E40AF] hover:underline cursor-pointer transition-colors"
                  >
                    <span>{storefront.pickupAddress}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  </a>
                  . {storefront.workHours}.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <CreditCard className="w-5 h-5 text-[#1D4ED8] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#111827]">Оплата за реквізитами IBAN</h3>
                <p className="text-sm text-[#5B6472] mt-1 leading-relaxed">
                  100% передоплата за офіційними реквізитами IBAN (ФОП). Мінімальна сума замовлення — від 500 ₴.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer id="contacts" className="bg-[#12161C] text-[#CBD5E1] mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pb-8 border-b border-white/10">
            <div>
              <div className="flex items-center gap-2.5">
                {storefront.logoUrl && !footerLogoFailed ? (
                  <img
                    src={storefront.logoUrl}
                    alt={storefront.storeName}
                    referrerPolicy="no-referrer"
                    onError={() => setFooterLogoFailed(true)}
                    className="h-10 w-10 object-contain rounded shrink-0"
                  />
                ) : isLoadingSettings ? (
                  <span aria-hidden="true" className="h-10 w-10 rounded shrink-0" />
                ) : (
                  <CdcMark className="bg-[#1D4ED8]" />
                )}
                <p
                  className="text-lg font-extrabold text-white tracking-tight"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {storefront.storeName}
                </p>
              </div>
              <p className="text-sm text-[#94A3B8] mt-2 leading-relaxed max-w-xs">
                Інтернет-магазин автозапчастин для європейських, японських та корейських автомобілів.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white mb-2.5">Контакти</p>
              <div className="space-y-1.5 text-sm">
                <p className="tabular-nums">
                  <a href={`tel:${storefront.phonePrimary.replace(/[^\d+]/g, '')}`} className="hover:text-white transition-colors">
                    {storefront.phonePrimary}
                  </a>
                </p>
                {storefront.phoneSecondary && (
                  <p className="tabular-nums">
                    <a href={`tel:${storefront.phoneSecondary.replace(/[^\d+]/g, '')}`} className="hover:text-white transition-colors">
                      {storefront.phoneSecondary}
                    </a>
                  </p>
                )}
                {storefront.email && (
                  <p>
                    <a href={`mailto:${storefront.email}`} className="hover:text-white transition-colors">
                      {storefront.email}
                    </a>
                  </p>
                )}
              </div>
            </div>
            <div>
              <p className="text-sm font-semibold text-white mb-2.5">Графік та самовивіз</p>
              <p className="text-sm text-[#CBD5E1]">
                <a
                  href={buildGoogleMapsUrl(storefront.pickupAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Відкрити на Google Картах"
                  className="inline-flex items-center gap-1.5 text-[#CBD5E1] hover:text-white hover:underline cursor-pointer transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0 text-[#93C5FD]" />
                  <span>{storefront.pickupAddress}</span>
                  <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
                </a>
              </p>
              <p className="text-xs text-[#94A3B8] mt-1.5">{storefront.workHours}</p>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#94A3B8]">
            <p>© {new Date().getFullYear()} {storefront.storeName}. Усі права захищено.</p>
            <a
              href="/admin"
              onClick={(e) => {
                e.preventDefault();
                onNavigateAdmin();
              }}
              aria-label="Вхід в адмін-панель"
              title="Панель адміністратора"
              className="inline-flex items-center justify-center p-2 text-[#64748B] hover:text-[#E2E8F0] rounded-lg hover:bg-white/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
            >
              <Lock className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
