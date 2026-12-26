import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DELIVERY_METHOD_LABELS,
  MIN_ORDER_AMOUNT,
  PAYMENT_METHOD_LABEL,
  formatPriceUAH,
  type AdminAccountId,
  type AdminAccountPublic,
  type AdminOrder,
  type AdminOrderItem,
  type AdminSettingsResponse,
  type AdminWarehouseItem,
  type CategoryId,
  type CreateOrderPayload,
  type CustomerDeliveryDefaults,
  type CustomerGarageCar,
  type CustomerOrderSummary,
  type CustomerProfile,
  type DeliveryMethod,
  type OrderConfirmation,
  type OrderStatus,
  type PartSource,
  type PublicProduct,
  type StoBookingPayload,
  type StorefrontConfig,
  type UniqueTradeMode,
} from '../src/types';
import { fixMojibakeText } from '../src/utils/textEncoding';
import {
  AUTONOVA_AUTH,
  AUTONOVA_BASE,
  UTR_BASE,
  fetchAdminAccountsFromStoreSheet,
  fetchStoreSheetData,
  formatDeliveryLabel,
  type AutonovaDiscoveredArticle,
  type InventoryRecord,
  lookupAutonovaImagesByArticles,
  pushToStoreSheet,
  queryAutonovaApiDetailed,
  queryUniqueTradeApi,
  queryUniqueTradeByArticles,
  saveSettingsToStoreSheet,
  sendTelegramAdminNotification,
} from './integrations';
import { decodeVin, decodeVinAsync, isLikelyVin, normalizeVin } from './vin';
import {
  expandWordStems,
  normalizeSearchToken,
  prepareCatalogSearch,
  type PreparedCatalogSearch,
} from './searchQuery';
import {
  WAREHOUSE_GROUP_ORDER,
  buildDynamicCatalogGroups,
  classifyWarehouseItemGroup,
  type DynamicCatalogGroup,
  type WarehouseGroupId,
} from '../src/utils/dynamicCatalog';
import { roundMoney } from '../src/utils/warehouseMapping';

export interface ShopPricingConfig {
  shopMarkupPercent: number;
  shopCustomDiscountPercent: number;
  shopCustomDiscountName: string;
}

interface AdminAccountRecord {
  id: AdminAccountId;
  displayName: string;
  login: string;
  passwordHash: string;
}

interface CustomerRecord {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  normalizedPhone: string;
  email?: string;
  googleSub?: string;
  authProvider?: 'local' | 'google';
  passwordHash: string;
  createdAt: string;
  savedDelivery: CustomerDeliveryDefaults;
  garage?: CustomerGarageCar[];
  passwordSetByUser?: boolean;
}

interface ServerDb {
  adminAccounts: AdminAccountRecord[];
  customers: CustomerRecord[];
  markupPercent: number;
  shopMarkupPercent: number;
  shopCustomDiscountPercent: number;
  shopCustomDiscountName: string;
  storeSheetScriptUrl: string;
  storeSheetLastPush: string | null;
  warehouseScriptUrl: string;
  warehouseLastSync: string | null;
  uniqueTradeApiUrl: string;
  uniqueTradeLogin: string;
  uniqueTradeApiKey: string;
  uniqueTradeMode: UniqueTradeMode;
  autonovaAuthUrl: string;
  autonovaCatalogUrl: string;
  autonovaLogin: string;
  autonovaPassword: string;
  autonovaClientId: string;
  laximoApiUrl: string;
  laximoApiKey: string;
  googleOAuthClientId: string;
  telegramBotToken: string;
  telegramChatId: string;
  autotechnicsCsvUpdatedAt: string | null;
  autotechnicsCsvFilename: string | null;
  autotechnicsItems: InventoryRecord[];
  warehouseItems: InventoryRecord[];
  warehousePhotos: Record<string, string>;
  manualPrices: Record<string, number>;
  orders: AdminOrder[];
  nextOrderNumber: number;
  storefront: StorefrontConfig;
}

const IS_VERCEL = Boolean(process.env.VERCEL);

function resolveBundledDbPath(): string {
  const cwdCandidate = path.resolve(process.cwd(), 'data', 'store.json');
  if (fs.existsSync(cwdCandidate)) return cwdCandidate;
  try {
    const moduleDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(moduleDir, '..', 'data', 'store.json'),
      path.resolve(moduleDir, 'data', 'store.json'),
      path.resolve(moduleDir, '..', '..', 'data', 'store.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch {
    // Ignore if import.meta.url is unavailable
  }
  return cwdCandidate;
}

const BUNDLED_DB_PATH = resolveBundledDbPath();

// Use configured SESSION_SECRET in multi-instance serverless environments, with ephemeral fallback in dev
if (IS_VERCEL && !process.env.SESSION_SECRET) {
  console.warn('[CDC] SESSION_SECRET is not set on Vercel; using an ephemeral per-instance secret.');
}
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// Short in-memory cache so serverless instances hydrate from Google Sheet once per interval
const SHEET_ADMIN_SYNC_TTL_MS = 1000 * 60 * 5;
const SHEET_SETTINGS_SYNC_TTL_MS = 1000 * 60 * 2;
let lastSheetAdminSyncAt = 0;
let lastSheetSettingsSyncAt = 0;

const DEFAULT_STOREFRONT: StorefrontConfig = {
  storeName: 'Car Dream Custom',
  shortLogo: 'CDC',
  logoUrl: '',
  phonePrimary: '+38 (067) 412-88-30',
  phoneSecondary: '+38 (093) 204-15-70',
  email: 'sales@cardreamcustom.ua',
  city: 'Черкаси',
  pickupAddress: 'м. Черкаси, вул. Благовісна, 370',
  workHours: 'Пн–Сб: 09:00–15:00',
  ibanRecipient: 'ФОП Коробка Андрій Анатолійович',
  ibanCode: 'UA723052990000026006030212070',
  ibanEdrpou: '3301814731',
  heroTitle: 'Точний підбір автозапчастин за артикулом та VIN-кодом',
  heroSubtitle: 'Власний склад СТО у Черкасах із відправкою в день замовлення та швидкою доставкою по всій Україні.',
  heroCta: 'Знайти запчастину',
};

// Ephemeral server-side cache for live supplier API results so shoppers can inspect & order them
const LIVE_SUPPLIER_CACHE_TTL_MS = 1000 * 60 * 30;
const LIVE_SUPPLIER_CACHE_MAX = 1000;
const liveSupplierCache = new Map<string, { record: InventoryRecord; expiresAt: number }>();

function cacheLiveSupplierRecords(records: InventoryRecord[]) {
  const now = Date.now();
  if (liveSupplierCache.size > LIVE_SUPPLIER_CACHE_MAX) {
    for (const [k, v] of liveSupplierCache.entries()) {
      if (v.expiresAt <= now) liveSupplierCache.delete(k);
    }
  }
  for (const rec of records) {
    if (rec.id && rec.stock > 0 && rec.wholesalePrice > 0) {
      liveSupplierCache.set(rec.id, { record: rec, expiresAt: now + LIVE_SUPPLIER_CACHE_TTL_MS });
    }
  }
}

function getCachedLiveSupplierRecord(productId: string): InventoryRecord | null {
  const entry = liveSupplierCache.get(productId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    liveSupplierCache.delete(productId);
    return null;
  }
  return entry.record;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 4) return '••••';
  return `••••••••${secret.slice(-4)}`;
}

export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) return `38${digits}`;
  return digits;
}

function defaultAdminAccounts(): AdminAccountRecord[] {
  return [
    {
      id: 'tetiana',
      displayName: 'Тетяна',
      login: 'Тетяна',
      passwordHash: hashPassword('admin123'),
    },
    {
      id: 'andriy',
      displayName: 'Андрій',
      login: 'Андрій',
      passwordHash: hashPassword('admin123'),
    },
  ];
}

function createInitialDb(): ServerDb {
  return {
    adminAccounts: defaultAdminAccounts(),
    customers: [],
    markupPercent: 0,
    shopMarkupPercent: 0,
    shopCustomDiscountPercent: 0,
    shopCustomDiscountName: '',
    storeSheetScriptUrl: '',
    storeSheetLastPush: null,
    warehouseScriptUrl: '',
    warehouseLastSync: null,
    uniqueTradeApiUrl: '',
    uniqueTradeLogin: '',
    uniqueTradeApiKey: '',
    uniqueTradeMode: 'demo',
    autonovaAuthUrl: 'https://autonovad.ua',
    autonovaCatalogUrl: 'https://autonovad.ua',
    autonovaLogin: '',
    autonovaPassword: '',
    autonovaClientId: '',
    laximoApiUrl: '',
    laximoApiKey: '',
    googleOAuthClientId: '',
    telegramBotToken: '',
    telegramChatId: '',
    autotechnicsCsvUpdatedAt: null,
    autotechnicsCsvFilename: null,
    autotechnicsItems: [],
    warehouseItems: [],
    warehousePhotos: {},
    manualPrices: {},
    orders: [],
    nextOrderNumber: 1001,
    storefront: DEFAULT_STOREFRONT,
  };
}

let cachedDb: ServerDb | null = null;

function ensureLocalDir(filePath: string) {
  if (IS_VERCEL) return;
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch {
    // Ephemeral filesystem fallback
  }
}

