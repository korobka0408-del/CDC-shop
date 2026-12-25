import { useEffect, useRef, useState } from 'react';
import { Car, ChevronDown, IdCard, Loader2, Search, X } from 'lucide-react';
import {
  CAR_MAKES,
  CAR_YEARS,
  ENGINE_SUGGESTIONS,
  EUROPEAN_POPULAR_MODELS,
  fetchModelsForMakeYear,
  formatSelectedCarLabel,
  type SelectedCar,
} from '../utils/carCatalog';
import { hasForbiddenVinLetters, isValidVinInput, normalizeVinInput } from '../utils/vinClient';
import { SearchHistoryDropdown } from './SearchHistoryDropdown';

export type StickySearchMode = 'article' | 'vin' | 'car' | null;

interface StickySearchDockProps {
  visible: boolean;
  activeMode: StickySearchMode;
  onChangeMode: (mode: StickySearchMode) => void;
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

export function StickySearchDock({
  visible,
  activeMode,
  onChangeMode,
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
}: StickySearchDockProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const articleInputRef = useRef<HTMLInputElement>(null);

  // Panel 1: Article / name search
  const [articleInput, setArticleInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Panel 2: VIN search
  const [vinDraft, setVinDraft] = useState('');

  // Panel 3: Car cascade search
  const [year, setYear] = useState<number>(selectedCar?.year || 2020);
  const [make, setMake] = useState<string>(selectedCar?.make || 'Volkswagen');
  const [model, setModel] = useState<string>(selectedCar?.model || 'Golf');
  const [engine, setEngine] = useState<string>(selectedCar?.engine || '');
  const [carPartQuery, setCarPartQuery] = useState<string>('');
  const [models, setModels] = useState<string[]>(() => EUROPEAN_POPULAR_MODELS[selectedCar?.make || 'Volkswagen'] || []);
  const [loadingModels, setLoadingModels] = useState(false);

  const normalizedVinDraft = normalizeVinInput(vinDraft);
  const draftHasForbidden = hasForbiddenVinLetters(vinDraft);
  const draftReady = isValidVinInput(vinDraft);

  // Sync car form when selectedCar changes externally
  useEffect(() => {
    if (selectedCar) {
      setYear(selectedCar.year);
      setMake(selectedCar.make);
      setModel(selectedCar.model);
      setEngine(selectedCar.engine);
    }
  }, [selectedCar]);

  // Fetch models from NHTSA vPIC merged with popular European models when year or make changes
  useEffect(() => {
    if (activeMode !== 'car') return;
    let cancelled = false;
    setLoadingModels(true);
    fetchModelsForMakeYear(make, year)
      .then((list) => {
        if (cancelled) return;
        setModels(list);
        setModel((prev) => {
          if (prev && list.some((m) => m.toLowerCase() === prev.toLowerCase())) {
            return prev;
          }
          return list[0] || '';
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingModels(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeMode, make, year]);

  const articleInputValueRef = useRef(articleInput);
  articleInputValueRef.current = articleInput;
  const searchHistoryLenRef = useRef(searchHistory.length);
  searchHistoryLenRef.current = searchHistory.length;

  // Auto-focus input when switching panel mode
  useEffect(() => {
    if (activeMode === 'article') {
      const t = window.setTimeout(() => {
        articleInputRef.current?.focus();
        if (!articleInputValueRef.current.trim() && searchHistoryLenRef.current > 0) {
          setShowHistory(true);
        }
      }, 90);
      return () => window.clearTimeout(t);
    }
    if (activeMode === 'vin') {
      const t = window.setTimeout(() => stickyVinInputRef.current?.focus(), 90);
      return () => window.clearTimeout(t);
    }
    setShowHistory(false);
  }, [activeMode, stickyVinInputRef]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!activeMode) return;
    const handleOutside = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        onChangeMode(null);
        setShowHistory(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChangeMode(null);
        setShowHistory(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [activeMode, onChangeMode]);

  const toggleMode = (mode: Exclude<StickySearchMode, null>) => {
    if (activeMode === mode) {
      onChangeMode(null);
      setShowHistory(false);
    } else {
      onChangeMode(mode);
    }
  };

  const handleArticleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = articleInput.trim();
    onRunArticleSearch(trimmed);
    setArticleInput('');
    setShowHistory(false);
    onChangeMode(null);
  };

  const handleHistoryPick = (query: string) => {
    onRunArticleSearch(query);
    setArticleInput('');
    setShowHistory(false);
    onChangeMode(null);
  };

  const handleVinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeVinInput(vinDraft);
    onDecodeVin(clean);
    if (isValidVinInput(clean)) {
      setVinDraft('');
      onChangeMode(null);
    }
  };

  const handleCarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!make || !model) return;
    onSelectCar(
      { year, make, model, engine: engine.trim() },
      carPartQuery.trim()
    );
    setCarPartQuery('');
    onChangeMode(null);
  };

  const modeBtnBase =
    'flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg border transition-all cursor-pointer whitespace-nowrap min-h-[38px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]';

  const modeBtnClass = (mode: Exclude<StickySearchMode, null>) =>
    activeMode === mode
      ? `${modeBtnBase} bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm`
      : `${modeBtnBase} bg-[#F8FAFC] text-[#1E293B] border-[#E2E6EC] hover:bg-[#EFF6FF] hover:border-[#93C5FD] hover:text-[#1D4ED8]`;

  return (
    <div
      ref={dockRef}
      className={`relative transition-[border-color] duration-300 ${
        visible ? 'border-t border-[#F1F5F9]' : 'border-t border-transparent'
      }`}
    >
      {/* Smoothly collapsible 3-button row + selected car strip inside sticky header */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
          visible ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
        aria-hidden={!visible}
      >
        <div className="overflow-hidden">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-2">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                tabIndex={visible ? 0 : -1}
                onClick={() => toggleMode('article')}
                aria-expanded={activeMode === 'article'}
                className={modeBtnClass('article')}
              >
                {isSearching ? (
                  <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                )}
                <span className="truncate hidden sm:inline">За артикулом / назвою</span>
                <span className="truncate sm:hidden">Артикул / назва</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 hidden sm:inline ${
                    activeMode === 'article' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                tabIndex={visible ? 0 : -1}
                onClick={() => toggleMode('vin')}
                aria-expanded={activeMode === 'vin'}
                className={modeBtnClass('vin')}
              >
                <IdCard className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate hidden sm:inline">За VIN-кодом</span>
                <span className="truncate sm:hidden">За VIN</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 hidden sm:inline ${
                    activeMode === 'vin' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                tabIndex={visible ? 0 : -1}
                onClick={() => toggleMode('car')}
                aria-expanded={activeMode === 'car'}
                className={modeBtnClass('car')}
              >
                <Car className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                <span className="truncate">За авто</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 hidden sm:inline ${
                    activeMode === 'car' ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {/* Selected Car compact strip */}
            {selectedCar && (
              <div className="mt-1.5 flex items-center justify-between gap-2 px-3 py-1.5 bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg text-xs">
                <button
                  type="button"
                  tabIndex={visible ? 0 : -1}
                  onClick={() => {
                    onChangeMode('car');
                    setShowHistory(false);
                  }}
                  className="inline-flex items-center gap-1.5 text-[#1E3A8A] font-semibold min-w-0 truncate cursor-pointer hover:underline"
                >
                  <Car className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                  <span className="truncate">
                    Обране авто: {formatSelectedCarLabel(selectedCar)}
                  </span>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    tabIndex={visible ? 0 : -1}
                    onClick={() => {
                      onChangeMode('car');
                      setShowHistory(false);
                    }}
                    aria-expanded={activeMode === 'car'}
                    className="px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#1D4ED8] bg-white hover:bg-[#DBEAFE] border border-[#93C5FD] rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                  >
                    Змінити авто
                  </button>
                  <button
                    type="button"
                    tabIndex={visible ? 0 : -1}
                    onClick={onClearCar}
                    aria-label="Скинути обране авто"
                    title="Скинути обране авто"
                    className="p-1 text-[#1D4ED8] hover:text-[#DC2626] hover:bg-white rounded-md transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Smooth dropdown panel container anchored right underneath the 3 buttons */}
      <div
        className={`absolute left-0 right-0 top-full z-20 bg-white border-b border-[#CBD5E1] shadow-xl transition-all duration-200 origin-top ${
          activeMode && visible
            ? 'opacity-100 translate-y-0 pointer-events-auto visible'
            : 'opacity-0 -translate-y-2 pointer-events-none invisible'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          {/* Mode 1: Article / Name */}
          {activeMode === 'article' && (
            <div className="relative max-w-3xl mx-auto">
              <form onSubmit={handleArticleSubmit} className="flex flex-col sm:flex-row gap-2" role="search">
                <div className="relative flex-1 flex items-center">
                  {isSearching ? (
                    <Loader2 className="w-4 h-4 text-[#1D4ED8] ml-3.5 shrink-0 pointer-events-none animate-spin" />
                  ) : (
                    <Search className="w-4 h-4 text-[#64748B] ml-3.5 shrink-0 pointer-events-none" />
                  )}
                  <input
                    ref={articleInputRef}
                    type="text"
                    value={articleInput}
                    onFocus={() => {
                      if (!articleInput.trim() && searchHistory.length > 0) {
                        setShowHistory(true);
                      }
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setArticleInput(val);
                      if (!val.trim() && searchHistory.length > 0) {
                        setShowHistory(true);
                      } else {
                        setShowHistory(false);
                      }
                    }}
                    placeholder="Введіть OEM-артикул або назву деталі (напр. 17725, VKM31271, колодки)"
                    aria-label="Введіть OEM-артикул або назву деталі"
                    className="w-full py-2.5 pl-2.5 pr-9 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                  />
                  {articleInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setArticleInput('');
                        if (searchHistory.length > 0) setShowHistory(true);
                        articleInputRef.current?.focus();
                      }}
                      aria-label="Очистити"
                      className="absolute right-2.5 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={isSearching}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-75 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
                  >
                    {isSearching && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isSearching ? 'Пошук...' : 'Знайти'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeMode(null)}
                    aria-label="Закрити панель пошуку"
                    className="p-2.5 text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </form>

              {showHistory && !articleInput.trim() && (
                <SearchHistoryDropdown
                  items={searchHistory}
                  onSelect={handleHistoryPick}
                  onRemoveItem={onRemoveHistoryItem}
                  onClearAll={onClearHistory}
                />
              )}
            </div>
          )}

          {/* Mode 2: 17-char VIN */}
          {activeMode === 'vin' && (
            <div className="max-w-3xl mx-auto space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="sticky-vin-input" className="font-bold text-[#0F172A] flex items-center gap-1.5">
                  <IdCard className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Підбір деталей за 17-значним VIN-кодом</span>
                </label>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    draftHasForbidden
                      ? 'text-[#DC2626]'
                      : draftReady
                        ? 'text-[#15803D]'
                        : 'text-[#64748B]'
                  }`}
                >
                  {normalizedVinDraft.length} / 17
                </span>
              </div>
              <form onSubmit={handleVinSubmit} className="flex flex-col sm:flex-row gap-2">
                <input
                  id="sticky-vin-input"
                  ref={stickyVinInputRef}
                  type="text"
                  maxLength={22}
                  value={vinDraft}
                  onChange={(e) => setVinDraft(e.target.value)}
                  placeholder="Напр. 3VWCB7BU7KM248906"
                  aria-label="17-значний VIN-код автомобіля"
                  className="flex-1 py-2.5 px-3.5 text-sm font-mono uppercase tracking-wider text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={vinDecoding || !draftReady}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
                  >
                    {vinDecoding && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Підібрати за VIN</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeMode(null)}
                    aria-label="Закрити панель пошуку за VIN"
                    className="p-2.5 text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </form>
              {draftHasForbidden ? (
                <p className="text-xs text-[#DC2626]">
                  VIN-код не може містити літери I, O або Q.
                </p>
              ) : vinError ? (
                <p className="text-xs text-[#DC2626]">{vinError}</p>
              ) : (
                <p className="text-xs text-[#64748B]">
                  Після розшифровки відкриється дерево вузлів авто та підбір деталей за всіма базами.
                </p>
              )}
            </div>
          )}

          {/* Mode 3: Car Cascade Selector */}
          {activeMode === 'car' && (
            <form onSubmit={handleCarSubmit} className="max-w-5xl mx-auto space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs sm:text-sm font-bold text-[#0F172A] flex items-center gap-1.5">
                  <Car className="w-4 h-4 text-[#1D4ED8]" />
                  <span>Підбір запчастин за автомобілем</span>
                </p>
                <button
                  type="button"
                  onClick={() => onChangeMode(null)}
                  aria-label="Закрити підбір за авто"
                  className="p-1 text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] rounded-md transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="car-year" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Рік випуску
                  </label>
                  <select
                    id="car-year"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="w-full py-2 px-2.5 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                  >
                    {CAR_YEARS.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="car-make" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Марка
                  </label>
                  <select
                    id="car-make"
                    value={make}
                    onChange={(e) => {
                      const nextMake = e.target.value;
                      setMake(nextMake);
                      const fallback = EUROPEAN_POPULAR_MODELS[nextMake] || [];
                      setModels(fallback);
                      setModel(fallback[0] || '');
                    }}
                    className="w-full py-2 px-2.5 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                  >
                    {CAR_MAKES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="car-model"
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569] mb-1"
                  >
                    <span>Модель</span>
                    {loadingModels && <Loader2 className="w-3 h-3 animate-spin text-[#1D4ED8]" />}
                  </label>
                  <select
                    id="car-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    disabled={loadingModels && models.length === 0}
                    className="w-full py-2 px-2.5 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white disabled:opacity-60"
                  >
                    {models.length === 0 ? (
                      <option value="">Завантаження...</option>
                    ) : (
                      models.map((mod) => (
                        <option key={mod} value={mod}>
                          {mod}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="car-engine" className="block text-[11px] font-semibold text-[#475569] mb-1">
                    Двигун / Рестайлінг
                  </label>
                  <input
                    id="car-engine"
                    type="text"
                    list="cdc-engine-suggestions"
                    value={engine}
                    onChange={(e) => setEngine(e.target.value)}
                    placeholder="Напр. 2.0 TDI"
                    className="w-full py-2 px-2.5 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                  />
                  <datalist id="cdc-engine-suggestions">
                    {ENGINE_SUGGESTIONS.map((eng) => (
                      <option key={eng} value={eng} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={carPartQuery}
                  onChange={(e) => setCarPartQuery(e.target.value)}
                  placeholder='Назва деталі (напр. "важіль", "колодки", "фільтр")'
                  aria-label="Назва деталі для обраного авто"
                  className="flex-1 py-2.5 px-3.5 text-sm text-[#111827] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={!make || !model || isSearching}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
                >
                  {isSearching && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSearching ? 'Пошук...' : 'Знайти для цього авто'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
