import crypto from 'node:crypto';
import net from 'node:net';
import type { CategoryId, PartSource } from '../src/types';
import { extractWarehouseSku, resolveWarehousePricing, roundMoney } from '../src/utils/warehouseMapping';
import { fixMojibakeText } from '../src/utils/textEncoding';
import { extractPureArticle, isOemArticleQuery, stripQueryNoise } from './searchQuery';

export interface InventoryRecord {
  id: string;
  sku: string;
  oem: string;
  brand: string;
  title: string;
  categoryId: CategoryId;
  /** Wholesale cost price (used for supplier profit calculation & markup) */
  wholesalePrice: number;
  /** Direct retail price if stored on own warehouse sheet */
  retailPrice?: number;
  /** Old price before discount from STO warehouse */
  baseSalePrice?: number;
  /** Discount percentage from STO warehouse */
  discountPercent?: number;
  /** Promotional discount title from STO warehouse */
  discountTitle?: string;
  /** Raw STO base price before shop-level markup/discount adjustment */
  stoBasePrice?: number;
  /** Raw STO sale price before shop-level markup/discount adjustment */
  stoSalePrice?: number;
  /** Raw STO discount percent before shop-level markup/discount adjustment */
  stoDiscountPercent?: number;
  /** Raw STO discount title before shop-level markup/discount adjustment */
  stoDiscountName?: string;
  stock: number;
  deliveryDaysMin: number;
  deliveryDaysMax: number;
  source: PartSource;
  compatibility: string[];
  description: string;
  specs: Record<string, string>;
  image?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  'metadata.google.internal',
  'metadata.goog',
]);

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIp(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (BLOCKED_HOSTNAMES.has(bare)) return true;
  const family = net.isIP(bare);
  if (family === 4) return isPrivateIpv4(bare);
  if (family === 6) {
    return bare === '::1' || bare.startsWith('fe80:') || bare.startsWith('fc') || bare.startsWith('fd');
  }
  return false;
}

/**
 * Validates outbound integration URLs against SSRF targets.
 * Allows only https (or http for non-private external APIs) and blocks loopback/private/metadata addresses.
 */
export function validateExternalUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'URL не вказано' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Некоректний формат URL' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Дозволено лише протоколи https:// або http://' };
  }
  if (isPrivateIp(parsed.hostname)) {
    return { ok: false, error: 'Заборонено звернення до внутрішніх або локальних адрес' };
  }
  return { ok: true, url: parsed };
}

async function fetchJsonWithTimeout(url: string, headers: Record<string, string> = {}, timeoutMs = 8000): Promise<unknown> {
  const check = validateExternalUrl(url);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(check.url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json', ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function inferCategory(text: string): CategoryId {
  const t = text.toLowerCase();
  if (/колодк|диск гальм|супорт|гальмів|шланг гальм|brake|pad|rotor|caliper/.test(t)) return 'brake-system';
  if (/амортизат|важіл|важіль|кульов|рульов|тяга|накінеч|підшипник|ступиц|пружин|стійк|shock|bearing|control arm/.test(t)) return 'suspension-steering';
  if (/запобіжн|предохранител|fuse|роз['’`]?єм|розєм|разъем|клем|датчик|реле|стартер|генератор|котушк|ламп|світло|torssen|торссен|osram|abs|alternator|sensor|coil|bulb|led/.test(t)) return 'electrics-lighting';
  if (/радіатор|термостат|патрубок|вентилятор|охолодж|опален|пічк|обігрівач|отопител|актуатор|заслонк|radiator|thermostat|coolant hose/.test(t)) return 'cooling-heating';
  if (/олив|мастил|антифриз|акумулятор|акб|рідина|автохім|5w-30|5w-40|0w-20|oil|battery|agm|antifreeze/.test(t)) return 'oils-chemicals-batteries';
  return 'engine-service';
}

function toNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const normalized = val.replace(/\s+/g, '').replace(',', '.').replace(/[^\d.-]/g, '');
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isSafeImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const IMAGE_STRING_KEYS = [
  'image',
  'imageUrl',
  'image_url',
  'ImageId',
  'imageId',
  'photo',
  'photoUrl',
  'picture',
  'pictureUrl',
  'img',
  'imgUrl',
  'thumbnail',
  'thumb',
] as const;

const IMAGE_ARRAY_KEYS = ['images', 'photos', 'pictures'] as const;

const IMAGE_NESTED_OBJECT_KEYS = [
  'ShortWare',
  'shortWare',
  'ware',
  'detail',
  'product',
  'info',
] as const;

function extractRawImageString(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    const lower = trimmed.toLowerCase();
    if (lower === 'null' || lower === 'undefined' || lower === 'none' || trimmed === '-') {
      return '';
    }
    return trimmed;
  }
  const obj = asRecord(value);
  if (obj) {
    for (const k of ['url', 'src', 'href', 'imageUrl', 'image', 'photo', 'path', 'original', 'preview', 'thumbnail']) {
      const candidate = extractRawImageString(obj[k]);
      if (candidate) return candidate;
    }
  }
  return '';
}

function extractImageCandidateFromObject(obj: Record<string, unknown> | undefined): string {
  if (!obj) return '';

  for (const key of IMAGE_STRING_KEYS) {
    const found = extractRawImageString(obj[key]);
    if (found) return found;
  }

  for (const key of IMAGE_ARRAY_KEYS) {
    const arr = obj[key];
    if (Array.isArray(arr) && arr.length > 0) {
      for (const item of arr) {
        const found = extractRawImageString(item);
        if (found) return found;
      }
    }
  }

  return '';
}

function normalizeSupplierImageUrl(raw: string, baseOrigin: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  const cleanOrigin = baseOrigin.replace(/\/+$/, '');
  let normalized = trimmed;

  if (normalized.startsWith('//')) {
    normalized = `https:${normalized}`;
  } else if (normalized.startsWith('/')) {
    normalized = `${cleanOrigin}${normalized}`;
  } else if (/^http:\/\//i.test(normalized)) {
    normalized = normalized.replace(/^http:\/\//i, 'https://');
  } else if (!/^[a-z][a-z0-9+.-]*:/i.test(normalized)) {
    // Handle relative path without leading slash (e.g. "images/123.jpg")
    if (/\s/.test(normalized) || !normalized.includes('/')) {
      return undefined;
    }
    normalized = `${cleanOrigin}/${normalized.replace(/^\/+/, '')}`;
  }

  if (!isSafeImageUrl(normalized)) return undefined;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
    }
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function extractAndNormalizeSupplierImage(
  sources: Array<Record<string, unknown> | null | undefined>,
  baseOrigin: string
): string | undefined {
  for (const src of sources) {
    if (!src) continue;
    const direct = extractImageCandidateFromObject(src);
    if (direct) {
      const normalized = normalizeSupplierImageUrl(direct, baseOrigin);
      if (normalized && !isPlaceholderImageUrl(normalized)) return normalized;
    }
    for (const nestedKey of IMAGE_NESTED_OBJECT_KEYS) {
      const nested = asRecord(src[nestedKey]);
      if (!nested) continue;
      const fromNested = extractImageCandidateFromObject(nested);
      if (fromNested) {
        const normalized = normalizeSupplierImageUrl(fromNested, baseOrigin);
        if (normalized && !isPlaceholderImageUrl(normalized)) return normalized;
      }
    }
  }
  return undefined;
}

const IMAGE_FILE_EXT_RE = /\.(jpe?g|png|webp)(\?.*)?$/i;
const PLACEHOLDER_IMAGE_RE = /(no[_-]?photo|no[_-]?image|placeholder|nopic|dummy[-_]?img)/i;

function isPlaceholderImageUrl(url: string): boolean {
  return PLACEHOLDER_IMAGE_RE.test(url);
}

/**
 * Deeply inspects a supplier API detail payload for any image field or images[] element
 * matching .jpg/.jpeg/.png/.webp (or known photo fields), normalizing relative paths.
 */
function findDeepImageUrl(payload: unknown, baseOrigin: string): string | undefined {
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number, keyHint: string): string | undefined => {
    if (node == null || depth > 5) return undefined;

    if (typeof node === 'string') {
      const trimmed = node.trim();
      if (!trimmed) return undefined;
      const keyLooksImage = /img|image|photo|pic|thumb|media/i.test(keyHint);
      if (IMAGE_FILE_EXT_RE.test(trimmed) || (keyLooksImage && (trimmed.startsWith('http') || trimmed.startsWith('/')))) {
        const normalized = normalizeSupplierImageUrl(trimmed, baseOrigin);
        if (normalized && !isPlaceholderImageUrl(normalized)) {
          return normalized;
        }
      }
      return undefined;
    }

    if (typeof node !== 'object') return undefined;
    if (visited.has(node)) return undefined;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const el of node) {
        const found = walk(el, depth + 1, keyHint);
        if (found) return found;
      }
      return undefined;
    }

    const obj = node as Record<string, unknown>;
    // Priority 1: known image/array keys on this object
    const priority = extractAndNormalizeSupplierImage([obj], baseOrigin);
    if (priority) return priority;

    // Priority 2: recurse prioritizing image-related keys first
    const keys = Object.keys(obj);
    const prioritizedKeys = [
      ...keys.filter((k) => /img|image|photo|pic|thumb|media/i.test(k)),
      ...keys.filter((k) => !/img|image|photo|pic|thumb|media/i.test(k)),
    ];
    for (const k of prioritizedKeys) {
      const found = walk(obj[k], depth + 1, k);
      if (found) return found;
    }
    return undefined;
  };

  return walk(payload, 0, '');
}

const UTR_DETAIL_IMAGE_CACHE = new Map<string, { url: string | null; expiresAt: number }>();
const DETAIL_IMAGE_HIT_TTL_MS = 60 * 60 * 1000; // 1 hour
const DETAIL_IMAGE_MISS_TTL_MS = 10 * 60 * 1000; // 10 minutes

const AUTONOVA_TOKEN_CACHE = new Map<string, { token: string; expiresAt: number }>();
const AUTONOVA_TOKEN_TTL_MS = 4 * 60 * 1000; // 4 minutes

const AUTONOVA_IMAGE_CACHE = new Map<string, { url: string | null; expiresAt: number }>();

function normalizeArticleCacheKey(article: string): string {
  return article.toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '');
}

async function fetchUtrDetailImage(
  itemId: string,
  headers: Record<string, string>
): Promise<string | undefined> {
  const cleanId = itemId.trim();
  if (!cleanId) return undefined;

  const cached = UTR_DETAIL_IMAGE_CACHE.get(cleanId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url || undefined;
  }

  const encId = encodeURIComponent(cleanId);
  const numericId = Number(cleanId);
  const detailIdPayload = Number.isFinite(numericId) && String(numericId) === cleanId ? numericId : cleanId;
  const requests: Array<{ url: string; method: 'GET' | 'POST'; body?: Record<string, unknown> }> = [
    { url: `${UTR_ORIGIN}/api/wares/${encId}`, method: 'GET' },
    { url: `${UTR_ORIGIN}/api/detail/${encId}`, method: 'GET' },
    { url: `${UTR_ORIGIN}/api/detail`, method: 'POST', body: { id: detailIdPayload } },
    { url: `${UTR_ORIGIN}/api/search`, method: 'POST', body: { details: [{ id: detailIdPayload }] } },
  ];

  for (const req of requests) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.body ? { ...headers, 'Content-Type': 'application/json' } : headers,
        body: req.body ? JSON.stringify(req.body) : undefined,
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const found = findDeepImageUrl(json, UTR_ORIGIN);
      if (found) {
        UTR_DETAIL_IMAGE_CACHE.set(cleanId, {
          url: found,
          expiresAt: Date.now() + DETAIL_IMAGE_HIT_TTL_MS,
        });
        return found;
      }
    } catch {
      // Ignore individual detail timeouts/errors
    } finally {
      clearTimeout(timer);
    }
  }

  UTR_DETAIL_IMAGE_CACHE.set(cleanId, {
    url: null,
    expiresAt: Date.now() + DETAIL_IMAGE_MISS_TTL_MS,
  });
  return undefined;
}