export function getDb(): ServerDb {
  if (cachedDb) return cachedDb;
  const base = createInitialDb();
  const envStoreSheetUrl = (process.env.STORE_SHEET_SCRIPT_URL || '').trim();
  const envWarehouseUrl = (process.env.WAREHOUSE_SCRIPT_URL || '').trim();

  try {
    if (fs.existsSync(BUNDLED_DB_PATH)) {
      const raw = fs.readFileSync(BUNDLED_DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerDb>;
      cachedDb = {
        ...base,
        ...parsed,
        shopMarkupPercent:
          typeof parsed.shopMarkupPercent === 'number' &&
          Number.isFinite(parsed.shopMarkupPercent) &&
          parsed.shopMarkupPercent >= -90 &&
          parsed.shopMarkupPercent <= 500
            ? Math.round(parsed.shopMarkupPercent * 10) / 10
            : 0,
        shopCustomDiscountPercent:
          typeof parsed.shopCustomDiscountPercent === 'number' &&
          Number.isFinite(parsed.shopCustomDiscountPercent) &&
          parsed.shopCustomDiscountPercent >= 0 &&
          parsed.shopCustomDiscountPercent < 100
            ? Math.round(parsed.shopCustomDiscountPercent * 10) / 10
            : 0,
        shopCustomDiscountName:
          typeof parsed.shopCustomDiscountName === 'string'
            ? parsed.shopCustomDiscountName.trim().slice(0, 80)
            : '',
        storeSheetScriptUrl: parsed.storeSheetScriptUrl || envStoreSheetUrl,
        warehouseScriptUrl: parsed.warehouseScriptUrl || envWarehouseUrl,
        googleOAuthClientId:
          typeof parsed.googleOAuthClientId === 'string' && parsed.googleOAuthClientId.trim()
            ? parsed.googleOAuthClientId.trim()
            : (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim(),
        telegramBotToken:
          typeof parsed.telegramBotToken === 'string' && parsed.telegramBotToken.trim()
            ? parsed.telegramBotToken.trim()
            : (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
        telegramChatId:
          typeof parsed.telegramChatId === 'string' && parsed.telegramChatId.trim()
            ? parsed.telegramChatId.trim()
            : (process.env.TELEGRAM_CHAT_ID || '').trim(),
        adminAccounts:
          Array.isArray(parsed.adminAccounts) && parsed.adminAccounts.length === 2
            ? parsed.adminAccounts
            : base.adminAccounts,
        customers: Array.isArray(parsed.customers) ? parsed.customers : [],
        orders: Array.isArray(parsed.orders)
          ? parsed.orders.filter((o) => o && o.id !== 'ord-seed-1041')
          : [],
        warehousePhotos:
          parsed.warehousePhotos && typeof parsed.warehousePhotos === 'object' && !Array.isArray(parsed.warehousePhotos)
            ? parsed.warehousePhotos
            : {},
        manualPrices: (() => {
          const out: Record<string, number> = {};
          if (parsed.manualPrices && typeof parsed.manualPrices === 'object' && !Array.isArray(parsed.manualPrices)) {
            for (const [k, v] of Object.entries(parsed.manualPrices)) {
              const key = k.trim();
              const num = typeof v === 'number' ? v : Number(v);
              if (key && Number.isFinite(num) && num > 0) {
                out[key] = roundMoney(num);
              }
            }
          }
          return out;
        })(),
        storefront: {
          ...DEFAULT_STOREFRONT,
          ...(parsed.storefront || {}),
        },
      };
      return cachedDb;
    }
  } catch {
    // Fall back to fresh in-memory DB on read failure
  }

  cachedDb = {
    ...base,
    storeSheetScriptUrl: envStoreSheetUrl,
    warehouseScriptUrl: envWarehouseUrl,
  };
  if (!IS_VERCEL) {
    saveDb(cachedDb);
  }
  return cachedDb;
}

export function saveDb(db: ServerDb): void {
  cachedDb = db;
  // Never perform filesystem writes on Vercel's read-only serverless environment
  if (IS_VERCEL) return;
  ensureLocalDir(BUNDLED_DB_PATH);
  try {
    fs.writeFileSync(BUNDLED_DB_PATH, JSON.stringify(db, null, 2), 'utf8');
  } catch {
    // Ignore write failure on read-only environments
  }
}

/* ===========================
 * ADMIN AUTH (Tetiana & Andriy ONLY)
 * =========================== */

function signToken(claims: Record<string, unknown>, ttlMs: number): string {
  const payload = Buffer.from(JSON.stringify({ ...claims, exp: Date.now() + ttlMs }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function parseToken(authHeader?: string): Record<string, unknown> | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function syncAdminAccountsFromSheetIfNeeded(force = false): Promise<void> {
  const db = getDb();
  if (!db.storeSheetScriptUrl) return;
  const now = Date.now();
  if (!force && now - lastSheetAdminSyncAt < SHEET_ADMIN_SYNC_TTL_MS) return;
  lastSheetAdminSyncAt = now;
  const sheetRes = await fetchAdminAccountsFromStoreSheet(db.storeSheetScriptUrl, 4000);
  if (!sheetRes.ok) return;
  let changed = false;
  for (const row of sheetRes.accounts) {
    const id = row.adminId || row.id;
    const match = db.adminAccounts.find((a) => a.id === id);
    if (!match || !row.login || !row.passwordHash) continue;
    if (match.login !== row.login || match.passwordHash !== row.passwordHash) {
      match.login = row.login;
      match.passwordHash = row.passwordHash;
      if (row.displayName) match.displayName = row.displayName;
      changed = true;
    }
  }
  if (changed) {
    saveDb(db);
  }
}

export function getSheetSafeWarehouseItems(items?: InventoryRecord[]): InventoryRecord[] {
  const source = items ?? getDb().warehouseItems;
  return source.map((rec) => {
    const img = rec.image && rec.image.length <= 20_000 ? rec.image : undefined;
    return img ? { ...rec, image: img } : { ...rec, image: undefined };
  });
}

export function getPublicWarehouseProducts(): PublicProduct[] {
  const db = getDb();
  return db.warehouseItems
    .filter((rec) => rec.stock > 0 && (rec.retailPrice ?? rec.wholesalePrice) > 0)
    .map((rec) => toPublicProduct(rec, db.markupPercent));
}

export function buildPersistedSettingsSnapshot(options?: {
  includeAdminAccounts?: boolean;
  includeWarehouse?: boolean;
}): Record<string, unknown> {
  const db = getDb();
  const safeLogo = db.storefront.logoUrl && db.storefront.logoUrl.length <= 45_000
    ? db.storefront.logoUrl
    : '';
  const productPhotos = getSheetSafeProductPhotos();
  const warehousePhotos = getSheetSafeWarehousePhotos();
  const snapshot: Record<string, unknown> = {
    tab: 'Налаштування',
    storeName: db.storefront.storeName,
    logoUrl: safeLogo,
    phonePrimary: db.storefront.phonePrimary,
    email: db.storefront.email,
    workHours: db.storefront.workHours,
    markupPercent: db.markupPercent,
    shopMarkupPercent: db.shopMarkupPercent,
    shopCustomDiscountPercent: db.shopCustomDiscountPercent,
    shopCustomDiscountName: db.shopCustomDiscountName,
    googleOAuthClientId: (db.googleOAuthClientId || '').trim(),
    storefront: {
      ...db.storefront,
      logoUrl: safeLogo,
    },
    productPhotos,
    warehousePhotos,
    manualPrices: db.manualPrices || {},
    uniqueTradeApiUrl: db.uniqueTradeApiUrl || '',
    uniqueTradeLogin: db.uniqueTradeLogin || '',
    uniqueTradeMode: db.uniqueTradeMode || 'demo',
    uniqueTradeApiKey: db.uniqueTradeApiKey || '',
    autonovaAuthUrl: db.autonovaAuthUrl || '',
    autonovaCatalogUrl: db.autonovaCatalogUrl || '',
    autonovaLogin: db.autonovaLogin || '',
    autonovaClientId: db.autonovaClientId || '',
    autonovaPassword: db.autonovaPassword || '',
    telegramBotToken: db.telegramBotToken || '',
    telegramChatId: db.telegramChatId || '',
    updatedAt: new Date().toISOString(),
  };
  if (options?.includeWarehouse) {
    snapshot.warehouseScriptUrl = db.warehouseScriptUrl || '';
    snapshot.warehouseLastSync = db.warehouseLastSync || null;
    snapshot.warehouseItemCount = db.warehouseItems.length;
    const safeItems = getSheetSafeWarehouseItems(db.warehouseItems);
    if (safeItems.length > 0 && safeItems.length <= 200) {
      snapshot.warehouseItems = safeItems;
    }
  }
  if (options?.includeAdminAccounts) {
    snapshot.adminAccounts = db.adminAccounts.map((a) => ({
      id: a.id,
      adminId: a.id,
      displayName: a.displayName,
      login: a.login,
      passwordHash: a.passwordHash,
    }));
  }
  return snapshot;
}

/**
 * Hydrates persisted storefront settings, emblem, productPhotos, Google OAuth Client ID,
 * and hashed admin accounts from Google Apps Script (?action=getData).
 * Strictly non-destructive: empty values from the sheet NEVER erase non-empty saved data.
 */
export async function syncStoreSettingsFromSheetIfNeeded(force = false): Promise<void> {
  const db = getDb();
  if (!db.storeSheetScriptUrl) return;
  const now = Date.now();
  if (!force && now - lastSheetSettingsSyncAt < SHEET_SETTINGS_SYNC_TTL_MS) return;
  lastSheetSettingsSyncAt = now;

  const sheetRes = await fetchStoreSheetData(db.storeSheetScriptUrl, 4500);
  if (!sheetRes.ok) return;

  const {
    settings,
    storefront,
    productPhotos,
    warehousePhotos,
    manualPrices,
    warehouseItems,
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
  } = sheetRes.data;
  let changed = false;

  if (typeof markupPercent === 'number' && db.markupPercent !== markupPercent) {
    db.markupPercent = markupPercent;
    changed = true;
  }
  if (typeof shopMarkupPercent === 'number' && db.shopMarkupPercent !== shopMarkupPercent) {
    db.shopMarkupPercent = shopMarkupPercent;
    changed = true;
  }
  if (
    typeof shopCustomDiscountPercent === 'number' &&
    db.shopCustomDiscountPercent !== shopCustomDiscountPercent
  ) {
    db.shopCustomDiscountPercent = shopCustomDiscountPercent;
    changed = true;
  }
  if (
    typeof shopCustomDiscountName === 'string' &&
    db.shopCustomDiscountName !== shopCustomDiscountName
  ) {
    db.shopCustomDiscountName = shopCustomDiscountName;
    changed = true;
  }

  if (googleOAuthClientId && db.googleOAuthClientId !== googleOAuthClientId) {
    db.googleOAuthClientId = googleOAuthClientId;
    changed = true;
  }

  if (uniqueTradeApiUrl && db.uniqueTradeApiUrl !== uniqueTradeApiUrl) {
    db.uniqueTradeApiUrl = uniqueTradeApiUrl;
    changed = true;
  }
  if (uniqueTradeLogin && db.uniqueTradeLogin !== uniqueTradeLogin) {
    db.uniqueTradeLogin = uniqueTradeLogin;
    changed = true;
  }
  if (uniqueTradeApiKey && db.uniqueTradeApiKey !== uniqueTradeApiKey) {
    db.uniqueTradeApiKey = uniqueTradeApiKey;
    changed = true;
  }
  if (uniqueTradeMode && db.uniqueTradeMode !== uniqueTradeMode) {
    db.uniqueTradeMode = uniqueTradeMode;
    changed = true;
  } else if (!uniqueTradeMode && uniqueTradeLogin && uniqueTradeApiKey && db.uniqueTradeMode !== 'live') {
    db.uniqueTradeMode = 'live';
    changed = true;
  }
  if (autonovaAuthUrl && db.autonovaAuthUrl !== autonovaAuthUrl) {
    db.autonovaAuthUrl = autonovaAuthUrl;
    changed = true;
  }
  if (autonovaCatalogUrl && db.autonovaCatalogUrl !== autonovaCatalogUrl) {
    db.autonovaCatalogUrl = autonovaCatalogUrl;
    changed = true;
  }
  if (autonovaLogin && db.autonovaLogin !== autonovaLogin) {
    db.autonovaLogin = autonovaLogin;
    changed = true;
  }
  if (autonovaPassword && db.autonovaPassword !== autonovaPassword) {
    db.autonovaPassword = autonovaPassword;
    changed = true;
  }
  if (autonovaClientId && db.autonovaClientId !== autonovaClientId) {
    db.autonovaClientId = autonovaClientId;
    changed = true;
  }
  if (telegramBotToken && db.telegramBotToken !== telegramBotToken) {
    db.telegramBotToken = telegramBotToken;
    changed = true;
  }
  if (telegramChatId && db.telegramChatId !== telegramChatId) {
    db.telegramChatId = telegramChatId;
    changed = true;
  }

  // Merge non-empty storefront fields only
  const sfFields: Array<keyof StorefrontConfig> = [
    'storeName',
    'shortLogo',
    'logoUrl',
    'phonePrimary',
    'phoneSecondary',
    'email',
    'city',
    'pickupAddress',
    'workHours',
    'ibanRecipient',
    'ibanCode',
    'ibanEdrpou',
    'heroTitle',
    'heroSubtitle',
    'heroCta',
  ];
  for (const field of sfFields) {
    const candidate =
      (storefront && typeof storefront[field] === 'string' && (storefront[field] as string).trim()) ||
      (settings && typeof settings[field] === 'string' && (settings[field] as string).trim()) ||
      '';
    if (!candidate) continue;
    if (field === 'logoUrl' && !isSafePhotoValue(candidate)) continue;
    if (db.storefront[field] !== candidate) {
      db.storefront = { ...db.storefront, [field]: candidate };
      changed = true;
    }
  }

  // Merge non-empty productPhotos / warehousePhotos entries only
  const photoSources = [warehousePhotos, productPhotos];
  for (const src of photoSources) {
    if (!src) continue;
    for (const [rawKey, rawVal] of Object.entries(src)) {
      if (typeof rawVal !== 'string') continue;
      const key = rawKey.trim();
      const val = rawVal.trim();
      if (!key || !val || !isSafePhotoValue(val)) continue;
      if (db.warehousePhotos[key] !== val) {
        db.warehousePhotos[key] = val;
        changed = true;
      }
      if (!key.startsWith('wh-') && !key.startsWith('autonova') && !key.startsWith('unique')) {
        const upper = key.toUpperCase();
        if (db.warehousePhotos[upper] !== val) {
          db.warehousePhotos[upper] = val;
          changed = true;
        }
      }
    }
  }

  // Merge hashed admin accounts only
  for (const row of adminAccounts) {
    const id = row.adminId || row.id;
    const match = db.adminAccounts.find((a) => a.id === id);
    if (!match || !row.login || !row.passwordHash) continue;
    if (match.login !== row.login || match.passwordHash !== row.passwordHash) {
      match.login = row.login;
      match.passwordHash = row.passwordHash;
      if (row.displayName) match.displayName = row.displayName;
      changed = true;
    }
  }

  // Hydrate newer warehouse snapshot from Google Sheet (never overwrite fresher local items)
  let sheetWarehouseWasNewer = false;
  if (Array.isArray(warehouseItems) && warehouseItems.length > 0) {
    const sheetTs = warehouseLastSync ? Date.parse(warehouseLastSync) : NaN;
    const currentTs = db.warehouseLastSync ? Date.parse(db.warehouseLastSync) : NaN;
    const sheetIsNewer =
      db.warehouseItems.length === 0 ||
      (Number.isFinite(sheetTs) && (!Number.isFinite(currentTs) || sheetTs > currentTs));
    if (sheetIsNewer) {
      db.warehouseItems = applyStoredPhotosToSyncedWarehouse(warehouseItems, db.warehousePhotos);
      if (warehouseLastSync) {
        db.warehouseLastSync = warehouseLastSync;
      }
      sheetWarehouseWasNewer = true;
      changed = true;
    }
  }

  // Hydrate manual price overrides from Google Sheet (cleared automatically if newer warehouse snapshot arrived)
  if (manualPrices !== undefined) {
    const curJson = JSON.stringify(db.manualPrices || {});
    const sheetJson = JSON.stringify(manualPrices);
    if (sheetWarehouseWasNewer || Object.keys(manualPrices).length > 0 || curJson !== sheetJson) {
      if (sheetWarehouseWasNewer || curJson !== sheetJson) {
        db.manualPrices = { ...manualPrices };
        changed = true;
      }
    }
  } else if (sheetWarehouseWasNewer && Object.keys(db.manualPrices || {}).length > 0) {
    db.manualPrices = {};
    changed = true;
  }

  if (changed) {
    saveDb(db);
  }
}

export async function authenticateAdminAsync(
  login: string,
  password: string
): Promise<{ ok: true; token: string; admin: AdminAccountPublic } | { ok: false; error: string }> {
  // Check local/bundled accounts first; if login fails and a Google Sheet URL is configured, refresh once from sheet
  const firstAttempt = authenticateAdmin(login, password);
  if (firstAttempt.ok) {
    return firstAttempt;
  }
  await syncAdminAccountsFromSheetIfNeeded(true);
  return authenticateAdmin(login, password);
}

export function authenticateAdmin(
  login: string,
  password: string
): { ok: true; token: string; admin: AdminAccountPublic } | { ok: false; error: string } {
  const db = getDb();
  const rawNormalized = login.trim().toLowerCase();
  if (!rawNormalized || !password) {
    return { ok: false, error: 'Вкажіть логін та пароль.' };
  }
  const aliasMap: Record<string, AdminAccountId> = {
    татка: 'tetiana',
    tatka: 'tetiana',
    тетяна: 'tetiana',
    tetyana: 'tetiana',
    admin: 'tetiana',
    андрій: 'andriy',
    andriy: 'andriy',
  };
  const resolvedAliasId = aliasMap[rawNormalized];
  const account = db.adminAccounts.find(
    (a) =>
      a.login.trim().toLowerCase() === rawNormalized ||
      a.displayName.trim().toLowerCase() === rawNormalized ||
      a.id === rawNormalized ||
      (resolvedAliasId !== undefined && a.id === resolvedAliasId)
  );
  if (!account || !verifyPasswordHash(password, account.passwordHash)) {
    return { ok: false, error: 'Невірний логін або пароль.' };
  }
  const token = signToken({ role: 'admin', adminId: account.id }, 1000 * 60 * 60 * 12);
  return {
    ok: true,
    token,
    admin: { id: account.id, displayName: account.displayName, login: account.login },
  };
}

export function verifyAdminToken(authHeader?: string): AdminAccountPublic | null {
  const claims = parseToken(authHeader);
  if (!claims || claims.role !== 'admin') return null;
  const db = getDb();
  const account = db.adminAccounts.find((a) => a.id === claims.adminId);
  if (!account) return null;
  return { id: account.id, displayName: account.displayName, login: account.login };
}

export async function updateAdminAccountCredentials(params: {
  actingAdminId: AdminAccountId;
  confirmPassword: string;
  newLogin: string;
  newPassword?: string;
  confirmNewPassword?: string;
}): Promise<
  | { ok: true; token: string; account: AdminAccountPublic; sheetSynced: boolean }
  | { ok: false; error: string }
> {
  const db = getDb();
  const actor = db.adminAccounts.find((a) => a.id === params.actingAdminId);
  if (!actor || !verifyPasswordHash(params.confirmPassword, actor.passwordHash)) {
    return { ok: false, error: 'Невірний ваш поточний пароль для підтвердження.' };
  }
  const cleanLogin = params.newLogin.trim();
  if (cleanLogin.length < 2) {
    return { ok: false, error: 'Логін має містити щонайменше 2 символи.' };
  }
  if (cleanLogin.length > 64) {
    return { ok: false, error: 'Логін занадто довгий (максимум 64 символи).' };
  }
  const duplicate = db.adminAccounts.find(
    (a) => a.id !== actor.id && a.login.trim().toLowerCase() === cleanLogin.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: 'Такий логін уже використовується іншим адміністратором.' };
  }
  const passwordChanged = Boolean(params.newPassword && params.newPassword.trim().length > 0);
  if (passwordChanged) {
    const trimmedPassword = params.newPassword!.trim();
    if (trimmedPassword.length < 6) {
      return { ok: false, error: 'Новий пароль має містити щонайменше 6 символів.' };
    }
    if (trimmedPassword.length > 128) {
      return { ok: false, error: 'Новий пароль занадто довгий (максимум 128 символів).' };
    }
    if (
      params.confirmNewPassword !== undefined &&
      params.confirmNewPassword.trim() !== trimmedPassword
    ) {
      return { ok: false, error: 'Новий пароль та його підтвердження не збігаються.' };
    }
    actor.passwordHash = hashPassword(trimmedPassword);
  }
  actor.login = cleanLogin;
  saveDb(db);

  // Sync only this administrator's updated credentials (password kept hashed) + settings snapshot to the store Google Sheet
  let sheetSynced = false;
  if (db.storeSheetScriptUrl) {
    try {
      const [acctRes, settingsRes] = await Promise.all([
        pushToStoreSheet(db.storeSheetScriptUrl, {
          action: 'admin_account_updated',
          data: {
            tab: 'Налаштування',
            adminId: actor.id,
            displayName: actor.displayName,
            login: actor.login,
            passwordHash: actor.passwordHash,
            passwordUpdated: passwordChanged,
            updatedAt: new Date().toISOString(),
          },
        }),
        saveSettingsToStoreSheet(
          db.storeSheetScriptUrl,
          buildPersistedSettingsSnapshot({ includeAdminAccounts: true })
        ),
      ]);
      if (acctRes.ok || settingsRes.ok) {
        sheetSynced = true;
        const cur = getDb();
        cur.storeSheetLastPush = new Date().toISOString();
        saveDb(cur);
      }
    } catch {
      sheetSynced = false;
    }
  }

  const token = signToken({ role: 'admin', adminId: actor.id }, 1000 * 60 * 60 * 12);

  return {
    ok: true,
    token,
    account: { id: actor.id, displayName: actor.displayName, login: actor.login },
    sheetSynced,
  };
}

/* ===========================
 * CUSTOMER AUTH & CABINET
 * =========================== */

function toCustomerProfile(rec: CustomerRecord): CustomerProfile {
  return {
    id: rec.id,
    firstName: rec.firstName,
    lastName: rec.lastName,
    phone: rec.phone,
    email: rec.email,
    authProvider: rec.authProvider || 'local',
    createdAt: rec.createdAt,
    savedDelivery: rec.savedDelivery,
    garage: Array.isArray(rec.garage) ? rec.garage : [],
  };
}

export async function registerCustomer(params: {
  firstName: string;
  lastName: string;
  phone: string;
  password: string;
}): Promise<{ ok: true; token: string; customer: CustomerProfile } | { ok: false; error: string }> {
  const firstName = params.firstName.trim();
  const lastName = params.lastName.trim();
  const phone = params.phone.trim();
  const normPhone = normalizePhone(phone);
  const password = params.password;

  if (firstName.length < 2) return { ok: false, error: 'Вкажіть імʼя (мінімум 2 символи).' };
  if (lastName.length < 2) return { ok: false, error: 'Вкажіть прізвище (мінімум 2 символи).' };
  if (normPhone.length < 10) return { ok: false, error: 'Вкажіть коректний номер телефону.' };
  if (password.length < 6) return { ok: false, error: 'Пароль має містити щонайменше 6 символів.' };

  const db = getDb();
  if (db.customers.some((c) => c.normalizedPhone === normPhone)) {
    return {
      ok: false,
      error: 'Покупець із таким номером телефону вже зареєстрований. Перейдіть на вкладку «Вхід».',
    };
  }

  const record: CustomerRecord = {
    id: `cust-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    firstName,
    lastName,
    phone,
    normalizedPhone: normPhone,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
    savedDelivery: {
      deliveryMethod: 'nova-poshta',
      city: '',
      postalIndex: '',
      branch: '',
    },
  };

  db.customers.unshift(record);
  saveDb(db);

  // Sync newly registered customer to the store's Google Sheet asynchronously
  if (db.storeSheetScriptUrl) {
    pushToStoreSheet(db.storeSheetScriptUrl, {
      action: 'customer_registered',
      data: {
        id: record.id,
        firstName: record.firstName,
        lastName: record.lastName,
        phone: record.phone,
        createdAt: record.createdAt,
      },
    })
      .then((res) => {
        if (res.ok) {
          const cur = getDb();
          cur.storeSheetLastPush = new Date().toISOString();
          saveDb(cur);
        }
      })
      .catch(() => {});
  }

  const token = signToken({ role: 'customer', customerId: record.id }, 1000 * 60 * 60 * 24 * 30);
  return { ok: true, token, customer: toCustomerProfile(record) };
}

export function loginCustomer(params: {
  phone: string;
  password: string;
}): { ok: true; token: string; customer: CustomerProfile } | { ok: false; error: string } {
  const normPhone = normalizePhone(params.phone || '');
  if (normPhone.length < 9 || !params.password) {
    return { ok: false, error: 'Вкажіть номер телефону та пароль.' };
  }
  const db = getDb();
  const record = db.customers.find((c) => c.normalizedPhone === normPhone);
  if (!record || !verifyPasswordHash(params.password, record.passwordHash)) {
    return { ok: false, error: 'Невірний номер телефону або пароль.' };
  }
  const token = signToken({ role: 'customer', customerId: record.id }, 1000 * 60 * 60 * 24 * 30);
  return { ok: true, token, customer: toCustomerProfile(record) };
}

export async function loginOrRegisterGoogleCustomer(params: {
  credential: string;
}): Promise<{ ok: true; token: string; customer: CustomerProfile; isNew: boolean } | { ok: false; error: string }> {
  const credential = (params.credential || '').trim();
  if (!credential) {
    return { ok: false, error: 'Не отримано токен авторизації Google.' };
  }

  const db = getDb();
  const configuredClientId = (
    db.googleOAuthClientId ||
    process.env.GOOGLE_OAUTH_CLIENT_ID ||
    ''
  ).trim();
  if (!configuredClientId) {
    return {
      ok: false,
      error: 'Вхід через Google ще не налаштований. Вкажіть Google OAuth Client ID в адмін-панелі.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  let info: Record<string, unknown>;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    if (!res.ok) {
      return { ok: false, error: 'Не вдалося перевірити Google-акаунт. Спробуйте ще раз.' };
    }
    info = (await res.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'Помилка звʼязку з Google під час перевірки акаунту.' };
  } finally {
    clearTimeout(timer);
  }

  const aud = typeof info.aud === 'string' ? info.aud.trim() : '';
  const sub = typeof info.sub === 'string' ? info.sub.trim() : '';
  const email = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
  const emailVerified = info.email_verified === true || info.email_verified === 'true';

  if (!aud || aud !== configuredClientId) {
    return { ok: false, error: 'Google OAuth Client ID не збігається з налаштуваннями магазину.' };
  }
  if (!sub || !email || !emailVerified) {
    return { ok: false, error: 'Google не підтвердив електронну пошту цього акаунту.' };
  }

  const givenName =
    typeof info.given_name === 'string' && info.given_name.trim()
      ? info.given_name.trim().slice(0, 60)
      : '';
  const familyName =
    typeof info.family_name === 'string' && info.family_name.trim()
      ? info.family_name.trim().slice(0, 60)
      : '';
  const fullName =
    typeof info.name === 'string' && info.name.trim() ? info.name.trim() : '';
  const fallbackFirst = fullName.split(/\s+/)[0] || email.split('@')[0] || 'Покупець';
  const fallbackLast = fullName.split(/\s+/).slice(1).join(' ');

  const firstName = givenName || fallbackFirst.slice(0, 60);
  const lastName = familyName || fallbackLast.slice(0, 60);

  let record = db.customers.find(
    (c) =>
      (c.googleSub && c.googleSub === sub) ||
      (c.email && c.email.trim().toLowerCase() === email)
  );
  let isNew = false;

  if (!record) {
    isNew = true;
    record = {
      id: `cust-g-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      firstName,
      lastName,
      phone: '',
      normalizedPhone: '',
      email,
      googleSub: sub,
      authProvider: 'google',
      passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
      createdAt: new Date().toISOString(),
      savedDelivery: {
        deliveryMethod: 'nova-poshta',
        city: '',
        postalIndex: '',
        branch: '',
      },
    };
    db.customers.unshift(record);
  } else {
    if (!record.googleSub) record.googleSub = sub;
    if (!record.email) record.email = email;
    if (!record.firstName && firstName) record.firstName = firstName;
    if (!record.lastName && lastName) record.lastName = lastName;
    if (!record.authProvider) record.authProvider = 'google';
  }
  saveDb(db);

  // Sync Google customer to store's Google Sheet ("Покупці" tab)
  if (db.storeSheetScriptUrl && isNew) {
    pushToStoreSheet(db.storeSheetScriptUrl, {
      action: 'customer_registered',
      data: {
        tab: 'Покупці',
        id: record.id,
        firstName: record.firstName,
        lastName: record.lastName,
        email: record.email || '',
        phone: record.phone || '',
        authProvider: 'google',
        createdAt: record.createdAt,
      },
    })
      .then((res) => {
        if (res.ok) {
          const cur = getDb();
          cur.storeSheetLastPush = new Date().toISOString();
          saveDb(cur);
        }
      })
      .catch(() => {});
  }

  const token = signToken({ role: 'customer', customerId: record.id }, 1000 * 60 * 60 * 24 * 30);
  return { ok: true, token, customer: toCustomerProfile(record), isNew };
}

export function verifyCustomerToken(authHeader?: string): CustomerRecord | null {
  const claims = parseToken(authHeader);
  if (!claims || claims.role !== 'customer') return null;
  const db = getDb();
  return db.customers.find((c) => c.id === claims.customerId) ?? null;
}

function sanitizeGarageList(raw: unknown): CustomerGarageCar[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomerGarageCar[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const make = typeof obj.make === 'string' ? obj.make.trim().slice(0, 60) : '';
    const model = typeof obj.model === 'string' ? obj.model.trim().slice(0, 60) : '';
    if (!make || !model) continue;
    const rawYear = Number(obj.year);
    const year = Number.isFinite(rawYear) && rawYear >= 1950 && rawYear <= 2030 ? Math.round(rawYear) : null;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `car-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const engine = typeof obj.engine === 'string' ? obj.engine.trim().slice(0, 80) : '';
    const vin = typeof obj.vin === 'string' ? normalizeVin(obj.vin).slice(0, 20) : '';
    const plate = typeof obj.plate === 'string' ? obj.plate.trim().toUpperCase().slice(0, 24) : '';
    const note = typeof obj.note === 'string' ? obj.note.trim().slice(0, 120) : '';
    out.push({ id, make, model, year, engine, vin, plate, note });
  }
  return out;
}

export async function updateCustomerProfile(
  customerId: string,
  updates: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    savedDelivery?: Partial<CustomerDeliveryDefaults>;
    garage?: unknown;
    currentPassword?: string;
    newPassword?: string;
    confirmNewPassword?: string;
  }
): Promise<
  | { ok: true; customer: CustomerProfile; token?: string; sheetSynced: boolean }
  | { ok: false; error: string }
> {
  const db = getDb();
  const record = db.customers.find((c) => c.id === customerId);
  if (!record) return { ok: false, error: 'Профіль не знайдено.' };

  if (typeof updates.firstName === 'string') {
    const clean = updates.firstName.trim();
    if (clean.length < 2) {
      return { ok: false, error: 'Імʼя має містити щонайменше 2 символи.' };
    }
    record.firstName = clean.slice(0, 60);
  }
  if (typeof updates.lastName === 'string') {
    const clean = updates.lastName.trim();
    if (clean.length < 2) {
      return { ok: false, error: 'Прізвище має містити щонайменше 2 символи.' };
    }
    record.lastName = clean.slice(0, 60);
  }

  if (typeof updates.phone === 'string' && updates.phone.trim()) {
    const cleanPhone = updates.phone.trim().slice(0, 40);
    const norm = normalizePhone(cleanPhone);
    if (norm.length < 10) {
      return { ok: false, error: 'Вкажіть коректний номер телефону.' };
    }
    const duplicate = db.customers.find((c) => c.id !== record.id && c.normalizedPhone === norm);
    if (duplicate) {
      return { ok: false, error: 'Цей номер телефону вже використовується іншим акаунтом.' };
    }
    record.phone = cleanPhone;
    record.normalizedPhone = norm;
  }

  let passwordChanged = false;
  if (typeof updates.newPassword === 'string' && updates.newPassword.trim().length > 0) {
    const newPass = updates.newPassword.trim();
    if (newPass.length < 6) {
      return { ok: false, error: 'Новий пароль має містити щонайменше 6 символів.' };
    }
    if (newPass.length > 128) {
      return { ok: false, error: 'Новий пароль занадто довгий.' };
    }
    if (
      updates.confirmNewPassword !== undefined &&
      updates.confirmNewPassword.trim() !== newPass
    ) {
      return { ok: false, error: 'Новий пароль та підтвердження не збігаються.' };
    }
    const needsCurrentCheck =
      record.authProvider !== 'google' || record.passwordSetByUser === true;
    if (needsCurrentCheck) {
      const current = typeof updates.currentPassword === 'string' ? updates.currentPassword : '';
      if (!current || !verifyPasswordHash(current, record.passwordHash)) {
        return { ok: false, error: 'Невірний поточний пароль.' };
      }
    }
    record.passwordHash = hashPassword(newPass);
    record.passwordSetByUser = true;
    passwordChanged = true;
  }

  if (updates.savedDelivery) {
    const d = updates.savedDelivery;
    const validMethods: DeliveryMethod[] = ['nova-poshta', 'ukrposhta', 'meest', 'pickup-cherkasy'];
    record.savedDelivery = {
      deliveryMethod:
        d.deliveryMethod && validMethods.includes(d.deliveryMethod)
          ? d.deliveryMethod
          : record.savedDelivery.deliveryMethod,
      city: typeof d.city === 'string' ? d.city.trim().slice(0, 80) : record.savedDelivery.city,
      postalIndex:
        typeof d.postalIndex === 'string'
          ? d.postalIndex.trim().slice(0, 20)
          : record.savedDelivery.postalIndex,
      branch:
        typeof d.branch === 'string' ? d.branch.trim().slice(0, 160) : record.savedDelivery.branch,
    };
  }

  if (updates.garage !== undefined) {
    record.garage = sanitizeGarageList(updates.garage);
  }

  saveDb(db);

  let sheetSynced = false;
  if (db.storeSheetScriptUrl) {
    try {
      const sheetRes = await pushToStoreSheet(db.storeSheetScriptUrl, {
        action: 'customer_profile_updated',
        data: {
          tab: 'Покупці',
          id: record.id,
          firstName: record.firstName,
          lastName: record.lastName,
          phone: record.phone,
          email: record.email || '',
          deliveryMethod: record.savedDelivery.deliveryMethod,
          city: record.savedDelivery.city,
          branch: record.savedDelivery.branch,
          garage: record.garage || [],
          passwordHash: passwordChanged ? record.passwordHash : undefined,
          passwordUpdated: passwordChanged,
          updatedAt: new Date().toISOString(),
        },
      });
      if (sheetRes.ok) {
        sheetSynced = true;
        const cur = getDb();
        cur.storeSheetLastPush = new Date().toISOString();
        saveDb(cur);
      }
    } catch {
      sheetSynced = false;
    }
  }

  const freshToken = passwordChanged
    ? signToken({ role: 'customer', customerId: record.id }, 1000 * 60 * 60 * 24 * 30)
    : undefined;

  return { ok: true, customer: toCustomerProfile(record), token: freshToken, sheetSynced };
}

export async function createStoBooking(payload: StoBookingPayload): Promise<
  | {
      ok: true;
      bookingId: string;
      telegramSent: boolean;
      sheetSynced: boolean;
    }
  | { ok: false; error: string }
> {
  const name = (payload.name || '').trim().slice(0, 100);
  const phone = (payload.phone || '').trim().slice(0, 40);
  const vehicle = (payload.vehicle || '').trim().slice(0, 140);
  const preferredDate = (payload.preferredDate || '').trim().slice(0, 40);
  const comment = (payload.comment || '').trim().slice(0, 600);

  if (name.length < 2) {
    return { ok: false, error: 'Вкажіть ваше імʼя (мінімум 2 символи).' };
  }
  if (normalizePhone(phone).length < 9) {
    return { ok: false, error: 'Вкажіть коректний номер телефону.' };
  }
  if (vehicle.length < 2) {
    return { ok: false, error: 'Вкажіть авто або держномер.' };
  }

  const bookingId = `STO-${Date.now().toString().slice(-6)}`;
  const createdAt = new Date().toISOString();
  let db = getDb();
  if (!db.telegramBotToken && !process.env.TELEGRAM_BOT_TOKEN && db.storeSheetScriptUrl) {
    await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
    db = getDb();
  }
  const tgCreds = resolveTelegramCredentials();

  const [tgRes, sheetRes] = await Promise.all([
    sendTelegramAdminNotification(
      [
        `⚡ НОВИЙ ЗАПИС ДО АВТОЕЛЕКТРИКА/ДІАГНОСТА (М. ЧЕРКАСИ) — ${bookingId}`,
        `👤 Ім'я: ${name}`,
        `📞 Телефон: ${phone}`,
        `🚗 Авто / держномер: ${vehicle}`,
        `📅 Бажана дата: ${preferredDate || 'Не вказана'}`,
        `📝 Роботи / опис: ${comment || 'Без коментаря'}`,
      ],
      { botToken: tgCreds.botToken, chatId: tgCreds.chatId, timeoutMs: 4500 }
    ),
    db.storeSheetScriptUrl
      ? pushToStoreSheet(db.storeSheetScriptUrl, {
          action: 'sto_booking_created',
          data: {
            tab: 'Запис на СТО',
            id: bookingId,
            name,
            phone,
            vehicle,
            preferredDate,
            comment,
            city: db.storefront.city || 'Черкаси',
            createdAt,
          },
        })
      : Promise.resolve({ ok: false as const, error: 'not_configured' }),
  ]);

  if (sheetRes.ok) {
    const cur = getDb();
    cur.storeSheetLastPush = createdAt;
    saveDb(cur);
  }

  return {
    ok: true,
    bookingId,
    telegramSent: Boolean(tgRes.ok),
    sheetSynced: Boolean(sheetRes.ok),
  };
}

export function getCustomerOrders(customerId: string): CustomerOrderSummary[] {
  const db = getDb();
  return db.orders
    .filter((o) => o.customerId === customerId)
    .map((o) => ({
      id: o.id,
      number: o.number,
      createdAt: o.createdAt,
      status: o.status,
      deliveryMethod: o.deliveryMethod,
      city: o.city,
      postalIndex: o.postalIndex || '',
      branch: o.novaPoshtaBranch,
      paymentMethod: o.paymentMethod,
      vin: o.vin || '',
      vehicleLabel: o.vehicleLabel || '',
      total: o.totalRetail,
      items: o.items.map((it) => ({
        sku: it.sku,
        brand: it.brand,
        title: it.title,
        quantity: it.quantity,
        price: it.retailPrice,
        deliveryLabel: it.deliveryLabel,
      })),
    }));
}

export function getCustomerProfilePublic(record: CustomerRecord): CustomerProfile {
  return toCustomerProfile(record);
}

/* ===========================
 * CATALOG & SEARCH
 * =========================== */

function findManualPrice(
  manualPrices: Record<string, number>,
  id: string | undefined,
  sku: string | undefined
): number | undefined {
  const candidates: string[] = [];
  if (id) {
    const trimmed = id.trim();
    if (trimmed) candidates.push(trimmed, trimmed.toLowerCase());
  }
  if (sku) {
    const trimmed = sku.trim();
    if (trimmed) candidates.push(trimmed.toUpperCase(), trimmed.toLowerCase());
  }
  for (const key of candidates) {
    const val = manualPrices[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return roundMoney(val);
    }
  }
  return undefined;
}

export function getManualPricesMap(): Record<string, number> {
  return { ...(getDb().manualPrices || {}) };
}

export function clearManualPrices(): void {
  const db = getDb();
  db.manualPrices = {};
  saveDb(db);
}

export function resolveServerDiscountPricing(
  rec: InventoryRecord,
  markupPercent: number,
  shopPricing?: ShopPricingConfig,
  manualPricesOverride?: Record<string, number>
): {
  price: number;
  baseSalePrice?: number;
  discountPercent?: number;
  discountTitle?: string;
  manualPrice?: number;
} {
  if (rec.source !== 'Наш склад') {
    const supplierPrice = Math.round(rec.wholesalePrice * (1 + Math.max(0, markupPercent) / 100));
    return { price: supplierPrice };
  }

  const db = shopPricing && manualPricesOverride ? null : getDb();
  const effectiveShopMarkupRaw = shopPricing ? shopPricing.shopMarkupPercent : (db?.shopMarkupPercent ?? 0);
  const manualPrices = manualPricesOverride ?? (db?.manualPrices || {});

  const shopMarkup = Number.isFinite(effectiveShopMarkupRaw)
    ? Math.max(-90, Math.min(500, effectiveShopMarkupRaw))
    : 0;

  // Resolve raw STO parameters with backward compatibility for previously synced items
  const fallbackRetail =
    rec.retailPrice && rec.retailPrice > 0
      ? roundMoney(rec.retailPrice)
      : roundMoney(rec.wholesalePrice * (1 + Math.max(0, markupPercent) / 100));
  const rawBase = rec.baseSalePrice && rec.baseSalePrice > 0 ? roundMoney(rec.baseSalePrice) : 0;

  const rawBasePrice =
    rec.stoBasePrice && rec.stoBasePrice > 0
      ? roundMoney(rec.stoBasePrice)
      : rawBase > 0
        ? rawBase
        : fallbackRetail;

  const stoSalePrice =
    rec.stoSalePrice && rec.stoSalePrice > 0
      ? roundMoney(rec.stoSalePrice)
      : rawBase > 0 && fallbackRetail > 0 && fallbackRetail < rawBase - 0.009
        ? fallbackRetail
        : 0;

  const rawStoDiscountPercent =
    rec.stoDiscountPercent && rec.stoDiscountPercent > 0 && rec.stoDiscountPercent < 100
      ? rec.stoDiscountPercent
      : rec.discountPercent && rec.discountPercent > 0 && rec.discountPercent < 100
        ? rec.discountPercent
        : stoSalePrice > 0 && rawBasePrice > 0 && stoSalePrice < rawBasePrice - 0.009
          ? ((rawBasePrice - stoSalePrice) / rawBasePrice) * 100
          : 0;

  const rawStoDiscountName = (rec.stoDiscountName ?? rec.discountTitle ?? '').trim();

  // Highest priority: manual price override entered by admin for this specific item
  const manualPrice = findManualPrice(manualPrices, rec.id, rec.sku);
  if (manualPrice && manualPrice > 0) {
    if (rawStoDiscountPercent > 0 && rawStoDiscountPercent < 100) {
      const proportionalOldPrice = roundMoney(manualPrice / (1 - rawStoDiscountPercent / 100));
      return {
        price: manualPrice,
        baseSalePrice: proportionalOldPrice > manualPrice ? proportionalOldPrice : undefined,
        discountPercent: Math.round(rawStoDiscountPercent),
        discountTitle: rawStoDiscountName || undefined,
        manualPrice,
      };
    }
    return {
      price: manualPrice,
      baseSalePrice: undefined,
      discountPercent: undefined,
      discountTitle: undefined,
      manualPrice,
    };
  }

  // Apply shop-level percentage to BOTH base old price and discounted final price proportionally
  const shopOldPrice = Math.max(0, roundMoney(rawBasePrice * (1 + shopMarkup / 100)));
  const shopFinalPrice =
    rawStoDiscountPercent > 0 && rawStoDiscountPercent < 100
      ? Math.max(0, roundMoney(shopOldPrice * (1 - rawStoDiscountPercent / 100)))
      : shopOldPrice;

  if (rawStoDiscountPercent > 0 && rawStoDiscountPercent < 100) {
    return {
      price: shopFinalPrice,
      baseSalePrice: shopOldPrice > shopFinalPrice ? shopOldPrice : undefined,
      discountPercent: Math.round(rawStoDiscountPercent),
      discountTitle: rawStoDiscountName || undefined,
    };
  }

  return {
    price: shopOldPrice,
    baseSalePrice: undefined,
    discountPercent: undefined,
    discountTitle: undefined,
  };
}

export function calculateRetailPrice(rec: InventoryRecord, markupPercent: number): number {
  return resolveServerDiscountPricing(rec, markupPercent).price;
}

export function normalizePhotoKey(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isSafePhotoValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 850_000) return false;
  if (trimmed.startsWith('data:')) {
    return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed);
  }
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function findWarehousePhotoEntry(
  warehousePhotos: Record<string, string>,
  sku: string | undefined,
  id: string | undefined
): { found: boolean; value: string } {
  const candidates: string[] = [];
  if (sku) {
    const trimmed = sku.trim();
    if (trimmed) {
      candidates.push(trimmed.toUpperCase(), normalizePhotoKey(trimmed));
    }
  }
  if (id) {
    const trimmed = id.trim();
    if (trimmed) {
      candidates.push(trimmed, normalizePhotoKey(trimmed));
    }
  }
  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(warehousePhotos, key)) {
      return { found: true, value: (warehousePhotos[key] || '').trim() };
    }
  }
  return { found: false, value: '' };
}

