import net from 'node:net';
import type { CategoryId, PartSource } from '../src/types';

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
  const rawSku = typeof item.sku === 'string' || typeof item.sku === 'number' ? String(item.sku).trim() : '';
  const rawId = typeof item.id === 'string' || typeof item.id === 'number' ? String(item.id).trim() : '';
  const skuSource = rawSku || rawId || pickField(item, ['sku', 'id', 'артикул', 'article', 'code', 'код']);

  const rawTitle =
    (typeof item.name === 'string' && item.name.trim()) ||
    (typeof item.title === 'string' && item.title.trim()) ||
    pickField(item, ['name', 'title', 'назва', 'найменування']);

  if (!skuSource && !rawTitle) return null;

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

  const salePriceRaw =
    item.salePrice !== undefined ? toNumber(item.salePrice) : toNumber(item.price);
  const price =
    salePriceRaw > 0
      ? salePriceRaw
      : toNumber(pickField(item, ['saleprice', 'retailprice', 'retail_price', 'роздріб', 'price', 'ціна']));

  const purchasePriceRaw =
    item.purchasePrice !== undefined
      ? toNumber(item.purchasePrice)
      : toNumber(item.costPrice ?? item.wholesalePrice ?? item.cost);
  const wholesalePrice = purchasePriceRaw > 0 ? purchasePriceRaw : price;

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

  const cleanSku = (skuSource || `CDC-${idx + 1}`).toUpperCase().replace(/\s+/g, '');
  const oemSource =
    (typeof item.oem === 'string' && item.oem.trim()) ||
    pickField(item, ['oem', 'оем', 'original']) ||
    cleanSku;
  const cleanOem = oemSource.toUpperCase().replace(/\s+/g, '');
  const cleanTitle = rawTitle || `${rawBrand} ${cleanSku}`;
  const categoryId = inferCategory(`${rawCategory} ${cleanTitle}`);

  const compatStr = pickField(item, ['compatibility', 'auto', 'авто', 'марка', 'models', 'сумісність']);
  const compatibility = compatStr
    ? compatStr.split(/[,;/|]+/).map((s) => s.trim()).filter(Boolean)
    : ['Універсальна / уточнюйте за VIN'];

  const recordIdBase = rawId || cleanSku;
  const safeId = `wh-${recordIdBase}-${idx}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-');

  const baseSalePriceRaw = toNumber(item.baseSalePrice);
  const discountPercentRaw = toNumber(item.discountPercent);
  const discountTitleRaw =
    typeof item.discountTitle === 'string' ? item.discountTitle.trim() : '';

  const baseSalePrice = baseSalePriceRaw > 0 ? Math.round(baseSalePriceRaw) : undefined;
  const discountPercent =
    discountPercentRaw > 0
      ? Math.round(discountPercentRaw)
      : baseSalePrice && price > 0 && baseSalePrice > price
        ? Math.round(((baseSalePrice - price) / baseSalePrice) * 100)
        : undefined;
  const discountTitle = discountTitleRaw || undefined;

  return {
    id: safeId,
    sku: cleanSku,
    oem: cleanOem,
    brand: rawBrand,
    title: cleanTitle,
    categoryId,
    wholesalePrice: Math.max(0, Math.round(wholesalePrice)),
    retailPrice: Math.max(0, Math.round(price)),
    baseSalePrice,
    discountPercent,
    discountTitle,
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
      | 'order_created'
      | 'settings_updated'
      | 'saveSettings'
      | 'admin_account_updated'
      | 'test_ping';
    data: Record<string, unknown>;
    settings?: Record<string, unknown>;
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
  adminAccounts: SheetAdminAccountRow[];
  markupPercent?: number;
  googleOAuthClientId?: string;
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

    const rawClientId = settingsObj.googleOAuthClientId ?? obj.googleOAuthClientId;
    const googleOAuthClientId =
      typeof rawClientId === 'string' && rawClientId.trim() ? rawClientId.trim() : undefined;

    return {
      ok: true,
      data: {
        settings: settingsObj,
        storefront: storefrontObj,
        productPhotos: productPhotosObj,
        warehousePhotos: warehousePhotosObj,
        adminAccounts,
        markupPercent,
        googleOAuthClientId,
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

export async function queryUniqueTradeApi(params: {
  apiUrl: string;
  login: string;
  apiKey: string;
  mode: 'demo' | 'live';
  query: string;
}): Promise<InventoryRecord[]> {
  if (params.mode !== 'live' || !params.apiUrl || !params.apiKey) return [];
  const check = validateExternalUrl(params.apiUrl);
  if (!check.ok) return [];
  const target = new URL(check.url.toString());
  target.searchParams.set('q', params.query);
  if (params.login) target.searchParams.set('login', params.login);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.apiKey}`,
    'X-API-Key': params.apiKey,
  };
  if (params.login) {
    headers['X-API-Login'] = params.login;
  }
  const payload = await fetchJsonWithTimeout(target.toString(), headers, 5000);
  return normalizeRows(payload)
    .map((row, idx) => mapExternalRow(row, 'Юнік Трейд', 1, 2, idx))
    .filter((r): r is InventoryRecord => r !== null && r.stock > 0);
}

export async function queryAutonovaApi(params: {
  authUrl: string;
  catalogUrl: string;
  login: string;
  password: string;
  clientId: string;
  query: string;
}): Promise<InventoryRecord[]> {
  if (!params.catalogUrl || !params.login || !params.password) return [];
  const catalogCheck = validateExternalUrl(params.catalogUrl);
  if (!catalogCheck.ok) return [];

  const headers: Record<string, string> = {};
  const basic = Buffer.from(`${params.login}:${params.password}`, 'utf8').toString('base64');
  headers.Authorization = `Basic ${basic}`;
  if (params.clientId) {
    headers['X-Client-Id'] = params.clientId;
  }

  // Optional token exchange against authUrl when distinct from base domain
  if (params.authUrl) {
    const authCheck = validateExternalUrl(params.authUrl);
    if (authCheck.ok && authCheck.url.pathname.length > 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const authRes = await fetch(authCheck.url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            login: params.login,
            password: params.password,
            clientId: params.clientId,
          }),
          signal: controller.signal,
        });
        if (authRes.ok) {
          const authJson = (await authRes.json()) as Record<string, unknown>;
          const token =
            typeof authJson.token === 'string'
              ? authJson.token
              : typeof authJson.access_token === 'string'
                ? authJson.access_token
                : '';
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
        }
      } catch {
        // Proceed gracefully with Basic auth if auth endpoint isn't a JSON token endpoint
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const target = new URL(catalogCheck.url.toString());
  target.searchParams.set('q', params.query);
  if (params.clientId) target.searchParams.set('clientId', params.clientId);

  const payload = await fetchJsonWithTimeout(target.toString(), headers, 5000);
  return normalizeRows(payload)
    .map((row, idx) => mapExternalRow(row, 'АвтоНова-Д', 2, 3, idx))
    .filter((r): r is InventoryRecord => r !== null && r.stock > 0);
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

/**
 * Parses Autotechnics CSV price list (supports ; , and tab delimiters, UTF-8 BOM, flexible headers).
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

  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.replace(/^"|"$/g, '').trim());
  const records: InventoryRecord[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;
    const row: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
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
