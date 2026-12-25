export function roundMoney(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function parseMoneyValue(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const normalized = raw
      .replace(/[\s\u00A0]+/g, '')
      .replace(',', '.')
      .replace(/[^\d.-]/g, '');
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[\s_\-.]+/g, '').trim();
}

function isBarcodeKey(normalizedKey: string): boolean {
  return (
    normalizedKey.includes('barcode') ||
    normalizedKey.includes('штрих') ||
    normalizedKey === 'ean' ||
    normalizedKey === 'ean13' ||
    normalizedKey === 'gtin' ||
    normalizedKey === 'upc'
  );
}

function readStringValue(val: unknown): string {
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) return String(val).trim();
  return '';
}

function pickExactValues(row: Record<string, unknown>, wantedKeys: string[]): string[] {
  const entries = Object.entries(row).map(([k, v]) => [normalizeKey(k), v] as const);
  const results: string[] = [];
  for (const wanted of wantedKeys) {
    const target = normalizeKey(wanted);
    for (const [normKey, val] of entries) {
      if (normKey === target) {
        const str = readStringValue(val);
        if (str) results.push(str);
      }
    }
  }
  return results;
}

function pickExactFirstString(row: Record<string, unknown>, wantedKeys: string[]): string {
  return pickExactValues(row, wantedKeys)[0] || '';
}

function pickExactFirstNumber(row: Record<string, unknown>, wantedKeys: string[]): number {
  const entries = Object.entries(row).map(([k, v]) => [normalizeKey(k), v] as const);
  for (const wanted of wantedKeys) {
    const target = normalizeKey(wanted);
    const hit = entries.find(([normKey]) => normKey === target);
    if (hit) {
      const val = parseMoneyValue(hit[1]);
      if (val > 0) return val;
    }
  }
  return 0;
}

/**
 * Detects typical internal/working EAN-13 store barcodes (e.g. 2000000000886).
 */
export function isWorkingBarcode(raw: string): boolean {
  const digits = raw.replace(/\s+/g, '');
  return /^20\d{11}$/.test(digits);
}

const ARTICLE_PRIORITY_KEYS = [
  'sku',
  'article',
  'articlenumber',
  'vendorcode',
  'partnumber',
  'code',
  'productcode',
  'itemcode',
  'kod',
  'артикул',
  'кодтовару',
  'код',
];

const BARCODE_FALLBACK_KEYS = [
  'factorybarcode',
  'barcode',
  'workingbarcode',
  'ean',
  'ean13',
  'заводськийштрихкод',
  'робочийштрихкод',
  'штрихкод',
];

/**
 * Extracts SKU with strict priority: real article/product code first (e.g. 202309218),
 * falling back to factory/working barcode (e.g. 2000000000886) or id only when article is empty.
 */
export function extractWarehouseSku(item: Record<string, unknown>, idx: number): {
  rawId: string;
  cleanSku: string;
  cleanOem: string;
} {
  const rawId = readStringValue(item.id);
  const articleCandidates = pickExactValues(item, ARTICLE_PRIORITY_KEYS);

  // Also check any fuzzy "article" / "артикул" / "код" keys while strictly skipping barcode columns
  const entries = Object.entries(item).map(([k, v]) => [normalizeKey(k), v] as const);
  for (const [normKey, val] of entries) {
    if (isBarcodeKey(normKey)) continue;
    if (normKey.includes('артикул') || normKey.includes('article') || normKey.includes('кодтовару')) {
      const str = readStringValue(val);
      if (str && !articleCandidates.includes(str)) articleCandidates.push(str);
    }
  }

  const oemCandidates = pickExactValues(item, ['oem', 'оем', 'original', 'oemnumber']);
  const barcodeCandidates = pickExactValues(item, BARCODE_FALLBACK_KEYS);

  // Prefer the first real non-working-barcode article/code; if none, prefer non-barcode OEM
  const preferredArticle =
    articleCandidates.find((c) => !isWorkingBarcode(c)) ||
    oemCandidates.find((c) => !isWorkingBarcode(c)) ||
    articleCandidates[0] ||
    oemCandidates[0] ||
    barcodeCandidates[0] ||
    rawId ||
    `CDC-${idx + 1}`;

  const cleanSku = preferredArticle.toUpperCase().replace(/\s+/g, '');
  const preferredOem = oemCandidates[0] || cleanSku;
  const cleanOem = preferredOem.toUpperCase().replace(/\s+/g, '');

  return { rawId, cleanSku, cleanOem };
}

export interface ResolvedWarehousePricing {
  retailPrice: number;
  baseSalePrice?: number;
  discountPercent?: number;
  discountTitle?: string;
  stoBasePrice: number;
  stoSalePrice?: number;
  stoDiscountPercent?: number;
  stoDiscountName?: string;
}

const DISCOUNT_PERCENT_KEYS = [
  'discountPercent',
  'discount',
  'promoPercent',
  'discountRate',
  'discountValue',
  'знижка',
  'відсотокзнижки',
  'процентскидки',
];

const DISCOUNT_TITLE_KEYS = [
  'discountTitle',
  'discountName',
  'promoTitle',
  'promoLabel',
  'promoName',
  'promotionTitle',
  'promotion',
  'акція',
  'назваакції',
  'назвазнижки',
];