export function resolveWarehousePhoto(
  rec: InventoryRecord,
  warehousePhotos: Record<string, string>
): string | undefined {
  const entry = findWarehousePhotoEntry(warehousePhotos, rec.sku, rec.id);
  if (entry.found) {
    return entry.value || undefined;
  }
  return rec.image?.trim() || undefined;
}

export function applyStoredPhotosToSyncedWarehouse(
  items: InventoryRecord[],
  warehousePhotos: Record<string, string>
): InventoryRecord[] {
  return items.map((rec) => {
    const entry = findWarehousePhotoEntry(warehousePhotos, rec.sku, rec.id);
    if (entry.found) {
      return { ...rec, image: entry.value || undefined };
    }
    return rec;
  });
}

export function getAdminWarehouseItems(): AdminWarehouseItem[] {
  const db = getDb();
  return db.warehouseItems.map((rec) => {
    const pricing = resolveServerDiscountPricing(rec, db.markupPercent);
    const entry = findWarehousePhotoEntry(db.warehousePhotos, rec.sku, rec.id);
    const customPhotoUrl = entry.found ? entry.value : '';
    const effectivePhotoUrl = resolveWarehousePhoto(rec, db.warehousePhotos) || '';

    return {
      id: rec.id,
      sku: rec.sku,
      brand: rec.brand,
      title: rec.title,
      stock: rec.stock,
      price: pricing.price,
      baseSalePrice: pricing.baseSalePrice,
      discountPercent: pricing.discountPercent,
      discountTitle: pricing.discountTitle,
      manualPrice: pricing.manualPrice,
      sourceImageUrl: rec.image || '',
      customPhotoUrl,
      effectivePhotoUrl,
    };
  });
}

