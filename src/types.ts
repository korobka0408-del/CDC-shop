export type CategoryId =
  | 'engine-service'
  | 'suspension-steering'
  | 'brake-system'
  | 'electrics-lighting'
  | 'cooling-heating'
  | 'oils-chemicals-batteries';

export interface CategoryInfo {
  id: CategoryId;
  slug: string;
  title: string;
  shortTitle: string;
  description: string;
  examples: string;
  image?: string;
}

export type PartSource =
  | 'Наш склад'
  | 'Юнік Трейд'
  | 'АвтоНова-Д'
  | 'Автотехнікс';

/**
 * Public-facing product representation returned to storefront clients.
 * Intentionally excludes supplier names, source labels, wholesale prices,
 * and zero-stock records.
 */
export interface PublicProduct {
  id: string;
  sku: string;
  oem: string;
  brand: string;
  title: string;
  categoryId: CategoryId;
  price: number;
  baseSalePrice?: number;
  discountPercent?: number;
  discountTitle?: string;
  currency: 'UAH';
  inWarehouseNow: boolean;
  availabilityLabel: string;
  deliveryLabel: string;
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  compatibility: string[];
  description: string;
  specs: Record<string, string>;
  image?: string;
  imageUrl?: string;
}

export function getProductDiscountInfo(product: PublicProduct): {
  hasDiscount: boolean;
  oldPrice: number;
  finalPrice: number;
  percent: number;
  title: string;
} {
  const rawPrice = Math.round((Number(product.price) || 0) * 100) / 100;
  const rawBase = Math.round((Number(product.baseSalePrice) || 0) * 100) / 100;
  const rawPct = Number(product.discountPercent || 0);
  const hasValidPct = rawPct > 0 && rawPct < 100;
  const alreadyDiscounted = rawBase > 0 && rawPrice > 0 && rawPrice < rawBase - 0.009;
  const hasDiscount = hasValidPct || alreadyDiscounted;

  if (!hasDiscount) {
    return { hasDiscount: false, oldPrice: 0, finalPrice: rawPrice, percent: 0, title: '' };
  }

  if (alreadyDiscounted) {
    const pct =
      hasValidPct
        ? Math.round(rawPct)
        : Math.round(((rawBase - rawPrice) / rawBase) * 100);
    return {
      hasDiscount: true,
      oldPrice: rawBase,
      finalPrice: rawPrice,
      percent: pct,
      title: (product.discountTitle || '').trim(),
    };
  }

  // Discount percentage is active, but price has not been reduced yet
  const baseForCalc = rawBase > 0 ? rawBase : rawPrice;
  const finalPrice = Math.round(baseForCalc * (1 - rawPct / 100) * 100) / 100;
  return {
    hasDiscount: true,
    oldPrice: baseForCalc > finalPrice ? baseForCalc : 0,
    finalPrice,
    percent: Math.round(rawPct),
    title: (product.discountTitle || '').trim(),
  };
}

export function withDiscountedProduct(product: PublicProduct): PublicProduct {
  const discount = getProductDiscountInfo(product);
  if (!discount.hasDiscount) return product;
  return {
    ...product,
    price: discount.finalPrice,
    baseSalePrice: discount.oldPrice > 0 ? discount.oldPrice : product.baseSalePrice,
    discountPercent: discount.percent > 0 ? discount.percent : product.discountPercent,
    discountTitle: discount.title || product.discountTitle,
  };
}

export interface VinDecodeResult {
  vin: string;
  valid: boolean;
  manufacturer: string;
  country: string;
  year: number | null;
  make?: string;
  model?: string;
  engine?: string;
  bodyClass?: string;
  fuelType?: string;
  source?: 'nhtsa' | 'local';
  brandsMatched: string[];
  note: string;
}

export interface ActiveVinVehicle {
  vin: string;
  make: string;
  model: string;
  year: number | null;
  engine: string;
  country?: string;
  bodyClass?: string;
  fuelType?: string;
  customNote: string;
  source: 'nhtsa' | 'local';
}

export function formatVinVehicleTitle(vehicle: ActiveVinVehicle): string {
  const baseName = [vehicle.make, vehicle.model].filter(Boolean).join(' ').trim();
  const yearPart = vehicle.year ? ` (${vehicle.year})` : '';
  const main = `${baseName || 'Автомобіль'}${yearPart}`;
  const enginePart = vehicle.engine.trim();
  const customPart = vehicle.customNote.trim();
  const extras = [enginePart, customPart].filter(Boolean).join(' · ');
  return extras ? `${main} · ${extras}` : main;
}