const EXPLICIT_BASE_PRICE_KEYS = [
  'baseSalePrice',
  'basePrice',
  'oldPrice',
  'regularPrice',
  'originalPrice',
  'базоваціна',
  'стараціна',
  'цінабеззнижки',
];

const GENERIC_PRICE_KEYS = ['price', 'ціна', 'retailPrice', 'роздріб'];

const EXPLICIT_DISCOUNTED_PRICE_KEYS = [
  'finalPrice',
  'discountedPrice',
  'promoPrice',
  'newPrice',
  'акційнаціна',
  'ціназізнижкою',
  'фінальнаціна',
];

const SALE_PRICE_KEYS = ['salePrice', 'saleprice'];

/**
 * Resolves base old price, final discounted price (preserving kopecks), discount percent,
 * promo title, and raw STO pricing parameters from an STO warehouse item.
 */
export function resolveWarehousePricing(item: Record<string, unknown>): ResolvedWarehousePricing {
  // Parse discount percent (accepts 20, "20%", "-20", etc.)
  let rawDiscountPercent = 0;
  for (const key of DISCOUNT_PERCENT_KEYS) {
    const rawStr = pickExactFirstString(item, [key]);
    if (!rawStr) continue;
    // Skip purely textual promo names mistakenly placed in `discount`
    if (!/\d/.test(rawStr)) continue;
    const parsed = Math.abs(parseMoneyValue(rawStr));
    if (parsed > 0 && parsed < 100) {
      rawDiscountPercent = parsed;
      break;
    }
  }

  // Parse discount/promo title
  let rawDiscountTitle = pickExactFirstString(item, DISCOUNT_TITLE_KEYS);
  if (!rawDiscountTitle) {
    const fallbackDiscountField = pickExactFirstString(item, ['discount']);
    if (fallbackDiscountField && !/\d/.test(fallbackDiscountField)) {
      rawDiscountTitle = fallbackDiscountField;
    }
  }

  const explicitBase = pickExactFirstNumber(item, EXPLICIT_BASE_PRICE_KEYS);
  const genericPrice = pickExactFirstNumber(item, GENERIC_PRICE_KEYS);
  const explicitDiscounted = pickExactFirstNumber(item, EXPLICIT_DISCOUNTED_PRICE_KEYS);
  const salePriceVal = pickExactFirstNumber(item, SALE_PRICE_KEYS);

  const baseCandidate = explicitBase > 0 ? explicitBase : genericPrice;
  const saleCandidate = explicitDiscounted > 0 ? explicitDiscounted : salePriceVal;

  let retailPrice = 0;
  let baseSalePrice: number | undefined;
  let discountPercent: number | undefined;

  if (baseCandidate > 0 && saleCandidate > 0 && saleCandidate < baseCandidate - 0.009) {
    // Both old base price and lower discounted/sale price were provided
    baseSalePrice = roundMoney(baseCandidate);
    retailPrice = roundMoney(saleCandidate);
    discountPercent =
      rawDiscountPercent > 0
        ? Math.round(rawDiscountPercent)
        : Math.round(((baseSalePrice - retailPrice) / baseSalePrice) * 100);
  } else if (baseCandidate > 0 && rawDiscountPercent > 0 && rawDiscountPercent < 100) {
    // Base price + discount percent given (compute final price accurately to 2 decimals)
    baseSalePrice = roundMoney(baseCandidate);
    retailPrice = roundMoney(baseCandidate * (1 - rawDiscountPercent / 100));
    discountPercent = Math.round(rawDiscountPercent);
  } else if (saleCandidate > 0 && rawDiscountPercent > 0 && rawDiscountPercent < 100) {
    // Only salePrice + discountPercent were sent (no separate lower price): compute final discounted price
    baseSalePrice = roundMoney(saleCandidate);
    retailPrice = roundMoney(saleCandidate * (1 - rawDiscountPercent / 100));
    discountPercent = Math.round(rawDiscountPercent);
  } else if (saleCandidate > 0) {
    retailPrice = roundMoney(saleCandidate);
    discountPercent = undefined;
  } else if (baseCandidate > 0) {
    retailPrice = roundMoney(baseCandidate);
    discountPercent = undefined;
  }

  const hasDiscount =
    Boolean(discountPercent && discountPercent > 0) ||
    Boolean(baseSalePrice && retailPrice > 0 && baseSalePrice > retailPrice);

  const resolvedBase =
    hasDiscount && baseSalePrice && baseSalePrice > retailPrice ? baseSalePrice : undefined;
  const resolvedDiscountPct = hasDiscount ? discountPercent : undefined;
  const resolvedDiscountTitle = hasDiscount && rawDiscountTitle ? rawDiscountTitle : undefined;
  const stoBasePrice = Math.max(0, roundMoney(resolvedBase ?? retailPrice));

  return {
    retailPrice: Math.max(0, retailPrice),
    baseSalePrice: resolvedBase,
    discountPercent: resolvedDiscountPct,
    discountTitle: resolvedDiscountTitle,
    stoBasePrice,
    stoSalePrice: hasDiscount && retailPrice > 0 ? roundMoney(retailPrice) : undefined,
    stoDiscountPercent: resolvedDiscountPct,
    stoDiscountName: resolvedDiscountTitle,
  };
}