export function setWarehouseItemManualPrice(params: {
  id: string;
  sku: string;
  price: number | null;
}):
  | {
      ok: true;
      items: AdminWarehouseItem[];
      publicWarehouseItems: PublicProduct[];
      manualPrices: Record<string, number>;
    }
  | { ok: false; error: string } {
  const db = getDb();
  const skuKey = (params.sku || '').trim();
  const idKey = (params.id || '').trim();
  if (!skuKey && !idKey) {
    return { ok: false, error: 'Не вказано артикул або ID товару.' };
  }

  const target = db.warehouseItems.find(
    (r) =>
      (idKey && normalizePhotoKey(r.id) === normalizePhotoKey(idKey)) ||
      (skuKey && normalizePhotoKey(r.sku) === normalizePhotoKey(skuKey))
  );
  if (!target) {
    return { ok: false, error: 'Товар не знайдено на складі СТО.' };
  }

  const nextMap: Record<string, number> = { ...(db.manualPrices || {}) };
  const keys = [
    target.id?.trim(),
    target.id?.trim().toLowerCase(),
    target.sku?.trim().toUpperCase(),
    target.sku?.trim().toLowerCase(),
  ].filter((k): k is string => Boolean(k));

  if (params.price === null || params.price <= 0) {
    for (const k of keys) {
      delete nextMap[k];
    }
  } else {
    if (!Number.isFinite(params.price) || params.price > 10_000_000) {
      return { ok: false, error: 'Вкажіть коректну ціну в гривнях.' };
    }
    const rounded = roundMoney(params.price);
    if (target.id?.trim()) nextMap[target.id.trim()] = rounded;
    if (target.sku?.trim()) nextMap[target.sku.trim().toUpperCase()] = rounded;
  }

  db.manualPrices = nextMap;
  saveDb(db);

  return {
    ok: true,
    items: getAdminWarehouseItems(),
    publicWarehouseItems: getPublicWarehouseProducts(),
    manualPrices: { ...db.manualPrices },
  };
}