async function enrichUtrItemsWithDetailImages(
  mappedPairs: Array<{ item: InventoryRecord; rawId: string }>,
  headers: Record<string, string>
): Promise<void> {
  const seenKeys = new Set<string>();
  const targets: Array<{ item: InventoryRecord; rawId: string }> = [];

  for (const pair of mappedPairs) {
    const key = `${normalizeArticleCacheKey(pair.item.sku)}|${pair.item.brand.toUpperCase()}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (!pair.item.image && pair.rawId) {
      targets.push(pair);
    }
    if (targets.length >= 10) break;
  }

  if (targets.length === 0) return;

  const foundByKey = new Map<string, string>();
  await Promise.all(
    targets.map(async (target) => {
      const found = await fetchUtrDetailImage(target.rawId, headers);
      if (found) {
        target.item.image = found;
        foundByKey.set(normalizeArticleCacheKey(target.item.sku), found);
      }
    })
  );

  // Propagate found images to any duplicate rows sharing the same SKU
  if (foundByKey.size > 0) {
    for (const pair of mappedPairs) {
      if (!pair.item.image) {
        const hit = foundByKey.get(normalizeArticleCacheKey(pair.item.sku));
        if (hit) pair.item.image = hit;
      }
    }
  }
}

function normalizeRows(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.warehouse)) {
      return obj.warehouse.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
    }
    if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
      const nested = obj.data as Record<string, unknown>;
      if (Array.isArray(nested.warehouse)) {
        return nested.warehouse.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
      }
      for (const key of ['items', 'rows', 'products', 'results', 'sklad']) {
        if (Array.isArray(nested[key])) {
          return (nested[key] as unknown[]).filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
        }
      }
    }
    for (const key of ['items', 'data', 'rows', 'products', 'results', 'sklad']) {
      if (Array.isArray(obj[key])) {
        return (obj[key] as unknown[]).filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
      }
    }
  }
  return [];
}

function pickField(row: Record<string, unknown>, keys: string[]): string {
  const lowerEntries = Object.entries(row).map(([k, v]) => [k.toLowerCase().trim(), v] as const);
  for (const wanted of keys) {
    const hit = lowerEntries.find(([k]) => k === wanted || k.includes(wanted));
    if (hit && hit[1] !== undefined && hit[1] !== null && String(hit[1]).trim() !== '') {
      return String(hit[1]).trim();
    }
  }
  return '';
}

function mapExternalRow(
  row: Record<string, unknown>,
  source: PartSource,
  defaultMinDays: number,
  defaultMaxDays: number,
  idx: number
): InventoryRecord | null {
  const sku = pickField(row, ['sku', 'артикул', 'article', 'code', 'код', 'partnumber', 'part_number']);
  const title = pickField(row, ['title', 'name', 'назва', 'найменування', 'опис', 'description']);
  if (!sku && !title) return null;

  const brand = pickField(row, ['brand', 'бренд', 'виробник', 'manufacturer', 'make']) || 'OEM';
  const oem = pickField(row, ['oem', 'оем', 'original', 'оригінал']) || sku;
  const stock = toNumber(pickField(row, ['stock', 'qty', 'quantity', 'залишок', 'наявність', 'кількість', 'count', 'rest']));
  const rawPrice = toNumber(pickField(row, ['retailprice', 'retail_price', 'роздріб', 'ціна роздріб', 'price', 'ціна']));
  const rawWholesale = toNumber(pickField(row, ['wholesale', 'закупка', 'опт', 'purchase', 'cost', 'price', 'ціна']));
  const daysRaw = toNumber(pickField(row, ['days', 'delivery', 'термін', 'строк', 'днів', 'leadtime']));
  const compatStr = pickField(row, ['compatibility', 'auto', 'авто', 'марка', 'models', 'сумісність']);
  const catStr = pickField(row, ['category', 'категорія', 'група', 'group']);

  const wholesalePrice = rawWholesale > 0 ? rawWholesale : rawPrice;
  if (wholesalePrice <= 0) return null;

  const deliveryDaysMin = daysRaw > 0 ? Math.max(1, Math.round(daysRaw)) : defaultMinDays;
  const deliveryDaysMax = daysRaw > 0 ? Math.max(deliveryDaysMin, Math.round(daysRaw)) : defaultMaxDays;

  const cleanSku = (sku || `PART-${idx + 1}`).toUpperCase().replace(/\s+/g, '');
  const cleanTitle = title || `${brand} ${cleanSku}`;
  const categoryId = inferCategory(`${catStr} ${cleanTitle}`);
  const compatibility = compatStr
    ? compatStr.split(/[,;/|]+/).map((s) => s.trim()).filter(Boolean)
    : ['Універсальна / уточнюйте за VIN'];

  const isWarehouse = source === 'Наш склад';

  return {
    id: `${source.replace(/\s+/g, '_')}-${cleanSku}-${idx}`.toLowerCase(),
    sku: cleanSku,
    oem: oem.toUpperCase().replace(/\s+/g, ''),
    brand,
    title: cleanTitle,
    categoryId,
    wholesalePrice: Math.round(wholesalePrice),
    retailPrice: isWarehouse && rawPrice > 0 ? Math.round(rawPrice) : undefined,
    stock: Math.max(0, Math.round(stock)),
    deliveryDaysMin: isWarehouse ? 0 : deliveryDaysMin,
    deliveryDaysMax: isWarehouse ? 0 : deliveryDaysMax,
    source,
    compatibility,
    description: `${cleanTitle} виробництва ${brand}. Артикул ${cleanSku}.`,
    specs: {
      Артикул: cleanSku,
      OEM: oem.toUpperCase(),
      Виробник: brand,
    },
  };
}

function mapWarehouseItem(item: Record<string, unknown>, idx: number): InventoryRecord | null {
  const { rawId, cleanSku, cleanOem } = extractWarehouseSku(item, idx);

  const rawTitle =
    (typeof item.name === 'string' && item.name.trim()) ||
    (typeof item.title === 'string' && item.title.trim()) ||
    pickField(item, ['name', 'title', 'назва', 'найменування']);

  const hasAnySkuSource = cleanSku && !/^CDC-\d+$/.test(cleanSku);
  if (!hasAnySkuSource && !rawTitle) return null;

  const rawBrand =
    (typeof item.brand === 'string' && item.brand.trim()) ||
    pickField(item, ['brand', 'бренд', 'виробник']) ||
    'CDC';

  const hasExplicitStockFields =
    item.stockQty !== undefined || item.reservedQty !== undefined;

  const stock = hasExplicitStockFields
    ? Math.max(0, Math.round(toNumber(item.stockQty) - toNumber(item.reservedQty)))
    : Math.max(
        0,
        Math.round(
          toNumber(pickField(item, ['stock', 'qty', 'quantity', 'залишок', 'наявність', 'кількість', 'count', 'rest']))
        )
      );

  const pricing = resolveWarehousePricing(item);
  const price = pricing.retailPrice;

  const purchasePriceRaw =
    item.purchasePrice !== undefined
      ? toNumber(item.purchasePrice)
      : toNumber(item.costPrice ?? item.wholesalePrice ?? item.cost);
  const wholesalePrice = purchasePriceRaw > 0 ? roundMoney(purchasePriceRaw) : price;

  const rawImage =
    typeof item.imageUrl === 'string'
      ? item.imageUrl.trim()
      : pickField(item, ['imageurl', 'image', 'photo', 'img']);
  const image = isSafeImageUrl(rawImage) ? rawImage : undefined;

  const unit =
    (typeof item.unit === 'string' && item.unit.trim()) ||
    pickField(item, ['unit', 'одиниця', 'од']) ||
    'шт.';

  const rawCategory =
    (typeof item.category === 'string' && item.category.trim()) ||
    pickField(item, ['category', 'категорія', 'група', 'group']) ||
    'Автозапчастини';

  const cleanTitle = rawTitle || `${rawBrand} ${cleanSku}`;
  const categoryId = inferCategory(`${rawCategory} ${cleanTitle}`);

  const compatStr = pickField(item, ['compatibility', 'auto', 'авто', 'марка', 'models', 'сумісність']);
  const compatibility = compatStr
    ? compatStr.split(/[,;/|]+/).map((s) => s.trim()).filter(Boolean)
    : ['Універсальна / уточнюйте за VIN'];

  const recordIdBase = rawId || cleanSku;
  const safeId = `wh-${recordIdBase}-${idx}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  return {
    id: safeId,
    sku: cleanSku,
    oem: cleanOem,
    brand: rawBrand,
    title: cleanTitle,
    categoryId,
    wholesalePrice: Math.max(0, wholesalePrice),
    retailPrice: Math.max(0, price),
    baseSalePrice: pricing.baseSalePrice,
    discountPercent: pricing.discountPercent,
    discountTitle: pricing.discountTitle,
    stoBasePrice: pricing.stoBasePrice,
    stoSalePrice: pricing.stoSalePrice,
    stoDiscountPercent: pricing.stoDiscountPercent,
    stoDiscountName: pricing.stoDiscountName,
    stock,
    deliveryDaysMin: 0,
    deliveryDaysMax: 0,
    source: 'Наш склад',
    compatibility,
    description: `${cleanTitle} (${rawBrand}). Артикул: ${cleanSku}. Одиниця виміру: ${unit}.`,
    specs: {
      Артикул: cleanSku,
      OEM: cleanOem,
      Виробник: rawBrand,
      Категорія: rawCategory,
      Одиниця: unit,
    },
    image,
  };
}

export async function syncWarehouseFromAppsScript(scriptUrl: string): Promise<InventoryRecord[]> {
  const json = await fetchJsonWithTimeout(scriptUrl, {}, 15000);
  const rows = normalizeRows(json);
  const mapped: InventoryRecord[] = [];
  rows.forEach((item, idx) => {
    const rec = mapWarehouseItem(item, idx);
    if (rec && rec.retailPrice !== undefined && rec.retailPrice > 0) {
      mapped.push(rec);
    }
  });
  return mapped;
}

/**
 * Pushes store events (registered customers, orders, settings) to the store's Google Sheet Apps Script URL.
 */
export async function pushToStoreSheet(
  scriptUrl: string,
  payload: {
    action:
      | 'customer_registered'
      | 'customer_profile_updated'
      | 'sto_booking_created'
      | 'order_created'
      | 'settings_updated'
      | 'saveSettings'
      | 'saveWarehouse'
      | 'admin_account_updated'
      | 'test_ping';
    data: Record<string, unknown>;
    settings?: Record<string, unknown>;
    items?: unknown[];
    warehouseItems?: unknown[];
    lastSync?: string;
    warehouseLastSync?: string;
  },
  timeoutMs = 7000
): Promise<{ ok: true } | { ok: false; error: string }> {
  const check = validateExternalUrl(scriptUrl);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(check.url.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        sentAt: new Date().toISOString(),
        store: 'Car Dream Custom',
      }),
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) {
      return { ok: false, error: `Google Apps Script повернув HTTP ${res.status}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Не вдалося зʼєднатися з Google Таблицею магазину.' };
  } finally {
    clearTimeout(timer);
  }
}

function escapeTelegramHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface TelegramNotificationOptions {
  botToken?: string;
  chatId?: string;
  timeoutMs?: number;
}

export function parseTelegramChatIds(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\s]+/)
        .map((id) => id.trim())
        .filter((id) => /^-?\d{5,20}$/.test(id) || /^@[A-Za-z0-9_]{4,}$/.test(id))
    )
  );
}

/**
 * Sends a notification message to one or more Telegram chats/groups.
 * Uses explicit options when supplied, falling back to TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID env vars.
 */
export async function sendTelegramAdminNotification(
  lines: string[],
  options?: TelegramNotificationOptions
): Promise<{
  ok: boolean;
  skipped?: boolean;
  sentCount?: number;
  failedCount?: number;
  error?: string;
}> {
  const botToken = (options?.botToken ?? process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const rawChatId = (options?.chatId ?? process.env.TELEGRAM_CHAT_ID ?? '').trim();
  const chatIds = parseTelegramChatIds(rawChatId);

  if (!botToken || chatIds.length === 0) {
    return {
      ok: false,
      skipped: true,
      error: !botToken
        ? 'Не вказано Telegram Bot Token.'
        : 'Не вказано коректний Telegram Chat ID (наприклад, -5377721016).',
    };
  }

  const text = lines.map((line) => escapeTelegramHtml(line)).join('\n');
  const timeoutMs = options?.timeoutMs ?? 5500;
  const endpoint = `https://` + `api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;

  let sentCount = 0;
  let lastError = '';

  const results = await Promise.all(
    chatIds.map(async (chatId) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
        if (!res.ok || data?.ok === false) {
          const reason = data?.description || `HTTP ${res.status}`;
          return { ok: false, error: `Чат ${chatId}: ${reason}` };
        }
        return { ok: true, error: '' };
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        return {
          ok: false,
          error: isAbort
            ? `Чат ${chatId}: тайм-аут зʼєднання з Telegram API.`
            : `Чат ${chatId}: не вдалося зʼєднатися з Telegram API.`,
        };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  for (const r of results) {
    if (r.ok) {
      sentCount += 1;
    } else if (r.error) {
      lastError = r.error;
    }
  }

  const failedCount = chatIds.length - sentCount;
  if (sentCount > 0) {
    return {
      ok: true,
      sentCount,
      failedCount,
      ...(failedCount > 0 ? { error: lastError } : {}),
    };
  }
  return {
    ok: false,
    sentCount: 0,
    failedCount,
    error: lastError || 'Не вдалося надіслати сповіщення в Telegram.',
  };
}

export async function saveSettingsToStoreSheet(
  scriptUrl: string,
  settings: Record<string, unknown>,
  timeoutMs = 7000
): Promise<{ ok: true } | { ok: false; error: string }> {
  return pushToStoreSheet(
    scriptUrl,
    {
      action: 'saveSettings',
      settings,
      data: {
        tab: 'Налаштування',
        ...settings,
      },
    },
    timeoutMs
  );
}

/**
 * Persists the synced STO warehouse items array and timestamp to the store's Google Sheet Apps Script.
 */
export async function saveWarehouseToStoreSheet(
  scriptUrl: string,
  items: InventoryRecord[],
  lastSync: string,
  timeoutMs = 10000
): Promise<{ ok: true } | { ok: false; error: string }> {
  return pushToStoreSheet(
    scriptUrl,
    {
      action: 'saveWarehouse',
      items,
      warehouseItems: items,
      lastSync,
      warehouseLastSync: lastSync,
      data: {
        tab: 'Склад СТО',
        items,
        lastSync,
        count: items.length,
      },
    },
    timeoutMs
  );
}

export interface SheetAdminAccountRow {
  id?: string;
  adminId?: string;
  displayName?: string;
  login?: string;
  passwordHash?: string;
}

export interface SheetStoreData {
  settings?: Record<string, unknown>;
  storefront?: Record<string, unknown>;
  productPhotos?: Record<string, unknown>;
  warehousePhotos?: Record<string, unknown>;
  manualPrices?: Record<string, number>;
  warehouseItems?: InventoryRecord[];
  warehouseLastSync?: string;
  adminAccounts: SheetAdminAccountRow[];
  markupPercent?: number;
  shopMarkupPercent?: number;
  shopCustomDiscountPercent?: number;
  shopCustomDiscountName?: string;
  googleOAuthClientId?: string;
  uniqueTradeApiUrl?: string;
  uniqueTradeLogin?: string;
  uniqueTradeApiKey?: string;
  uniqueTradeMode?: 'demo' | 'live';
  autonovaAuthUrl?: string;
  autonovaCatalogUrl?: string;
  autonovaLogin?: string;
  autonovaPassword?: string;
  autonovaClientId?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
}

function parseAdminAccountRows(rawList: unknown): SheetAdminAccountRow[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const accounts: SheetAdminAccountRow[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const id =
      typeof row.adminId === 'string'
        ? row.adminId
        : typeof row.id === 'string'
          ? row.id
          : undefined;
    const login = typeof row.login === 'string' ? row.login.trim() : undefined;
    const displayName = typeof row.displayName === 'string' ? row.displayName.trim() : undefined;
    const passwordHash = typeof row.passwordHash === 'string' ? row.passwordHash.trim() : undefined;
    if (id && login && passwordHash && /^[a-f0-9]{16,64}:[a-f0-9]{64,256}$/i.test(passwordHash)) {
      accounts.push({ id, adminId: id, login, displayName, passwordHash });
    }
  }
  return accounts;
}

function asRecord(val: unknown): Record<string, unknown> | undefined {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : undefined;
}

function parseJsonFieldIfString(val: unknown): Record<string, unknown> | undefined {
  const rec = asRecord(val);
  if (rec) return rec;
  if (typeof val === 'string' && val.trim().startsWith('{')) {
    try {
      return asRecord(JSON.parse(val));
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Reads persisted storefront settings, productPhotos, and hashed admin accounts from Google Apps Script (?action=getData).
 * Fails softly if the script does not expose getData or times out.
 */
export async function fetchStoreSheetData(
  scriptUrl: string,
  timeoutMs = 4500
): Promise<{ ok: true; data: SheetStoreData } | { ok: false }> {
  const check = validateExternalUrl(scriptUrl);
  if (!check.ok) return { ok: false };
  const target = new URL(check.url.toString());
  target.searchParams.set('action', 'getData');
  try {
    const payload = await fetchJsonWithTimeout(target.toString(), {}, timeoutMs);
    const obj = asRecord(payload);
    if (!obj) return { ok: false };
    if (obj.success === false && !obj.settings && !obj.data) return { ok: false };

    const nestedData = asRecord(obj.data);
    const settingsObj =
      parseJsonFieldIfString(obj.settings) ||
      parseJsonFieldIfString(nestedData?.settings) ||
      nestedData ||
      obj;

    const storefrontObj =
      parseJsonFieldIfString(settingsObj.storefront) ||
      parseJsonFieldIfString(obj.storefront);
    const productPhotosObj =
      parseJsonFieldIfString(settingsObj.productPhotos) ||
      parseJsonFieldIfString(obj.productPhotos);
    const warehousePhotosObj =
      parseJsonFieldIfString(settingsObj.warehousePhotos) ||
      parseJsonFieldIfString(obj.warehousePhotos);

    const rawManualPricesObj =
      parseJsonFieldIfString(settingsObj.manualPrices) ||
      parseJsonFieldIfString(obj.manualPrices);
    let manualPrices: Record<string, number> | undefined;
    if (rawManualPricesObj) {
      manualPrices = {};
      for (const [rawKey, rawVal] of Object.entries(rawManualPricesObj)) {
        const key = rawKey.trim();
        const num =
          typeof rawVal === 'number'
            ? rawVal
            : typeof rawVal === 'string' && rawVal.trim() !== ''
              ? Number(rawVal.replace(',', '.'))
              : NaN;
        if (key && Number.isFinite(num) && num > 0) {
          manualPrices[key] = Math.round(num * 100) / 100;
        }
      }
    }

    const rawAccounts =
      settingsObj.adminAccounts ??
      obj.adminAccounts ??
      nestedData?.adminAccounts;
    const adminAccounts = parseAdminAccountRows(rawAccounts);

    const rawMarkup = settingsObj.markupPercent ?? obj.markupPercent;
    const markupNum =
      typeof rawMarkup === 'number'
        ? rawMarkup
        : typeof rawMarkup === 'string' && rawMarkup.trim() !== ''
          ? Number(rawMarkup)
          : undefined;
    const markupPercent =
      markupNum !== undefined && Number.isFinite(markupNum) && markupNum >= 0 && markupNum <= 500
        ? Math.round(markupNum * 10) / 10
        : undefined;

    const parseOptionalNum = (val: unknown): number | undefined => {
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'string' && val.trim() !== '') {
        const parsed = Number(val.replace(',', '.'));
        if (Number.isFinite(parsed)) return parsed;
      }
      return undefined;
    };

    const rawShopMarkup = parseOptionalNum(settingsObj.shopMarkupPercent ?? obj.shopMarkupPercent);
    const shopMarkupPercent =
      rawShopMarkup !== undefined && rawShopMarkup >= -90 && rawShopMarkup <= 500
        ? Math.round(rawShopMarkup * 10) / 10
        : undefined;

    const rawShopCustomDiscount = parseOptionalNum(
      settingsObj.shopCustomDiscountPercent ?? obj.shopCustomDiscountPercent
    );
    const shopCustomDiscountPercent =
      rawShopCustomDiscount !== undefined && rawShopCustomDiscount >= 0 && rawShopCustomDiscount < 100
        ? Math.round(rawShopCustomDiscount * 10) / 10
        : undefined;

    const rawShopCustomDiscountName =
      settingsObj.shopCustomDiscountName ?? obj.shopCustomDiscountName;
    const shopCustomDiscountName =
      typeof rawShopCustomDiscountName === 'string'
        ? rawShopCustomDiscountName.trim().slice(0, 80)
        : undefined;

    const rawClientId = settingsObj.googleOAuthClientId ?? obj.googleOAuthClientId;
    const googleOAuthClientId =
      typeof rawClientId === 'string' && rawClientId.trim() ? rawClientId.trim() : undefined;

    const pickNonEmptyStr = (...candidates: unknown[]): string | undefined => {
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim()) return c.trim();
      }
      return undefined;
    };

    const suppliersObj =
      parseJsonFieldIfString(settingsObj.suppliers) ||
      parseJsonFieldIfString(obj.suppliers);
    const utObj =
      parseJsonFieldIfString(settingsObj.uniqueTrade) ||
      parseJsonFieldIfString(suppliersObj?.uniqueTrade) ||
      parseJsonFieldIfString(obj.uniqueTrade);
    const anObj =
      parseJsonFieldIfString(settingsObj.autonova) ||
      parseJsonFieldIfString(suppliersObj?.autonova) ||
      parseJsonFieldIfString(obj.autonova);

    const uniqueTradeApiUrl = pickNonEmptyStr(
      utObj?.apiUrl,
      settingsObj.uniqueTradeApiUrl,
      obj.uniqueTradeApiUrl
    );
    const uniqueTradeLogin = pickNonEmptyStr(
      utObj?.login,
      utObj?.username,
      settingsObj.uniqueTradeLogin,
      obj.uniqueTradeLogin
    );
    const uniqueTradeApiKey = pickNonEmptyStr(
      utObj?.apiKey,
      utObj?.password,
      utObj?.token,
      settingsObj.uniqueTradeApiKey,
      settingsObj.uniqueTradePassword,
      obj.uniqueTradeApiKey,
      obj.uniqueTradePassword
    );
    const rawUtMode = pickNonEmptyStr(
      utObj?.mode,
      settingsObj.uniqueTradeMode,
      obj.uniqueTradeMode
    );
    const uniqueTradeMode: 'demo' | 'live' | undefined =
      rawUtMode === 'live' || rawUtMode === 'demo' ? rawUtMode : undefined;

    const autonovaAuthUrl = pickNonEmptyStr(
      anObj?.authUrl,
      settingsObj.autonovaAuthUrl,
      obj.autonovaAuthUrl
    );
    const autonovaCatalogUrl = pickNonEmptyStr(
      anObj?.catalogUrl,
      settingsObj.autonovaCatalogUrl,
      obj.autonovaCatalogUrl
    );
    const autonovaLogin = pickNonEmptyStr(
      anObj?.login,
      settingsObj.autonovaLogin,
      obj.autonovaLogin
    );
    const autonovaPassword = pickNonEmptyStr(
      anObj?.password,
      settingsObj.autonovaPassword,
      obj.autonovaPassword
    );
    const autonovaClientId = pickNonEmptyStr(
      anObj?.clientId,
      settingsObj.autonovaClientId,
      obj.autonovaClientId
    );
    const tgObj =
      parseJsonFieldIfString(settingsObj.telegram) ||
      parseJsonFieldIfString(obj.telegram);
    const telegramBotToken = pickNonEmptyStr(
      tgObj?.botToken,
      settingsObj.telegramBotToken,
      obj.telegramBotToken
    );
    const telegramChatId = pickNonEmptyStr(
      tgObj?.chatId,
      settingsObj.telegramChatId,
      obj.telegramChatId
    );

    const parseArrayField = (val: unknown): Array<Record<string, unknown>> | undefined => {
      if (Array.isArray(val)) {
        return val.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object');
      }
      if (typeof val === 'string' && val.trim().startsWith('[')) {
        try {
          const parsed = JSON.parse(val);
          if (Array.isArray(parsed)) {
            return parsed.filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object');
          }
        } catch {
          return undefined;
        }
      }
      return undefined;
    };

    const rawWarehouseList =
      parseArrayField(settingsObj.warehouseItems) ||
      parseArrayField(obj.warehouseItems) ||
      parseArrayField(nestedData?.warehouseItems) ||
      parseArrayField(settingsObj.warehouse) ||
      parseArrayField(obj.warehouse) ||
      parseArrayField(nestedData?.warehouse);

    const warehouseItems: InventoryRecord[] | undefined = rawWarehouseList
      ? rawWarehouseList
          .map((row, idx): InventoryRecord | null => {
            if (
              typeof row.id === 'string' &&
              typeof row.sku === 'string' &&
              typeof row.title === 'string' &&
              typeof row.stock === 'number' &&
              row.source === 'Наш склад' &&
              (typeof row.retailPrice === 'number' || typeof row.wholesalePrice === 'number')
            ) {
              return row as unknown as InventoryRecord;
            }
            return mapWarehouseItem(row, idx);
          })
          .filter((rec): rec is InventoryRecord => Boolean(rec && (rec.retailPrice ?? rec.wholesalePrice) > 0))
      : undefined;

    const warehouseLastSync = pickNonEmptyStr(
      settingsObj.warehouseLastSync,
      obj.warehouseLastSync,
      nestedData?.warehouseLastSync,
      settingsObj.lastSync,
      obj.lastSync
    );

    return {
      ok: true,
      data: {
        settings: settingsObj,
        storefront: storefrontObj,
        productPhotos: productPhotosObj,
        warehousePhotos: warehousePhotosObj,
        manualPrices,
        warehouseItems: warehouseItems && warehouseItems.length > 0 ? warehouseItems : undefined,
        warehouseLastSync,
        adminAccounts,
        markupPercent,
        shopMarkupPercent,
        shopCustomDiscountPercent,
        shopCustomDiscountName,
        googleOAuthClientId,
        uniqueTradeApiUrl,
        uniqueTradeLogin,
        uniqueTradeApiKey,
        uniqueTradeMode,
        autonovaAuthUrl,
        autonovaCatalogUrl,
        autonovaLogin,
        autonovaPassword,
        autonovaClientId,
        telegramBotToken,
        telegramChatId,
      },
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Optionally reads administrator account records (hashed passwords only) from the store's Google Sheet Apps Script URL.
 * Tries ?action=get_admin_accounts first, then falls back to ?action=getData.
 */
export async function fetchAdminAccountsFromStoreSheet(
  scriptUrl: string,
  timeoutMs = 4000
): Promise<{ ok: true; accounts: SheetAdminAccountRow[] } | { ok: false }> {
  const check = validateExternalUrl(scriptUrl);
  if (!check.ok) return { ok: false };
  const target = new URL(check.url.toString());
  target.searchParams.set('action', 'get_admin_accounts');
  try {
    const payload = await fetchJsonWithTimeout(target.toString(), {}, timeoutMs);
    if (payload && typeof payload === 'object') {
      const obj = payload as Record<string, unknown>;
      const rawList = Array.isArray(obj.adminAccounts)
        ? obj.adminAccounts
        : obj.data && typeof obj.data === 'object' && Array.isArray((obj.data as Record<string, unknown>).adminAccounts)
          ? ((obj.data as Record<string, unknown>).adminAccounts as unknown[])
          : obj.settings && typeof obj.settings === 'object' && Array.isArray((obj.settings as Record<string, unknown>).adminAccounts)
            ? ((obj.settings as Record<string, unknown>).adminAccounts as unknown[])
            : null;
      const accounts = parseAdminAccountRows(rawList);
      if (accounts.length > 0) return { ok: true, accounts };
    }
  } catch {
    // Fall through to getData
  }

  const fullData = await fetchStoreSheetData(scriptUrl, timeoutMs);
  if (fullData.ok && fullData.data.adminAccounts.length > 0) {
    return { ok: true, accounts: fullData.data.adminAccounts };
  }
  return { ok: false };
}

const UTR_TOKEN_CACHE = new Map<string, { token: string; expiresAt: number }>();
const UTR_TOKEN_TTL_MS = 25 * 60 * 1000;
const UTR_BROWSER_FINGERPRINT = 'cdc_shop_web_client_01';
const UTR_USER_AGENT = 'CarDreamCustomShop/1.0';
export const UTR_ORIGIN = 'https://' + 'order24-api.utr.ua';
export const UTR_BASE = UTR_ORIGIN;
export const AND_TOKEN_URL =
  'https://' + 'auth.autonovad.ua/realms/AutonovaD/protocol/openid-connect/token';
export const AND_AUTH_URL = 'https://' + 'api.autonovad.ua/dev/api/v1/auth/token';
export const AND_WARES_URL = 'https://' + 'api.autonovad.ua/dev/api/v1/wares';
export const AND_API_BASE = AND_WARES_URL;
export const AUTONOVA_AUTH = AND_TOKEN_URL;
export const AUTONOVA_BASE = 'https://' + 'api.autonovad.ua/dev/api/v1';
const AUTONOVA_API_AUTH_FALLBACK = AND_AUTH_URL;
const AUTONOVA_KEYCLOAK_CLIENT_ID = 'and-gateway-swagger-client';
const DEFAULT_AUTONOVA_CLIENT_ID = '80761';
const AUTONOVA_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const AUTONOVA_COMMON_HEADERS: Record<string, string> = {
  'User-Agent': AUTONOVA_BROWSER_USER_AGENT,
  Accept: 'application/json',
  'Accept-Language': 'uk-UA,uk;q=0.9',
};

function resolveAutonovaClientId(raw?: string): string {
  return String((raw || '').trim() || DEFAULT_AUTONOVA_CLIENT_ID);
}

function isUtrHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'utr.ua' || host.endsWith('.utr.ua');
}

function normalizeUtrBaseUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return UTR_ORIGIN;
  const check = validateExternalUrl(trimmed);
  if (!check.ok) return UTR_ORIGIN;
  const host = check.url.hostname.toLowerCase();
  // Always route any UniqueTrade / utr.ua host to the verified order24-api origin
  if (isUtrHostname(host)) {
    return UTR_ORIGIN;
  }
  return UTR_ORIGIN;
}

function normalizeAutonovaUrls(rawAuthUrl: string, rawCatalogUrl: string): {
  authUrl: string;
  baseUrl: string;
} {
  let authUrl = AUTONOVA_AUTH;
  let baseUrl = AUTONOVA_BASE;

  if (rawAuthUrl && rawAuthUrl.trim()) {
    const check = validateExternalUrl(rawAuthUrl.trim());
    if (check.ok) {
      const host = check.url.hostname.toLowerCase();
      if (host.startsWith('api.') || host === 'auth.autonovad.ua' || !host.includes('autonovad.ua')) {
        authUrl = check.url.toString();
      }
    }
  }

  if (rawCatalogUrl && rawCatalogUrl.trim()) {
    const check = validateExternalUrl(rawCatalogUrl.trim());
    if (check.ok) {
      const host = check.url.hostname.toLowerCase();
      if (host.startsWith('api.') || !host.includes('autonovad.ua')) {
        baseUrl = `${check.url.origin}${check.url.pathname.replace(/\/+$/, '')}`;
      }
    }
  }

  return { authUrl, baseUrl };
}

function parseUtrRemainValue(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  if (typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '0') return 0;
  const match = trimmed.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return 0;
  const n = Number(match[1].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n)) : 0;
}

function extractUtrPriceAmount(row: Record<string, unknown>): number {
  const priceCandidates = [
    row.yourPriceUAH,
    row.yourPriceUah,
    row.priceUAH,
    row.priceUah,
    row.yourPrice,
    row.clientPrice,
    row.price,
    row.retailPrice,
  ];
  for (const cand of priceCandidates) {
    if (typeof cand === 'number' && Number.isFinite(cand) && cand > 0) {
      return cand;
    }
    if (typeof cand === 'string' && cand.trim()) {
      const n = toNumber(cand);
      if (n > 0) return n;
    }
    if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
      const obj = cand as Record<string, unknown>;
      const currencyObj =
        obj.currency && typeof obj.currency === 'object' && !Array.isArray(obj.currency)
          ? (obj.currency as Record<string, unknown>)
          : null;
      const currencyCode =
        typeof currencyObj?.code === 'string'
          ? currencyObj.code.toUpperCase()
          : typeof obj.currency === 'string'
            ? obj.currency.toUpperCase()
            : '';
      // Skip non-UAH objects when checking generic price fields
      if (currencyCode && currencyCode !== 'UAH' && cand !== row.yourPriceUAH && cand !== row.yourPriceUah) {
        continue;
      }
      const amt = toNumber(obj.amount ?? obj.value ?? obj.price);
      if (amt > 0) return amt;
    }
  }
  return 0;
}

function extractUtrBrand(row: Record<string, unknown>): string {
  if (typeof row.displayBrand === 'string' && row.displayBrand.trim()) {
    return row.displayBrand.trim();
  }
  if (row.brand && typeof row.brand === 'object' && !Array.isArray(row.brand)) {
    const b = row.brand as Record<string, unknown>;
    if (typeof b.name === 'string' && b.name.trim()) return b.name.trim();
  }
  if (typeof row.brand === 'string' && row.brand.trim()) return row.brand.trim();
  return pickField(row, ['brand', 'бренд', 'виробник', 'manufacturer']) || 'OEM';
}

function extractUtrStockAndDays(row: Record<string, unknown>): {
  stock: number;
  minDays: number;
  maxDays: number;
} {
  let totalStock = 0;
  let fastHub = false;

  if (Array.isArray(row.remains)) {
    for (const rem of row.remains) {
      if (!rem || typeof rem !== 'object') continue;
      const remObj = rem as Record<string, unknown>;
      const qty = parseUtrRemainValue(
        remObj.remain ?? remObj.qty ?? remObj.quantity ?? remObj.count ?? remObj.stock
      );
      if (qty > 0) {
        totalStock += qty;
        const storageObj =
          remObj.storage && typeof remObj.storage === 'object' && !Array.isArray(remObj.storage)
            ? (remObj.storage as Record<string, unknown>)
            : null;
        const storageName = String(
          storageObj?.name ?? storageObj?.originalName ?? remObj.storageName ?? remObj.city ?? ''
        ).toLowerCase();
        if (
          storageName.includes('черкас') ||
          storageName.includes('київ') ||
          storageName.includes('киев')
        ) {
          fastHub = true;
        }
      }
    }
  }

  if (totalStock <= 0) {
    totalStock = parseUtrRemainValue(
      row.stock ?? row.qty ?? row.quantity ?? row.available ?? row.remain ?? row.rest
    );
  }

  const explicitDays = toNumber(
    row.deliveryDays ?? row.days ?? row.leadTime ?? row.term ?? row.delivery
  );
  if (explicitDays > 0) {
    const min = Math.max(1, Math.round(explicitDays));
    return { stock: totalStock, minDays: min, maxDays: min };
  }
  if (fastHub) {
    return { stock: totalStock, minDays: 1, maxDays: 1 };
  }
  return { stock: totalStock, minDays: 1, maxDays: 2 };
}

function collectUtrRows(payload: unknown): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const pushArr = (val: unknown) => {
    if (!Array.isArray(val)) return;
    for (const item of val) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        out.push(item as Record<string, unknown>);
      }
    }
  };

  if (Array.isArray(payload)) {
    pushArr(payload);
    return out;
  }
  const obj = asRecord(payload);
  if (!obj) return out;

  // UTR search endpoints commonly return { details: [...], analogues: [...], wares: [...], items: [...] }
  const arrayKeys = [
    'details',
    'WareListItem',
    'wareListItem',
    'wares',
    'items',
    'products',
    'results',
    'goods',
    'rows',
    'analogues',
    'analogs',
  ];
  for (const key of arrayKeys) {
    pushArr(obj[key]);
  }
  const nested = asRecord(obj.data);
  if (nested) {
    for (const key of arrayKeys) {
      pushArr(nested[key]);
    }
  } else {
    pushArr(obj.data);
  }

  if (out.length === 0 && (obj.article || obj.sku || obj.yourPriceUAH || obj.yourPrice || obj.remains)) {
    out.push(obj);
  }
  return out;
}