export const VIN_QUICK_SEARCHES: Array<{ label: string; query: string }> = [
  { label: 'Фільтр масляний', query: 'Фільтр масляний' },
  { label: 'Фільтр повітряний', query: 'Фільтр повітряний' },
  { label: 'Гальмівні колодки', query: 'Гальмівні колодки' },
  { label: 'Свічки запалювання', query: 'Свічки запалювання' },
  { label: 'Амортизатори', query: 'Амортизатори' },
  { label: 'LED-лампи', query: 'LED' },
];

export interface StorefrontConfig {
  storeName: string;
  shortLogo: string;
  logoUrl: string;
  phonePrimary: string;
  phoneSecondary: string;
  email: string;
  city: string;
  pickupAddress: string;
  workHours: string;
  ibanRecipient: string;
  ibanCode: string;
  ibanEdrpou: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: string;
}

export interface CartItem {
  product: PublicProduct;
  quantity: number;
}

export const MIN_ORDER_AMOUNT = 500;
export const PAYMENT_METHOD_LABEL = '100% оплата на IBAN ФОП';
export const PAYMENT_METHOD_FULL_LABEL = '100% передоплата за офіційними реквізитами IBAN (ФОП)';
export const SHIPPING_PAYMENT_GUARANTEE =
  'Відправка здійснюється після зарахування оплати (замовлення, оплачені до 16:00, відправляються сьогодні)';

export type DeliveryMethod = 'nova-poshta' | 'ukrposhta' | 'meest' | 'pickup-cherkasy';
export type PaymentMethod = 'iban';
export type OrderStatus = 'awaiting_payment' | 'new' | 'processing' | 'shipped' | 'completed' | 'cancelled';

export const DELIVERY_METHOD_LABELS: Record<DeliveryMethod, string> = {
  'nova-poshta': 'Нова Пошта',
  ukrposhta: 'Укрпошта',
  meest: 'Meest Пошта',
  'pickup-cherkasy': 'Самовивіз (м. Черкаси)',
};

export interface CustomerDeliveryDefaults {
  deliveryMethod: DeliveryMethod;
  city: string;
  postalIndex: string;
  branch: string;
}

export interface CustomerGarageCar {
  id: string;
  make: string;
  model: string;
  year: number | null;
  engine?: string;
  vin?: string;
  plate?: string;
  note?: string;
}

export interface CustomerProfile {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  authProvider?: 'local' | 'google';
  createdAt: string;
  savedDelivery: CustomerDeliveryDefaults;
  garage?: CustomerGarageCar[];
}

export interface StoBookingPayload {
  name: string;
  phone: string;
  vehicle: string;
  preferredDate: string;
  comment: string;
}

export interface CustomerOrderSummary {
  id: string;
  number: number;
  createdAt: string;
  status: OrderStatus;
  deliveryMethod: DeliveryMethod;
  city: string;
  postalIndex: string;
  branch: string;
  paymentMethod: PaymentMethod;
  vin?: string;
  vehicleLabel?: string;
  total: number;
  items: Array<{
    sku: string;
    brand: string;
    title: string;
    quantity: number;
    price: number;
    deliveryLabel: string;
  }>;
}

export interface AdminOrderItem {
  productId: string;
  sku: string;
  oem: string;
  brand: string;
  title: string;
  quantity: number;
  retailPrice: number;
  wholesalePrice: number;
  source: PartSource;
  deliveryLabel: string;
}

export interface AdminOrder {
  id: string;
  number: number;
  createdAt: string;
  status: OrderStatus;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  deliveryMethod: DeliveryMethod;
  city: string;
  postalIndex: string;
  novaPoshtaBranch: string;
  paymentMethod: PaymentMethod;
  vin?: string;
  vehicleLabel?: string;
  comment: string;
  items: AdminOrderItem[];
  totalRetail: number;
  totalWholesale: number;
  totalProfit: number;
}

export type AdminAccountId = 'tetiana' | 'andriy';

export interface AdminAccountPublic {
  id: AdminAccountId;
  displayName: string;
  login: string;
}

export type UniqueTradeMode = 'demo' | 'live';