export function setWarehouseItemPhoto(params: {
  id: string;
  sku: string;
  photoUrl: string;
}): { ok: true; items: AdminWarehouseItem[] } | { ok: false; error: string } {
  const trimmed = (params.photoUrl || '').trim();
  if (!isSafePhotoValue(trimmed)) {
    return {
      ok: false,
      error: 'Некоректне фото. Вкажіть пряме посилання http(s):// або завантажте JPEG/PNG/WebP до 600×600 px.',
    };
  }
  const db = getDb();
  const skuKey = params.sku ? normalizePhotoKey(params.sku) : '';
  const idKey = params.id ? normalizePhotoKey(params.id) : '';
  if (!skuKey && !idKey) {
    return { ok: false, error: 'Не вказано артикул або ID товару.' };
  }

  const target = db.warehouseItems.find(
    (r) =>
      (idKey && normalizePhotoKey(r.id) === idKey) ||
      (skuKey && normalizePhotoKey(r.sku) === skuKey)
  );
  if (!target) {
    return { ok: false, error: 'Товар не знайдено на складі СТО.' };
  }

  const nextPhotos = { ...db.warehousePhotos };
  const targetSkuUpper = target.sku ? target.sku.trim().toUpperCase() : '';
  const targetSkuLower = target.sku ? normalizePhotoKey(target.sku) : '';
  const targetIdRaw = target.id ? target.id.trim() : '';
  const targetIdLower = target.id ? normalizePhotoKey(target.id) : '';
  if (targetSkuUpper) nextPhotos[targetSkuUpper] = trimmed;
  if (targetSkuLower && targetSkuLower !== targetSkuUpper) nextPhotos[targetSkuLower] = trimmed;
  if (targetIdRaw) nextPhotos[targetIdRaw] = trimmed;
  if (targetIdLower && targetIdLower !== targetIdRaw) nextPhotos[targetIdLower] = trimmed;
  db.warehousePhotos = nextPhotos;

  target.image = trimmed || undefined;
  saveDb(db);

  return { ok: true, items: getAdminWarehouseItems() };
}

export function getPublicProductPhotos(): Record<string, string> {
  const db = getDb();
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(db.warehousePhotos)) {
    const value = (rawValue || '').trim();
    if (!value) continue;
    const key = rawKey.trim();
    if (!key) continue;
    if (key.startsWith('wh-') || key.startsWith('autonova') || key.startsWith('unique')) {
      out[key] = value;
    } else {
      out[key.toUpperCase()] = value;
    }
  }
  for (const rec of db.warehouseItems) {
    const resolved = resolveWarehousePhoto(rec, db.warehousePhotos);
    if (!resolved) continue;
    if (rec.sku?.trim()) out[rec.sku.trim().toUpperCase()] = resolved;
    if (rec.id?.trim()) out[rec.id.trim()] = resolved;
  }
  return out;
}

export function getSheetSafeWarehousePhotos(): Record<string, string> {
  const db = getDb();
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(db.warehousePhotos)) {
    if (value && /^https?:\/\//i.test(value)) {
      out[key] = value;
    }
  }
  return out;
}

export function getSheetSafeProductPhotos(): Record<string, string> {
  const publicMap = getPublicProductPhotos();
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(publicMap)) {
    if (!value) continue;
    if (/^https?:\/\//i.test(value) || (value.startsWith('data:image/') && value.length <= 45_000)) {
      out[key] = value;
    }
  }
  return out;
}

function toPublicProduct(rec: InventoryRecord, markupPercent: number): PublicProduct {
  const db = getDb();
  const inWarehouseNow = rec.source === 'Наш склад' && rec.stock > 0;
  const label = formatDeliveryLabel(rec.deliveryDaysMin, rec.deliveryDaysMax, inWarehouseNow);
  const pricing = resolveServerDiscountPricing(rec, markupPercent);
  const image =
    rec.source === 'Наш склад'
      ? resolveWarehousePhoto(rec, db.warehousePhotos)
      : rec.image?.trim() || undefined;
  const cleanTitle = rec.source === 'Автотехнікс' ? fixMojibakeText(rec.title) : rec.title;
  const cleanBrand = rec.source === 'Автотехнікс' ? fixMojibakeText(rec.brand) : rec.brand;
  const cleanDescription =
    rec.source === 'Автотехнікс' ? fixMojibakeText(rec.description) : rec.description;
  const cleanSpecs =
    rec.source === 'Автотехнікс'
      ? Object.fromEntries(
          Object.entries(rec.specs || {}).map(([k, v]) => [fixMojibakeText(k), fixMojibakeText(v)])
        )
      : rec.specs;
  return {
    id: rec.id,
    sku: rec.sku,
    oem: rec.oem,
    brand: cleanBrand,
    title: cleanTitle,
    categoryId: rec.categoryId,
    price: pricing.price,
    baseSalePrice: pricing.baseSalePrice,
    discountPercent: pricing.discountPercent,
    discountTitle: pricing.discountTitle,
    currency: 'UAH',
    inWarehouseNow,
    availabilityLabel: inWarehouseNow ? 'В наявності · Відправка сьогодні' : label,
    deliveryLabel: label,
    deliveryDaysMin: inWarehouseNow ? 0 : rec.deliveryDaysMin,
    deliveryDaysMax: inWarehouseNow ? 0 : rec.deliveryDaysMax,
    compatibility: rec.compatibility,
    description: cleanDescription,
    specs: cleanSpecs,
    image,
    imageUrl: image,
  };
}

