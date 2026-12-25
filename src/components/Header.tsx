import { useEffect, useRef, useState } from 'react';
import {
  Car,
  ChevronDown,
  Clock,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  User,
  Zap,
} from 'lucide-react';
import type { CustomerProfile, StorefrontConfig } from '../types';
import type { SelectedCar } from '../utils/carCatalog';
import type { ShippingCutoffInfo } from '../utils/shippingCutoff';
import { CdcMark } from './CdcMark';
import type { CustomerCabinetTab } from './CustomerCabinetModal';
import { StickySearchDock, type StickySearchMode } from './StickySearchDock';

interface HeaderProps {
  storefront: StorefrontConfig;
  isLoadingSettings?: boolean;
  cutoff: ShippingCutoffInfo;
  cartCount: number;
  customer: CustomerProfile | null;
  onOpenCatalog: () => void;
  onOpenStoBooking: () => void;
  onOpenCart: () => void;
  onOpenAuth: () => void;
  onOpenCabinet: (tab: CustomerCabinetTab) => void;
  onLogout: () => void;
  onNavigateHome: () => void;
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
  onOpenStoBooking,
  onOpenCart,
  onOpenAuth,
  onOpenCabinet,
  onLogout,
  onNavigateHome,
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
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogoFailed(false);
  }, [storefront.logoUrl]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [userMenuOpen]);

  const openCabinetTab = (tab: CustomerCabinetTab) => {
    setUserMenuOpen(false);
    onOpenCabinet(tab);
  };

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
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left Zone: ☰ menu trigger + emblem + single-line store name */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
            <div className="relative group shrink-0">
              <button
                type="button"
                onClick={onOpenCatalog}
                aria-label="Каталог запчастин"
                title="Каталог запчастин"
                className="inline-flex items-center justify-center w-10 h-10 -ml-1.5 sm:-ml-2 text-[#111827] hover:bg-[#F1F5F9] active:scale-[0.98] rounded-lg transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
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
              className="flex items-center gap-2 sm:gap-2.5 text-sm sm:text-xl font-extrabold tracking-tight text-[#111827] whitespace-nowrap min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {storefront.logoUrl && !logoFailed ? (
                <img
                  src={storefront.logoUrl}
                  alt={storefront.storeName}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="h-8 w-8 sm:h-10 sm:w-10 object-contain rounded shrink-0"
                />
              ) : isLoadingSettings ? (
                <span aria-hidden="true" className="h-8 w-8 sm:h-10 sm:w-10 rounded shrink-0" />
              ) : (
                <CdcMark />
              )}
              <span className="truncate">{storefront.storeName}</span>
            </a>
          </div>

          {/* Right Zone: Strictly 3 key buttons on storefront */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {!isAdminRoute ? (
              <>
                {/* 1. Auto-electrician / Diagnostician Booking (Cherkasy) */}
                <button
                  type="button"
                  onClick={onOpenStoBooking}
                  title="Записатися до автоелектрика/діагноста (м. Черкаси)"
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] min-h-[38px] sm:min-h-[40px]"
                >
                  <Zap className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                  <span className="hidden lg:inline">Записатися до автоелектрика/діагноста (м. Черкаси)</span>
                  <span className="hidden sm:inline lg:hidden">Автоелектрик</span>
                </button>

                {/* 2. Cart with counter */}
                <button
                  type="button"
                  onClick={onOpenCart}
                  aria-label="Відкрити кошик"
                  className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1D4ED8] min-h-[38px] sm:min-h-[40px]"
                >
                  <ShoppingCart className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">Кошик</span>
                  <span className="tabular-nums opacity-95">({cartCount})</span>
                </button>

                {/* 3. Customer Auth / Cabinet Dropdown */}
                {!customer ? (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    title="Увійти / Зареєструватися"
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#1E293B] bg-white hover:bg-[#F8FAFC] border border-[#CBD5E1] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] min-h-[38px] sm:min-h-[40px]"
                  >
                    <User className="w-4 h-4 text-[#475569] shrink-0" />
                    <span className="hidden xl:inline">Увійти / Зареєструватися</span>
                    <span className="hidden sm:inline xl:hidden">Увійти</span>
                  </button>
                ) : (
                  <div className="relative shrink-0" ref={userMenuRef}>
                    <button
                      type="button"
                      onClick={() => setUserMenuOpen((prev) => !prev)}
                      aria-haspopup="menu"
                      aria-expanded={userMenuOpen}
                      className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] active:scale-[0.99] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] min-h-[38px] sm:min-h-[40px]"
                    >
                      <User className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline max-w-[120px] truncate">
                        {customer.firstName}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          userMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {userMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Меню кабінету покупця"
                        className="absolute right-0 top-full mt-2 w-60 bg-white border border-[#E2E6EC] rounded-xl shadow-xl py-1.5 z-50"
                      >
                        <div className="px-3.5 py-2 border-b border-[#F1F5F9]">
                          <p className="text-xs font-bold text-[#111827] truncate">
                            {customer.firstName} {customer.lastName}
                          </p>
                          <p className="text-[11px] text-[#64748B] font-mono truncate">
                            {customer.phone || customer.email || ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openCabinetTab('orders')}
                          className="w-full px-3.5 py-2 text-left text-sm text-[#1E293B] hover:bg-[#F1F5F9] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Package className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                          <span>Мої замовлення</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openCabinetTab('garage')}
                          className="w-full px-3.5 py-2 text-left text-sm text-[#1E293B] hover:bg-[#F1F5F9] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Car className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                          <span>Мій гараж (Авто та VIN)</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => openCabinetTab('profile')}
                          className="w-full px-3.5 py-2 text-left text-sm text-[#1E293B] hover:bg-[#F1F5F9] flex items-center gap-2.5 cursor-pointer"
                        >
                          <Settings className="w-4 h-4 text-[#475569] shrink-0" />
                          <span>Налаштування профілю</span>
                        </button>
                        <div className="my-1 border-t border-[#F1F5F9]" />
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setUserMenuOpen(false);
                            onLogout();
                          }}
                          className="w-full px-3.5 py-2 text-left text-sm text-[#B91C1C] hover:bg-[#FEF2F2] flex items-center gap-2.5 cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 shrink-0" />
                          <span>Вийти</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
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