export interface AdminSettingsResponse {
  markupPercent: number;
  shopMarkupPercent: number;
  shopCustomDiscountPercent: number;
  shopCustomDiscountName: string;
  storeSheetScriptUrl: string;
  storeSheetLastPush: string | null;
  warehouseScriptUrl: string;
  warehouseLastSync: string | null;
  warehouseItemCount: number;
  uniqueTradeApiUrl: string;
  uniqueTradeLogin: string;
  uniqueTradeHasKey: boolean;
  uniqueTradeKeyMasked: string;
  uniqueTradeMode: UniqueTradeMode;
  autonovaAuthUrl: string;
  autonovaCatalogUrl: string;
  autonovaLogin: string;
  autonovaHasPassword: boolean;
  autonovaPasswordMasked: string;
  autonovaClientId: string;
  autotechnicsCsvCount: number;
  autotechnicsCsvUpdatedAt: string | null;
  autotechnicsCsvFilename: string | null;
  laximoApiUrl: string;
  laximoHasKey: boolean;
  laximoKeyMasked: string;
  googleOAuthClientId: string;
  telegramHasToken: boolean;
  telegramTokenMasked: string;
  telegramChatId: string;
  storefront: StorefrontConfig;
  currentAdminAccount: AdminAccountPublic;
  customersCount: number;
}

export interface AdminWarehouseItem {
  id: string;
  sku: string;
  brand: string;
  title: string;
  stock: number;
  price: number;
  baseSalePrice?: number;
  discountPercent?: number;
  discountTitle?: string;
  manualPrice?: number;
  sourceImageUrl: string;
  customPhotoUrl: string;
  effectivePhotoUrl: string;
}

export interface CreateOrderPayload {
  customerName: string;
  customerPhone: string;
  deliveryMethod: DeliveryMethod;
  city: string;
  postalIndex: string;
  novaPoshtaBranch: string;
  paymentMethod: PaymentMethod;
  vin?: string;
  vehicleLabel?: string;
  comment: string;
  items: Array<{ productId: string; quantity: number }>;
}

export interface OrderConfirmation {
  id: string;
  number: number;
  createdAt: string;
  total: number;
  deliveryMethod: DeliveryMethod;
  city: string;
  postalIndex: string;
  novaPoshtaBranch: string;
  paymentMethod: PaymentMethod;
  vin?: string;
  vehicleLabel?: string;
  items: Array<{
    sku: string;
    brand: string;
    title: string;
    quantity: number;
    price: number;
    deliveryLabel: string;
  }>;
  ibanRecipient: string;
  ibanCode: string;
  ibanEdrpou: string;
}

export const CATEGORIES: CategoryInfo[] = [
  {
    id: 'engine-service',
    slug: 'dvygun-ta-to',
    title: 'Двигун та витратники для ТО',
    shortTitle: 'Двигун та ТО',
    description: 'Фільтри, ремені, ролики, помпи, прокладки, свічки запалювання та комплекти ГРМ.',
    examples: 'Фільтри · ремені · ролики · помпи · прокладки · свічки',
    image: '/src/assets/images/cat_engine_service_1798017961728.jpg',
  },
  {
    id: 'suspension-steering',
    slug: 'khodova-ta-rulove',
    title: 'Ходова частина та рульове',
    shortTitle: 'Ходова та рульове',
    description: 'Амортизатори, важелі, кульові опори, рульові тяги, стійки стабілізатора та підшипники.',
    examples: 'Амортизатори · важелі · кульові опори · тяги · підшипники',
    image: '/src/assets/images/cat_suspension_steering_1798017961136.jpg',
  },
  {
    id: 'brake-system',
    slug: 'galmivna-systema',
    title: 'Гальмівна система',
    shortTitle: 'Гальма',
    description: 'Гальмівні колодки, вентильовані диски, супорти, ремкомплекти та армовані шланги.',
    examples: 'Колодки · диски · супорти · шланги',
    image: '/src/assets/images/cat_brake_system_1798017963528.jpg',
  },
  {
    id: 'electrics-lighting',
    slug: 'avtoelektryka-ta-osvitlennya',
    title: 'Автоелектрика та освітлення',
    shortTitle: 'Електрика та світло',
    description: 'Датчики ABS та температури, реле, стартери, генератори, котушки запалювання і лампи.',
    examples: 'Датчики · реле · стартери · генератори · котушки · лампи',
    image: '/src/assets/images/cat_electrics_lighting_1798017962306.jpg',
  },
  {
    id: 'cooling-heating',
    slug: 'systema-okholodzhennya',
    title: 'Система охолодження та опалення',
    shortTitle: 'Охолодження',
    description: 'Радіатори двигуна та пічки, термостати, розширювальні бачки, патрубки і вентилятори.',
    examples: 'Радіатори · термостати · патрубки · вентилятори',
    image: '/src/assets/images/cat_cooling_heating_1798017963496.jpg',
  },
  {
    id: 'oils-chemicals-batteries',
    slug: 'mastyla-ta-akumulyatory',
    title: 'Мастила, автохімія та акумулятори',
    shortTitle: 'Мастила та АКБ',
    description: 'Синтетичні моторні й трансмісійні оливи, антифризи, гальмівна рідина та АКБ.',
    examples: 'Моторні оливи · антифризи · автохімія · АКБ',
  },
];

