import { useEffect, useRef, useState } from 'react';
import {
  Car,
  ChevronDown,
  ChevronUp,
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
  isSearching?: boolean;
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
  isSearching = false,
}: HeaderProps) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const [isMiniMode, setIsMiniMode] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogoFailed(false);
  }, [storefront.logoUrl]);

  // Track whether the main dark hero banner has scrolled past the top of the viewport
  useEffect(() => {
    if (isAdminRoute) {
      setPastHero(false);
      setIsMiniMode(false);
      return;
    }

    let rafId = 0;
    const evaluateHeroScroll = () => {
      rafId = 0;
      const heroEl = document.getElementById('hero-banner');
      if (!heroEl) {
        setPastHero(false);
        setIsMiniMode(false);
        return;
      }
      const rect = heroEl.getBoundingClientRect();
      setPastHero((prev) => {
        // Hysteresis prevents flicker at the boundary as the sticky dock expands/collapses
        const next = prev ? rect.bottom <= 128 : rect.bottom <= 88;
        if (!next) {
          setIsMiniMode(false);
        }
        return next;
      });
    };

    const onScrollOrResize = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(evaluateHeroScroll);
      }
    };

    evaluateHeroScroll();
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isAdminRoute]);

  const effectiveMiniMode = !isAdminRoute && pastHero && isMiniMode;
  const showSearchDock = !isAdminRoute && ((pastHero && !isMiniMode) || Boolean(activeSearchMode));
  const showToggleTab = !isAdminRoute && pastHero && !activeSearchMode;

  const handleToggleMiniMode = () => {
    setIsMiniMode((prev) => {
      const next = !prev;
      if (next && activeSearchMode) {
        onChangeSearchMode(null);
      }
      return next;
    });
  };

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
    <div className="sticky top-0 z-50 bg-white/95 backdrop-blur border-b border-[#E2E6EC] shadow-sm transition-all duration-300">
      {/* Live 16:00 shipping cutoff strip (smoothly hides in mini-mode) */}
      {!isAdminRoute && (
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
            effectiveMiniMode ? 'grid-rows-[0fr] opacity-0 pointer-events-none' : 'grid-rows-[1fr] opacity-100'
          }`}
          aria-hidden={effectiveMiniMode}
        >
          <div className="overflow-hidden">
            <div className="min-h-7 py-1 px-4 flex items-center justify-center gap-2 text-[11px] sm:text-xs font-medium bg-[#12161C] text-[#E2E8F0] text-center">
              <Clock className="w-3.5 h-3.5 shrink-0 text-[#93C5FD]" />
              <span>{cutoff.headerLabel}</span>
            </div>
          </div>
        </div>
      )}

      <header>
        <div
          className={`max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 transition-[height] duration-300 ease-in-out ${
            effectiveMiniMode ? 'h-12 sm:h-13' : 'h-14 sm:h-16'
          }`}
        >
          {/* Left Zone: ☰ menu trigger + emblem + single-line store name (smoothly hides in mini-mode) */}
          <div
            aria-hidden={effectiveMiniMode}
            className={`flex items-center gap-2 sm:gap-3 min-w-0 transition-all duration-300 ease-in-out ${
              effectiveMiniMode
                ? 'max-w-0 opacity-0 pointer-events-none overflow-hidden -translate-x-2'
                : 'max-w-[70%] opacity-100 shrink translate-x-0'
            }`}
          >
            <div className="relative group shrink-0">
              <button
                type="button"
                tabIndex={effectiveMiniMode ? -1 : 0}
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
              tabIndex={effectiveMiniMode ? -1 : 0}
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

          {/* Right Zone: Strictly 3 key buttons on storefront (Auto-electrician hides in mini-mode) */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0 ml-auto">
            {!isAdminRoute ? (
              <>
                {/* 1. Auto-electrician / Diagnostician Booking (Cherkasy) */}
                <button
                  type="button"
                  tabIndex={effectiveMiniMode ? -1 : 0}
                  aria-hidden={effectiveMiniMode}
                  onClick={onOpenStoBooking}
                  title="Записатися до автоелектрика/діагноста (м. Черкаси)"
                  className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] active:scale-[0.99] rounded-lg transition-all duration-300 ease-in-out whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                    effectiveMiniMode
                      ? 'max-w-0 px-0 py-0 opacity-0 pointer-events-none overflow-hidden border-0'
                      : 'max-w-[420px] px-2.5 sm:px-3.5 py-2 opacity-100 min-h-[38px] sm:min-h-[40px]'
                  }`}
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
          visible={showSearchDock}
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
          isSearching={isSearching}
        />
      )}

      {/* Centered white semicircular mini-mode toggle tab (only when scrolled past dark hero banner) */}
      {!isAdminRoute && (
        <button
          type="button"
          onClick={handleToggleMiniMode}
          tabIndex={showToggleTab ? 0 : -1}
          aria-expanded={!effectiveMiniMode}
          aria-hidden={!showToggleTab}
          aria-label={effectiveMiniMode ? 'Розгорнути повну шапку з пошуком' : 'Згорнути шапку до міні-режиму'}
          title={effectiveMiniMode ? 'Розгорнути повну шапку з пошуком' : 'Згорнути шапку до міні-режиму'}
          className={`absolute left-1/2 -translate-x-1/2 top-full z-10 inline-flex items-center justify-center w-12 h-5 bg-white/95 backdrop-blur border-x border-b border-[#E2E6EC] rounded-b-full shadow-sm text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#F8FAFC] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
            showToggleTab
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-1 pointer-events-none'
          }`}
        >
          {effectiveMiniMode ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      )}
    </div>
  );
}
