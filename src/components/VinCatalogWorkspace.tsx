import { useMemo, useState } from 'react';
import {
  ArrowDownNarrowWide,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Layers,
  Pencil,
  Search,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import {
  formatPriceUAH,
  formatVinVehicleTitle,
  getProductDiscountInfo,
  type ActiveVinVehicle,
  type PublicProduct,
} from '../types';
import { resolveProductPhotoSrc } from '../utils/productPhotos';
import { ProductVisual } from './ProductVisual';

interface VinTreeNode {
  id: string;
  label: string;
  query: string;
}

interface VinTreeGroup {
  id: string;
  label: string;
  items: VinTreeNode[];
}

const VIN_CATALOG_TREE: VinTreeGroup[] = [
  {
    id: 'maintenance',
    label: 'Деталі для ТО',
    items: [
      { id: 'oil-filter', label: 'Фільтр масляний', query: 'Фільтр масляний' },
      { id: 'air-filter', label: 'Фільтр повітряний', query: 'Фільтр повітряний' },
      { id: 'cabin-filter', label: 'Фільтр салонний', query: 'Фільтр салонний' },
      { id: 'spark-plugs', label: 'Свічки запалювання', query: 'Свічки запалювання' },
      { id: 'timing-belt', label: 'Ремінь ГРМ', query: 'Ремінь ГРМ' },
      { id: 'maintenance-pads', label: 'Колодки гальмівні', query: 'Колодки гальмівні' },
    ],
  },
  {
    id: 'engine',
    label: 'Двигун',
    items: [
      { id: 'timing-kit', label: 'Комплект ГРМ', query: 'Комплект ГРМ' },
      { id: 'water-pump', label: 'Помпа водяна', query: 'Помпа водяна' },
      { id: 'gaskets', label: 'Прокладки', query: 'Прокладка' },
      { id: 'rollers', label: 'Ролики', query: 'Ролик' },
    ],
  },
  {
    id: 'cooling',
    label: 'Система охолодження',
    items: [
      { id: 'radiator', label: 'Радіатор', query: 'Радіатор охолодження' },
      { id: 'thermostat', label: 'Термостат', query: 'Термостат' },
      { id: 'hoses', label: 'Патрубки', query: 'Патрубок' },
      { id: 'fan', label: 'Вентилятор', query: 'Вентилятор охолодження' },
    ],
  },
  {
    id: 'suspension',
    label: 'Ходова частина',
    items: [
      { id: 'shock-absorbers', label: 'Амортизатори', query: 'Амортизатор' },
      { id: 'control-arms', label: 'Важелі підвіски', query: 'Важіль підвіски' },
      { id: 'ball-joints', label: 'Кульові опори', query: 'Кульова опора' },
      { id: 'wheel-bearing', label: 'Підшипник ступиці', query: 'Підшипник ступиці' },
    ],
  },
  {
    id: 'steering',
    label: 'Рульове керування',
    items: [
      { id: 'tie-rod', label: 'Рульова тяга', query: 'Рульова тяга' },
      { id: 'tie-rod-end', label: 'Накінечник', query: 'Накінечник рульової тяги' },
      { id: 'steering-rack', label: 'Рейка рульова', query: 'Рульова рейка' },
    ],
  },
  {
    id: 'brakes',
    label: 'Гальмівна система',
    items: [
      { id: 'brake-pads', label: 'Гальмівні колодки', query: 'Гальмівні колодки' },
      { id: 'brake-discs', label: 'Гальмівні диски', query: 'Гальмівні диски' },
      { id: 'calipers', label: 'Супорти', query: 'Супорт гальмівний' },
      { id: 'brake-hoses', label: 'Шланги', query: 'Гальмівний шланг' },
    ],
  },
  {
    id: 'electrics',
    label: 'Електрообладнання',
    items: [
      { id: 'sensors', label: 'Датчики', query: 'Датчик' },
      { id: 'fuses', label: 'Запобіжники', query: 'Запобіжник' },
      { id: 'relays', label: 'Реле', query: 'Реле' },
      { id: 'alternator', label: 'Генератор', query: 'Генератор' },
      { id: 'starter', label: 'Стартер', query: 'Стартер' },
      { id: 'led-bulbs', label: 'LED-лампи', query: 'LED-лампи' },
    ],
  },
  {
    id: 'hvac',
    label: 'Опалення та кондиціонування',
    items: [
      { id: 'blower-motor', label: 'Моторчик пічки', query: 'Моторчик пічки' },
      { id: 'heater-core', label: 'Радіатор пічки', query: 'Радіатор пічки' },
      { id: 'blend-actuator', label: 'Актуатор заслонки', query: 'Актуатор заслонки' },
      { id: 'ac-compressor', label: 'Компресор', query: 'Компресор кондиціонера' },
    ],
  },
];

type SortMode = 'cheapest' | 'fastest';

interface VinCatalogWorkspaceProps {
  vehicle: ActiveVinVehicle;
  products: PublicProduct[];
  productPhotos: Record<string, string>;
  searchQuery: string;
  loading: boolean;
  laximoCatalogConfigured: boolean;
  onUpdateVehicleDetails: (
    patch: Partial<Pick<ActiveVinVehicle, 'make' | 'model' | 'engine' | 'customNote'>>
  ) => void;
  onClearVin: () => void;
  onSearchForVehicle: (query: string) => void;
  onOpenProduct: (product: PublicProduct) => void;
  onAddToCart: (product: PublicProduct) => void;
}

function getDeliveryTermLabel(product: PublicProduct): string {
  if (product.inWarehouseNow) {
    return 'В наявності · Відправка сьогодні';
  }
  const min = Math.max(1, product.deliveryDaysMin || 1);
  const max = Math.max(min, product.deliveryDaysMax || min);
  if (min === max) {
    if (min === 1) return 'Під замовлення · 1 день';
    if (min >= 2 && min <= 4) return `Під замовлення · ${min} дні`;
    return `Під замовлення · ${min} днів`;
  }
  if (max >= 2 && max <= 4) return `Під замовлення · ${min}–${max} дні`;
  return `Під замовлення · ${min}–${max} днів`;
}

export function VinCatalogWorkspace({
  vehicle,
  products,
  productPhotos,
  searchQuery,
  loading,
  laximoCatalogConfigured,
  onUpdateVehicleDetails,
  onClearVin,
  onSearchForVehicle,
  onOpenProduct,
  onAddToCart,
}: VinCatalogWorkspaceProps) {
  const [expandedGroups, setExpandedGroups] = useState<string[]>(['maintenance']);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeLabel, setSelectedNodeLabel] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<SortMode>('cheapest');

  const [editing, setEditing] = useState(false);
  const [draftMake, setDraftMake] = useState(vehicle.make);
  const [draftModel, setDraftModel] = useState(vehicle.model);
  const [draftEngine, setDraftEngine] = useState(vehicle.engine);
  const [draftNote, setDraftNote] = useState(vehicle.customNote);
  const [partQuery, setPartQuery] = useState('');

  const toggleGroup = (groupId: string) => {
    setExpandedGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const handleSelectNode = (groupId: string, node: VinTreeNode) => {
    setExpandedGroups((prev) => (prev.includes(groupId) ? prev : [...prev, groupId]));
    setSelectedNodeId(node.id);
    setSelectedNodeLabel(node.label);
    setPartQuery(node.query);
    onSearchForVehicle(node.query);
  };

  const handleOpenEdit = () => {
    setDraftMake(vehicle.make);
    setDraftModel(vehicle.model);
    setDraftEngine(vehicle.engine);
    setDraftNote(vehicle.customNote);
    setEditing(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateVehicleDetails({
      make: draftMake.trim(),
      model: draftModel.trim(),
      engine: draftEngine.trim(),
      customNote: draftNote.trim(),
    });
    setEditing(false);
  };

  const handlePartSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = partQuery.trim();
    if (!cleaned) return;
    setSelectedNodeId(null);
    setSelectedNodeLabel(null);
    onSearchForVehicle(cleaned);
  };

  const { warehouseItems, orderItems } = useMemo(() => {
    const inStock: PublicProduct[] = [];
    const onOrder: PublicProduct[] = [];

    for (const p of products) {
      if (p.inWarehouseNow) inStock.push(p);
      else onOrder.push(p);
    }

    const compareOffers = (a: PublicProduct, b: PublicProduct) => {
      if (sortMode === 'fastest') {
        const dayDiff = (a.deliveryDaysMin || 1) - (b.deliveryDaysMin || 1);
        if (dayDiff !== 0) return dayDiff;
      }
      const priceDiff = a.price - b.price;
      if (priceDiff !== 0) return priceDiff;
      return (a.deliveryDaysMin || 1) - (b.deliveryDaysMin || 1);
    };

    inStock.sort(compareOffers);
    onOrder.sort(compareOffers);
    return { warehouseItems: inStock, orderItems: onOrder };
  }, [products, sortMode]);

  const title = formatVinVehicleTitle(vehicle);
  const needsEuropeanHint = !vehicle.model || !vehicle.engine;
  const totalCount = warehouseItems.length + orderItems.length;

  const vehicleSpecs = [
    { label: 'Марка', value: vehicle.make || '—' },
    { label: 'Модель', value: vehicle.model || 'Не вказано' },
    { label: 'Рік випуску', value: vehicle.year || '—' },
    { label: 'Двигун', value: vehicle.engine || 'Не вказано' },
    { label: 'Тип кузова', value: vehicle.bodyClass || '—' },
    { label: 'Країна', value: vehicle.country || '—' },
  ];

  const renderOfferRow = (product: PublicProduct) => {
    const photoSrc = resolveProductPhotoSrc(product, productPhotos);
    const discount = getProductDiscountInfo(product);
    const termLabel = getDeliveryTermLabel(product);

    return (
      <article
        key={product.id}
        className="group bg-white border border-[#E2E6EC] hover:border-[#93C5FD] rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4 transition-colors"
      >
        <button
          type="button"
          onClick={() => onOpenProduct(product)}
          className="w-20 h-20 sm:w-[76px] sm:h-[76px] bg-white border border-[#E2E6EC] rounded-lg overflow-hidden shrink-0 cursor-pointer"
        >
          <ProductVisual
            image={photoSrc}
            categoryId={product.categoryId}
            alt={`${product.brand} ${product.title}`}
            brand={product.brand}
            sku={product.sku}
            variant="thumb"
          />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5B6472]">
            <span className="font-bold text-[#111827]">{product.brand}</span>
            <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
            <span className="font-mono font-semibold text-[#1E3A8A] tabular-nums">
              {product.sku}
            </span>
            {product.oem && product.oem !== product.sku && (
              <>
                <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                <span className="font-mono text-[#64748B] truncate">OEM: {product.oem}</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onOpenProduct(product)}
            className="mt-1 text-left text-sm sm:text-[15px] font-semibold text-[#111827] hover:text-[#1D4ED8] transition-colors leading-snug line-clamp-2 cursor-pointer"
          >
            {product.title}
          </button>

          <div
            className={`mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold ${
              product.inWarehouseNow ? 'text-[#15803D]' : 'text-[#1D4ED8]'
            }`}
          >
            {product.inWarehouseNow ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Truck className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{termLabel}</span>
          </div>
        </div>

        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2.5 sm:gap-2 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-[#F1F5F9] shrink-0">
          <div className="text-left sm:text-right">
            {discount.hasDiscount && (
              <div className="flex flex-wrap items-center sm:justify-end gap-1.5 mb-0.5">
                {discount.percent > 0 && (
                  <span className="bg-red-600 text-white text-[11px] font-bold px-1.5 py-0.5 rounded leading-none tabular-nums">
                    -{discount.percent}%{discount.title ? ` · ${discount.title}` : ''}
                  </span>
                )}
                {discount.oldPrice > 0 && (
                  <span className="line-through text-slate-400 text-xs tabular-nums">
                    {formatPriceUAH(discount.oldPrice)}
                  </span>
                )}
              </div>
            )}
            <span
              className={`block text-lg sm:text-xl font-bold tabular-nums leading-tight ${
                discount.hasDiscount ? 'text-red-600' : 'text-[#111827]'
              }`}
            >
              {formatPriceUAH(discount.finalPrice)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onAddToCart(product)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>В кошик</span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Panel: Expandable B2B Part Groups Tree */}
      <aside
        aria-label="Пошук за вузлами"
        className="lg:col-span-4 xl:col-span-3 bg-white border border-[#E2E6EC] rounded-xl overflow-hidden lg:sticky lg:top-20"
      >
        <div className="px-4 py-3.5 bg-[#F8FAFC] border-b border-[#E2E6EC]">
          <h3 className="text-sm font-bold text-[#111827]">Пошук за вузлами</h3>
          <p className="text-xs text-[#5B6472] mt-0.5">
            Оберіть групу для пошуку по всіх базах
          </p>
        </div>

        <nav className="divide-y divide-[#F1F5F9]">
          {VIN_CATALOG_TREE.map((group) => {
            const isExpanded = expandedGroups.includes(group.id);
            const hasSelectedChild = group.items.some((it) => it.id === selectedNodeId);
            return (
              <div key={group.id}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={isExpanded}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-2 text-left text-sm font-semibold transition-colors cursor-pointer ${
                    hasSelectedChild
                      ? 'text-[#1D4ED8] bg-[#EFF6FF]/60'
                      : 'text-[#111827] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <span className="truncate">{group.label}</span>
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#64748B] shrink-0" />
                  )}
                </button>

                {isExpanded && (
                  <ul className="pb-2 px-2 space-y-0.5 bg-[#FAFBFD]">
                    {group.items.map((node) => {
                      const active = selectedNodeId === node.id;
                      return (
                        <li key={node.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectNode(group.id, node)}
                            className={`w-full px-3 py-2 text-left text-xs sm:text-[13px] rounded-lg transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#1D4ED8] text-white font-semibold'
                                : 'text-[#334155] hover:bg-[#EFF6FF] hover:text-[#1E3A8A] font-medium'
                            }`}
                          >
                            {node.label}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Right Main Area: Vehicle Specs Card + Future OEM Schemas Slot + Multi-Source Results */}
      <div className="lg:col-span-8 xl:col-span-9 space-y-5 min-w-0">
        {/* Decoded Vehicle Card */}
        <div className="bg-[#EFF6FF] border border-[#93C5FD] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Car className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-base sm:text-lg font-bold text-[#111827] leading-snug">
                  {title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#334155]">
                  <span>
                    VIN:{' '}
                    <span className="font-mono font-semibold text-[#0F172A]">{vehicle.vin}</span>
                  </span>
                  {vehicle.source === 'nhtsa' && (
                    <>
                      <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                      <span className="text-[#15803D] font-semibold">Перевірено за базою VIN</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!editing && (
                <button
                  type="button"
                  onClick={handleOpenEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-lg transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Уточнити авто</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClearVin}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#475569] hover:text-[#111827] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Змінити / Очистити VIN</span>
              </button>
            </div>
          </div>

          {/* Vehicle Specification Grid */}
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {vehicleSpecs.map((spec) => (
              <div
                key={spec.label}
                className="bg-white/90 border border-[#BFDBFE] rounded-lg px-3 py-2 min-w-0"
              >
                <dt className="text-[11px] font-medium text-[#64748B]">{spec.label}</dt>
                <dd className="text-xs sm:text-sm font-semibold text-[#111827] truncate mt-0.5">
                  {spec.value}
                </dd>
              </div>
            ))}
          </dl>

          {needsEuropeanHint && !editing && (
            <p className="text-xs text-[#475569]">
              Для європейських комплектацій натисніть «Уточнити авто» та вкажіть модель або обʼєм двигуна для точнішої перевірки сумісності при замовленні.
            </p>
          )}

          {editing && (
            <form
              onSubmit={handleSaveEdit}
              className="p-3.5 bg-white border border-[#BFDBFE] rounded-lg space-y-3"
            >
              <p className="text-xs font-semibold text-[#1E3A8A]">
                Уточнити модель або двигун
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label
                    htmlFor="vin-edit-make"
                    className="block text-[11px] font-medium text-[#475569] mb-1"
                  >
                    Марка
                  </label>
                  <input
                    id="vin-edit-make"
                    type="text"
                    value={draftMake}
                    onChange={(e) => setDraftMake(e.target.value)}
                    placeholder="Volkswagen"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vin-edit-model"
                    className="block text-[11px] font-medium text-[#475569] mb-1"
                  >
                    Модель
                  </label>
                  <input
                    id="vin-edit-model"
                    type="text"
                    value={draftModel}
                    onChange={(e) => setDraftModel(e.target.value)}
                    placeholder="Passat B8 / Jetta"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vin-edit-engine"
                    className="block text-[11px] font-medium text-[#475569] mb-1"
                  >
                    Двигун / обʼєм
                  </label>
                  <input
                    id="vin-edit-engine"
                    type="text"
                    value={draftEngine}
                    onChange={(e) => setDraftEngine(e.target.value)}
                    placeholder="1.4 TSI / 2.0 TDI"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="vin-edit-note"
                    className="block text-[11px] font-medium text-[#475569] mb-1"
                  >
                    Примітка (к.с., КПП)
                  </label>
                  <input
                    id="vin-edit-note"
                    type="text"
                    value={draftNote}
                    onChange={(e) => setDraftNote(e.target.value)}
                    placeholder="150 к.с., АКПП"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#111827] bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Зберегти</span>
                </button>
              </div>
            </form>
          )}

          {/* Inline search under this vehicle */}
          <form onSubmit={handlePartSearchSubmit} className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[#BFDBFE]">
            <div className="relative flex-1 flex items-center">
              <Search className="w-4 h-4 text-[#64748B] ml-3 shrink-0 pointer-events-none absolute" />
              <input
                type="text"
                value={partQuery}
                onChange={(e) => setPartQuery(e.target.value)}
                placeholder="Введіть назву деталі або OEM-артикул під це авто..."
                className="w-full pl-9 pr-3 py-2.5 text-xs sm:text-sm text-[#111827] bg-white border border-[#93C5FD] rounded-lg placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Знайти деталь
            </button>
          </form>
        </div>

        {/* Future Paid Original OEM Diagrams Slot (Laximo / Parts-Catalogs API) */}
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#F1F5F9] text-[#334155] flex items-center justify-center shrink-0 mt-0.5">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111827]">
                Оригінальні вузлові схеми (Laximo / Parts-Catalogs API)
              </p>
              <p className="text-xs text-[#5B6472] mt-0.5 leading-relaxed">
                {laximoCatalogConfigured
                  ? 'API-модуль підключено. Після вибору вузла ліворуч інтерактивні OEM-схеми з номерами деталей завантажуються в цьому блоці.'
                  : 'Клікабельні оригінальні креслення вузлів для цього VIN зʼявляться тут автоматично після підключення Laximo або Parts-Catalogs API у розділі Налаштувань (/admin).'}
              </p>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-md whitespace-nowrap self-start sm:self-center shrink-0 ${
              laximoCatalogConfigured
                ? 'bg-[#DCFCE7] text-[#15803D]'
                : 'bg-[#F1F5F9] text-[#475569]'
            }`}
          >
            {laximoCatalogConfigured ? 'API підключено' : 'Модуль очікує API'}
          </span>
        </div>

        {/* Unified Multi-Source Results Header & Sort Switch */}
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#F1F5F9]">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-[#111827] truncate">
                {selectedNodeLabel
                  ? `Пропозиції: ${selectedNodeLabel}`
                  : searchQuery.trim() && searchQuery.trim().toUpperCase() !== vehicle.vin
                    ? `Результати пошуку: «${searchQuery.trim()}»`
                    : 'Товари в наявності та підбір за вузлами'}
              </h3>
              <p className="text-xs text-[#5B6472] mt-0.5">
                {loading
                  ? 'Шукаємо пропозиції по всіх підключених складах...'
                  : `Знайдено позицій: ${totalCount} · Всі ціни вказано з урахуванням актуальної націнки`}
              </p>
            </div>

            <div
              role="group"
              aria-label="Сортування пропозицій"
              className="inline-flex p-1 bg-[#F1F5F9] rounded-lg shrink-0 self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setSortMode('cheapest')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  sortMode === 'cheapest'
                    ? 'bg-white text-[#111827] shadow-sm'
                    : 'text-[#475569] hover:text-[#111827]'
                }`}
              >
                <ArrowDownNarrowWide className="w-3.5 h-3.5" />
                <span>Спочатку найдешевші</span>
              </button>
              <button
                type="button"
                onClick={() => setSortMode('fastest')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  sortMode === 'fastest'
                    ? 'bg-white text-[#1D4ED8] shadow-sm'
                    : 'text-[#475569] hover:text-[#111827]'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Найшвидша доставка</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="p-4 border border-[#E2E6EC] rounded-xl flex items-center gap-4 animate-pulse"
                >
                  <div className="w-[76px] h-[76px] bg-[#EAECEF] rounded-lg shrink-0" />
                  <div className="flex-1 space-y-2.5">
                    <div className="h-3 w-40 bg-[#EAECEF] rounded" />
                    <div className="h-4 w-3/4 bg-[#EAECEF] rounded" />
                    <div className="h-3 w-48 bg-[#EAECEF] rounded" />
                  </div>
                  <div className="h-9 w-24 bg-[#EAECEF] rounded-lg shrink-0" />
                </div>
              ))}
            </div>
          ) : totalCount === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-bold text-[#111827]">
                {selectedNodeLabel || (searchQuery.trim() && searchQuery.trim().toUpperCase() !== vehicle.vin)
                  ? 'За цим запитом наразі немає пропозицій'
                  : 'Оберіть вузол авто у лівій панелі або введіть OEM-артикул'}
              </p>
              <p className="text-xs text-[#5B6472] mt-1.5 max-w-md mx-auto">
                Після натискання на будь-яку групу ліворуч ми одночасно перевіримо власний склад СТО та всі підключені бази запчастин, відсортувавши пропозиції від найдешевшої до дорожчої.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Pinned Own Warehouse Block */}
              {warehouseItems.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#15803D]">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>В наявності · Відправка сьогодні ({warehouseItems.length})</span>
                  </div>
                  <div className="space-y-2.5">
                    {warehouseItems.map(renderOfferRow)}
                  </div>
                </section>
              )}

              {/* Unified Supplier Offers (Zero supplier names exposed) */}
              {orderItems.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#1D4ED8]">
                    <Truck className="w-4 h-4 shrink-0" />
                    <span>
                      Доступно під замовлення ({orderItems.length})
                      {sortMode === 'cheapest'
                        ? ' · від найдешевшої'
                        : ' · найшвидший термін'}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {orderItems.map(renderOfferRow)}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