const CATEGORY_SUPPLIER_SEED: Record<CategoryId, string> = {
  'engine-service': 'фільтр',
  'suspension-steering': 'амортизатор',
  'brake-system': 'колодки',
  'electrics-lighting': 'датчик',
  'cooling-heating': 'термостат',
  'oils-chemicals-batteries': 'олива',
};

function matchesWordStem(combinedLower: string, word: string): boolean {
  return expandWordStems(word).some((v) => combinedLower.includes(v));
}

function matchesPreparedQuery(
  rec: InventoryRecord,
  prepared: PreparedCatalogSearch,
  brandHints: string[]
): boolean {
  const fields = [rec.sku, rec.oem, rec.brand, rec.title, rec.description, ...rec.compatibility];
  const combinedLower = fields.join(' ').toLowerCase();

  // Direct OEM article search: strict SKU/OEM/substring match, ignore vehicle make/model completely
  if (prepared.isOemArticle) {
    const normArt = normalizeSearchToken(prepared.pureArticle);
    const normSku = normalizeSearchToken(rec.sku);
    const normOem = normalizeSearchToken(rec.oem);
    if (normArt.length >= 3 && (normSku.includes(normArt) || normOem.includes(normArt))) {
      return true;
    }
    return combinedLower.includes(prepared.pureArticle.toLowerCase());
  }

  // Fallback for pure VIN brand-hint browsing
  if (prepared.partKeywords.length === 0 && brandHints.length > 0) {
    return brandHints.some((b) => combinedLower.includes(b.toLowerCase()));
  }

  // Check core part keyword stems in ANY word order
  const normPart = normalizeSearchToken(prepared.cleanedPartQuery);
  const normSku = normalizeSearchToken(rec.sku);
  const normOem = normalizeSearchToken(rec.oem);
  const partSkuHit =
    normPart.length >= 3 && (normSku.includes(normPart) || normOem.includes(normPart));

  const allPartKeywordsMatch =
    prepared.partKeywords.length === 0 ||
    partSkuHit ||
    prepared.partKeywords.every((w) => matchesWordStem(combinedLower, w));

  if (!allPartKeywordsMatch) {
    return false;
  }

  // When a vehicle (Make / Model) is selected, match ANY vehicle token (e.g. "nissan" OR "leaf") in any word order
  if (prepared.vehicleKeywords.length > 0) {
    return prepared.vehicleKeywords.some((vt) => combinedLower.includes(vt.toLowerCase()));
  }

  return true;
}

function dedupeKey(rec: InventoryRecord): string {
  return `${normalizeSearchToken(rec.oem)}|${normalizeSearchToken(rec.sku)}`;
}

function supplierOfferDedupeKey(rec: InventoryRecord): string {
  const brand = normalizeSearchToken(rec.brand);
  const sku = normalizeSearchToken(rec.sku || rec.oem);
  return `${brand}|${sku}`;
}

