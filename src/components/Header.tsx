import { useEffect, useState } from 'react';
import { Clock, Menu, ShoppingCart, User } from 'lucide-react';
import type { CustomerProfile, StorefrontConfig } from '../types';
import type { SelectedCar } from '../utils/carCatalog';
import type { ShippingCutoffInfo } from '../utils/shippingCutoff';
import { CdcMark } from './CdcMark';
import { StickySearchDock, type StickySearchMode } from './StickySearchDock';

interface HeaderProps {
  storefront: StorefrontConfig;
  isLoadingSettings?: boolean;
  cutoff: ShippingCutoffInfo;
  cartCount: number;
  customer: CustomerProfile | null;
  onOpenCatalog: () => void;
  onOpenCart: () => void;
  onOpenCabinet: () => void;
  onNavigateHome: () => void;
  onFocusVin: () => void;
  isAdminRoute: boolean;
  activeSearchMode: StickySearchMode;
  onChangeSearchMode: (mode: StickySearchMode) => void;
  searchHistory: string[];
  onRunArticleSearch: (query: string) => void;
  onRemoveHistoryItem: (query: string) => void;
  onClearHistory: () => void;
  onDecodeVin: (rawVin: string) => void;
  vinDecoding: boolean;
  vinError: string | null;
  selectedCar: SelectedCar | null;
  onSelectCar: (car: SelectedCar, partQuery: string) => void;
  onClearCar: () => void;
  stickyVinInputRef: React.RefObject<HTMLInputElement | null>;
}

export function Header({
  storefront,
  isLoadingSettings = false,
  cutoff,
  cartCount,
  customer,
  onOpenCatalog,
  onOpenCart,
  onOpenCabinet,
  onNavigateHome,
  onFocusVin,
  isAdminRoute,
  activeSearchMode,
  onChangeSearchMode,
  searchHistory,
  onRunArticleSearch,
  onRemoveHistoryItem,
  onClearHistory,
  onDecodeVin,
  vinDecoding,
  vinError,
  selectedCar,
  onSelectCar,
  onClearCar,
  stickyVinInputRef,
}: HeaderProps) {
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [storefront.logoUrl]);

  return (
    <div className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-[#E2E6EC] shadow-sm">
      {/* Live 16:00 shipping cutoff strip */}
      {!isAdminRoute && (
        <div className="min-h-7 py-1 px-4 flex items-center justify-center gap-2 text-[11px] sm:text-xs font-medium bg-[#12161C] text-[#E2E8F0] text-center">
          <Clock className="w-3.5 h-3.5 shrink-0 text-[#93C5FD]" />
          <span>{cutoff.headerLabel}</span>
        </div>
      )}

      <header>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Minimalist ☰ menu trigger + Brand mark / custom emblem + single-line wordmark */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 shrink-0">
            <div className="relative group shrink-0">
              <button
                type="button"
                onClick={onOpenCatalog}
                aria-label="Каталог запчастин"
                title="Каталог запчастин"
                className="inline-flex items-center justify-center w-10 h-10 -ml-2 text-[#111827] hover:bg-[#F1F5F9] active:scale-[0.98] rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span
                role="tooltip"
                className="absolute left-0 top-full mt-1.5 px-2.5 py-1 text-xs font-medium text-white bg-[#12161C] rounded-md shadow-lg whitespace-nowrap opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-opacity duration-150 pointer-events-none z-50"
              >
                Каталог запчастин
              </span>
            </div>

            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
              className="flex items-center gap-2.5 text-base sm:text-xl font-extrabold tracking-tight text-[#111827] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {storefront.logoUrl && !logoFailed ? (
                <img
                  src={storefront.logoUrl}
                  alt={storefront.storeName}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-10 w-10 object-contain rounded shrink-0"
                />
              ) : isLoadingSettings ? (
                <span aria-hidden="true" className="h-10 w-10 rounded shrink-0" />
              ) : (
                <CdcMark />
              )}
              <span>{storefront.storeName}</span>
            </a>
          </div>

          {/* Zone 2: Clean single-line nav links (no admin link shown to shoppers) */}
          {!isAdminRoute ? (
            <nav
              aria-label="Основна навігація"
              className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4B5563]"
            >
              <a
                href="#categories"
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Каталог
              </a>
              <button
                type="button"
                onClick={onFocusVin}
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Підбір за VIN
              </button>
              <a
                href="#delivery"
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Доставка
              </a>
              <a
                href="#contacts"
                className="hover:text-[#111827] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Контакти
              </a>
              {customer && (
                <button
                  type="button"
                  onClick={onOpenCabinet}
                  className="inline-flex items-center gap-1.5 text-[#1D4ED8] hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>{customer.firstName}</span>
                </button>
              )}
            </nav>
          ) : (
            <div className="hidden md:flex items-center">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateHome();
                }}
                className="text-sm font-medium text-[#4B5563] hover:text-[#111827] hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Повернутись до магазину
              </a>
            </div>
          )}

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {!isAdminRoute ? (
              <button
                type="button"
                onClick={onOpenCart}
                aria-label="Відкрити кошик"
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8] min-h-[40px]"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span>Кошик</span>
                <span className="tabular-nums opacity-90">({cartCount})</span>
              </button>
            ) : (
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateHome();
                }}
                className="inline-flex items-center px-4 py-2 text-sm font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Вітрина
              </a>
            )}
          </div>
        </div>
      </header>

      {!isAdminRoute && (
        <StickySearchDock
          activeMode={activeSearchMode}
          onChangeMode={onChangeSearchMode}
          searchHistory={searchHistory}
          onRunArticleSearch={onRunArticleSearch}
          onRemoveHistoryItem={onRemoveHistoryItem}
          onClearHistory={onClearHistory}
          onDecodeVin={onDecodeVin}
          vinDecoding={vinDecoding}
          vinError={vinError}
          selectedCar={selectedCar}
          onSelectCar={onSelectCar}
          onClearCar={onClearCar}
          stickyVinInputRef={stickyVinInputRef}
        />
      )}
    </div>
  );
}