export const CATEGORY_MAP: Record<CategoryId, CategoryInfo> = CATEGORIES.reduce(
  (acc, c) => {
    acc[c.id] = c;
    return acc;
  },
  {} as Record<CategoryId, CategoryInfo>
);

export const CATEGORY_QUICK_CHIPS: Record<
  CategoryId | 'all',
  Array<{ label: string; query: string }>
> = {
  all: [
    { label: 'GS7Z19E616C', query: 'GS7Z19E616C' },
    { label: 'OSR2825-2BL', query: 'OSR2825-2BL' },
    { label: 'LED-лампи', query: 'LED-лампи' },
    { label: 'Запобіжник', query: 'Запобіжник' },
    { label: 'Гальмівні колодки', query: 'Гальмівні колодки' },
    { label: 'Фільтр масляний', query: 'Фільтр масляний' },
  ],
  'engine-service': [
    { label: 'Фільтр масляний', query: 'Фільтр масляний' },
    { label: 'Фільтр повітряний', query: 'Фільтр повітряний' },
    { label: 'Ремінь ГРМ', query: 'Ремінь ГРМ' },
    { label: 'Помпа водяна', query: 'Помпа' },
    { label: 'Свічка запалювання', query: 'Свічка запалювання' },
    { label: 'Котушка запалювання', query: 'Котушка запалювання' },
  ],
  'suspension-steering': [
    { label: 'Амортизатор', query: 'Амортизатор' },
    { label: 'Важіль підвіски', query: 'Важіль' },
    { label: 'Кульова опора', query: 'Кульова опора' },
    { label: 'Підшипник ступиці', query: 'Підшипник' },
    { label: 'Рульова тяга', query: 'Рульова тяга' },
  ],
  'brake-system': [
    { label: 'Гальмівні колодки', query: 'Гальмівні колодки' },
    { label: 'Гальмівний диск', query: 'Гальмівний диск' },
    { label: 'Гальмівний супорт', query: 'Гальмівний супорт' },
    { label: 'Гальмівний шланг', query: 'Гальмівний шланг' },
  ],
  'electrics-lighting': [
    { label: 'LED-лампи', query: 'LED-лампи' },
    { label: 'Автолампа', query: 'Автолампа' },
    { label: 'Запобіжник', query: 'Запобіжник' },
    { label: 'Реле', query: 'Реле' },
    { label: 'Датчик', query: 'Датчик' },
    { label: 'Стартер', query: 'Стартер' },
    { label: 'Генератор', query: 'Генератор' },
  ],
  'cooling-heating': [
    { label: 'Радіатор пічки', query: 'Радіатор пічки' },
    { label: 'Моторчик обігрівача', query: 'Моторчик обігрівача' },
    { label: 'Термостат', query: 'Термостат' },
    { label: 'Патрубок охолодження', query: 'Патрубок' },
  ],
  'oils-chemicals-batteries': [
    { label: 'Моторна олива', query: 'Моторна олива' },
    { label: 'Антифриз', query: 'Антифриз' },
    { label: 'Гальмівна рідина', query: 'Гальмівна рідина' },
    { label: 'Акумулятор', query: 'Акумулятор' },
  ],
};

export function formatPriceUAH(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const hasFraction = Math.abs(rounded - Math.round(rounded)) > 0.001;
  return `${rounded.toLocaleString('uk-UA', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  })} ₴`;
}