async function getSupplierPool(params: {
  query: string;
  candidateQueries?: string[];
  isOemArticle?: boolean;
}): Promise<{
  pool: InventoryRecord[];
  discoveredArticles: AutonovaDiscoveredArticle[];
}> {
  const db = getDb();
  const pool: InventoryRecord[] = [];
  let discoveredArticles: AutonovaDiscoveredArticle[] = [];

  if (db.autotechnicsItems.length > 0) {
    pool.push(...db.autotechnicsItems.filter((r) => r.stock > 0 && r.wholesalePrice > 0));
  }

  const candidateQueries =
    params.candidateQueries && params.candidateQueries.length > 0
      ? params.candidateQueries
      : [params.query];
  const primaryQuery = (candidateQueries[0] || params.query || '').trim();

  const canQueryUtr = primaryQuery.length >= 3 && db.uniqueTradeMode === 'live' && Boolean(db.uniqueTradeApiKey);
  const canQueryAutonova = primaryQuery.length >= 3 && Boolean(db.autonovaLogin && db.autonovaPassword);

  const utrPromise = canQueryUtr
    ? queryUniqueTradeApi({
        apiUrl: db.uniqueTradeApiUrl || UTR_BASE,
        login: db.uniqueTradeLogin,
        apiKey: db.uniqueTradeApiKey,
        mode: db.uniqueTradeMode,
        query: primaryQuery,
        candidateQueries,
        isOemArticle: params.isOemArticle,
      }).catch(() => [] as InventoryRecord[])
    : Promise.resolve([] as InventoryRecord[]);

  const autonovaPromise = canQueryAutonova
    ? queryAutonovaApiDetailed({
        authUrl: db.autonovaAuthUrl || AUTONOVA_AUTH,
        catalogUrl: db.autonovaCatalogUrl || AUTONOVA_BASE,
        login: db.autonovaLogin,
        password: db.autonovaPassword,
        clientId: db.autonovaClientId,
        query: primaryQuery,
        candidateQueries,
        isOemArticle: params.isOemArticle,
      }).catch(() => ({ items: [] as InventoryRecord[], discoveredArticles: [] as AutonovaDiscoveredArticle[] }))
    : Promise.resolve({ items: [] as InventoryRecord[], discoveredArticles: [] as AutonovaDiscoveredArticle[] });

  const [utrItems, autonovaRes] = await Promise.all([utrPromise, autonovaPromise]);
  discoveredArticles = autonovaRes.discoveredArticles;

  for (const list of [utrItems, autonovaRes.items]) {
    const valid = list.filter((r) => r.stock > 0 && r.wholesalePrice > 0);
    cacheLiveSupplierRecords(valid);
    pool.push(...valid);
  }

  // Cascade OEM analogue matching ONLY for non-article text queries.
  // For exact OEM article queries (e.g. 06A115561B), skip the 20/60 analogue cascade so
  // unrelated parts (e.g. Nissan brake pads) never pollute direct article results.
  const analogueCodeSet = new Set<string>();
  if (!params.isOemArticle) {
    for (const d of discoveredArticles) {
      const clean = (d.article || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (clean.length >= 3) analogueCodeSet.add(clean);
    }
    for (const it of autonovaRes.items) {
      const cleanSku = (it.sku || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanSku.length >= 3) analogueCodeSet.add(cleanSku);
    }
  }
  const primaryTok = primaryQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');

  if (!params.isOemArticle && canQueryUtr && analogueCodeSet.size > 0) {
    const alreadyCovered = new Set(
      utrItems.flatMap((r) => [normalizeSearchToken(r.sku), normalizeSearchToken(r.oem)])
    );
    const missingArticles: string[] = [];
    for (const d of discoveredArticles) {
      const tok = normalizeSearchToken(d.article);
      if (tok.length >= 3 && tok !== primaryTok && !alreadyCovered.has(tok)) {
        alreadyCovered.add(tok);
        missingArticles.push(d.article);
      }
      if (missingArticles.length >= 20) break;
    }
    if (missingArticles.length < 20) {
      for (const it of autonovaRes.items) {
        const tok = normalizeSearchToken(it.sku);
        if (tok.length >= 3 && tok !== primaryTok && !alreadyCovered.has(tok)) {
          alreadyCovered.add(tok);
          missingArticles.push(it.sku);
        }
        if (missingArticles.length >= 20) break;
      }
    }

    if (missingArticles.length > 0) {
      const crossUtrItems = await queryUniqueTradeByArticles({
        apiUrl: db.uniqueTradeApiUrl || UTR_BASE,
        login: db.uniqueTradeLogin,
        apiKey: db.uniqueTradeApiKey,
        mode: db.uniqueTradeMode,
        articles: missingArticles,
      }).catch(() => [] as InventoryRecord[]);

      const validCross = crossUtrItems.filter((r) => r.stock > 0 && r.wholesalePrice > 0);
      cacheLiveSupplierRecords(validCross);
      pool.push(...validCross);
    }
  }

  return { pool, discoveredArticles };
}

export function getActiveWarehouseGroups(): {
  groups: DynamicCatalogGroup[];
  totalInStock: number;
} {
  const db = getDb();
  const inStock = db.warehouseItems.filter(
    (rec) => rec.stock > 0 && calculateRetailPrice(rec, db.markupPercent) > 0
  );
  return {
    groups: buildDynamicCatalogGroups(inStock),
    totalInStock: inStock.length,
  };
}

export async function searchCatalog(options: {
  query?: string;
  categoryId?: CategoryId | 'all';
  group?: WarehouseGroupId | 'all';
  vehicleMake?: string;
  vehicleModel?: string;
}): Promise<{
  items: PublicProduct[];
  vinInfo: ReturnType<typeof decodeVin> | null;
  analogueCodes?: string[];
}> {
  const db = getDb();
  const query = (options.query || '').trim();
  const categoryId = options.categoryId && options.categoryId !== 'all' ? options.categoryId : null;
  const activeGroup =
    options.group &&
    options.group !== 'all' &&
    WAREHOUSE_GROUP_ORDER.includes(options.group)
      ? options.group
      : null;

  let vinInfo: ReturnType<typeof decodeVin> | null = null;
  let brandHints: string[] = [];
  const isPureVinQuery = Boolean(query && isLikelyVin(query));

  if (isPureVinQuery) {
    vinInfo = await decodeVinAsync(query);
    if (vinInfo.valid && vinInfo.brandsMatched.length > 0) {
      brandHints = vinInfo.brandsMatched;
    }
  }

  // Clean query and detect pure OEM articles (never attach make/model to OEM article searches)
  const prepared = prepareCatalogSearch({
    query: isPureVinQuery ? '' : query,
    vehicleMake: isPureVinQuery ? '' : options.vehicleMake,
    vehicleModel: isPureVinQuery ? '' : options.vehicleModel,
  });

  const matchesFilter = (rec: InventoryRecord) => {
    if (activeGroup && classifyWarehouseItemGroup(rec) !== activeGroup) return false;
    if (categoryId && rec.categoryId !== categoryId) return false;
    if (!query) return true;
    if (isPureVinQuery) {
      if (brandHints.length === 0) return true;
      const combined = [rec.sku, rec.oem, rec.brand, rec.title, rec.description, ...rec.compatibility]
        .join(' ')
        .toLowerCase();
      return brandHints.some((b) => combined.includes(b.toLowerCase()));
    }
    return matchesPreparedQuery(rec, prepared, brandHints);
  };

  let warehouseMatches = db.warehouseItems.filter(
    (rec) => rec.stock > 0 && calculateRetailPrice(rec, db.markupPercent) > 0 && matchesFilter(rec)
  );

  // For pure 17-char VIN searches, keep showing real in-stock STO warehouse items if no brand-specific match exists
  if (isPureVinQuery && warehouseMatches.length === 0) {
    warehouseMatches = db.warehouseItems.filter(
      (rec) =>
        rec.stock > 0 &&
        calculateRetailPrice(rec, db.markupPercent) > 0 &&
        (!categoryId || rec.categoryId === categoryId) &&
        (!activeGroup || classifyWarehouseItemGroup(rec) === activeGroup)
    );
  }

  // Homepage default view (!query && !categoryId && !activeGroup), dynamic warehouse group view (activeGroup && !query),
  // OR pure VIN decode: display strictly real in-stock STO warehouse items without sending empty/raw VIN strings to supplier APIs.
  if ((!query && !categoryId) || (activeGroup && !query) || isPureVinQuery) {
    return {
      items: warehouseMatches.map((r) => toPublicProduct(r, db.markupPercent)),
      vinInfo,
    };
  }

  const coveredKeys = new Set(warehouseMatches.map(dedupeKey));
  const coveredBrandSkuKeys = new Set(warehouseMatches.map(supplierOfferDedupeKey));
  const usedIds = new Set(warehouseMatches.map((r) => r.id));

  // When browsing a category with no text query, pull supplier offers using a clean category seed keyword
  const seedQuery = categoryId ? CATEGORY_SUPPLIER_SEED[categoryId] : '';
  const supplierCandidates =
    prepared.supplierQueries.length > 0
      ? prepared.supplierQueries
      : seedQuery
        ? [seedQuery]
        : [];
  const primarySupplierQuery = supplierCandidates[0] || '';

  // Ensure cold-start serverless instances hydrate supplier settings & markup from the store Google Sheet
  await syncStoreSettingsFromSheetIfNeeded().catch(() => {});

  const { pool: supplierPool, discoveredArticles } = await getSupplierPool({
    query: primarySupplierQuery,
    candidateQueries: supplierCandidates,
    isOemArticle: prepared.isOemArticle,
  });
  const normKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '');
  const discoveredArticleTokens = new Set(
    discoveredArticles.map((d) => normKey(d.article)).filter((k) => k.length >= 3)
  );
  const supplierByKey = new Map<string, InventoryRecord>();

  const targetArticleNorm = prepared.isOemArticle ? normKey(prepared.pureArticle) : '';

  const directUtrArticleTokens = new Set<string>();
  for (const rec of supplierPool) {
    if (rec.id.startsWith('utr-')) {
      const skuTok = normKey(rec.sku);
      const oemTok = normKey(rec.oem);
      if (skuTok.length >= 3) directUtrArticleTokens.add(skuTok);
      if (oemTok.length >= 3) directUtrArticleTokens.add(oemTok);
    }
  }

  for (const rec of supplierPool) {
    if (rec.stock <= 0 || rec.wholesalePrice <= 0) continue;
    if (prepared.isOemArticle) {
      if (activeGroup && classifyWarehouseItemGroup(rec) !== activeGroup) continue;
      if (categoryId && rec.categoryId !== categoryId) continue;
      const isDirectUtrMatch = rec.id.startsWith('utr-');
      const recSkuNorm = normKey(rec.sku);
      const recOemNorm = normKey(rec.oem);
      const matchesEnteredOem =
        targetArticleNorm.length >= 3 &&
        (recSkuNorm === targetArticleNorm ||
          recOemNorm === targetArticleNorm ||
          recSkuNorm.includes(targetArticleNorm) ||
          recOemNorm.includes(targetArticleNorm));
      const isAutotechnicsDirectOrCross =
        rec.source === 'Автотехнікс' &&
        (matchesEnteredOem ||
          directUtrArticleTokens.has(recSkuNorm) ||
          directUtrArticleTokens.has(recOemNorm));
      // Keep ALL direct UniqueTrade replacements, matching Autonova-D offers, and matching Autotechnics price-list rows
      if (!isDirectUtrMatch && !matchesEnteredOem && !isAutotechnicsDirectOrCross) continue;
    } else {
      const isDirectLiveMatch =
        Boolean(query) && (rec.id.startsWith('utr-') || rec.id.startsWith('autonova-'));
      const matchesDiscoveredArticle =
        discoveredArticleTokens.size > 0 &&
        (discoveredArticleTokens.has(normKey(rec.sku)) || discoveredArticleTokens.has(normKey(rec.oem)));

      if (isDirectLiveMatch || matchesDiscoveredArticle) {
        if (activeGroup && classifyWarehouseItemGroup(rec) !== activeGroup) continue;
        if (categoryId && rec.categoryId !== categoryId) continue;
      } else if (!matchesFilter(rec)) {
        continue;
      }
    }
    const oemSkuKey = dedupeKey(rec);
    const brandSkuKey = supplierOfferDedupeKey(rec);
    if (coveredKeys.has(oemSkuKey) || coveredBrandSkuKeys.has(brandSkuKey)) continue;

    const existing = supplierByKey.get(brandSkuKey);
    if (!existing) {
      supplierByKey.set(brandSkuKey, rec);
    } else if (
      rec.deliveryDaysMin < existing.deliveryDaysMin &&
      rec.deliveryDaysMin <= 1 &&
      existing.deliveryDaysMin > 1
    ) {
      if (!rec.image && existing.image) rec.image = existing.image;
      supplierByKey.set(brandSkuKey, rec);
    } else if (
      !(existing.deliveryDaysMin <= 1 && rec.deliveryDaysMin > 1) &&
      (rec.wholesalePrice < existing.wholesalePrice ||
        (rec.wholesalePrice === existing.wholesalePrice && rec.deliveryDaysMin < existing.deliveryDaysMin))
    ) {
      if (!rec.image && existing.image) rec.image = existing.image;
      supplierByKey.set(brandSkuKey, rec);
    } else if (!existing.image && rec.image) {
      existing.image = rec.image;
    }
  }

  const getArticleRank = (rec: InventoryRecord): number => {
    if (!prepared.isOemArticle || !targetArticleNorm) return 2;
    if (normKey(rec.sku) === targetArticleNorm) return 0;
    if (normKey(rec.oem) === targetArticleNorm) return 1;
    return 2;
  };

  const supplierMatches = Array.from(supplierByKey.values())
    .filter((r) => !usedIds.has(r.id))
    .sort((a, b) => {
      if (prepared.isOemArticle && targetArticleNorm) {
        const rankA = getArticleRank(a);
        const rankB = getArticleRank(b);
        if (rankA !== rankB) return rankA - rankB;
        if (rankA === 0 && a.deliveryDaysMin !== b.deliveryDaysMin) {
          return a.deliveryDaysMin - b.deliveryDaysMin;
        }
      }
      const priceA = calculateRetailPrice(a, db.markupPercent);
      const priceB = calculateRetailPrice(b, db.markupPercent);
      if (priceA !== priceB) return priceA - priceB;
      return a.deliveryDaysMin - b.deliveryDaysMin;
    });

  // Build cross-supplier image map from discovered ShortWare rows + ALL offers returned in supplierPool
  const poolImageByBrandKey = new Map<string, string>();
  const poolImageByToken = new Map<string, string>();
  for (const d of discoveredArticles) {
    if (!d.image) continue;
    const skuTok = normKey(d.article);
    const brandTok = normKey(d.brand);
    if (skuTok) {
      if (brandTok && !poolImageByBrandKey.has(`${skuTok}|${brandTok}`)) {
        poolImageByBrandKey.set(`${skuTok}|${brandTok}`, d.image);
      }
      if (!poolImageByToken.has(skuTok)) poolImageByToken.set(skuTok, d.image);
    }
  }
  for (const rec of supplierPool) {
    if (!rec.image) continue;
    const skuTok = normKey(rec.sku);
    const oemTok = normKey(rec.oem);
    const brandTok = normKey(rec.brand);
    if (skuTok) {
      if (brandTok && !poolImageByBrandKey.has(`${skuTok}|${brandTok}`)) {
        poolImageByBrandKey.set(`${skuTok}|${brandTok}`, rec.image);
      }
      if (!poolImageByToken.has(skuTok)) poolImageByToken.set(skuTok, rec.image);
    }
    if (oemTok) {
      if (brandTok && !poolImageByBrandKey.has(`${oemTok}|${brandTok}`)) {
        poolImageByBrandKey.set(`${oemTok}|${brandTok}`, rec.image);
      }
      if (!poolImageByToken.has(oemTok)) poolImageByToken.set(oemTok, rec.image);
    }
  }

  // Apply pool images immediately (e.g. Autonova-D photo attached to cheapest UniqueTrade offer)
  const top10 = supplierMatches.slice(0, 10);
  const missingTargetsForAutonova: Array<{ article: string; brand: string }> = [];
  for (const rec of top10) {
    if (!rec.image) {
      const skuTok = normKey(rec.sku);
      const oemTok = normKey(rec.oem);
      const brandTok = normKey(rec.brand);
      const hit =
        (skuTok && brandTok && poolImageByBrandKey.get(`${skuTok}|${brandTok}`)) ||
        (oemTok && brandTok && poolImageByBrandKey.get(`${oemTok}|${brandTok}`)) ||
        (skuTok && poolImageByToken.get(skuTok)) ||
        (oemTok && poolImageByToken.get(oemTok));
      if (hit) {
        rec.image = hit;
      } else if (rec.sku && rec.sku.length >= 3) {
        missingTargetsForAutonova.push({ article: rec.sku, brand: rec.brand });
      }
    }
  }

  // For remaining top-10 unique items without a photo, fetch ImageId/imageUrl from Autonova-D /wares/article/{article}
  if (missingTargetsForAutonova.length > 0 && db.autonovaLogin && db.autonovaPassword) {
    const fetchedImages = await lookupAutonovaImagesByArticles({
      authUrl: db.autonovaAuthUrl || AUTONOVA_AUTH,
      catalogUrl: db.autonovaCatalogUrl || AUTONOVA_BASE,
      login: db.autonovaLogin,
      password: db.autonovaPassword,
      clientId: db.autonovaClientId,
      targets: missingTargetsForAutonova,
    }).catch(() => ({} as Record<string, string>));

    for (const rec of top10) {
      if (!rec.image) {
        const skuTok = normKey(rec.sku);
        const oemTok = normKey(rec.oem);
        const brandTok = normKey(rec.brand);
        const hit =
          (skuTok && brandTok && fetchedImages[`${skuTok}|${brandTok}`]) ||
          (oemTok && brandTok && fetchedImages[`${oemTok}|${brandTok}`]) ||
          (skuTok && fetchedImages[skuTok]) ||
          (oemTok && fetchedImages[oemTok]);
        if (hit) {
          rec.image = hit;
        }
      }
    }
  }

  const allAnalogueCodes = new Set<string>();
  if (prepared.isOemArticle) {
    if (targetArticleNorm.length >= 3) {
      allAnalogueCodes.add(targetArticleNorm);
    }
    // Pass only direct SKUs/OEMs already returned in supplierMatches so client Autotechnics IndexedDB can display matching price-list offers
    for (const rec of supplierMatches) {
      const skuTok = normKey(rec.sku);
      const oemTok = normKey(rec.oem);
      if (skuTok.length >= 3) allAnalogueCodes.add(skuTok);
      if (oemTok.length >= 3) allAnalogueCodes.add(oemTok);
    }
  } else {
    for (const d of discoveredArticles) {
      const tok = normKey(d.article);
      if (tok.length >= 3) allAnalogueCodes.add(tok);
    }
    for (const rec of supplierPool) {
      if (rec.id.startsWith('utr-') || rec.id.startsWith('autonova-')) {
        const skuTok = normKey(rec.sku);
        const oemTok = normKey(rec.oem);
        if (skuTok.length >= 3) allAnalogueCodes.add(skuTok);
        if (oemTok.length >= 3) allAnalogueCodes.add(oemTok);
      }
    }
    for (const rec of supplierMatches) {
      const skuTok = normKey(rec.sku);
      const oemTok = normKey(rec.oem);
      if (skuTok.length >= 3) allAnalogueCodes.add(skuTok);
      if (oemTok.length >= 3) allAnalogueCodes.add(oemTok);
    }
  }

  return {
    items: [
      ...warehouseMatches.map((r) => toPublicProduct(r, db.markupPercent)),
      ...supplierMatches.map((r) => toPublicProduct(r, db.markupPercent)),
    ],
    vinInfo,
    analogueCodes: Array.from(allAnalogueCodes),
  };
}

export async function findAuthoritativeRecordById(productId: string): Promise<InventoryRecord | null> {
  const db = getDb();
  const wh = db.warehouseItems.find(
    (r) => r.id === productId && r.stock > 0 && calculateRetailPrice(r, db.markupPercent) > 0
  );
  if (wh) return wh;
  const csv = db.autotechnicsItems.find((r) => r.id === productId && r.stock > 0 && r.wholesalePrice > 0);
  if (csv) return csv;
  const cached = getCachedLiveSupplierRecord(productId);
  if (cached) return cached;
  return null;
}

export async function getPublicProductById(productId: string): Promise<PublicProduct | null> {
  const db = getDb();
  const rec = await findAuthoritativeRecordById(productId);
  if (!rec) return null;
  return toPublicProduct(rec, db.markupPercent);
}

/* ===========================
 * ORDERS (linked to registered Customer + Google Sheet sync)
 * =========================== */