function mapUtrRow(row: Record<string, unknown>, idx: number): InventoryRecord | null {
  const rawSku =
    (typeof row.article === 'string' && row.article.trim()) ||
    (typeof row.sku === 'string' && row.sku.trim()) ||
    (typeof row.code === 'string' && row.code.trim()) ||
    pickField(row, ['article', 'sku', 'code', 'артикул', 'partnumber']);
  const rawTitle =
    (typeof row.title === 'string' && row.title.trim()) ||
    (typeof row.name === 'string' && row.name.trim()) ||
    (typeof row.description === 'string' && row.description.trim()) ||
    pickField(row, ['title', 'name', 'description', 'назва', 'найменування']);

  if (!rawSku && !rawTitle) return null;

  const { stock, minDays, maxDays } = extractUtrStockAndDays(row);
  if (stock <= 0) return null;

  const wholesalePrice = extractUtrPriceAmount(row);
  if (wholesalePrice <= 0) return null;

  const brand = extractUtrBrand(row);
  const cleanSku = (rawSku || `UTR-${idx + 1}`).toUpperCase().replace(/\s+/g, '');
  const rawOem =
    (typeof row.oem === 'string' && row.oem.trim()) ||
    (typeof row.originArticle === 'string' && row.originArticle.trim()) ||
    cleanSku;
  const cleanOem = rawOem.toUpperCase().replace(/\s+/g, '');
  const cleanTitle = rawTitle || `${brand} ${cleanSku}`;
  const categoryId = inferCategory(cleanTitle);
  const image = extractAndNormalizeSupplierImage([row], UTR_ORIGIN);

  return {
    id: `utr-${cleanSku}-${idx}-${Math.round(wholesalePrice)}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
    sku: cleanSku,
    oem: cleanOem,
    brand,
    title: cleanTitle,
    categoryId,
    wholesalePrice: Math.round(wholesalePrice),
    stock,
    deliveryDaysMin: minDays,
    deliveryDaysMax: maxDays,
    source: 'Юнік Трейд',
    compatibility: ['Уточнюйте сумісність за VIN'],
    description: `${cleanTitle} виробництва ${brand}. Артикул ${cleanSku}.`,
    specs: {
      Артикул: cleanSku,
      OEM: cleanOem,
      Виробник: brand,
    },
    image,
  };
}

function buildUtrEndpoints(
  _parsedUrl: URL,
  searchTerm: string,
  isOemArticle = true
): {
  origin: string;
  loginUrls: string[];
  postSearchUrl: string;
  getSearchUrls: string[];
} {
  const origin = UTR_ORIGIN;
  const enc = encodeURIComponent(searchTerm);

  const loginUrls = [
    `${UTR_ORIGIN}/api/login_check?browser_fingerprint=${encodeURIComponent(UTR_BROWSER_FINGERPRINT)}`,
    `${UTR_ORIGIN}/api/login_check`,
  ];

  const postSearchUrl = `${UTR_ORIGIN}/api/search`;

  const getSearchUrls = isOemArticle
    ? [
        `${UTR_ORIGIN}/api/search/${enc}`,
        `${UTR_ORIGIN}/api/search/${enc}?info=1`,
        `${UTR_ORIGIN}/api/wares/search?query=${enc}`,
        `${UTR_ORIGIN}/api/wares?article=${enc}`,
      ]
    : [
        `${UTR_ORIGIN}/api/wares/search?query=${enc}`,
        `${UTR_ORIGIN}/api/search?query=${enc}`,
        `${UTR_ORIGIN}/api/search/${enc}`,
        `${UTR_ORIGIN}/api/search/${enc}?info=1`,
      ];

  return { origin, loginUrls, postSearchUrl, getSearchUrls };
}

async function acquireUtrBearerTokenDetailed(
  origin: string,
  loginUrls: string[],
  login: string,
  passwordOrToken: string,
  bypassCache = false
): Promise<{ ok: true; token: string; authUrl: string } | { ok: false; status: number; error: string }> {
  const cacheKey = `${origin}|${login.trim().toLowerCase()}`;
  if (!bypassCache) {
    const cached = UTR_TOKEN_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: true, token: cached.token, authUrl: 'cache' };
    }
  }

  let lastStatus = 0;
  let lastError = 'Не вдалося підключитися до сервера авторизації Юнік Трейд.';

  for (const loginUrl of loginUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(loginUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': UTR_USER_AGENT,
        },
        body: JSON.stringify({
          email: login.trim(),
          password: passwordOrToken,
        }),
        signal: controller.signal,
      });
      lastStatus = res.status;
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        if (res.status === 401 || res.status === 403) {
          lastError = `Помилка авторизації (${res.status}): невірний email/логін або пароль Юнік Трейд.`;
        } else {
          lastError = `Помилка авторизації (${res.status})${errBody ? `: ${errBody.slice(0, 140)}` : ''}`;
        }
        continue;
      }
      const json = (await res.json()) as Record<string, unknown>;
      const token =
        (typeof json.token === 'string' && json.token.trim()) ||
        (typeof json.access_token === 'string' && json.access_token.trim()) ||
        '';
      if (token) {
        UTR_TOKEN_CACHE.set(cacheKey, {
          token,
          expiresAt: Date.now() + UTR_TOKEN_TTL_MS,
        });
        return { ok: true, token, authUrl: loginUrl };
      }
      lastError = 'Сервер Юнік Трейд не повернув токен авторизації.';
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'Перевищено час очікування авторизації Юнік Трейд (6 с).'
          : 'Помилка мережі при авторизації в Юнік Трейд.';
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, status: lastStatus, error: lastError };
}

async function executeUtrArticleSearch(
  postSearchUrl: string,
  getSearchUrls: string[],
  bearer: string,
  searchTerm: string,
  isOemArticle = true
): Promise<{
  ok: boolean;
  endpointUsed?: string;
  totalRows: number;
  items: InventoryRecord[];
  error?: string;
}> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${bearer}`,
    Accept: 'application/json',
    'User-Agent': UTR_USER_AGENT,
  };

  let lastError = '';
  let lastTotalRows = 0;
  let lastEndpoint = '';

  // 1) Primary CRM STO method: POST https://order24-api.utr.ua/api/search
  // For OEM articles keep pure article token; for Ukrainian text queries send clean space-separated keywords (without "для", "(2012)", "· Електро").
  const upperSearchTerm = isOemArticle ? extractPureArticle(searchTerm) : searchTerm.trim();
  const postBodies: Array<Record<string, unknown>> = isOemArticle
    ? [
        {
          q: upperSearchTerm,
          query: upperSearchTerm,
          article: upperSearchTerm,
          searches: [{ article: upperSearchTerm }],
        },
        {
          q: upperSearchTerm,
        },
        {
          article: upperSearchTerm,
        },
      ]
    : [
        {
          query: searchTerm,
          searches: [{ article: searchTerm }],
        },
        {
          query: searchTerm,
        },
        {
          search: searchTerm,
        },
        {
          article: searchTerm,
        },
      ];

  for (const body of postBodies) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(postSearchUrl, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      lastEndpoint = postSearchUrl;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        lastError = `Помилка пошуку UTR (${res.status}) на ${postSearchUrl}${errText ? `: ${errText.slice(0, 120)}` : ''}`;
        if (res.status === 401 || res.status === 403) {
          break;
        }
        continue;
      }
      const payload = (await res.json()) as unknown;
      const rows = collectUtrRows(payload);
      lastTotalRows = rows.length;
      const mappedPairs: Array<{ item: InventoryRecord; rawId: string }> = [];
      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        const item = mapUtrRow(row, idx);
        if (item && item.stock > 0) {
          const rawId = String(row.id ?? row.wareId ?? row.detailId ?? '').trim();
          mappedPairs.push({ item, rawId });
        }
      }
      if (mappedPairs.length > 0) {
        await enrichUtrItemsWithDetailImages(mappedPairs, headers);
        return {
          ok: true,
          endpointUsed: postSearchUrl,
          totalRows: rows.length,
          items: mappedPairs.map((p) => p.item),
        };
      }
      lastError = '';
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'Перевищено час очікування пошуку Юнік Трейд (7 с).'
          : 'Помилка мережі при POST-запиті пошуку до Юнік Трейд.';
    } finally {
      clearTimeout(timer);
    }
  }

  // 2) Fallback GET endpoints
  for (const url of getSearchUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      lastEndpoint = url;
      if (!res.ok) {
        if (!lastError) {
          lastError = `Помилка пошуку UTR (${res.status}) на ${url}`;
        }
        continue;
      }
      const payload = (await res.json()) as unknown;
      const rows = collectUtrRows(payload);
      lastTotalRows = Math.max(lastTotalRows, rows.length);
      const mappedPairs: Array<{ item: InventoryRecord; rawId: string }> = [];
      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        const item = mapUtrRow(row, idx);
        if (item && item.stock > 0) {
          const rawId = String(row.id ?? row.wareId ?? row.detailId ?? '').trim();
          mappedPairs.push({ item, rawId });
        }
      }
      if (mappedPairs.length > 0) {
        await enrichUtrItemsWithDetailImages(mappedPairs, headers);
        return {
          ok: true,
          endpointUsed: url,
          totalRows: rows.length,
          items: mappedPairs.map((p) => p.item),
        };
      }
      lastError = '';
    } catch (err) {
      if (!lastError) {
        lastError =
          err instanceof Error && err.name === 'AbortError'
            ? 'Перевищено час очікування пошуку Юнік Трейд (6 с).'
            : 'Помилка мережі при запиті пошуку до Юнік Трейд.';
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (lastEndpoint && !lastError) {
    return {
      ok: true,
      endpointUsed: lastEndpoint,
      totalRows: lastTotalRows,
      items: [],
    };
  }

  return {
    ok: false,
    endpointUsed: lastEndpoint || undefined,
    totalRows: lastTotalRows,
    items: [],
    error: lastError || 'Не вдалося отримати дані від API Юнік Трейд.',
  };
}

export async function testUniqueTradeConnection(params: {
  apiUrl: string;
  login: string;
  apiKey: string;
  query: string;
}): Promise<{
  ok: boolean;
  error?: string;
  authStatus?: number;
  endpointUsed?: string;
  totalRows: number;
  inStockCount: number;
  items: InventoryRecord[];
}> {
  if (!params.apiKey.trim()) {
    return { ok: false, error: 'Вкажіть пароль або API-ключ Юнік Трейд.', totalRows: 0, inStockCount: 0, items: [] };
  }
  const rawQuery = params.query.trim() || 'VKM31271';
  const targetUrlStr = normalizeUtrBaseUrl(params.apiUrl);
  const check = validateExternalUrl(targetUrlStr);
  if (!check.ok) {
    return { ok: false, error: `Некоректний URL API: ${check.error}`, totalRows: 0, inStockCount: 0, items: [] };
  }

  const articleToken = rawQuery.replace(/\s+/g, '');
  const { origin, loginUrls, postSearchUrl, getSearchUrls } = buildUtrEndpoints(check.url, articleToken);

  let bearer = params.apiKey.trim();
  if (params.login.trim()) {
    const authRes = await acquireUtrBearerTokenDetailed(
      origin,
      loginUrls,
      params.login.trim(),
      params.apiKey.trim(),
      true
    );
    if (!authRes.ok) {
      const looksLikeJwt = params.apiKey.trim().split('.').length === 3;
      if (!looksLikeJwt) {
        return {
          ok: false,
          authStatus: authRes.status,
          error: authRes.error,
          totalRows: 0,
          inStockCount: 0,
          items: [],
        };
      }
    } else {
      bearer = authRes.token;
    }
  }

  const searchRes = await executeUtrArticleSearch(postSearchUrl, getSearchUrls, bearer, articleToken);
  return {
    ok: searchRes.ok,
    error: searchRes.error,
    endpointUsed: searchRes.endpointUsed,
    totalRows: searchRes.totalRows,
    inStockCount: searchRes.items.length,
    items: searchRes.items,
  };
}

export async function queryUniqueTradeApi(params: {
  apiUrl: string;
  login: string;
  apiKey: string;
  mode: 'demo' | 'live';
  query: string;
  candidateQueries?: string[];
  isOemArticle?: boolean;
}): Promise<InventoryRecord[]> {
  if (params.mode !== 'live' || !params.apiKey) return [];

  const targetUrlStr = normalizeUtrBaseUrl(params.apiUrl);
  const check = validateExternalUrl(targetUrlStr);
  if (!check.ok) return [];

  const rawCandidates =
    params.candidateQueries && params.candidateQueries.length > 0
      ? params.candidateQueries
      : [params.query];

  const isArticle =
    params.isOemArticle !== undefined
      ? params.isOemArticle
      : isOemArticleQuery(params.query);

  const normalizedCandidates: string[] = [];
  for (const cand of rawCandidates) {
    const cleaned = isArticle
      ? extractPureArticle(cand)
      : stripQueryNoise(cand)
          .replace(/(?:^|\s)(?:для|for)(?=\s|$)/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
    if (cleaned.length < 3) continue;
    if (!normalizedCandidates.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      normalizedCandidates.push(cleaned);
    }
  }
  if (normalizedCandidates.length === 0) return [];

  const { origin, loginUrls, postSearchUrl } = buildUtrEndpoints(
    check.url,
    normalizedCandidates[0],
    isArticle
  );

  let bearer = params.apiKey.trim();
  if (params.login.trim()) {
    const authRes = await acquireUtrBearerTokenDetailed(
      origin,
      loginUrls,
      params.login.trim(),
      params.apiKey.trim(),
      false
    );
    if (authRes.ok) {
      bearer = authRes.token;
    }
  }

  for (const searchTerm of normalizedCandidates) {
    const { getSearchUrls } = buildUtrEndpoints(check.url, searchTerm, isArticle);
    const searchRes = await executeUtrArticleSearch(
      postSearchUrl,
      getSearchUrls,
      bearer,
      searchTerm,
      isArticle
    );
    if (searchRes.items.length > 0) {
      return searchRes.items;
    }
  }

  if (params.login.trim()) {
    UTR_TOKEN_CACHE.delete(`${origin}|${params.login.trim().toLowerCase()}`);
  }
  return [];
}

/**
 * Queries UniqueTrade API for multiple discovered OEM / wareNumber articles
 * (e.g. articles returned by Autonova-D ShortWare text search).
 * Tries a single batched POST /api/search first, then falls back to bounded parallel calls.
 */
export async function queryUniqueTradeByArticles(params: {
  apiUrl: string;
  login: string;
  apiKey: string;
  mode: 'demo' | 'live';
  articles: string[];
}): Promise<InventoryRecord[]> {
  if (params.mode !== 'live' || !params.apiKey) return [];

  const targetUrlStr = normalizeUtrBaseUrl(params.apiUrl);
  const check = validateExternalUrl(targetUrlStr);
  if (!check.ok) return [];

  const uniqueArticles: string[] = [];
  const seen = new Set<string>();
  for (const raw of params.articles) {
    const pure = extractPureArticle(raw);
    const key = normalizeArticleCacheKey(pure);
    if (pure.length < 3 || !key || seen.has(key)) continue;
    seen.add(key);
    uniqueArticles.push(pure);
    if (uniqueArticles.length >= 20) break;
  }
  if (uniqueArticles.length === 0) return [];

  const { origin, loginUrls, postSearchUrl } = buildUtrEndpoints(
    check.url,
    uniqueArticles[0],
    true
  );

  let bearer = params.apiKey.trim();
  if (params.login.trim()) {
    const authRes = await acquireUtrBearerTokenDetailed(
      origin,
      loginUrls,
      params.login.trim(),
      params.apiKey.trim(),
      false
    );
    if (authRes.ok) {
      bearer = authRes.token;
    }
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${bearer}`,
    Accept: 'application/json',
    'User-Agent': UTR_USER_AGENT,
  };

  // 1) Fast single batched POST /api/search with searches: [{ article }, ...] (up to 20 analogue codes)
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(postSearchUrl, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        searches: uniqueArticles.map((article) => ({ article })),
      }),
      signal: controller.signal,
    });
    if (res.ok) {
      const payload = (await res.json()) as unknown;
      const rows = collectUtrRows(payload);
      const mappedPairs: Array<{ item: InventoryRecord; rawId: string }> = [];
      for (let idx = 0; idx < rows.length; idx += 1) {
        const row = rows[idx];
        const item = mapUtrRow(row, idx);
        if (item && item.stock > 0) {
          const rawId = String(row.id ?? row.wareId ?? row.detailId ?? '').trim();
          mappedPairs.push({ item, rawId });
        }
      }
      if (mappedPairs.length > 0) {
        return mappedPairs.map((p) => p.item);
      }
    }
  } catch {
    // Fall through to bounded parallel single-article searches
  } finally {
    clearTimeout(timer);
  }

  // 2) Fallback: bounded parallel single-article lookups (up to 15 articles)
  const fallbackTargets = uniqueArticles.slice(0, 15);
  const batches = await Promise.all(
    fallbackTargets.map(async (article) => {
      const { getSearchUrls } = buildUtrEndpoints(check.url, article, true);
      const searchRes = await executeUtrArticleSearch(
        postSearchUrl,
        getSearchUrls,
        bearer,
        article,
        true
      ).catch(() => ({ ok: false, totalRows: 0, items: [] as InventoryRecord[] }));
      return searchRes.items;
    })
  );

  const merged: InventoryRecord[] = [];
  for (const list of batches) {
    for (const item of list) {
      if (item.stock > 0 && item.wholesalePrice > 0) merged.push(item);
    }
  }
  return merged;
}

export interface AutonovaDiscoveredArticle {
  article: string;
  brand: string;
  name: string;
  image?: string;
}

export interface AutonovaSearchResult {
  items: InventoryRecord[];
  discoveredArticles: AutonovaDiscoveredArticle[];
}

export interface AutonovaTestResult {
  ok: boolean;
  apiVersion?: string;
  error?: string;
  authStatus: number;
  authUrl?: string;
  catalogStatus?: number;
  catalogCount: number;
  clientIdUsed: boolean;
  priceStatuses: number[];
  priceResponseNote: string;
  rawPricePreview?: string;
  uniqueAnaloguesCount?: number;
  inStockCount: number;
  items: InventoryRecord[];
}

function extractAutonovaShortWareInfo(row: Record<string, unknown>): {
  partId: string;
  wareNumber: string;
  producerName: string;
  name: string;
  imageUrl: string;
} {
  const sw = asRecord(row.ShortWare) || asRecord(row.shortWare);
  const pick = (keys: string[]): string => {
    for (const src of [row, sw]) {
      if (!src) continue;
      for (const k of keys) {
        const v = src[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
        if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      }
    }
    return '';
  };

  const partId = pick([
    'id',
    'Id',
    'partId',
    'PartId',
    'part_id',
    'spareCode',
    'SpareCode',
    'spare_code',
    'wareId',
    'WareId',
    'ware_id',
    'articleId',
    'productId',
    'code',
    'Code',
  ]);
  const wareNumber =
    pick([
      'wareNumber',
      'WareNumber',
      'article',
      'Article',
      'sku',
      'Sku',
      'partNumber',
      'PartNumber',
      'number',
      'Number',
    ]) ||
    pickField(sw || row, ['warenumber', 'article', 'sku', 'артикул', 'code', 'partnumber']) ||
    (() => {
      const sc = pick(['spareCode', 'SpareCode', 'spare_code']);
      return sc ? sc.replace(/_\d+$/, '') : '';
    })();

  let producerName = pick(['producerName', 'ProducerName', 'brandName', 'BrandName', 'manufacturer', 'Manufacturer']);
  if (!producerName) {
    const rawBrand = row.brand ?? sw?.brand ?? row.producer ?? sw?.producer;
    if (typeof rawBrand === 'string' && rawBrand.trim()) {
      producerName = rawBrand.trim();
    } else {
      const brandObj = asRecord(rawBrand);
      if (typeof brandObj?.name === 'string' && brandObj.name.trim()) {
        producerName = brandObj.name.trim();
      }
    }
  }
  if (!producerName) {
    producerName = pickField(sw || row, ['producer', 'brand', 'бренд', 'виробник', 'manufacturer']);
  }

  const name =
    pick(['name', 'Name', 'title', 'Title', 'description', 'Description', 'wareName', 'WareName']) ||
    pickField(sw || row, ['name', 'title', 'назва', 'найменування', 'description']);

  const imageUrl = pick(['imageUrl', 'ImageUrl', 'image_url', 'image', 'Image', 'photo', 'photoUrl']);

  return { partId, wareNumber, producerName, name, imageUrl };
}

function collectAutonovaCatalogRows(payload: unknown): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const pushArr = (val: unknown) => {
    if (!Array.isArray(val)) return;
    for (const el of val) {
      const rec = asRecord(el);
      if (rec) out.push(rec);
    }
  };

  if (Array.isArray(payload)) {
    pushArr(payload);
    return out;
  }

  const obj = asRecord(payload);
  if (!obj) return out;

  const catalogKeys = [
    'wares',
    'WareList',
    'wareList',
    'ShortWares',
    'shortWares',
    'items',
    'parts',
    'results',
    'products',
    'details',
    'WareListItem',
    'wareListItem',
    'goods',
    'rows',
    'list',
    'analogues',
    'analogs',
  ];

  for (const key of catalogKeys) {
    pushArr(obj[key]);
  }

  const dataNode = obj.data;
  if (Array.isArray(dataNode)) {
    pushArr(dataNode);
  } else {
    const dataObj = asRecord(dataNode);
    if (dataObj) {
      if (Array.isArray(dataObj.data)) {
        pushArr(dataObj.data);
      }
      for (const key of catalogKeys) {
        pushArr(dataObj[key]);
      }
    }
  }

  const resultNode = obj.result;
  if (Array.isArray(resultNode)) {
    pushArr(resultNode);
  } else {
    const resultObj = asRecord(resultNode);
    if (resultObj) {
      for (const key of catalogKeys) {
        pushArr(resultObj[key]);
      }
    }
  }

  if (out.length === 0) {
    const fallbackRows = collectUtrRows(payload);
    if (fallbackRows.length > 0) return fallbackRows;
    const singleInfo = extractAutonovaShortWareInfo(obj);
    if (singleInfo.partId || singleInfo.wareNumber || obj.ShortWare || obj.shortWare) {
      out.push(obj);
    }
  }

  return out;
}

function parseAutonovaPriceValue(rec: Record<string, unknown>): number {
  const directCandidates = [
    rec.clientPrice,
    rec.priceWithVat,
    rec.priceWithVAT,
    rec.clientPriceWithVat,
    rec.yourPriceUAH,
    rec.yourPriceUah,
    rec.priceUAH,
    rec.priceUah,
    rec.yourPrice,
    rec.finalPrice,
    rec.salePrice,
    rec.price,
    rec.retailPrice,
    rec.wholesalePrice,
    rec.wholesale,
    rec.amount,
    rec.cost,
  ];
  for (const cand of directCandidates) {
    if (typeof cand === 'number' && Number.isFinite(cand) && cand > 0) {
      return cand;
    }
    if (typeof cand === 'string' && cand.trim()) {
      const n = toNumber(cand);
      if (n > 0) return n;
    }
    const obj = asRecord(cand);
    if (obj) {
      const currencyObj = asRecord(obj.currency);
      const currencyCode =
        typeof currencyObj?.code === 'string'
          ? currencyObj.code.toUpperCase()
          : typeof obj.currency === 'string'
            ? obj.currency.toUpperCase()
            : '';
      if (
        currencyCode &&
        currencyCode !== 'UAH' &&
        cand !== rec.yourPriceUAH &&
        cand !== rec.yourPriceUah
      ) {
        continue;
      }
      const amt = toNumber(obj.amount ?? obj.value ?? obj.price ?? obj.priceWithVat);
      if (amt > 0) return amt;
    }
  }
  return toNumber(
    pickField(rec, [
      'pricewithvat',
      'clientprice',
      'yourprice',
      'finalprice',
      'saleprice',
      'price',
      'ціна',
      'cost',
    ])
  );
}

function pickPropCaseInsensitive(rec: Record<string, unknown>, keys: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(rec)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const k of keys) {
    const val = lowerMap.get(k.toLowerCase());
    if (val !== undefined && val !== null) return val;
  }
  return undefined;
}

const AUTONOVA_STOCK_QTY_KEYS = [
  'instock',
  'in_stock',
  'quantity',
  'qty',
  'stock',
  'stockqty',
  'sparestock',
  'remain',
  'remains',
  'count',
  'rest',
  'freeqty',
  'freequantity',
  'balance',
  'availablequantity',
  'availableqty',
];

const AUTONOVA_STOCK_CONTAINER_KEYS = new Set([
  'stockdetails',
  'warehouses',
  'warehouse',
  'remains',
  'remain',
  'stocks',
  'stock',
  'branches',
  'branch',
  'stocksbywarehouse',
  'warehousestocks',
  'storages',
]);

function isLocalCherkasyBranch(warehouseName: string): boolean {
  if (!warehouseName) return false;
  return /черкас|cherkas|\bчк\b|\bck\b|чк[-_\s]/i.test(warehouseName);
}

function parseAutonovaStockValue(rec: Record<string, unknown>): number {
  const explicitRaw = pickPropCaseInsensitive(rec, AUTONOVA_STOCK_QTY_KEYS);
  let stock = parseUtrRemainValue(explicitRaw);
  if (stock > 0) return stock;

  const availRaw = pickPropCaseInsensitive(rec, ['available', 'isavailable', 'instock', 'in_stock']);
  if (typeof availRaw === 'number' || typeof availRaw === 'string') {
    stock = parseUtrRemainValue(availRaw);
    if (stock > 0) return stock;
  }

  for (const [key, val] of Object.entries(rec)) {
    if (!AUTONOVA_STOCK_CONTAINER_KEYS.has(key.toLowerCase())) continue;
    if (Array.isArray(val)) {
      for (const el of val) {
        const w = asRecord(el);
        if (!w) continue;
        const qty = parseUtrRemainValue(
          pickPropCaseInsensitive(w, [...AUTONOVA_STOCK_QTY_KEYS, 'available'])
        );
        if (qty > 0) {
          stock += qty;
        } else {
          const wAvail = pickPropCaseInsensitive(w, ['available', 'isavailable', 'instock', 'in_stock']);
          if (wAvail === true) stock += 1;
        }
      }
    } else if (typeof val === 'number' || typeof val === 'string') {
      const qty = parseUtrRemainValue(val);
      if (qty > 0) stock += qty;
    }
  }
  if (stock > 0) return stock;

  const pickedStock = parseUtrRemainValue(
    pickField(rec, ['instock', 'quantity', 'count', 'stock', 'qty', 'remain', 'залишок', 'наявність', 'кількість'])
  );
  if (pickedStock > 0) return pickedStock;

  if (availRaw === true) return 1;
  return 0;
}

function parseAutonovaDeliveryDays(rec: Record<string, unknown>): number {
  const rawDays =
    rec.deliveryDays ??
    rec.days ??
    rec.term ??
    rec.leadTime ??
    rec.deliveryTerm ??
    pickField(rec, ['deliverydays', 'days', 'deliveryterm', 'term', 'leadtime', 'delivery', 'термін', 'строк']);
  if (typeof rawDays === 'number' && Number.isFinite(rawDays) && rawDays >= 0) {
    return Math.round(rawDays);
  }
  const obj = asRecord(rawDays);
  if (obj) {
    const rawMin = obj.days ?? obj.min ?? obj.minDays ?? obj.value ?? obj.max ?? obj.maxDays;
    if (rawMin === 0 || rawMin === '0') return 0;
    const objVal = toNumber(rawMin);
    if (objVal > 0) return Math.round(objVal);
  }
  if (typeof rawDays === 'string' && rawDays.trim()) {
    const lower = rawDays.trim().toLowerCase();
    if (lower === '0' || /сьогодні|today|наявн/.test(lower)) return 0;
    const match = rawDays.match(/(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    }
  }
  return 2;
}

function prioritizeExactArticleRows(
  rows: Array<Record<string, unknown>>,
  articleToken: string
): Array<Record<string, unknown>> {
  const target = normalizeArticleCacheKey(articleToken);
  if (!target || rows.length <= 1) return rows;
  const exactFirst: Array<Record<string, unknown>> = [];
  const exactRest: Array<Record<string, unknown>> = [];
  const other: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const info = extractAutonovaShortWareInfo(row);
    const normSku = normalizeArticleCacheKey(info.wareNumber);
    const normPartId = info.partId.toUpperCase().replace(/\s+/g, '');
    const isFirstSuffix =
      normPartId === `${target}_1` ||
      normPartId.endsWith('_1') && normPartId.startsWith(target);
    if (isFirstSuffix) {
      exactFirst.push(row);
    } else if (
      normSku &&
      (normSku === target || normSku.includes(target) || target.includes(normSku))
    ) {
      exactRest.push(row);
    } else {
      other.push(row);
    }
  }
  return [...exactFirst, ...exactRest, ...other];
}

interface AutonovaExtractedOffer {
  raw: Record<string, unknown>;
  partId: string;
  wareNumber: string;
  producerName: string;
  name: string;
  imageUrl: string;
  price: number;
  stock: number;
  deliveryDays: number;
  warehouseName: string;
  isAnalogue: boolean;
}

const AUTONOVA_ANALOGUE_KEYS = new Set([
  'analogues',
  'analogs',
  'analog',
  'analogue',
  'replacements',
  'replacement',
  'substitutes',
  'substitute',
  'crosses',
  'cross',
  'alternatives',
  'alternative',
  'equivalents',
  'equivalent',
]);

const AUTONOVA_PART_LIST_KEYS = new Set([
  'parts',
  'wares',
  'items',
  'results',
  'products',
  'goods',
  'rows',
  'list',
]);

const AUTONOVA_SAME_PART_OFFER_KEYS = new Set([
  'stockdetails',
  'offers',
  'offer',
  'partoffers',
  'clientoffers',
  'warehouseoffers',
  'prices',
  'pricelist',
  'wareoffers',
  'remains',
  'remain',
  'warehouses',
  'warehouse',
  'warehousestocks',
  'branches',
  'branch',
  'deliveries',
  'delivery',
  'availabilities',
  'availability',
  'stocks',
  'stock',
  'stocksbywarehouse',
  'storages',
  'suppliers',
  'details',
]);

const AUTONOVA_WRAPPER_KEYS = new Set(['data', 'result', 'part', 'ware', 'shortware', 'payload']);

function hasExplicitAutonovaDeliveryDays(rec: Record<string, unknown>): boolean {
  const rawDays =
    rec.deliveryDays ??
    rec.days ??
    rec.term ??
    rec.leadTime ??
    rec.deliveryTerm ??
    pickField(rec, ['deliverydays', 'days', 'deliveryterm', 'term', 'leadtime', 'delivery', 'термін', 'строк']);
  if (typeof rawDays === 'number' && Number.isFinite(rawDays) && rawDays >= 0) return true;
  const obj = asRecord(rawDays);
  if (obj) {
    const rawMin = obj.days ?? obj.min ?? obj.minDays ?? obj.value ?? obj.max ?? obj.maxDays;
    if (rawMin === 0 || rawMin === '0' || toNumber(rawMin) > 0) return true;
  }
  if (typeof rawDays === 'string' && (/(\d+)/.test(rawDays) || /сьогодні|today|наявн/i.test(rawDays))) {
    return true;
  }
  return false;
}

function parseAutonovaPriceEntryValue(rec: Record<string, unknown>, allowGenericValue: boolean): number {
  const direct = parseAutonovaPriceValue(rec);
  if (direct > 0) return direct;
  if (allowGenericValue) {
    const currencyObj = asRecord(rec.currency);
    const currencyCode =
      typeof currencyObj?.code === 'string'
        ? currencyObj.code.toUpperCase()
        : typeof rec.currency === 'string'
          ? rec.currency.toUpperCase()
          : '';
    if (!currencyCode || currencyCode === 'UAH') {
      const val = toNumber(rec.value ?? rec.sum);
      if (val > 0) return val;
    }
  }
  return 0;
}

function extractAutonovaWarehouseName(rec: Record<string, unknown>): string {
  const direct = pickPropCaseInsensitive(rec, [
    'warehousename',
    'branchname',
    'shortbranchname',
    'branchoffice',
    'city',
    'region',
    'storagename',
    'storename',
    'officename',
    'storage',
    'branch',
    'branchcode',
    'warehouse',
    'warehousecode',
    'store',
    'office',
    'suppliername',
    'supplier',
    'location',
  ]);
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  const obj = asRecord(direct);
  if (obj) {
    const nested = pickPropCaseInsensitive(obj, ['name', 'city', 'title', 'label', 'code']);
    if (typeof nested === 'string' && nested.trim()) return nested.trim();
  }
  return '';
}

interface AutonovaStockEntry {
  raw: Record<string, unknown>;
  partId: string;
  wareNumber: string;
  producerName: string;
  name: string;
  imageUrl: string;
  stock: number;
  price: number;
  deliveryDays: number;
  warehouseName: string;
}

function extractAutonovaStockEntries(
  payload: unknown,
  rootContext?: {
    partId?: string;
    wareNumber?: string;
    producerName?: string;
    name?: string;
    imageUrl?: string;
  }
): AutonovaStockEntry[] {
  const andOrigin = 'https://' + 'api.autonovad.ua';
  const out: AutonovaStockEntry[] = [];
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number, inheritedWarehouse: string) => {
    if (node == null || depth > 7 || typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el, depth + 1, inheritedWarehouse);
      }
      return;
    }

    const obj = node as Record<string, unknown>;
    const info = extractAutonovaShortWareInfo(obj);
    const whName = extractAutonovaWarehouseName(obj) || inheritedWarehouse;
    const directStock = parseUtrRemainValue(
      pickPropCaseInsensitive(obj, AUTONOVA_STOCK_QTY_KEYS)
    );
    const availRaw = pickPropCaseInsensitive(obj, ['available', 'isavailable', 'instock', 'in_stock']);
    const leafStock =
      directStock > 0
        ? directStock
        : typeof availRaw === 'number' || typeof availRaw === 'string'
          ? parseUtrRemainValue(availRaw)
          : availRaw === true
            ? 1
            : 0;

    // Only emit leaf stock entries (avoid double-counting a parent wrapper that also has StockDetails array)
    const hasStockDetailsChildren = Array.isArray(pickPropCaseInsensitive(obj, ['stockdetails', 'stocks', 'warehouses', 'branches']));

    if (leafStock > 0 && !hasStockDetailsChildren) {
      const price = parseAutonovaPriceEntryValue(obj, false);
      const localFast = isLocalCherkasyBranch(whName);
      const deliveryDays = hasExplicitAutonovaDeliveryDays(obj)
        ? parseAutonovaDeliveryDays(obj)
        : localFast
          ? 0
          : 2;
      const directImg = info.imageUrl
        ? normalizeSupplierImageUrl(info.imageUrl, andOrigin)
        : undefined;
      out.push({
        raw: obj,
        partId: info.partId || rootContext?.partId || '',
        wareNumber: info.wareNumber || rootContext?.wareNumber || '',
        producerName: info.producerName || rootContext?.producerName || 'OEM',
        name: info.name || rootContext?.name || '',
        imageUrl:
          (directImg && !isPlaceholderImageUrl(directImg) ? directImg : undefined) ||
          rootContext?.imageUrl ||
          '',
        stock: leafStock,
        price,
        deliveryDays,
        warehouseName: whName,
      });
    }

    for (const [key, child] of Object.entries(obj)) {
      if (child == null || typeof child !== 'object') continue;
      const lower = key.toLowerCase();
      if (
        AUTONOVA_WRAPPER_KEYS.has(lower) ||
        AUTONOVA_STOCK_CONTAINER_KEYS.has(lower) ||
        AUTONOVA_SAME_PART_OFFER_KEYS.has(lower) ||
        AUTONOVA_PART_LIST_KEYS.has(lower)
      ) {
        walk(child, depth + 1, whName);
      }
    }
  };

  walk(payload, 0, '');
  return out;
}

function extractAutonovaDiscoveredArticlesFromPayload(
  payload: unknown
): AutonovaDiscoveredArticle[] {
  const andOrigin = 'https://' + 'api.autonovad.ua';
  const found: AutonovaDiscoveredArticle[] = [];
  const seen = new Set<string>();
  const visited = new Set<unknown>();

  const walk = (node: unknown, depth: number) => {
    if (node == null || depth > 7 || typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el, depth + 1);
      }
      return;
    }

    const obj = node as Record<string, unknown>;
    const info = extractAutonovaShortWareInfo(obj);
    if (info.wareNumber) {
      const cleanArt = info.wareNumber.toUpperCase().replace(/\s+/g, '');
      const normKey = normalizeArticleCacheKey(cleanArt);
      if (cleanArt.length >= 3 && normKey && !seen.has(normKey)) {
        seen.add(normKey);
        const directImg = info.imageUrl
          ? normalizeSupplierImageUrl(info.imageUrl, andOrigin)
          : undefined;
        const img =
          (directImg && !isPlaceholderImageUrl(directImg) ? directImg : undefined) ||
          extractAndNormalizeSupplierImage(
            [obj, asRecord(obj.ShortWare), asRecord(obj.shortWare)],
            andOrigin
          );
        found.push({
          article: cleanArt,
          brand: info.producerName || '',
          name: info.name || '',
          image: img,
        });
      }
    }

    for (const [key, child] of Object.entries(obj)) {
      if (child == null || typeof child !== 'object') continue;
      const lower = key.toLowerCase();
      if (
        AUTONOVA_ANALOGUE_KEYS.has(lower) ||
        AUTONOVA_PART_LIST_KEYS.has(lower) ||
        AUTONOVA_SAME_PART_OFFER_KEYS.has(lower) ||
        AUTONOVA_WRAPPER_KEYS.has(lower) ||
        AUTONOVA_STOCK_CONTAINER_KEYS.has(lower)
      ) {
        walk(child, depth + 1);
      }
    }
  };

  walk(payload, 0);
  return found;
}

function extractAllAutonovaClientOffers(
  payload: unknown,
  rootContext?: {
    partId?: string;
    wareNumber?: string;
    producerName?: string;
    name?: string;
    imageUrl?: string;
  },
  options?: {
    excludeAnalogues?: boolean;
  }
): AutonovaExtractedOffer[] {
  const andOrigin = 'https://' + 'api.autonovad.ua';
  const rootNormSku = normalizeArticleCacheKey(rootContext?.wareNumber || '');
  const excludeAnalogues = Boolean(options?.excludeAnalogues);
  const extracted: AutonovaExtractedOffer[] = [];
  const visited = new Set<unknown>();

  interface WalkCtx {
    partId: string;
    wareNumber: string;
    producerName: string;
    name: string;
    imageUrl: string;
    price: number;
    days: number;
    hasDays: boolean;
    warehouseName: string;
    isAnalogue: boolean;
    inPricesArray: boolean;
  }

  const initialCtx: WalkCtx = {
    partId: rootContext?.partId || '',
    wareNumber: rootContext?.wareNumber || '',
    producerName: rootContext?.producerName || '',
    name: rootContext?.name || '',
    imageUrl: rootContext?.imageUrl || '',
    price: 0,
    days: 2,
    hasDays: false,
    warehouseName: '',
    isAnalogue: false,
    inPricesArray: false,
  };

  const walk = (node: unknown, ctx: WalkCtx, depth: number) => {
    if (node == null || depth > 7 || typeof node !== 'object') return;
    if (visited.has(node)) return;
    visited.add(node);

    if (Array.isArray(node)) {
      for (const el of node) {
        walk(el, ctx, depth + 1);
      }
      return;
    }

    const obj = node as Record<string, unknown>;
    const info = extractAutonovaShortWareInfo(obj);
    const sw = asRecord(obj.ShortWare) || asRecord(obj.shortWare);
    const directImg = info.imageUrl
      ? normalizeSupplierImageUrl(info.imageUrl, andOrigin)
      : undefined;
    const nodeImg =
      (directImg && !isPlaceholderImageUrl(directImg) ? directImg : undefined) ||
      extractAndNormalizeSupplierImage([obj, sw], andOrigin) ||
      '';

    const hasOwnIdentity = Boolean(info.wareNumber);
    const normOwnSku = normalizeArticleCacheKey(info.wareNumber);
    const ownDiffersFromRoot = Boolean(
      rootNormSku && normOwnSku && normOwnSku !== rootNormSku
    );

    const nodePrice = parseAutonovaPriceEntryValue(obj, ctx.inPricesArray);
    const nodeStock = parseAutonovaStockValue(obj);
    const nodeHasDays = hasExplicitAutonovaDeliveryDays(obj);
    const nodeWarehouse = extractAutonovaWarehouseName(obj) || ctx.warehouseName;
    const localFast = isLocalCherkasyBranch(nodeWarehouse);
    const nodeDays = nodeHasDays
      ? parseAutonovaDeliveryDays(obj)
      : localFast
        ? 0
        : ctx.days;

    // Also inspect sibling price arrays (e.g. prices: [{ price/value }]) when price isn't directly on obj
    let effectiveNodePrice = nodePrice > 0 ? nodePrice : ctx.price;
    if (nodePrice <= 0) {
      for (const pKey of ['prices', 'priceList']) {
        const pArr = obj[pKey];
        if (Array.isArray(pArr)) {
          let bestArrPrice = 0;
          for (const pEl of pArr) {
            const pRec = asRecord(pEl);
            if (!pRec) continue;
            const pVal = parseAutonovaPriceEntryValue(pRec, true);
            if (pVal > 0 && (bestArrPrice === 0 || pVal < bestArrPrice)) {
              bestArrPrice = pVal;
            }
          }
          if (bestArrPrice > 0) {
            effectiveNodePrice = bestArrPrice;
            break;
          }
        }
      }
    }

    const nextCtx: WalkCtx = {
      partId: info.partId || (hasOwnIdentity ? '' : ctx.partId),
      wareNumber: hasOwnIdentity ? info.wareNumber : ctx.wareNumber,
      producerName: info.producerName || (hasOwnIdentity ? '' : ctx.producerName),
      name: info.name || (hasOwnIdentity ? '' : ctx.name),
      imageUrl: nodeImg || (hasOwnIdentity && ownDiffersFromRoot ? '' : ctx.imageUrl),
      price: effectiveNodePrice,
      days: nodeDays,
      hasDays: nodeHasDays || localFast || ctx.hasDays,
      warehouseName: nodeWarehouse,
      isAnalogue: ctx.isAnalogue || ownDiffersFromRoot,
      inPricesArray: ctx.inPricesArray,
    };

    const hasStockDetailsChildren = Array.isArray(
      pickPropCaseInsensitive(obj, ['stockdetails', 'stocks', 'warehouses', 'branches'])
    );

    if (
      !hasStockDetailsChildren &&
      effectiveNodePrice > 0 &&
      nodeStock > 0 &&
      nextCtx.wareNumber &&
      !(excludeAnalogues && nextCtx.isAnalogue)
    ) {
      extracted.push({
        raw: obj,
        partId: nextCtx.partId,
        wareNumber: nextCtx.wareNumber,
        producerName: nextCtx.producerName || 'OEM',
        name: nextCtx.name,
        imageUrl: nextCtx.imageUrl,
        price: effectiveNodePrice,
        stock: nodeStock,
        deliveryDays: nodeHasDays
          ? nodeDays
          : localFast
            ? 0
            : ctx.hasDays
              ? ctx.days
              : 2,
        warehouseName: nextCtx.warehouseName,
        isAnalogue: nextCtx.isAnalogue,
      });
    }

    for (const [key, child] of Object.entries(obj)) {
      if (child == null || typeof child !== 'object') continue;
      const lowerKey = key.toLowerCase();

      if (AUTONOVA_ANALOGUE_KEYS.has(lowerKey)) {
        if (excludeAnalogues) continue;
        // Analogues must NEVER inherit parent SKU/brand/price/photo
        walk(
          child,
          {
            partId: '',
            wareNumber: '',
            producerName: '',
            name: '',
            imageUrl: '',
            price: 0,
            days: 2,
            hasDays: false,
            warehouseName: '',
            isAnalogue: true,
            inPricesArray: false,
          },
          depth + 1
        );
      } else if (AUTONOVA_PART_LIST_KEYS.has(lowerKey)) {
        walk(
          child,
          {
            ...nextCtx,
            inPricesArray: false,
          },
          depth + 1
        );
      } else if (AUTONOVA_SAME_PART_OFFER_KEYS.has(lowerKey)) {
        walk(
          child,
          {
            ...nextCtx,
            inPricesArray: lowerKey === 'prices' || lowerKey === 'pricelist',
          },
          depth + 1
        );
      } else if (AUTONOVA_WRAPPER_KEYS.has(lowerKey)) {
        walk(child, nextCtx, depth + 1);
      }
    }
  };

  walk(payload, initialCtx, 0);
  return extracted;
}

function extractBestAutonovaClientOffer(payload: unknown): Record<string, unknown> | null {
  const offers = extractAllAutonovaClientOffers(payload);
  let best: AutonovaExtractedOffer | null = null;
  for (const off of offers) {
    if (off.price > 0 && off.stock > 0) {
      if (
        !best ||
        off.price < best.price ||
        (off.price === best.price && off.deliveryDays < best.deliveryDays)
      ) {
        best = off;
      }
    }
  }
  if (best) {
    return {
      ...best.raw,
      price: best.price,
      quantity: best.stock,
      deliveryDays: best.deliveryDays,
      ...(best.wareNumber ? { wareNumber: best.wareNumber } : {}),
      ...(best.producerName ? { producerName: best.producerName } : {}),
      ...(best.name ? { name: best.name } : {}),
      ...(best.imageUrl ? { imageUrl: best.imageUrl } : {}),
    };
  }
  const obj = asRecord(payload);
  if (obj) return obj;
  if (Array.isArray(payload) && payload.length > 0) {
    return asRecord(payload[0]) ?? null;
  }
  return null;
}

function mapAutonovaOfferToRecord(
  offer: AutonovaExtractedOffer,
  idx: number,
  searchedOem?: string,
  catalogRow?: Record<string, unknown>
): InventoryRecord | null {
  if (offer.stock <= 0 || offer.price <= 0) return null;
  const cleanSku = (offer.wareNumber || '').toUpperCase().replace(/\s+/g, '');
  if (!cleanSku) return null;
  const brand = (offer.producerName || 'OEM').trim() || 'OEM';
  const cleanTitle = (offer.name || `${brand} ${cleanSku}`).trim();
  const isFastLocal = offer.deliveryDays <= 0 || isLocalCherkasyBranch(offer.warehouseName);
  const minDays = isFastLocal ? 0 : Math.max(1, Math.round(offer.deliveryDays));
  const maxDays = isFastLocal ? 1 : minDays;

  const andOrigin = 'https://' + 'api.autonovad.ua';
  const directImg = offer.imageUrl
    ? normalizeSupplierImageUrl(offer.imageUrl, andOrigin)
    : undefined;
  const image =
    (directImg && !isPlaceholderImageUrl(directImg) ? directImg : undefined) ||
    extractAndNormalizeSupplierImage(
      [
        offer.raw,
        asRecord(offer.raw.ShortWare),
        asRecord(offer.raw.shortWare),
        ...(!offer.isAnalogue && catalogRow
          ? [catalogRow, asRecord(catalogRow.ShortWare), asRecord(catalogRow.shortWare)]
          : []),
      ],
      andOrigin
    ) ||
    findDeepImageUrl(offer.raw, andOrigin) ||
    (!offer.isAnalogue && catalogRow ? findDeepImageUrl(catalogRow, andOrigin) : undefined);

  const cleanOem = (
    offer.isAnalogue && searchedOem
      ? searchedOem.toUpperCase().replace(/\s+/g, '')
      : cleanSku
  );
  const warehouseNote = offer.warehouseName ? ` Склад: ${offer.warehouseName}.` : '';

  return {
    id: `autonova-${brand}-${cleanSku}-${idx}-${Math.round(offer.price)}`
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '-'),
    sku: cleanSku,
    oem: cleanOem,
    brand,
    title: cleanTitle,
    categoryId: inferCategory(cleanTitle),
    wholesalePrice: Math.round(offer.price),
    stock: offer.stock,
    deliveryDaysMin: minDays,
    deliveryDaysMax: maxDays,
    source: 'АвтоНова-Д',
    compatibility: ['Уточнюйте сумісність за VIN'],
    description: `${cleanTitle} виробництва ${brand}. Артикул ${cleanSku}.${warehouseNote}`,
    specs: {
      Артикул: cleanSku,
      OEM: cleanOem,
      Виробник: brand,
      ...(offer.warehouseName ? { Склад: offer.warehouseName } : {}),
    },
    image,
  };
}

function dedupeAutonovaRecords(records: InventoryRecord[]): InventoryRecord[] {
  const byKey = new Map<string, InventoryRecord>();
  for (const rec of records) {
    if (rec.stock <= 0 || rec.wholesalePrice <= 0) continue;
    const key = `${normalizeBrandToken(rec.brand)}|${normalizeArticleCacheKey(rec.sku)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, rec);
      continue;
    }
    const recLocalFast = rec.deliveryDaysMin <= 1;
    const existingLocalFast = existing.deliveryDaysMin <= 1;
    const isBetter =
      (recLocalFast && !existingLocalFast) ||
      (recLocalFast === existingLocalFast &&
        (rec.deliveryDaysMin === 0 && existing.deliveryDaysMin > 0
          ? true
          : rec.deliveryDaysMin > 0 && existing.deliveryDaysMin === 0
            ? false
            : rec.wholesalePrice < existing.wholesalePrice ||
              (rec.wholesalePrice === existing.wholesalePrice &&
                rec.deliveryDaysMin < existing.deliveryDaysMin)));
    if (isBetter) {
      if (!rec.image && existing.image) rec.image = existing.image;
      byKey.set(key, rec);
    } else if (!existing.image && rec.image) {
      existing.image = rec.image;
    }
  }
  return Array.from(byKey.values());
}

function mapAutonovaRow(
  row: Record<string, unknown>,
  idx: number,
  clientDetail?: Record<string, unknown> | null
): InventoryRecord | null {
  const shortInfo = extractAutonovaShortWareInfo(row);
  const merged = clientDetail ? { ...row, ...clientDetail } : row;
  const rawSku =
    shortInfo.wareNumber ||
    (typeof merged.wareNumber === 'string' && merged.wareNumber.trim()) ||
    (typeof merged.article === 'string' && merged.article.trim()) ||
    (typeof merged.sku === 'string' && merged.sku.trim()) ||
    pickField(merged, ['warenumber', 'article', 'sku', 'артикул', 'code', 'код', 'partnumber']);
  const rawTitle =
    shortInfo.name ||
    (typeof merged.name === 'string' && merged.name.trim()) ||
    (typeof merged.title === 'string' && merged.title.trim()) ||
    (typeof merged.description === 'string' && merged.description.trim()) ||
    pickField(merged, ['name', 'title', 'назва', 'найменування', 'description']);

  if (!rawSku && !rawTitle) return null;

  const brand =
    shortInfo.producerName ||
    (typeof merged.producerName === 'string' && merged.producerName.trim()) ||
    (typeof merged.brand === 'string' && merged.brand.trim()) ||
    (merged.brand && typeof merged.brand === 'object' && typeof (merged.brand as Record<string, unknown>).name === 'string'
      ? String((merged.brand as Record<string, unknown>).name).trim()
      : '') ||
    pickField(merged, ['producername', 'brand', 'бренд', 'виробник', 'manufacturer']) ||
    'OEM';

  const stock = clientDetail
    ? parseAutonovaStockValue(clientDetail) || parseAutonovaStockValue(merged)
    : parseAutonovaStockValue(merged);

  const wholesalePrice = clientDetail
    ? parseAutonovaPriceValue(clientDetail) || parseAutonovaPriceValue(merged)
    : parseAutonovaPriceValue(merged);

  if (stock <= 0 || wholesalePrice <= 0) return null;

  const cleanSku = (rawSku || `AN-${idx + 1}`).toUpperCase().replace(/\s+/g, '');
  const cleanTitle = rawTitle || `${brand} ${cleanSku}`;
  const hasDays = clientDetail
    ? hasExplicitAutonovaDeliveryDays(clientDetail) || hasExplicitAutonovaDeliveryDays(merged)
    : hasExplicitAutonovaDeliveryDays(merged);
  const daysRaw = hasDays
    ? clientDetail
      ? parseAutonovaDeliveryDays(clientDetail)
      : parseAutonovaDeliveryDays(merged)
    : 2;
  const minDays = daysRaw <= 0 ? 0 : Math.max(1, Math.round(daysRaw));
  const maxDays = daysRaw <= 0 ? 1 : Math.max(minDays, Math.round(daysRaw));

  const directShortImg = shortInfo.imageUrl
    ? normalizeSupplierImageUrl(shortInfo.imageUrl, 'https://api.autonovad.ua')
    : undefined;

  const image =
    (directShortImg && !isPlaceholderImageUrl(directShortImg) ? directShortImg : undefined) ||
    extractAndNormalizeSupplierImage(
      [
        clientDetail,
        row,
        merged,
        asRecord(row.ShortWare),
        asRecord(row.shortWare),
        asRecord(clientDetail?.ShortWare),
        asRecord(clientDetail?.shortWare),
      ],
      'https://api.autonovad.ua'
    );

  return {
    id: `autonova-${cleanSku}-${idx}-${Math.round(wholesalePrice)}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
    sku: cleanSku,
    oem: cleanSku,
    brand,
    title: cleanTitle,
    categoryId: inferCategory(cleanTitle),
    wholesalePrice: Math.round(wholesalePrice),
    stock,
    deliveryDaysMin: minDays,
    deliveryDaysMax: maxDays,
    source: 'АвтоНова-Д',
    compatibility: ['Уточнюйте сумісність за VIN'],
    description: `${cleanTitle} виробництва ${brand}. Артикул ${cleanSku}.`,
    specs: {
      Артикул: cleanSku,
      OEM: cleanSku,
      Виробник: brand,
    },
    image,
  };
}

function extractAutonovaToken(json: Record<string, unknown>): string {
  const dataObj = asRecord(json.data);
  return (
    (typeof json.access_token === 'string' && json.access_token.trim()) ||
    (typeof json.token === 'string' && json.token.trim()) ||
    (typeof json.accessToken === 'string' && json.accessToken.trim()) ||
    (typeof dataObj?.access_token === 'string' && dataObj.access_token.trim()) ||
    (typeof dataObj?.token === 'string' && dataObj.token.trim()) ||
    ''
  );
}

function getAutonovaTokenCacheKey(authUrl: string, login: string, password: string): string {
  const passHash = crypto.createHash('sha256').update(password).digest('hex').slice(0, 12);
  return `${authUrl}|${login.trim().toLowerCase()}|${passHash}`;
}

async function acquireAutonovaTokenDetailed(params: {
  authUrl: string;
  baseUrl?: string;
  login: string;
  password: string;
  bypassCache?: boolean;
}): Promise<
  | { ok: true; token: string; authStatus: number; authUrl: string }
  | { ok: false; authStatus: number; authUrl: string; error: string }
> {
  const cacheKey = getAutonovaTokenCacheKey(params.authUrl, params.login, params.password);
  if (!params.bypassCache) {
    const cached = AUTONOVA_TOKEN_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ok: true, token: cached.token, authStatus: 200, authUrl: 'cache' };
    }
  }

  let lastStatus = 0;
  let lastUrl = AUTONOVA_API_AUTH_FALLBACK;
  let lastError = 'Не вдалося авторизуватися в АвтоНова-Д.';

  // 1) Primary (STO CRM method): POST /dev/api/v1/auth/token with JSON { username, password }
  const apiTokenUrl = params.baseUrl
    ? `${params.baseUrl.replace(/\/+$/, '')}/auth/token`
    : AUTONOVA_API_AUTH_FALLBACK;
  const jsonCandidates = Array.from(
    new Set([AUTONOVA_API_AUTH_FALLBACK, apiTokenUrl, params.authUrl])
  ).filter((u) => u && !u.includes('auth.autonovad.ua'));

  for (const url of jsonCandidates) {
    const authCheck = validateExternalUrl(url);
    if (!authCheck.ok) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const authRes = await fetch(authCheck.url.toString(), {
        method: 'POST',
        headers: {
          ...AUTONOVA_COMMON_HEADERS,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          username: params.login.trim(),
          password: params.password,
        }),
        signal: controller.signal,
      });
      lastStatus = authRes.status;
      lastUrl = url;
      if (authRes.ok) {
        const authJson = (await authRes.json()) as Record<string, unknown>;
        const token = extractAutonovaToken(authJson);
        if (token) {
          AUTONOVA_TOKEN_CACHE.set(cacheKey, {
            token,
            expiresAt: Date.now() + AUTONOVA_TOKEN_TTL_MS,
          });
          return { ok: true, token, authStatus: authRes.status, authUrl: url };
        }
        lastError = `HTTP ${authRes.status}: відповідь auth/token не містить access_token.`;
      } else {
        const errText = await authRes.text().catch(() => '');
        lastError = `Помилка авторизації АвтоНова-Д (HTTP ${authRes.status})${
          errText ? `: ${errText.slice(0, 160)}` : ''
        }`;
      }
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'Перевищено час очікування авторизації АвтоНова-Д (15 с).'
          : 'Помилка мережі при авторизації в АвтоНова-Д.';
    } finally {
      clearTimeout(timer);
    }
  }

  // 2) Fallback: Keycloak OpenID Connect token endpoint
  const kcCheck = validateExternalUrl(AND_TOKEN_URL);
  if (kcCheck.ok) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const formBody = new URLSearchParams({
        grant_type: 'password',
        client_id: AUTONOVA_KEYCLOAK_CLIENT_ID,
        username: params.login.trim(),
        password: params.password,
      });
      const authRes = await fetch(kcCheck.url.toString(), {
        method: 'POST',
        headers: {
          ...AUTONOVA_COMMON_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formBody.toString(),
        signal: controller.signal,
      });
      lastStatus = authRes.status;
      lastUrl = AND_TOKEN_URL;
      if (authRes.ok) {
        const authJson = (await authRes.json()) as Record<string, unknown>;
        const token = extractAutonovaToken(authJson);
        if (token) {
          AUTONOVA_TOKEN_CACHE.set(cacheKey, {
            token,
            expiresAt: Date.now() + AUTONOVA_TOKEN_TTL_MS,
          });
          return { ok: true, token, authStatus: authRes.status, authUrl: AND_TOKEN_URL };
        }
        lastError = `HTTP ${authRes.status}: відповідь Keycloak не містить access_token.`;
      } else {
        const errText = await authRes.text().catch(() => '');
        lastError = `Помилка авторизації АвтоНова-Д (HTTP ${authRes.status})${
          errText ? `: ${errText.slice(0, 160)}` : ''
        }`;
      }
    } catch (err) {
      lastError =
        err instanceof Error && err.name === 'AbortError'
          ? 'Перевищено час очікування авторизації АвтоНова-Д (15 с).'
          : 'Помилка мережі при авторизації в АвтоНова-Д.';
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, authStatus: lastStatus, authUrl: lastUrl, error: lastError };
}

async function buildAutonovaHeaders(params: {
  authUrl: string;
  baseUrl?: string;
  login: string;
  password: string;
  clientId: string;
  bypassCache?: boolean;
}): Promise<Record<string, string>> {
  const effectiveClientId = resolveAutonovaClientId(params.clientId);
  const tokenRes = await acquireAutonovaTokenDetailed({
    authUrl: params.authUrl,
    baseUrl: params.baseUrl,
    login: params.login,
    password: params.password,
    bypassCache: params.bypassCache,
  });
  if (tokenRes.ok) {
    return {
      ...AUTONOVA_COMMON_HEADERS,
      Authorization: `Bearer ${tokenRes.token}`,
      clientId: String(effectiveClientId || '80761'),
    };
  }
  const basic = Buffer.from(`${params.login}:${params.password}`, 'utf8').toString('base64');
  return {
    ...AUTONOVA_COMMON_HEADERS,
    Authorization: `Basic ${basic}`,
    clientId: String(effectiveClientId || '80761'),
  };
}

const AUTONOVA_ARTICLE_ROWS_CACHE = new Map<
  string,
  { rows: Array<{ brand: string; image: string }>; expiresAt: number }
>();

function normalizeBrandToken(brand: string): string {
  return brand
    .toUpperCase()
    .replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '');
}

function brandsMatchFuzzy(a: string, b: string): boolean {
  const na = normalizeBrandToken(a);
  const nb = normalizeBrandToken(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 3 && nb.length >= 3) {
    if (na.includes(nb) || nb.includes(na)) return true;
  }
  const firstA = a.toUpperCase().split(/[\s/\-_]+/)[0] || '';
  const firstB = b.toUpperCase().split(/[\s/\-_]+/)[0] || '';
  return firstA.length >= 3 && firstA === firstB;
}

function pickBestAutonovaRowImage(
  rows: Array<{ brand: string; image: string }>,
  targetBrand?: string
): string | undefined {
  if (rows.length === 0) return undefined;
  if (targetBrand) {
    const matched = rows.find((r) => r.image && brandsMatchFuzzy(r.brand, targetBrand));
    if (matched) return matched.image;
  }
  const firstWithImage = rows.find((r) => Boolean(r.image));
  return firstWithImage?.image || undefined;
}

/**
 * Fetches image URLs from Autonova-D `/wares/article/{article}` (using `ImageId` / `imageUrl`),
 * preferring rows whose `ProducerName` matches the target brand, else the first row with a photo.
 */
export async function lookupAutonovaImagesByArticles(params: {
  authUrl: string;
  catalogUrl: string;
  login: string;
  password: string;
  clientId: string;
  targets?: Array<{ article: string; brand?: string }>;
  articles?: string[];
}): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!params.login || !params.password) return result;

  const targetList: Array<{ article: string; brand: string; norm: string }> = [];
  const rawTargets =
    params.targets && params.targets.length > 0
      ? params.targets
      : (params.articles || []).map((article) => ({ article, brand: '' }));

  const articlesToFetch: Array<{ raw: string; norm: string }> = [];
  const seenFetch = new Set<string>();

  for (const t of rawTargets) {
    const clean = (t.article || '').trim().replace(/\s+/g, '');
    const norm = normalizeArticleCacheKey(clean);
    if (clean.length < 3 || !norm) continue;
    const brand = (t.brand || '').trim();
    targetList.push({ article: clean, brand, norm });

    const cachedRows = AUTONOVA_ARTICLE_ROWS_CACHE.get(norm);
    if (cachedRows && cachedRows.expiresAt > Date.now()) {
      continue;
    }
    if (!seenFetch.has(norm) && articlesToFetch.length < 10) {
      seenFetch.add(norm);
      articlesToFetch.push({ raw: clean, norm });
    }
  }

  if (targetList.length === 0) return result;

  if (articlesToFetch.length > 0) {
    const { authUrl, baseUrl } = normalizeAutonovaUrls(params.authUrl, params.catalogUrl);
    const catalogCheck = validateExternalUrl(baseUrl);
    if (!catalogCheck.ok) return result;

    const headers = await buildAutonovaHeaders({
      authUrl,
      baseUrl,
      login: params.login,
      password: params.password,
      clientId: params.clientId,
    });

    const andOrigin = 'https://' + 'api.autonovad.ua';
    await Promise.all(
      articlesToFetch.map(async ({ raw, norm }) => {
        const articleSearchUrl = `${AND_API_BASE}/article/${encodeURIComponent(raw)}`;
        try {
          const payload = await fetchJsonWithTimeout(articleSearchUrl, headers, 4000);
          const rows = collectAutonovaCatalogRows(payload);
          const parsedRows: Array<{ brand: string; image: string }> = [];
          for (const r of rows) {
            const rowBrand =
              (typeof r.ProducerName === 'string' && r.ProducerName.trim()) ||
              (typeof r.producerName === 'string' && r.producerName.trim()) ||
              (typeof r.brand === 'string' && r.brand.trim()) ||
              (asRecord(r.brand)?.name ? String(asRecord(r.brand)?.name).trim() : '') ||
              '';
            const found =
              extractAndNormalizeSupplierImage(
                [r, asRecord(r.ShortWare), asRecord(r.shortWare)],
                andOrigin
              ) || findDeepImageUrl(r, andOrigin);
            if (found) {
              parsedRows.push({ brand: rowBrand, image: found });
            }
          }
          if (parsedRows.length === 0) {
            const deepFallback = findDeepImageUrl(payload, andOrigin);
            if (deepFallback) {
              parsedRows.push({ brand: '', image: deepFallback });
            }
          }
          AUTONOVA_ARTICLE_ROWS_CACHE.set(norm, {
            rows: parsedRows,
            expiresAt:
              Date.now() + (parsedRows.length > 0 ? DETAIL_IMAGE_HIT_TTL_MS : DETAIL_IMAGE_MISS_TTL_MS),
          });
        } catch {
          AUTONOVA_ARTICLE_ROWS_CACHE.set(norm, {
            rows: [],
            expiresAt: Date.now() + DETAIL_IMAGE_MISS_TTL_MS,
          });
        }
      })
    );
  }

  for (const t of targetList) {
    const cachedRows = AUTONOVA_ARTICLE_ROWS_CACHE.get(t.norm);
    if (!cachedRows || cachedRows.rows.length === 0) continue;
    const picked = pickBestAutonovaRowImage(cachedRows.rows, t.brand);
    if (!picked) continue;
    if (t.brand) {
      result[`${t.norm}|${normalizeBrandToken(t.brand)}`] = picked;
    }
    if (!result[t.norm]) {
      result[t.norm] = picked;
    }
  }

  return result;
}

type AutonovaTextEndpointKey =
  | 'article-path'
  | 'search-path'
  | 'search-query'
  | 'search-search'
  | 'wares-search'
  | 'wares-query'
  | 'base-q';

let cachedAutonovaTextEndpoint: AutonovaTextEndpointKey | null = null;

function buildAutonovaTextEndpointList(
  baseUrl: string,
  catalogUrl: URL,
  candidate: string,
  clientId: string
): Array<{ key: AutonovaTextEndpointKey; url: string }> {
  const enc = encodeURIComponent(candidate);
  const qTarget = new URL(catalogUrl.toString());
  qTarget.searchParams.set('q', candidate);
  if (clientId) qTarget.searchParams.set('clientId', clientId);

  return [
    { key: 'article-path', url: `${baseUrl}/wares/article/${enc}` },
    { key: 'search-path', url: `${baseUrl}/wares/search/${enc}` },
    { key: 'search-query', url: `${baseUrl}/wares/search?query=${enc}` },
    { key: 'search-search', url: `${baseUrl}/wares/search?search=${enc}` },
    { key: 'wares-search', url: `${baseUrl}/wares?search=${enc}` },
    { key: 'wares-query', url: `${baseUrl}/wares?query=${enc}` },
    { key: 'base-q', url: qTarget.toString() },
  ];
}

function isAutonovaShortWareRows(rows: Array<Record<string, unknown>>): boolean {
  return rows.some((r) => {
    const info = extractAutonovaShortWareInfo(r);
    return Boolean(info.wareNumber || info.partId || info.name);
  });
}

const AUTONOVA_TIMEOUT_MS = 15000;

function formatAutonovaRawPreview(data: unknown, maxLen = 150): string {
  if (data === undefined) return '';
  try {
    const raw = JSON.stringify(data);
    if (!raw) return '';
    return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
  } catch {
    return '';
  }
}

async function fetchAutonovaJsonWithStatus(
  url: string,
  headers: Record<string, string>,
  timeoutMs = AUTONOVA_TIMEOUT_MS
): Promise<{ ok: boolean; status: number; data: unknown; errorText: string }> {
  const check = validateExternalUrl(url);
  if (!check.ok) {
    return { ok: false, status: 0, data: null, errorText: check.error };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(check.url.toString(), {
      method: 'GET',
      headers: { ...AUTONOVA_COMMON_HEADERS, ...headers },
      signal: controller.signal,
      redirect: 'follow',
    });
    if (!res.ok) {
      const errorText = (await res.text().catch(() => '')).slice(0, 180);
      return { ok: false, status: res.status, data: null, errorText };
    }
    const data = await res.json().catch(() => null);
    return { ok: true, status: res.status, data, errorText: '' };
  } catch (err) {
    const errorText =
      err instanceof Error && err.name === 'AbortError'
        ? `Тайм-аут запиту (${Math.round(timeoutMs / 1000)} с)`
        : 'Помилка мережі';
    return { ok: false, status: 0, data: null, errorText };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches ALL client-specific offers & warehouse stocks for a single Autonova-D partId
 * in parallel using Promise.allSettled (matching the working STO CRM algorithm):
 *   1. GET .../wares/clients/{clientId}/parts/{partId}?resultFilterCategory=1
 *   2. GET .../wares/clients/{clientId}/parts/{partId}?resultFilterCategory=3
 *   3. GET .../wares/clients/{clientId}/stock/{partId}
 *   4. GET .../wares/{partId}/stock
 * Merges all records from data / Offers / Stocks / Warehouses and collects all unique
 * analogue codes (even out-of-stock) for cascading lookup in Unique Trade & Autotechnics.
 */
/**
 * Fetches live own-warehouse stocks (Cherkasy ЧК, Kyiv, etc.) for all found partIds in one call:
 *   GET .../wares/clients/{clientId}/stock?spareCodes={partId1;partId2;...}
 * Extracts every leaf entry from StockDetails / InStock > 0 (and keeps exact Price if supplied).
 */
async function fetchAutonovaBatchStocks(params: {
  waresApiBase: string;
  clientId: string;
  partIds: string[];
  headers: Record<string, string>;
  timeoutMs?: number;
  rowsByPartId?: Map<string, Record<string, unknown>>;
}): Promise<{
  ok: boolean;
  status: number;
  offers: AutonovaExtractedOffer[];
  stockOnlyEntries: AutonovaStockEntry[];
  errorText: string;
}> {
  const cleanIds = Array.from(
    new Set(params.partIds.map((id) => id.trim()).filter(Boolean))
  );
  if (cleanIds.length === 0) {
    return { ok: true, status: 200, offers: [], stockOnlyEntries: [], errorText: '' };
  }
  const effectiveClientId = resolveAutonovaClientId(params.clientId);
  const encClient = encodeURIComponent(String(effectiveClientId || '80761'));
  const url = `${params.waresApiBase}/clients/${encClient}/stock?spareCodes=${encodeURIComponent(
    cleanIds.join(';')
  )}`;
  const res = await fetchAutonovaJsonWithStatus(url, params.headers, params.timeoutMs ?? AUTONOVA_TIMEOUT_MS);
  if (!res.ok || res.data == null) {
    return { ok: false, status: res.status, offers: [], stockOnlyEntries: [], errorText: res.errorText };
  }

  const offers: AutonovaExtractedOffer[] = [];
  const stockOnlyEntries: AutonovaStockEntry[] = [];
  const dataItems = collectAutonovaCatalogRows(res.data);

  const resolveContext = (rawItem?: Record<string, unknown>, explicitSpareCode?: string) => {
    const info = rawItem ? extractAutonovaShortWareInfo(rawItem) : {
      partId: '',
      wareNumber: '',
      producerName: '',
      name: '',
      imageUrl: '',
    };
    const keyCandidate = (explicitSpareCode || info.partId || '').trim();
    const pidKey = keyCandidate.toLowerCase();
    const matchRow = pidKey && params.rowsByPartId ? params.rowsByPartId.get(pidKey) : undefined;
    const rowInfo = matchRow ? extractAutonovaShortWareInfo(matchRow) : undefined;
    const fallbackWare = keyCandidate ? keyCandidate.replace(/_\d+$/, '') : '';
    return {
      partId: info.partId || rowInfo?.partId || keyCandidate,
      wareNumber: info.wareNumber || rowInfo?.wareNumber || fallbackWare,
      producerName: info.producerName || rowInfo?.producerName || '',
      name: info.name || rowInfo?.name || '',
      imageUrl: info.imageUrl || rowInfo?.imageUrl || '',
    };
  };

  const ingestStockPayload = (
    payloadNode: unknown,
    ctx?: ReturnType<typeof resolveContext>
  ) => {
    const itemOffers = extractAllAutonovaClientOffers(payloadNode, ctx, { excludeAnalogues: true });
    offers.push(...itemOffers);
    const entries = extractAutonovaStockEntries(payloadNode, ctx);
    for (const e of entries) {
      if (e.stock > 0 && e.price <= 0) {
        stockOnlyEntries.push(e);
      } else if (e.stock > 0 && e.price > 0 && itemOffers.length === 0) {
        offers.push({
          raw: e.raw,
          partId: e.partId,
          wareNumber: e.wareNumber,
          producerName: e.producerName || 'OEM',
          name: e.name,
          imageUrl: e.imageUrl,
          price: e.price,
          stock: e.stock,
          deliveryDays: e.deliveryDays,
          warehouseName: e.warehouseName,
          isAnalogue: false,
        });
      }
    }
  };

  // Autonova-D /stock returns a dictionary keyed by exact spareCode:
  // { data: { "06A115561B_1": { StockDetails: [...] }, ... } }
  const rootObj = asRecord(res.data);
  const dictCandidate = asRecord(rootObj?.data) || rootObj;
  const META_KEYS = new Set([
    'ok',
    'success',
    'status',
    'code',
    'error',
    'errors',
    'message',
    'meta',
    'pagination',
    'total',
    'count',
    'data',
    'result',
    'results',
  ]);
  const dictEntries = dictCandidate
    ? Object.entries(dictCandidate).filter(([k, v]) => {
        if (META_KEYS.has(k.toLowerCase())) return false;
        return v !== null && typeof v === 'object';
      })
    : [];

  if (dataItems.length > 0) {
    for (const item of dataItems) {
      const ctx = resolveContext(item);
      ingestStockPayload(item, ctx);
    }
  } else if (dictEntries.length > 0) {
    for (const [spareCodeKey, entryVal] of dictEntries) {
      const entryObj = asRecord(entryVal);
      const ctx = resolveContext(entryObj || undefined, spareCodeKey);
      ingestStockPayload(entryVal, ctx);
    }
  } else {
    ingestStockPayload(res.data, undefined);
  }

  return { ok: true, status: res.status, offers, stockOnlyEntries, errorText: '' };
}

async function fetchAutonovaClientPartOffers(params: {
  waresApiBase: string;
  clientId: string;
  partId: string;
  headers: Record<string, string>;
  timeoutMs?: number;
  excludeAnalogues?: boolean;
  rootContext?: {
    partId?: string;
    wareNumber?: string;
    producerName?: string;
    name?: string;
    imageUrl?: string;
  };
}): Promise<{
  ok: boolean;
  status: number;
  usedFilter: string;
  offers: AutonovaExtractedOffer[];
  discoveredArticles: AutonovaDiscoveredArticle[];
  offer: Record<string, unknown> | null;
  price: number;
  stock: number;
  rawPreview: string;
  errorText: string;
  endpointSummary: string;
}> {
  const effectiveClientId = resolveAutonovaClientId(params.clientId);
  const encClient = encodeURIComponent(String(effectiveClientId || '80761'));
  const encPart = encodeURIComponent(params.partId);
  const partsBase = `${params.waresApiBase}/clients/${encClient}/parts/${encPart}`;
  const timeoutMs = params.timeoutMs ?? AUTONOVA_TIMEOUT_MS;
  const excludeAnalogues = Boolean(params.excludeAnalogues);

  const parallelRequests: Array<{ label: string; kind: 'offers' | 'stock'; url: string }> = [
    { label: 'cat1', kind: 'offers', url: `${partsBase}?resultFilterCategory=1` },
    { label: 'cat3', kind: 'offers', url: `${partsBase}?resultFilterCategory=3` },
    {
      label: 'cStock',
      kind: 'stock',
      url: `${params.waresApiBase}/clients/${encClient}/stock/${encPart}`,
    },
    { label: 'wStock', kind: 'stock', url: `${params.waresApiBase}/${encPart}/stock` },
  ];

  const settled = await Promise.allSettled(
    parallelRequests.map(async (req) => ({
      req,
      res: await fetchAutonovaJsonWithStatus(req.url, params.headers, timeoutMs),
    }))
  );

  let okCount = 0;
  let lastStatus = 0;
  let authErrorStatus = 0;
  let lastErrorText = '';
  let lastRawPreview = '';
  let fallbackOffer: Record<string, unknown> | null = null;
  const usedFilters: string[] = [];
  const summaryParts: string[] = [];
  const combinedOffers: AutonovaExtractedOffer[] = [];
  const stockOnlyEntries: AutonovaStockEntry[] = [];
  const discoveredByNorm = new Map<string, AutonovaDiscoveredArticle>();
  let rootBasePrice = 0;
  let rootBaseDays = 2;

  const registerDiscovered = (list: AutonovaDiscoveredArticle[]) => {
    for (const d of list) {
      const norm = normalizeArticleCacheKey(d.article);
      if (norm.length < 3) continue;
      const existing = discoveredByNorm.get(norm);
      if (!existing) {
        discoveredByNorm.set(norm, d);
      } else {
        if (!existing.image && d.image) existing.image = d.image;
        if (!existing.brand && d.brand) existing.brand = d.brand;
        if (!existing.name && d.name) existing.name = d.name;
      }
    }
  };

  const inspectBasePrice = (data: unknown) => {
    const obj = asRecord(data);
    const dataObj = asRecord(obj?.data);
    for (const candidateObj of [obj, dataObj]) {
      if (!candidateObj) continue;
      const p = parseAutonovaPriceValue(candidateObj);
      if (p > 0 && (rootBasePrice === 0 || p < rootBasePrice)) {
        rootBasePrice = p;
        if (hasExplicitAutonovaDeliveryDays(candidateObj)) {
          rootBaseDays = parseAutonovaDeliveryDays(candidateObj);
        }
      }
    }
  };

  const processResponseData = (
    label: string,
    kind: 'offers' | 'stock',
    data: unknown
  ): number => {
    if (data == null) return 0;
    const preview = formatAutonovaRawPreview(data, 150);
    if (preview && !lastRawPreview) {
      lastRawPreview = preview;
    } else if (
      preview &&
      preview !== '[]' &&
      preview !== '{}' &&
      (lastRawPreview === '[]' || lastRawPreview === '{}')
    ) {
      lastRawPreview = preview;
    }

    inspectBasePrice(data);
    if (!excludeAnalogues) {
      registerDiscovered(extractAutonovaDiscoveredArticlesFromPayload(data));
    }

    const foundOffers = extractAllAutonovaClientOffers(data, params.rootContext, {
      excludeAnalogues,
    });
    if (foundOffers.length > 0) {
      combinedOffers.push(...foundOffers);
      usedFilters.push(label);
    }

    if (kind === 'stock') {
      const entries = extractAutonovaStockEntries(data, params.rootContext);
      for (const e of entries) {
        if (e.price <= 0) {
          stockOnlyEntries.push(e);
        }
      }
      if (foundOffers.length === 0 && entries.length > 0) {
        usedFilters.push(label);
      }
    }

    const bestOffer = extractBestAutonovaClientOffer(data);
    if (bestOffer && !fallbackOffer) {
      fallbackOffer = bestOffer;
    }

    return foundOffers.length;
  };

  for (const s of settled) {
    if (s.status !== 'fulfilled') {
      summaryParts.push('err');
      continue;
    }
    const { req, res } = s.value;
    lastStatus = res.status || lastStatus;
    if (res.status === 401 || res.status === 403) {
      authErrorStatus = res.status;
      lastErrorText = res.errorText;
      summaryParts.push(`${req.label}:HTTP ${res.status}`);
      continue;
    }
    if (!res.ok) {
      lastErrorText = res.errorText || lastErrorText;
      summaryParts.push(`${req.label}:HTTP ${res.status || 'timeout'}`);
      continue;
    }
    okCount += 1;
    const count = processResponseData(req.label, req.kind, res.data);
    summaryParts.push(`${req.label}:HTTP ${res.status}(${count})`);
  }

  if (okCount === 0 && authErrorStatus > 0) {
    return {
      ok: false,
      status: authErrorStatus,
      usedFilter: 'auth-error',
      offers: [],
      discoveredArticles: [],
      offer: null,
      price: 0,
      stock: 0,
      rawPreview: '',
      errorText: lastErrorText,
      endpointSummary: summaryParts.join(', '),
    };
  }

  // Track cheapest price per SKU from offers so stock-only warehouse records can inherit it
  const priceBySku = new Map<string, { price: number; days: number }>();
  for (const off of combinedOffers) {
    if (off.price <= 0) continue;
    const k = normalizeArticleCacheKey(off.wareNumber);
    if (!k) continue;
    const cur = priceBySku.get(k);
    if (!cur || off.price < cur.price) {
      priceBySku.set(k, { price: off.price, days: off.deliveryDays });
    }
  }
  const fallbackRootPrice =
    rootBasePrice > 0
      ? rootBasePrice
      : fallbackOffer
        ? parseAutonovaPriceValue(fallbackOffer)
        : 0;
  const fallbackRootSku = normalizeArticleCacheKey(params.rootContext?.wareNumber || '');

  for (const entry of stockOnlyEntries) {
    const entryNorm = normalizeArticleCacheKey(entry.wareNumber);
    const known =
      (entryNorm && priceBySku.get(entryNorm)) ||
      (entryNorm && fallbackRootSku && entryNorm === fallbackRootSku && fallbackRootPrice > 0
        ? { price: fallbackRootPrice, days: rootBaseDays }
        : undefined);
    const effPrice = known?.price || fallbackRootPrice;
    if (effPrice > 0 && entry.stock > 0 && entry.wareNumber) {
      combinedOffers.push({
        raw: entry.raw,
        partId: entry.partId,
        wareNumber: entry.wareNumber,
        producerName: entry.producerName || 'OEM',
        name: entry.name,
        imageUrl: entry.imageUrl,
        price: effPrice,
        stock: entry.stock,
        deliveryDays:
          isLocalCherkasyBranch(entry.warehouseName) || entry.deliveryDays === 0
            ? 0
            : entry.deliveryDays > 0
              ? entry.deliveryDays
              : known?.days ?? 2,
        warehouseName: entry.warehouseName,
        isAnalogue: Boolean(
          fallbackRootSku && entryNorm && entryNorm !== fallbackRootSku
        ),
      });
    }
  }

  // Soft fallback ONLY if all 4 parallel calls returned 0 priced in-stock offers
  if (combinedOffers.length === 0 && authErrorStatus === 0) {
    const fallbacks: Array<{ label: string; url: string }> = [
      { label: 'base', url: partsBase },
      { label: 'cat0', url: `${partsBase}?resultFilterCategory=0` },
    ];
    for (const fb of fallbacks) {
      const fbRes = await fetchAutonovaJsonWithStatus(fb.url, params.headers, timeoutMs);
      if (fbRes.ok && fbRes.data != null) {
        okCount += 1;
        lastStatus = fbRes.status;
        const cnt = processResponseData(fb.label, 'offers', fbRes.data);
        summaryParts.push(`${fb.label}:HTTP ${fbRes.status}(${cnt})`);
        if (combinedOffers.length > 0) break;
      }
    }
  }

  if (combinedOffers.length > 0) {
    let cheapest = combinedOffers[0];
    for (const off of combinedOffers) {
      if (
        off.price < cheapest.price ||
        (off.price === cheapest.price && off.deliveryDays < cheapest.deliveryDays)
      ) {
        cheapest = off;
      }
    }
    return {
      ok: true,
      status: lastStatus || 200,
      usedFilter: Array.from(new Set(usedFilters)).join('+') || 'cat1+cat3+stock',
      offers: combinedOffers,
      discoveredArticles: Array.from(discoveredByNorm.values()),
      offer: fallbackOffer,
      price: cheapest.price,
      stock: cheapest.stock,
      rawPreview: lastRawPreview,
      errorText: '',
      endpointSummary: summaryParts.join(', '),
    };
  }

  return {
    ok: okCount > 0,
    status: okCount > 0 ? 200 : lastStatus,
    usedFilter: 'cat1+cat3+stock',
    offers: [],
    discoveredArticles: Array.from(discoveredByNorm.values()),
    offer: fallbackOffer,
    price: fallbackOffer ? parseAutonovaPriceValue(fallbackOffer) : 0,
    stock: fallbackOffer ? parseAutonovaStockValue(fallbackOffer) : 0,
    rawPreview: lastRawPreview,
    errorText: lastErrorText,
    endpointSummary: summaryParts.join(', '),
  };
}

async function fetchAutonovaTextRowsForPhrase(
  baseUrl: string,
  catalogUrl: URL,
  candidate: string,
  headers: Record<string, string>,
  clientId: string
): Promise<Array<Record<string, unknown>>> {
  const all = buildAutonovaTextEndpointList(baseUrl, catalogUrl, candidate, clientId);

  // Fast path: reuse cached working endpoint in 1 roundtrip
  if (cachedAutonovaTextEndpoint) {
    const preferred = all.find((e) => e.key === cachedAutonovaTextEndpoint);
    if (preferred) {
      try {
        const payload = await fetchJsonWithTimeout(preferred.url, headers, 4500);
        const parsed = collectAutonovaCatalogRows(payload);
        if (parsed.length > 0 && isAutonovaShortWareRows(parsed)) {
          return parsed;
        }
        if (Array.isArray(payload) && payload.length === 0) {
          return [];
        }
      } catch {
        cachedAutonovaTextEndpoint = null;
      }
    }
  }

  // Probe all text endpoints in parallel (bounded 4.5s timeout each)
  const settled = await Promise.allSettled(
    all.map(async (ep) => {
      const payload = await fetchJsonWithTimeout(ep.url, headers, 4500);
      const parsed = collectAutonovaCatalogRows(payload);
      if (parsed.length > 0 && isAutonovaShortWareRows(parsed)) {
        return { key: ep.key, rows: parsed };
      }
      return null;
    })
  );

  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) {
      cachedAutonovaTextEndpoint = s.value.key;
      return s.value.rows;
    }
  }

  return [];
}

/**
 * Diagnostic test for Autonova-D auth (Keycloak), catalog article lookup, and client price lookup.
 */
export async function testAutonovaConnection(params: {
  authUrl: string;
  catalogUrl: string;
  login: string;
  password: string;
  clientId: string;
  query: string;
}): Promise<AutonovaTestResult> {
  const cleanLogin = params.login.trim();
  const cleanPassword = params.password;
  const cleanClientId = resolveAutonovaClientId(params.clientId);
  const articleToken = extractPureArticle(params.query.trim() || '06A115561B');

  if (!cleanLogin || !cleanPassword) {
    return {
      ok: false,
      authStatus: 0,
      catalogCount: 0,
      clientIdUsed: Boolean(cleanClientId),
      priceStatuses: [],
      priceResponseNote: 'Запит цін не виконувався',
      inStockCount: 0,
      items: [],
      error: 'Вкажіть логін та пароль АвтоНова-Д.',
    };
  }

  const { authUrl, baseUrl } = normalizeAutonovaUrls(params.authUrl, params.catalogUrl);
  const tokenRes = await acquireAutonovaTokenDetailed({
    authUrl,
    baseUrl,
    login: cleanLogin,
    password: cleanPassword,
    bypassCache: true,
  });

  if (!tokenRes.ok) {
    return {
      ok: false,
      authStatus: tokenRes.authStatus,
      authUrl: tokenRes.authUrl,
      catalogCount: 0,
      clientIdUsed: Boolean(cleanClientId),
      priceStatuses: [],
      priceResponseNote: 'Запит цін не виконувався через помилку авторизації',
      inStockCount: 0,
      items: [],
      error: `${tokenRes.error} (HTTP авторизації: ${tokenRes.authStatus || 'немає відповіді'})`,
    };
  }

  const headers: Record<string, string> = {
    ...AUTONOVA_COMMON_HEADERS,
    Authorization: `Bearer ${tokenRes.token}`,
    clientId: String(cleanClientId || '80761'),
  };

  const waresApiBase =
    !baseUrl || baseUrl.toLowerCase().includes('autonovad.ua')
      ? AND_API_BASE
      : `${baseUrl.replace(/\/+$/, '')}/wares`;
  const articleSearchUrl = `${waresApiBase}/article/${encodeURIComponent(articleToken)}`;

  const catalogRes = await fetchAutonovaJsonWithStatus(articleSearchUrl, headers, AUTONOVA_TIMEOUT_MS);
  if (!catalogRes.ok) {
    return {
      ok: false,
      authStatus: tokenRes.authStatus,
      authUrl: tokenRes.authUrl,
      catalogStatus: catalogRes.status,
      catalogCount: 0,
      clientIdUsed: Boolean(cleanClientId),
      priceStatuses: [],
      priceResponseNote: 'Запит цін не виконувався через помилку каталогу',
      inStockCount: 0,
      items: [],
      error: `Авторизація OK (HTTP ${tokenRes.authStatus}), але каталог повернув HTTP ${
        catalogRes.status || 'timeout'
      }${catalogRes.errorText ? `: ${catalogRes.errorText}` : ''}`,
    };
  }

  const rawRows = collectAutonovaCatalogRows(catalogRes.data);
  if (rawRows.length === 0) {
    return {
      ok: true,
      authStatus: tokenRes.authStatus,
      authUrl: tokenRes.authUrl,
      catalogStatus: catalogRes.status,
      catalogCount: 0,
      clientIdUsed: Boolean(cleanClientId),
      priceStatuses: [],
      priceResponseNote: 'Немає артикулів для запиту цін',
      inStockCount: 0,
      items: [],
    };
  }

  const andOrigin = 'https://' + 'api.autonovad.ua';
  const prioritized = prioritizeExactArticleRows(rawRows, articleToken);
  const seenPartIds = new Set<string>();
  const rowsToExpand: Array<Record<string, unknown>> = [];
  for (const row of prioritized) {
    const info = extractAutonovaShortWareInfo(row);
    const pidKey = info.partId.trim().toLowerCase();
    if (pidKey) {
      if (seenPartIds.has(pidKey)) continue;
      seenPartIds.add(pidKey);
    }
    rowsToExpand.push(row);
    if (rowsToExpand.length >= 25) break;
  }

  const priceStatuses: number[] = [];
  const priceNotes: string[] = [];
  const uniqueAnalogueTokens = new Set<string>();
  let rawPricePreview = '';

  const partIdsForStock = rowsToExpand
    .map((r) => extractAutonovaShortWareInfo(r).partId.trim())
    .filter(Boolean);
  const rowsByPartId = new Map<string, Record<string, unknown>>();
  for (const r of rowsToExpand) {
    const pid = extractAutonovaShortWareInfo(r).partId.trim().toLowerCase();
    if (pid) rowsByPartId.set(pid, r);
  }

  const [batchStockRes, ...settled] = await Promise.allSettled([
    fetchAutonovaBatchStocks({
      waresApiBase,
      clientId: cleanClientId,
      partIds: partIdsForStock,
      headers,
      timeoutMs: AUTONOVA_TIMEOUT_MS,
      rowsByPartId,
    }),
    ...rowsToExpand.map(async (row, idx) => {
      const recordsForRow: InventoryRecord[] = [];
      let clientDetail: Record<string, unknown> | null = null;
      const info = extractAutonovaShortWareInfo(row);
      const normInfoSku = normalizeArticleCacheKey(info.wareNumber);
      if (normInfoSku.length >= 3) uniqueAnalogueTokens.add(normInfoSku);
      if (cleanClientId && info.partId) {
        const pRes = await fetchAutonovaClientPartOffers({
          waresApiBase,
          clientId: cleanClientId,
          partId: info.partId,
          headers,
          timeoutMs: AUTONOVA_TIMEOUT_MS,
          excludeAnalogues: true,
          rootContext: info,
        });
        priceStatuses.push(pRes.status);
        for (const d of pRes.discoveredArticles) {
          const norm = normalizeArticleCacheKey(d.article);
          if (norm.length >= 3) uniqueAnalogueTokens.add(norm);
        }
        if (pRes.ok) {
          clientDetail = pRes.offer;
          if (pRes.offers.length > 0) {
            for (let oi = 0; oi < pRes.offers.length; oi += 1) {
              const rec = mapAutonovaOfferToRecord(
                pRes.offers[oi],
                idx * 1000 + oi,
                articleToken,
                row
              );
              if (rec) {
                const normSku = normalizeArticleCacheKey(rec.sku);
                if (normSku.length >= 3) uniqueAnalogueTokens.add(normSku);
                recordsForRow.push(rec);
              }
            }
          }
          if (pRes.price > 0 && pRes.stock > 0) {
            if (idx < 3) {
              priceNotes.push(
                `partId ${info.partId} [${pRes.endpointSummary}]: ${Math.max(
                  1,
                  pRes.offers.length
                )} поз., від ${pRes.price} грн`
              );
            }
          } else {
            if (!rawPricePreview && pRes.rawPreview) {
              rawPricePreview = pRes.rawPreview;
            }
            if (idx < 3) {
              priceNotes.push(
                `partId ${info.partId} [${pRes.endpointSummary}]: пропозицій у наявності 0`
              );
            }
          }
        } else if (idx < 3) {
          priceNotes.push(
            `partId ${info.partId} [${pRes.endpointSummary}]: HTTP ${pRes.status || 'timeout'}${
              pRes.errorText ? ` ${pRes.errorText.slice(0, 80)}` : ''
            }`
          );
        }
      }
      if (recordsForRow.length === 0) {
        const mapped = mapAutonovaRow(row, idx, clientDetail);
        if (mapped) {
          if (!mapped.image) {
            const deepImg =
              findDeepImageUrl(row, andOrigin) ||
              (clientDetail ? findDeepImageUrl(clientDetail, andOrigin) : undefined);
            if (deepImg) mapped.image = deepImg;
          }
          recordsForRow.push(mapped);
        }
      }
      return recordsForRow;
    }),
  ]);

  const rawValidItems: InventoryRecord[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') {
      rawValidItems.push(...s.value);
    }
  }
  if (batchStockRes.status === 'fulfilled' && batchStockRes.value.ok) {
    priceStatuses.push(batchStockRes.value.status);
    for (let bi = 0; bi < batchStockRes.value.offers.length; bi += 1) {
      const off = batchStockRes.value.offers[bi];
      const matchRow = off.partId ? rowsByPartId.get(off.partId.trim().toLowerCase()) : undefined;
      const rec = mapAutonovaOfferToRecord(off, 90000 + bi, articleToken, matchRow);
      if (rec) rawValidItems.push(rec);
    }
    const priceBySku = new Map<string, number>();
    for (const it of rawValidItems) {
      const k = normalizeArticleCacheKey(it.sku);
      if (k && it.wholesalePrice > 0) {
        const prev = priceBySku.get(k);
        if (!prev || it.wholesalePrice < prev) priceBySku.set(k, it.wholesalePrice);
      }
    }
    for (let si = 0; si < batchStockRes.value.stockOnlyEntries.length; si += 1) {
      const e = batchStockRes.value.stockOnlyEntries[si];
      const k = normalizeArticleCacheKey(e.wareNumber);
      const knownPrice = k ? priceBySku.get(k) || 0 : 0;
      if (knownPrice > 0 && e.stock > 0 && e.wareNumber) {
        const matchRow = e.partId ? rowsByPartId.get(e.partId.trim().toLowerCase()) : undefined;
        const rec = mapAutonovaOfferToRecord(
          {
            raw: e.raw,
            partId: e.partId,
            wareNumber: e.wareNumber,
            producerName: e.producerName || 'OEM',
            name: e.name,
            imageUrl: e.imageUrl,
            price: knownPrice,
            stock: e.stock,
            deliveryDays: e.deliveryDays,
            warehouseName: e.warehouseName,
            isAnalogue: false,
          },
          95000 + si,
          articleToken,
          matchRow
        );
        if (rec) rawValidItems.push(rec);
      }
    }
    if (batchStockRes.value.offers.length > 0 || batchStockRes.value.stockOnlyEntries.length > 0) {
      priceNotes.unshift(
        `stock(${partIdsForStock.length}): HTTP ${batchStockRes.value.status} (${
          batchStockRes.value.offers.length + batchStockRes.value.stockOnlyEntries.length
        } поз.)`
      );
    }
  }

  const validItems = dedupeAutonovaRecords(rawValidItems).sort((a, b) => {
    const targetNorm = normalizeArticleCacheKey(articleToken);
    const aExact = normalizeArticleCacheKey(a.sku) === targetNorm ? 0 : 1;
    const bExact = normalizeArticleCacheKey(b.sku) === targetNorm ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    if (a.deliveryDaysMin !== b.deliveryDaysMin) return a.deliveryDaysMin - b.deliveryDaysMin;
    return a.wholesalePrice - b.wholesalePrice;
  });

  const priceResponseNote = !cleanClientId
    ? 'ID клієнта не вказано — запит персональних цін пропущено'
    : priceStatuses.length === 0
      ? 'У знайдених артикулів відсутній partId для запиту цін'
      : `${priceNotes.join('; ') || `HTTP ${priceStatuses.join(', ')}`} · аналогів: ${uniqueAnalogueTokens.size}`;

  return {
    ok: true,
    apiVersion: 'v5',
    authStatus: tokenRes.authStatus,
    authUrl: tokenRes.authUrl,
    catalogStatus: catalogRes.status,
    catalogCount: rawRows.length,
    clientIdUsed: Boolean(cleanClientId),
    priceStatuses,
    priceResponseNote,
    uniqueAnaloguesCount: uniqueAnalogueTokens.size,
    ...(validItems.length === 0 && rawPricePreview ? { rawPricePreview } : {}),
    inStockCount: validItems.length,
    items: validItems,
  };
}

/**
 * Queries Autonova-D API for either a pure OEM article or a cleaned Ukrainian text phrase.
 * For text queries (e.g. "фільтр салону Nissan Leaf" -> fallback "фільтр салону Nissan"),
 * returns both priced client items AND discovered ShortWare wareNumbers so the caller can
 * immediately cross-check those exact articles in UniqueTrade & Autotechnics CSV.
 */
export async function queryAutonovaApiDetailed(params: {
  authUrl: string;
  catalogUrl: string;
  login: string;
  password: string;
  clientId: string;
  query: string;
  candidateQueries?: string[];
  isOemArticle?: boolean;
}): Promise<AutonovaSearchResult> {
  if (!params.login || !params.password) {
    return { items: [], discoveredArticles: [] };
  }

  const rawCandidates =
    params.candidateQueries && params.candidateQueries.length > 0
      ? params.candidateQueries
      : [params.query];

  const isArticle =
    params.isOemArticle !== undefined
      ? params.isOemArticle
      : isOemArticleQuery(params.query);

  const normalizedCandidates: string[] = [];
  for (const cand of rawCandidates) {
    const cleaned = isArticle
      ? extractPureArticle(cand)
      : stripQueryNoise(cand)
          .replace(/(?:^|\s)(?:для|for)(?=\s|$)/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
    if (cleaned.length < 3) continue;
    if (!normalizedCandidates.some((c) => c.toLowerCase() === cleaned.toLowerCase())) {
      normalizedCandidates.push(cleaned);
    }
  }
  if (normalizedCandidates.length === 0) {
    return { items: [], discoveredArticles: [] };
  }

  const { authUrl, baseUrl } = normalizeAutonovaUrls(params.authUrl, params.catalogUrl);
  const catalogCheck = validateExternalUrl(baseUrl);
  if (!catalogCheck.ok) {
    return { items: [], discoveredArticles: [] };
  }

  const tokenCacheKey = getAutonovaTokenCacheKey(authUrl, params.login, params.password);
  let headers = await buildAutonovaHeaders({
    authUrl,
    baseUrl,
    login: params.login,
    password: params.password,
    clientId: params.clientId,
  });

  let rawRows: Array<Record<string, unknown>> = [];
  let matchedTokenForImageCache = '';

  const waresApiBase =
    catalogCheck.url.hostname.toLowerCase().includes('autonovad.ua')
      ? AND_API_BASE
      : `${baseUrl.replace(/\/+$/, '')}/wares`;

  if (isArticle) {
    const articleToken = normalizedCandidates[0];
    const articleSearchUrl = `${waresApiBase}/article/${encodeURIComponent(articleToken)}`;
    let firstRes = await fetchAutonovaJsonWithStatus(articleSearchUrl, headers, AUTONOVA_TIMEOUT_MS);
    if (!firstRes.ok && (firstRes.status === 401 || firstRes.status === 403)) {
      AUTONOVA_TOKEN_CACHE.delete(tokenCacheKey);
      headers = await buildAutonovaHeaders({
        authUrl,
        baseUrl,
        login: params.login,
        password: params.password,
        clientId: params.clientId,
        bypassCache: true,
      });
      firstRes = await fetchAutonovaJsonWithStatus(articleSearchUrl, headers, AUTONOVA_TIMEOUT_MS);
    }
    if (firstRes.ok && firstRes.data != null) {
      rawRows = collectAutonovaCatalogRows(firstRes.data);
      if (rawRows.length > 0) matchedTokenForImageCache = articleToken;
    } else {
      try {
        const target = new URL(catalogCheck.url.toString());
        target.searchParams.set('q', articleToken);
        if (params.clientId) target.searchParams.set('clientId', params.clientId);
        const payload = await fetchJsonWithTimeout(target.toString(), headers, AUTONOVA_TIMEOUT_MS);
        rawRows = collectAutonovaCatalogRows(payload);
      } catch {
        return { items: [], discoveredArticles: [] };
      }
    }
  } else {
    // Text / Ukrainian name search: try "${AND_API_BASE}/article/${encodeURIComponent(searchTerm)}"
    // directly first (both make+model and make-only fallback), then parallel text endpoints if needed.
    for (const candidate of normalizedCandidates) {
      const directArticleUrl = `${waresApiBase}/article/${encodeURIComponent(candidate)}`;
      try {
        const directRes = await fetchAutonovaJsonWithStatus(directArticleUrl, headers, AUTONOVA_TIMEOUT_MS);
        if (directRes.ok && directRes.data != null) {
          const parsed = collectAutonovaCatalogRows(directRes.data);
          if (parsed.length > 0 && isAutonovaShortWareRows(parsed)) {
            rawRows = parsed;
            break;
          }
        }
      } catch {
        // Fall through to parallel text endpoints probe
      }
      rawRows = await fetchAutonovaTextRowsForPhrase(
        baseUrl,
        catalogCheck.url,
        candidate,
        headers,
        params.clientId
      );
      if (rawRows.length > 0) break;
    }
  }

  if (rawRows.length === 0) {
    return { items: [], discoveredArticles: [] };
  }

  const andOrigin = 'https://' + 'api.autonovad.ua';

  // Extract discovered ShortWare articles & cache their images immediately (even if stock === 0)
  const discoveredArticles: AutonovaDiscoveredArticle[] = [];
  const seenDiscovered = new Set<string>();
  const queryImageRows: Array<{ skuNorm: string; brand: string; image: string }> = [];

  for (const r of rawRows.slice(0, 25)) {
    const info = extractAutonovaShortWareInfo(r);
    const directShortImg = info.imageUrl
      ? normalizeSupplierImageUrl(info.imageUrl, andOrigin)
      : undefined;
    const foundImage =
      (directShortImg && !isPlaceholderImageUrl(directShortImg) ? directShortImg : undefined) ||
      extractAndNormalizeSupplierImage(
        [r, asRecord(r.ShortWare), asRecord(r.shortWare)],
        andOrigin
      ) ||
      findDeepImageUrl(r, andOrigin);

    const rowNormSku = info.wareNumber
      ? normalizeArticleCacheKey(info.wareNumber.toUpperCase().replace(/\s+/g, ''))
      : '';
    if (foundImage) {
      queryImageRows.push({ skuNorm: rowNormSku, brand: info.producerName, image: foundImage });
    }

    if (info.wareNumber) {
      const cleanArt = info.wareNumber.toUpperCase().replace(/\s+/g, '');
      const normKey = normalizeArticleCacheKey(cleanArt);
      if (cleanArt.length >= 3 && normKey && !seenDiscovered.has(normKey)) {
        seenDiscovered.add(normKey);
        discoveredArticles.push({
          article: cleanArt,
          brand: info.producerName,
          name: info.name,
          image: foundImage,
        });
        if (foundImage) {
          AUTONOVA_IMAGE_CACHE.set(normKey, {
            url: foundImage,
            expiresAt: Date.now() + DETAIL_IMAGE_HIT_TTL_MS,
          });
          AUTONOVA_ARTICLE_ROWS_CACHE.set(normKey, {
            rows: [{ brand: info.producerName, image: foundImage }],
            expiresAt: Date.now() + DETAIL_IMAGE_HIT_TTL_MS,
          });
        }
      }
    }
  }

  if (matchedTokenForImageCache) {
    const normQuery = normalizeArticleCacheKey(matchedTokenForImageCache);
    if (normQuery) {
      AUTONOVA_ARTICLE_ROWS_CACHE.set(normQuery, {
        rows: queryImageRows,
        expiresAt:
          Date.now() +
          (queryImageRows.length > 0 ? DETAIL_IMAGE_HIT_TTL_MS : DETAIL_IMAGE_MISS_TTL_MS),
      });
    }
  }

  // For OEM article queries, expand strictly matching catalog rows (prioritizing _1 suffix like 06A115561B_1)
  // so unrelated parts never leak into results. Run batched /clients/{clientId}/stock?spareCodes=...
  // in parallel (Promise.allSettled) with per-part ?resultFilterCategory=1 & ?resultFilterCategory=3 offers!
  const upperArticle = isArticle ? normalizedCandidates[0].trim().toUpperCase() : '';
  const targetArticleNorm = isArticle ? normalizeArticleCacheKey(upperArticle) : '';
  const prioritized = isArticle
    ? prioritizeExactArticleRows(rawRows, upperArticle)
    : rawRows;

  const exactMatchingRows = isArticle
    ? prioritized.filter((row) => {
        const info = extractAutonovaShortWareInfo(row);
        const normSku = normalizeArticleCacheKey(info.wareNumber);
        const normPartId = normalizeArticleCacheKey(info.partId.replace(/_\d+$/, ''));
        return (
          (normSku && (normSku === targetArticleNorm || normSku.includes(targetArticleNorm) || targetArticleNorm.includes(normSku))) ||
          (normPartId && (normPartId === targetArticleNorm || normPartId.includes(targetArticleNorm)))
        );
      })
    : [];

  const candidateRowsForExpand =
    isArticle && exactMatchingRows.length > 0 ? exactMatchingRows : prioritized;

  const seenPartIds = new Set<string>();
  const rowsToExpand: Array<Record<string, unknown>> = [];
  for (const row of candidateRowsForExpand) {
    const info = extractAutonovaShortWareInfo(row);
    const pidKey = info.partId.trim().toLowerCase();
    if (pidKey) {
      if (seenPartIds.has(pidKey)) continue;
      seenPartIds.add(pidKey);
    }
    rowsToExpand.push(row);
    if (rowsToExpand.length >= 25) break;
  }

  const effectiveClientId = resolveAutonovaClientId(params.clientId);
  const partIdsForStock = rowsToExpand
    .map((r) => extractAutonovaShortWareInfo(r).partId.trim())
    .filter(Boolean);
  const rowsByPartId = new Map<string, Record<string, unknown>>();
  for (const r of rowsToExpand) {
    const pid = extractAutonovaShortWareInfo(r).partId.trim().toLowerCase();
    if (pid) rowsByPartId.set(pid, r);
  }

  const searchedOem = isArticle ? upperArticle : '';
  let refreshedForPrices = false;
  const [batchStockSettled, ...settled] = await Promise.allSettled([
    effectiveClientId && partIdsForStock.length > 0
      ? fetchAutonovaBatchStocks({
          waresApiBase,
          clientId: effectiveClientId,
          partIds: partIdsForStock,
          headers,
          timeoutMs: AUTONOVA_TIMEOUT_MS,
          rowsByPartId,
        })
      : Promise.resolve({
          ok: true,
          status: 200,
          offers: [] as AutonovaExtractedOffer[],
          stockOnlyEntries: [] as AutonovaStockEntry[],
          errorText: '',
        }),
    ...rowsToExpand.map(async (row, idx) => {
      const recordsForRow: InventoryRecord[] = [];
      let clientDetail: Record<string, unknown> | null = null;
      const info = extractAutonovaShortWareInfo(row);
      if (effectiveClientId && info.partId) {
        let priceRes = await fetchAutonovaClientPartOffers({
          waresApiBase,
          clientId: effectiveClientId,
          partId: info.partId,
          headers,
          timeoutMs: AUTONOVA_TIMEOUT_MS,
          excludeAnalogues: isArticle,
          rootContext: info,
        });
        if (
          !priceRes.ok &&
          (priceRes.status === 401 || priceRes.status === 403) &&
          !refreshedForPrices
        ) {
          refreshedForPrices = true;
          AUTONOVA_TOKEN_CACHE.delete(tokenCacheKey);
          const freshHeaders = await buildAutonovaHeaders({
            authUrl,
            baseUrl,
            login: params.login,
            password: params.password,
            clientId: effectiveClientId,
            bypassCache: true,
          });
          headers = freshHeaders;
          priceRes = await fetchAutonovaClientPartOffers({
            waresApiBase,
            clientId: effectiveClientId,
            partId: info.partId,
            headers: freshHeaders,
            timeoutMs: AUTONOVA_TIMEOUT_MS,
            excludeAnalogues: isArticle,
            rootContext: info,
          });
        }
        if (priceRes.ok) {
          if (!isArticle) {
            for (const d of priceRes.discoveredArticles) {
              const normKey = normalizeArticleCacheKey(d.article);
              if (d.article.length >= 3 && normKey && !seenDiscovered.has(normKey)) {
                seenDiscovered.add(normKey);
                discoveredArticles.push(d);
              }
            }
          }
          clientDetail = priceRes.offer;
          if (priceRes.offers.length > 0) {
            for (let oi = 0; oi < priceRes.offers.length; oi += 1) {
              const rec = mapAutonovaOfferToRecord(
                priceRes.offers[oi],
                idx * 1000 + oi,
                searchedOem,
                row
              );
              if (rec) recordsForRow.push(rec);
            }
          }
        }
      }
      if (recordsForRow.length === 0) {
        const mapped = mapAutonovaRow(row, idx, clientDetail);
        if (mapped) {
          if (!mapped.image) {
            const deepImg =
              findDeepImageUrl(row, andOrigin) ||
              (clientDetail ? findDeepImageUrl(clientDetail, andOrigin) : undefined);
            if (deepImg) mapped.image = deepImg;
          }
          recordsForRow.push(mapped);
        }
      }
      for (const rec of recordsForRow) {
        const norm = normalizeArticleCacheKey(rec.sku);
        if (!rec.image && norm) {
          const sameSkuRows = queryImageRows.filter((q) => q.skuNorm === norm);
          const hit = pickBestAutonovaRowImage(sameSkuRows, rec.brand);
          if (hit) rec.image = hit;
        }
        if (rec.image && norm) {
          AUTONOVA_IMAGE_CACHE.set(norm, {
            url: rec.image,
            expiresAt: Date.now() + DETAIL_IMAGE_HIT_TTL_MS,
          });
        }
      }
      return recordsForRow;
    }),
  ]);

  const rawItems: InventoryRecord[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') {
      rawItems.push(...s.value);
    }
  }

  // Merge batched live own-warehouse stocks (StockDetails / InStock > 0, e.g. Cherkasy ЧК)
  if (batchStockSettled.status === 'fulfilled' && batchStockSettled.value.ok) {
    const { offers: stockOffers, stockOnlyEntries } = batchStockSettled.value;
    for (let bi = 0; bi < stockOffers.length; bi += 1) {
      const off = stockOffers[bi];
      const matchRow = off.partId ? rowsByPartId.get(off.partId.trim().toLowerCase()) : undefined;
      const rec = mapAutonovaOfferToRecord(off, 90000 + bi, searchedOem, matchRow);
      if (rec) rawItems.push(rec);
    }
    if (stockOnlyEntries.length > 0) {
      const cheapestPriceBySku = new Map<string, number>();
      for (const it of rawItems) {
        const k = normalizeArticleCacheKey(it.sku);
        if (k && it.wholesalePrice > 0) {
          const prev = cheapestPriceBySku.get(k);
          if (!prev || it.wholesalePrice < prev) cheapestPriceBySku.set(k, it.wholesalePrice);
        }
      }
      for (let si = 0; si < stockOnlyEntries.length; si += 1) {
        const entry = stockOnlyEntries[si];
        const k = normalizeArticleCacheKey(entry.wareNumber);
        const price = k ? cheapestPriceBySku.get(k) || 0 : 0;
        if (price > 0 && entry.stock > 0 && entry.wareNumber) {
          const matchRow = entry.partId ? rowsByPartId.get(entry.partId.trim().toLowerCase()) : undefined;
          const rec = mapAutonovaOfferToRecord(
            {
              raw: entry.raw,
              partId: entry.partId,
              wareNumber: entry.wareNumber,
              producerName: entry.producerName || 'OEM',
              name: entry.name,
              imageUrl: entry.imageUrl,
              price,
              stock: entry.stock,
              deliveryDays: entry.deliveryDays,
              warehouseName: entry.warehouseName,
              isAnalogue: false,
            },
            95000 + si,
            searchedOem,
            matchRow
          );
          if (rec) rawItems.push(rec);
        }
      }
    }
  }

  // Strictly filter out unrelated parts on OEM article searches
  const filteredRawItems = isArticle
    ? rawItems.filter((rec) => {
        const normSku = normalizeArticleCacheKey(rec.sku);
        const normOem = normalizeArticleCacheKey(rec.oem);
        return (
          normSku === targetArticleNorm ||
          normOem === targetArticleNorm ||
          (targetArticleNorm.length >= 3 &&
            (normSku.includes(targetArticleNorm) || normOem.includes(targetArticleNorm)))
        );
      })
    : rawItems;

  // Deduplicate by producerName + wareNumber keeping cheapest price / shortest delivery days,
  // and always hoist exact article matches (e.g. VAG 06A115561B with 0-1 day delivery) first.
  const items = dedupeAutonovaRecords(filteredRawItems).sort((a, b) => {
    if (isArticle && targetArticleNorm) {
      const aExact = normalizeArticleCacheKey(a.sku) === targetArticleNorm ? 0 : 1;
      const bExact = normalizeArticleCacheKey(b.sku) === targetArticleNorm ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      if (a.deliveryDaysMin !== b.deliveryDaysMin) return a.deliveryDaysMin - b.deliveryDaysMin;
    }
    if (a.wholesalePrice !== b.wholesalePrice) return a.wholesalePrice - b.wholesalePrice;
    return a.deliveryDaysMin - b.deliveryDaysMin;
  });

  if (isArticle) {
    const exactDiscovered = discoveredArticles.filter((d) => {
      const normKey = normalizeArticleCacheKey(d.article);
      return normKey === targetArticleNorm;
    });
    for (const it of items) {
      const normKey = normalizeArticleCacheKey(it.sku);
      if (normKey === targetArticleNorm && !exactDiscovered.some((d) => normalizeArticleCacheKey(d.article) === normKey)) {
        exactDiscovered.push({
          article: it.sku,
          brand: it.brand,
          name: it.title,
          image: it.image,
        });
      }
    }
    return {
      items,
      discoveredArticles: exactDiscovered,
    };
  }

  // Also register any analogue wareNumbers discovered from client offers for cross-supplier matching/images
  for (const it of items) {
    const normKey = normalizeArticleCacheKey(it.sku);
    if (it.sku.length >= 3 && normKey && !seenDiscovered.has(normKey)) {
      seenDiscovered.add(normKey);
      discoveredArticles.push({
        article: it.sku,
        brand: it.brand,
        name: it.title,
        image: it.image,
      });
    }
  }

  return {
    items,
    discoveredArticles: discoveredArticles.slice(0, 150),
  };
}

export async function queryAutonovaApi(params: {
  authUrl: string;
  catalogUrl: string;
  login: string;
  password: string;
  clientId: string;
  query: string;
  candidateQueries?: string[];
  isOemArticle?: boolean;
}): Promise<InventoryRecord[]> {
  const res = await queryAutonovaApiDetailed(params);
  return res.items;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseAutotechnicsStockCell(raw: string): number {
  const s = (raw || '').trim();
  if (!s || s === '-' || s === '0') return 0;
  const gtMatch = s.match(/^>\s*(\d+)/);
  if (gtMatch) {
    const n = Number(gtMatch[1]);
    return Number.isFinite(n) && n >= 0 ? Math.max(10, n + 1) : 10;
  }
  if (s === '+' || s === '++' || s === '+++') return 5;
  const cleaned = s.replace(/\s+/g, '').replace(',', '.');
  if (/^\d+(?:\.\d+)?$/.test(cleaned)) {
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }
  return 0;
}

/**
 * Parses Autotechnics CSV price list (supports ; , and tab delimiters, UTF-8 BOM,
 * Brand / ItemNo / CatItemNo / Name / Price columns, and multi-warehouse stocks like ">9" or digits).
 */
export function parseAutotechnicsCsv(csvContent: string): InventoryRecord[] {
  const cleaned = csvContent.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];

  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const headerLine = lines[0];
  const counts = {
    ';': (headerLine.match(/;/g) || []).length,
    ',': (headerLine.match(/,/g) || []).length,
    '\t': (headerLine.match(/\t/g) || []).length,
  };
  const delimiter = counts[';'] >= counts[','] && counts[';'] >= counts['\t']
    ? ';'
    : counts['\t'] > counts[',']
      ? '\t'
      : ',';

  const headers = splitCsvLine(headerLine, delimiter).map((h) =>
    fixMojibakeText(h.replace(/^"|"$/g, '').trim())
  );
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const findIdx = (candidates: string[]): number => {
    for (const cand of candidates) {
      const exact = lowerHeaders.indexOf(cand);
      if (exact !== -1) return exact;
    }
    for (const cand of candidates) {
      const partial = lowerHeaders.findIndex((h) => h.includes(cand));
      if (partial !== -1) return partial;
    }
    return -1;
  };

  const brandIdx = findIdx(['brand', 'бренд', 'виробник', 'manufacturer', 'make']);
  const itemNoIdx = findIdx(['itemno', 'item_no', 'sku', 'артикул', 'article', 'partnumber', 'part_number']);
  const catItemNoIdx = findIdx(['catitemno', 'cat_item_no', 'oem', 'оем', 'original', 'оригінал', 'code', 'код']);
  const nameIdx = findIdx(['name', 'title', 'назва', 'найменування', 'опис', 'description']);
  const priceIdx = findIdx(['price', 'wholesale', 'опт', 'закупка', 'cost', 'ціна', 'цена', 'retailprice']);
  const daysIdx = findIdx(['days', 'delivery', 'термін', 'строк', 'днів', 'leadtime']);
  const catIdx = findIdx(['category', 'категорія', 'група', 'group']);

  const reservedIdxs = new Set(
    [brandIdx, itemNoIdx, catItemNoIdx, nameIdx, priceIdx, daysIdx, catIdx].filter((i) => i >= 0)
  );
  const warehouseKeywordRe =
    /stock|qty|quantity|залиш|остат|наявн|налич|кільк|колич|склад|київ|киев|львів|львов|одес|харків|харьков|дніпр|днепр|запор|вінниц|винниц|полтав|херсон|черкас|чернів|івано|рівн|ровн|луцьк|терноп|ужгор|микола|никола|сум|житом|кропив|крив/i;

  const stockColIdxs: number[] = [];
  for (let i = 0; i < headers.length; i += 1) {
    if (reservedIdxs.has(i)) continue;
    const h = headers[i];
    if (warehouseKeywordRe.test(h)) {
      stockColIdxs.push(i);
      continue;
    }
    let stockHits = 0;
    const sampleCount = Math.min(lines.length - 1, 25);
    for (let r = 1; r <= sampleCount; r += 1) {
      const sampleCols = splitCsvLine(lines[r], delimiter);
      const cell = (sampleCols[i] ?? '').replace(/^"|"$/g, '').trim();
      if (/^(?:>\s*\d+|\d{1,5}|\+{1,3})$/.test(cell)) stockHits += 1;
    }
    if (sampleCount > 0 && stockHits >= Math.max(1, Math.floor(sampleCount * 0.4))) {
      stockColIdxs.push(i);
    }
  }

  const records: InventoryRecord[] = [];
  const hasAutotechnicsLayout = (itemNoIdx !== -1 || catItemNoIdx !== -1) && priceIdx !== -1;

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
    if (cols.length < 2) continue;

    if (hasAutotechnicsLayout) {
      const brand = fixMojibakeText((brandIdx >= 0 ? cols[brandIdx] : '') || 'OEM');
      const itemNo = itemNoIdx >= 0 ? cols[itemNoIdx] : '';
      const catItemNo = catItemNoIdx >= 0 ? cols[catItemNoIdx] : '';
      const rawSku = itemNo || catItemNo;
      const rawOem = catItemNo || itemNo;
      const title = fixMojibakeText((nameIdx >= 0 ? cols[nameIdx] : '') || '') || `${brand} ${rawSku}`;
      const price = priceIdx >= 0 ? toNumber(cols[priceIdx]) : 0;
      let totalStock = 0;
      const activeWarehouses: string[] = [];
      for (const sIdx of stockColIdxs) {
        const val = parseAutotechnicsStockCell(cols[sIdx] ?? '');
        if (val > 0) {
          totalStock += val;
          if (headers[sIdx] && activeWarehouses.length < 4) activeWarehouses.push(headers[sIdx]);
        }
      }
      if (rawSku && price > 0 && totalStock > 0) {
        const cleanSku = rawSku.toUpperCase().replace(/\s+/g, '');
        const cleanOem = (rawOem || rawSku).toUpperCase().replace(/\s+/g, '');
        const daysRaw = daysIdx >= 0 ? toNumber(cols[daysIdx]) : 0;
        const minDays = daysRaw > 0 ? Math.max(1, Math.round(daysRaw)) : 2;
        const maxDays = daysRaw > 0 ? Math.max(minDays, Math.round(daysRaw)) : 4;
        const catStr = fixMojibakeText(catIdx >= 0 ? cols[catIdx] : '');
        records.push({
          id: `autotechnics-${brand}-${cleanSku}-${i - 1}`
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, '-'),
          sku: cleanSku,
          oem: cleanOem,
          brand,
          title,
          categoryId: inferCategory(`${catStr} ${title}`),
          wholesalePrice: Math.round(price),
          stock: totalStock,
          deliveryDaysMin: minDays,
          deliveryDaysMax: maxDays,
          source: 'Автотехнікс',
          compatibility: ['Уточнюйте сумісність за VIN'],
          description: `${title} виробництва ${brand}. Артикул ${cleanSku}.`,
          specs: {
            Артикул: cleanSku,
            OEM: cleanOem,
            Виробник: brand,
            ...(activeWarehouses.length > 0 ? { Склади: activeWarehouses.join(', ') } : {}),
          },
        });
        continue;
      }
    }

    const row: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      row[h] = fixMojibakeText(cols[idx] ?? '');
    });
    const rec = mapExternalRow(row, 'Автотехнікс', 2, 4, i - 1);
    if (rec && rec.stock > 0) {
      records.push(rec);
    }
  }

  return records;
}

export function formatDeliveryLabel(minDays: number, maxDays: number, inWarehouseNow: boolean): string {
  if (inWarehouseNow) {
    return 'В наявності · Відправка сьогодні';
  }
  if (minDays <= 0 && maxDays <= 1) {
    return 'Доставка: 0–1 день';
  }
  if (minDays <= 1 && maxDays <= 1) {
    return 'Доставка: 1 день';
  }
  if (minDays === maxDays) {
    const word = minDays >= 2 && minDays <= 4 ? 'дні' : 'днів';
    return `Доставка: ${minDays} ${word}`;
  }
  const word = maxDays >= 2 && maxDays <= 4 ? 'дні' : 'днів';
  return `Доставка: ${minDays}–${maxDays} ${word}`;
}