export async function createOrder(
  payload: CreateOrderPayload,
  customer: CustomerRecord
): Promise<{ ok: true; order: OrderConfirmation; updatedCustomer: CustomerProfile } | { ok: false; error: string }> {
  const name = (payload.customerName || `${customer.firstName} ${customer.lastName}`).trim();
  const phone = (payload.customerPhone || customer.phone).trim();
  if (name.length < 2) {
    return { ok: false, error: 'Вкажіть імʼя та прізвище отримувача.' };
  }
  if (normalizePhone(phone).length < 9) {
    return { ok: false, error: 'Вкажіть коректний номер телефону.' };
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    return { ok: false, error: 'Кошик порожній.' };
  }

  const validMethods: DeliveryMethod[] = ['nova-poshta', 'ukrposhta', 'meest', 'pickup-cherkasy'];
  const deliveryMethod: DeliveryMethod = validMethods.includes(payload.deliveryMethod)
    ? payload.deliveryMethod
    : 'nova-poshta';

  const city = (payload.city || '').trim();
  const postalIndex = (payload.postalIndex || '').trim();
  const branch = (payload.novaPoshtaBranch || '').trim();

  if (deliveryMethod === 'nova-poshta' && (!city || !branch)) {
    return { ok: false, error: 'Вкажіть місто та номер відділення або поштомату Нової Пошти.' };
  }
  if (deliveryMethod === 'ukrposhta' && (!city || !postalIndex || !branch)) {
    return { ok: false, error: 'Для Укрпошти вкажіть місто, поштовий індекс та відділення.' };
  }
  if (deliveryMethod === 'meest' && (!city || !branch)) {
    return { ok: false, error: 'Для Meest Пошта вкажіть місто та відділення.' };
  }

  const db = getDb();
  const adminItems: AdminOrderItem[] = [];
  let totalRetail = 0;
  let totalWholesale = 0;

  for (const item of payload.items) {
    const qty = Math.floor(Number(item.quantity));
    if (!item.productId || !Number.isFinite(qty) || qty < 1 || qty > 100) {
      return { ok: false, error: 'Некоректна кількість товару в замовленні.' };
    }
    const rec = await findAuthoritativeRecordById(item.productId);
    if (!rec) {
      return { ok: false, error: 'Деякі позиції наразі недоступні для замовлення. Оновіть кошик.' };
    }
    const retailPrice = calculateRetailPrice(rec, db.markupPercent);
    const inWarehouseNow = rec.source === 'Наш склад' && rec.stock > 0;
    const deliveryLabel = formatDeliveryLabel(rec.deliveryDaysMin, rec.deliveryDaysMax, inWarehouseNow);

    adminItems.push({
      productId: rec.id,
      sku: rec.sku,
      oem: rec.oem,
      brand: rec.brand,
      title: rec.title,
      quantity: qty,
      retailPrice,
      wholesalePrice: rec.wholesalePrice,
      source: rec.source,
      deliveryLabel,
    });
    totalRetail = Math.round((totalRetail + retailPrice * qty) * 100) / 100;
    totalWholesale = Math.round((totalWholesale + rec.wholesalePrice * qty) * 100) / 100;
  }

  if (totalRetail < MIN_ORDER_AMOUNT) {
    return {
      ok: false,
      error: `Мінімальна сума замовлення — ${formatPriceUAH(MIN_ORDER_AMOUNT)}. Додайте товарів ще на ${formatPriceUAH(MIN_ORDER_AMOUNT - totalRetail)}`,
    };
  }

  const orderNumber = db.nextOrderNumber;
  db.nextOrderNumber += 1;

  const finalCity = deliveryMethod === 'pickup-cherkasy' ? db.storefront.city : city;
  const finalBranch =
    deliveryMethod === 'pickup-cherkasy' ? db.storefront.pickupAddress : branch;
  const finalIndex = deliveryMethod === 'ukrposhta' ? postalIndex : '';

  const normalizedVin = payload.vin ? normalizeVin(String(payload.vin)) : '';
  const validVin = normalizedVin && isLikelyVin(normalizedVin) ? normalizedVin : '';
  const vehicleLabel = typeof payload.vehicleLabel === 'string' ? payload.vehicleLabel.trim().slice(0, 160) : '';

  const newOrder: AdminOrder = {
    id: `ord-${Date.now()}-${orderNumber}`,
    number: orderNumber,
    createdAt: new Date().toISOString(),
    status: 'awaiting_payment',
    customerId: customer.id,
    customerName: name,
    customerPhone: phone,
    deliveryMethod,
    city: finalCity,
    postalIndex: finalIndex,
    novaPoshtaBranch: finalBranch,
    paymentMethod: 'iban',
    vin: validVin || undefined,
    vehicleLabel: vehicleLabel || undefined,
    comment: (payload.comment || '').trim().slice(0, 500),
    items: adminItems,
    totalRetail,
    totalWholesale,
    totalProfit: totalRetail - totalWholesale,
  };

  // Persist customer's delivery address (and phone if missing, e.g. after Google Sign-In) for future orders
  const custRef = db.customers.find((c) => c.id === customer.id);
  if (custRef) {
    if (!custRef.phone && phone) {
      custRef.phone = phone;
      custRef.normalizedPhone = normalizePhone(phone);
    }
    custRef.savedDelivery = {
      deliveryMethod,
      city: deliveryMethod === 'pickup-cherkasy' ? custRef.savedDelivery.city : finalCity,
      postalIndex: deliveryMethod === 'ukrposhta' ? finalIndex : custRef.savedDelivery.postalIndex,
      branch: deliveryMethod === 'pickup-cherkasy' ? custRef.savedDelivery.branch : finalBranch,
    };
  }

  db.orders.unshift(newOrder);
  saveDb(db);

  // Hydrate Telegram creds on cold serverless instances before dispatching notifications
  if (!db.telegramBotToken && !process.env.TELEGRAM_BOT_TOKEN && db.storeSheetScriptUrl) {
    await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
  }
  const tgCreds = resolveTelegramCredentials();
  const deliveryAddressLine = [
    DELIVERY_METHOD_LABELS[newOrder.deliveryMethod],
    newOrder.city,
    newOrder.postalIndex ? `(${newOrder.postalIndex})` : '',
    newOrder.novaPoshtaBranch,
  ]
    .filter(Boolean)
    .join(', ');
  const vehicleInfoLine = [newOrder.vehicleLabel, newOrder.vin ? `VIN: ${newOrder.vin}` : '']
    .filter(Boolean)
    .join(' · ');
  const orderTelegramLines = [
    `🛒 НОВЕ ЗАМОВЛЕННЯ №${newOrder.number}`,
    `👤 Покупець: ${newOrder.customerName}`,
    `📞 Телефон: ${newOrder.customerPhone}`,
    ...(vehicleInfoLine ? [`🚗 Авто: ${vehicleInfoLine}`] : []),
    '',
    '📦 Товари:',
    ...newOrder.items.map(
      (it) =>
        `• ${it.brand} ${it.title} (${it.sku}) × ${it.quantity} — ${formatPriceUAH(it.retailPrice * it.quantity)}`
    ),
    '',
    `💰 Загальна сума: ${formatPriceUAH(newOrder.totalRetail)}`,
    `🚚 Доставка: ${deliveryAddressLine}`,
    `💳 Оплата: ${PAYMENT_METHOD_LABEL} (Очікує оплату)`,
    ...(newOrder.comment ? [`📝 Коментар: ${newOrder.comment}`] : []),
  ];

  // Await both Telegram notification and Google Sheet sync so Vercel serverless completes delivery
  await Promise.all([
    sendTelegramAdminNotification(orderTelegramLines, {
      botToken: tgCreds.botToken,
      chatId: tgCreds.chatId,
      timeoutMs: 4500,
    }).catch(() => {}),
    db.storeSheetScriptUrl
      ? pushToStoreSheet(db.storeSheetScriptUrl, {
          action: 'order_created',
          data: {
            number: newOrder.number,
            createdAt: newOrder.createdAt,
            customerName: newOrder.customerName,
            customerPhone: newOrder.customerPhone,
            deliveryMethod: newOrder.deliveryMethod,
            city: newOrder.city,
            postalIndex: newOrder.postalIndex,
            branch: newOrder.novaPoshtaBranch,
            paymentMethod: PAYMENT_METHOD_LABEL,
            status: 'Очікує оплату',
            paymentPurpose: `Оплата за автозапчастини, замовлення №${newOrder.number}`,
            ibanRecipient: db.storefront.ibanRecipient,
            ibanEdrpou: db.storefront.ibanEdrpou,
            ibanCode: db.storefront.ibanCode,
            vin: newOrder.vin || '',
            vehicleLabel: newOrder.vehicleLabel || '',
            comment: newOrder.comment,
            totalRetail: newOrder.totalRetail,
            totalWholesale: newOrder.totalWholesale,
            totalProfit: newOrder.totalProfit,
            items: newOrder.items,
          },
        })
          .then((res) => {
            if (res.ok) {
              const cur = getDb();
              cur.storeSheetLastPush = new Date().toISOString();
              saveDb(cur);
            }
          })
          .catch(() => {})
      : Promise.resolve(),
  ]);

  return {
    ok: true,
    updatedCustomer: toCustomerProfile(custRef || customer),
    order: {
      id: newOrder.id,
      number: newOrder.number,
      createdAt: newOrder.createdAt,
      total: newOrder.totalRetail,
      deliveryMethod: newOrder.deliveryMethod,
      city: newOrder.city,
      postalIndex: newOrder.postalIndex,
      novaPoshtaBranch: newOrder.novaPoshtaBranch,
      paymentMethod: newOrder.paymentMethod,
      vin: newOrder.vin,
      vehicleLabel: newOrder.vehicleLabel,
      items: newOrder.items.map((it) => ({
        sku: it.sku,
        brand: it.brand,
        title: it.title,
        quantity: it.quantity,
        price: it.retailPrice,
        deliveryLabel: it.deliveryLabel,
      })),
      ibanRecipient: db.storefront.ibanRecipient,
      ibanCode: db.storefront.ibanCode,
      ibanEdrpou: db.storefront.ibanEdrpou,
    },
  };
}

export function resolveTelegramCredentials(): { botToken: string; chatId: string } {
  const db = getDb();
  return {
    botToken: (db.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '').trim(),
    chatId: (db.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim(),
  };
}

export function getAdminSettingsResponse(actingAdminId: AdminAccountId): AdminSettingsResponse {
  const db = getDb();
  const actor = db.adminAccounts.find((a) => a.id === actingAdminId);
  if (!actor) {
    throw new Error('acting_admin_not_found');
  }
  const effectiveTgToken = (db.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const effectiveTgChatId = (db.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  return {
    markupPercent: db.markupPercent,
    shopMarkupPercent: db.shopMarkupPercent,
    shopCustomDiscountPercent: db.shopCustomDiscountPercent,
    shopCustomDiscountName: db.shopCustomDiscountName,
    storeSheetScriptUrl: db.storeSheetScriptUrl || '',
    storeSheetLastPush: db.storeSheetLastPush || null,
    warehouseScriptUrl: db.warehouseScriptUrl,
    warehouseLastSync: db.warehouseLastSync,
    warehouseItemCount: db.warehouseItems.length,
    uniqueTradeApiUrl: db.uniqueTradeApiUrl,
    uniqueTradeLogin: db.uniqueTradeLogin,
    uniqueTradeHasKey: db.uniqueTradeApiKey.length > 0,
    uniqueTradeKeyMasked: maskSecret(db.uniqueTradeApiKey),
    uniqueTradeMode: db.uniqueTradeMode,
    autonovaAuthUrl: db.autonovaAuthUrl || 'https://autonovad.ua',
    autonovaCatalogUrl: db.autonovaCatalogUrl || 'https://autonovad.ua',
    autonovaLogin: db.autonovaLogin,
    autonovaHasPassword: db.autonovaPassword.length > 0,
    autonovaPasswordMasked: maskSecret(db.autonovaPassword),
    autonovaClientId: db.autonovaClientId,
    autotechnicsCsvCount: db.autotechnicsItems.length,
    autotechnicsCsvUpdatedAt: db.autotechnicsCsvUpdatedAt,
    autotechnicsCsvFilename: db.autotechnicsCsvFilename,
    laximoApiUrl: db.laximoApiUrl || '',
    laximoHasKey: Boolean(db.laximoApiKey && db.laximoApiKey.length > 0),
    laximoKeyMasked: maskSecret(db.laximoApiKey || ''),
    googleOAuthClientId: (db.googleOAuthClientId || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim(),
    telegramHasToken: effectiveTgToken.length > 0,
    telegramTokenMasked: maskSecret(effectiveTgToken),
    telegramChatId: effectiveTgChatId,
    storefront: db.storefront,
    currentAdminAccount: {
      id: actor.id,
      displayName: actor.displayName,
      login: actor.login,
    },
    customersCount: db.customers.length,
  };
}

export function updateOrderStatus(orderId: string, status: OrderStatus): AdminOrder | null {
  const db = getDb();
  const allowed: OrderStatus[] = [
    'awaiting_payment',
    'new',
    'processing',
    'shipped',
    'completed',
    'cancelled',
  ];
  if (!allowed.includes(status)) return null;
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return null;
  order.status = status;
  saveDb(db);
  return order;
}

export function deleteOrder(orderId: string): AdminOrder | null {
  const db = getDb();
  const idx = db.orders.findIndex((o) => o.id === orderId);
  if (idx === -1) return null;
  const [removed] = db.orders.splice(idx, 1);
  saveDb(db);
  return removed;
}

export function getSitemapProductEntries(): Array<{ id: string; sku: string; updatedAt: string }> {
  const db = getDb();
  const today = new Date().toISOString().split('T')[0];
  const wh = db.warehouseItems.filter(
    (r) => r.stock > 0 && calculateRetailPrice(r, db.markupPercent) > 0
  );
  const covered = new Set(wh.map(dedupeKey));
  const csv = db.autotechnicsItems.filter(
    (r) => r.stock > 0 && r.wholesalePrice > 0 && !covered.has(dedupeKey(r))
  );
  return [...wh, ...csv].map((r) => ({ id: r.id, sku: r.sku, updatedAt: today }));
}

export type { PartSource };
