import {
  CATEGORIES,
  type CategoryId,
  type CreateOrderPayload,
  type OrderStatus,
} from '../../src/types';
import { WAREHOUSE_GROUP_ORDER, type WarehouseGroupId } from '../../src/utils/dynamicCatalog';
import {
  AUTONOVA_AUTH,
  AUTONOVA_BASE,
  UTR_BASE,
  parseAutotechnicsCsv,
  pushToStoreSheet,
  saveSettingsToStoreSheet,
  saveWarehouseToStoreSheet,
  sendTelegramAdminNotification,
  syncWarehouseFromAppsScript,
  testAutonovaConnection,
  testUniqueTradeConnection,
  validateExternalUrl,
} from '../integrations';
import {
  applyStoredPhotosToSyncedWarehouse,
  authenticateAdminAsync,
  buildPersistedSettingsSnapshot,
  clearManualPrices,
  createOrder,
  createStoBooking,
  deleteOrder,
  getActiveWarehouseGroups,
  getAdminSettingsResponse,
  getAdminWarehouseItems,
  getCustomerOrders,
  getCustomerProfilePublic,
  getDb,
  getManualPricesMap,
  getPublicProductById,
  getPublicProductPhotos,
  getPublicWarehouseProducts,
  getSheetSafeProductPhotos,
  getSheetSafeWarehouseItems,
  getSheetSafeWarehousePhotos,
  getSitemapProductEntries,
  loginCustomer,
  loginOrRegisterGoogleCustomer,
  registerCustomer,
  resolveTelegramCredentials,
  saveDb,
  searchCatalog,
  setWarehouseItemManualPrice,
  setWarehouseItemPhoto,
  syncStoreSettingsFromSheetIfNeeded,
  updateAdminAccountCredentials,
  updateCustomerProfile,
  updateOrderStatus,
  verifyAdminToken,
  verifyCustomerToken,
} from '../store';
import { decodeVinAsync, isLikelyVin } from '../vin';
import {
  getHeader,
  getQueryString,
  parseRequestUrl,
  readJsonBody,
  sendJson,
  sendText,
  type VercelRequest,
  type VercelResponse,
} from './_http';

function isSafeDisplayUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 520_000) return false;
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

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Single consolidated pure-Node Vercel Serverless Function dispatcher.
 * Bundled via esbuild into api/index.js with zero Express, zero Vite,
 * zero external npm packages, and zero filesystem writes.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const url = parseRequestUrl(req);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = (req.method || 'GET').toUpperCase();
    const authHeader = getHeader(req, 'authorization');

    if (method === 'GET' && pathname === '/robots.txt') {
      const body = [
        'User-agent: *',
        'Allow: /',
        'Disallow: /admin',
        'Disallow: /api/admin/',
        `Sitemap: ${url.origin}/sitemap.xml`,
        '',
      ].join('\n');
      sendText(res, 200, 'text/plain; charset=utf-8', body);
      return;
    }

    if (method === 'GET' && pathname === '/sitemap.xml') {
      const today = new Date().toISOString().split('T')[0];
      const urls = [
        { loc: `${url.origin}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
        ...CATEGORIES.map((cat) => ({
          loc: `${url.origin}/?category=${encodeURIComponent(cat.slug)}`,
          lastmod: today,
          changefreq: 'daily',
          priority: '0.9',
        })),
        ...getSitemapProductEntries().map((item) => ({
          loc: `${url.origin}/?product=${encodeURIComponent(item.id)}`,
          lastmod: item.updatedAt,
          changefreq: 'weekly',
          priority: '0.7',
        })),
      ];
      const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls.map(
          (u) =>
            `  <url><loc>${escapeXml(u.loc)}</loc><lastmod>${escapeXml(u.lastmod)}</lastmod><changefreq>${escapeXml(u.changefreq)}</changefreq><priority>${escapeXml(u.priority)}</priority></url>`
        ),
        '</urlset>',
      ].join('\n');
      sendText(res, 200, 'application/xml; charset=utf-8', xml);
      return;
    }

    if (method === 'GET' && (pathname === '/api/health' || pathname === '/api')) {
      sendJson(res, 200, { ok: true, runtime: 'vercel-serverless' });
      return;
    }

    if (method === 'GET' && pathname === '/api/config') {
      await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
      const db = getDb();
      const { groups, totalInStock } = getActiveWarehouseGroups();
      sendJson(res, 200, {
        storefront: db.storefront,
        categories: CATEGORIES,
        activeGroups: groups,
        warehouseTotalInStock: totalInStock,
        warehouseLastSync: db.warehouseLastSync || null,
        productPhotos: getPublicProductPhotos(),
        manualPrices: getManualPricesMap(),
        googleOAuthClientId: (db.googleOAuthClientId || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim(),
        laximoCatalogConfigured: Boolean(db.laximoApiUrl && db.laximoApiKey),
      });
      return;
    }

    if ((method === 'GET' || method === 'POST') && pathname === '/api/search') {
      let rawQuery = '';
      let rawCat = 'all';
      let rawGroup = 'all';
      let rawMake = '';
      let rawModel = '';

      if (method === 'POST') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { success: false, error: bodyResult.error });
          return;
        }
        const b = bodyResult.data;
        rawQuery =
          (typeof b.query === 'string' && b.query) ||
          (typeof b.q === 'string' && b.q) ||
          (typeof b.article === 'string' && b.article) ||
          (typeof b.vin === 'string' && b.vin) ||
          '';
        rawCat = typeof b.category === 'string' ? b.category : 'all';
        rawGroup = typeof b.group === 'string' ? b.group : 'all';
        rawMake =
          (typeof b.make === 'string' && b.make) ||
          (typeof b.vehicleMake === 'string' && b.vehicleMake) ||
          '';
        rawModel =
          (typeof b.model === 'string' && b.model) ||
          (typeof b.vehicleModel === 'string' && b.vehicleModel) ||
          '';
      } else {
        rawQuery =
          getQueryString(req, url, 'q') ||
          getQueryString(req, url, 'query') ||
          getQueryString(req, url, 'article') ||
          getQueryString(req, url, 'vin') ||
          '';
        rawCat = getQueryString(req, url, 'category') || 'all';
        rawGroup = getQueryString(req, url, 'group') || 'all';
        rawMake =
          getQueryString(req, url, 'make') ||
          getQueryString(req, url, 'vehicleMake') ||
          '';
        rawModel =
          getQueryString(req, url, 'model') ||
          getQueryString(req, url, 'vehicleModel') ||
          '';
      }

      const q = rawQuery.slice(0, 120);
      const validCat = CATEGORIES.some((c) => c.id === rawCat)
        ? (rawCat as CategoryId)
        : rawCat === 'all'
          ? 'all'
          : (CATEGORIES.find((c) => c.slug === rawCat)?.id ?? 'all');
      const validGroup =
        rawGroup !== 'all' && WAREHOUSE_GROUP_ORDER.includes(rawGroup as WarehouseGroupId)
          ? (rawGroup as WarehouseGroupId)
          : 'all';

      const result = await searchCatalog({
        query: q,
        categoryId: validCat,
        group: validGroup,
        vehicleMake: rawMake.slice(0, 60),
        vehicleModel: rawModel.slice(0, 60),
      });
      sendJson(res, 200, { success: true, ...result });
      return;
    }

    if (method === 'GET' && pathname === '/api/vin/decode') {
      const rawVin = getQueryString(req, url, 'vin').slice(0, 40);
      if (!isLikelyVin(rawVin)) {
        sendJson(res, 400, {
          error: 'VIN-код має містити рівно 17 латинських символів або цифр (без літер I, O, Q).',
        });
        return;
      }
      const vinInfo = await decodeVinAsync(rawVin);
      sendJson(res, 200, { vinInfo });
      return;
    }

    if (method === 'GET' && pathname.startsWith('/api/products/')) {
      const id = decodeURIComponent(pathname.slice('/api/products/'.length));
      const product = await getPublicProductById(id);
      if (!product) {
        sendJson(res, 404, { error: 'Товар не знайдено.' });
        return;
      }
      sendJson(res, 200, { product });
      return;
    }

    // Customer auth & cabinet routes
    if (method === 'POST' && pathname === '/api/customer/register') {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const b = bodyResult.data;
      const result = await registerCustomer({
        firstName: typeof b.firstName === 'string' ? b.firstName : '',
        lastName: typeof b.lastName === 'string' ? b.lastName : '',
        phone: typeof b.phone === 'string' ? b.phone : '',
        password: typeof b.password === 'string' ? b.password : '',
      });
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return;
      }
      sendJson(res, 201, { token: result.token, customer: result.customer, orders: [] });
      return;
    }

    if (method === 'POST' && pathname === '/api/customer/login') {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const b = bodyResult.data;
      const result = loginCustomer({
        phone: typeof b.phone === 'string' ? b.phone : '',
        password: typeof b.password === 'string' ? b.password : '',
      });
      if (!result.ok) {
        sendJson(res, 401, { error: result.error });
        return;
      }
      sendJson(res, 200, {
        token: result.token,
        customer: result.customer,
        orders: getCustomerOrders(result.customer.id),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/customer/google') {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const b = bodyResult.data;
      const result = await loginOrRegisterGoogleCustomer({
        credential: typeof b.credential === 'string' ? b.credential : '',
      });
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return;
      }
      sendJson(res, 200, {
        token: result.token,
        customer: result.customer,
        orders: getCustomerOrders(result.customer.id),
        isNew: result.isNew,
      });
      return;
    }

    if (method === 'GET' && pathname === '/api/customer/me') {
      const customer = verifyCustomerToken(authHeader);
      if (!customer) {
        sendJson(res, 401, { error: 'Необхідний вхід у кабінет покупця.' });
        return;
      }
      sendJson(res, 200, {
        customer: getCustomerProfilePublic(customer),
        orders: getCustomerOrders(customer.id),
      });
      return;
    }

    if (method === 'PUT' && pathname === '/api/customer/profile') {
      const customer = verifyCustomerToken(authHeader);
      if (!customer) {
        sendJson(res, 401, { error: 'Необхідний вхід у кабінет покупця.' });
        return;
      }
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const result = await updateCustomerProfile(customer.id, bodyResult.data);
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return;
      }
      sendJson(res, 200, {
        customer: result.customer,
        ...(result.token ? { token: result.token } : {}),
        sheetSynced: result.sheetSynced,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sto-booking') {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const b = bodyResult.data;
      const result = await createStoBooking({
        name: typeof b.name === 'string' ? b.name : '',
        phone: typeof b.phone === 'string' ? b.phone : '',
        vehicle: typeof b.vehicle === 'string' ? b.vehicle : '',
        preferredDate: typeof b.preferredDate === 'string' ? b.preferredDate : '',
        comment: typeof b.comment === 'string' ? b.comment : '',
      });
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return;
      }
      sendJson(res, 201, {
        ok: true,
        bookingId: result.bookingId,
        telegramSent: result.telegramSent,
        sheetSynced: result.sheetSynced,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/orders') {
      const customer = verifyCustomerToken(authHeader);
      if (!customer) {
        sendJson(res, 401, {
          error: 'Для оформлення замовлення увійдіть або швидко зареєструйтесь у Кошику.',
        });
        return;
      }
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { error: bodyResult.error });
        return;
      }
      const result = await createOrder(bodyResult.data as unknown as CreateOrderPayload, customer);
      if (!result.ok) {
        sendJson(res, 400, { error: result.error });
        return;
      }
      sendJson(res, 201, {
        order: result.order,
        customer: result.updatedCustomer,
        orders: getCustomerOrders(customer.id),
      });
      return;
    }

    // Admin login
    if (method === 'POST' && pathname === '/api/admin/login') {
      const bodyResult = await readJsonBody(req);
      if (!bodyResult.ok) {
        sendJson(res, bodyResult.status, { success: false, error: bodyResult.error });
        return;
      }
      const login = typeof bodyResult.data.login === 'string' ? bodyResult.data.login : '';
      const password = typeof bodyResult.data.password === 'string' ? bodyResult.data.password : '';
      const result = await authenticateAdminAsync(login, password);
      if (!result.ok) {
        sendJson(res, 401, { success: false, error: result.error });
        return;
      }
      sendJson(res, 200, {
        success: true,
        token: result.token,
        admin: result.admin,
        settings: getAdminSettingsResponse(result.admin.id),
      });
      return;
    }

    // Protected admin routes
    if (pathname.startsWith('/api/admin/')) {
      const admin = verifyAdminToken(authHeader);
      if (!admin) {
        sendJson(res, 401, { success: false, error: 'Необхідна авторизація адміністратора.' });
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/orders') {
        sendJson(res, 200, { orders: getDb().orders });
        return;
      }

      if (pathname.startsWith('/api/admin/orders/')) {
        const orderId = decodeURIComponent(pathname.slice('/api/admin/orders/'.length)).trim();
        if (method === 'PATCH') {
          const bodyResult = await readJsonBody(req);
          if (!bodyResult.ok) {
            sendJson(res, bodyResult.status, { error: bodyResult.error });
            return;
          }
          const status =
            typeof bodyResult.data.status === 'string'
              ? (bodyResult.data.status as OrderStatus)
              : 'awaiting_payment';
          const updated = updateOrderStatus(orderId, status);
          if (!updated) {
            sendJson(res, 404, { error: 'Замовлення не знайдено або некоректний статус.' });
            return;
          }
          sendJson(res, 200, { order: updated });
          return;
        }
        if (method === 'DELETE') {
          if (!orderId || orderId.length > 120) {
            sendJson(res, 400, { error: 'Некоректний ідентифікатор замовлення.' });
            return;
          }
          const removed = deleteOrder(orderId);
          if (!removed) {
            sendJson(res, 404, { error: 'Замовлення не знайдено.' });
            return;
          }
          sendJson(res, 200, { ok: true, deletedId: removed.id, deletedNumber: removed.number });
          return;
        }
      }

      if (method === 'GET' && pathname === '/api/admin/settings') {
        await syncStoreSettingsFromSheetIfNeeded(true).catch(() => {});
        sendJson(res, 200, { settings: getAdminSettingsResponse(admin.id) });
        return;
      }

      if (method === 'PUT' && pathname === '/api/admin/settings') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const db = getDb();
        const body = bodyResult.data;

        if (body.markupPercent !== undefined) {
          const m = Number(body.markupPercent);
          if (!Number.isFinite(m) || m < 0 || m > 500) {
            sendJson(res, 400, { error: 'Націнка має бути числом від 0% до 500%.' });
            return;
          }
          db.markupPercent = Math.round(m * 10) / 10;
        }

        if (body.shopMarkupPercent !== undefined) {
          const sm = Number(body.shopMarkupPercent);
          if (!Number.isFinite(sm) || sm < -90 || sm > 500) {
            sendJson(res, 400, { error: 'Корекція цін магазину має бути числом від -90% до +500%.' });
            return;
          }
          db.shopMarkupPercent = Math.round(sm * 10) / 10;
        }

        if (body.shopCustomDiscountPercent !== undefined) {
          const cd = Number(body.shopCustomDiscountPercent);
          if (!Number.isFinite(cd) || cd < 0 || cd >= 100) {
            sendJson(res, 400, { error: 'Власна акційна знижка магазину має бути від 0% до 99%.' });
            return;
          }
          db.shopCustomDiscountPercent = Math.round(cd * 10) / 10;
        }

        if (typeof body.shopCustomDiscountName === 'string') {
          db.shopCustomDiscountName = body.shopCustomDiscountName.trim().slice(0, 80);
        }

        const urlFields: Array<[keyof typeof db, string, string]> = [
          ['storeSheetScriptUrl', 'URL Google Таблиці магазину', ''],
          ['warehouseScriptUrl', 'URL Складу СТО', ''],
          ['uniqueTradeApiUrl', 'URL API Юнік Трейд', ''],
          ['autonovaAuthUrl', 'URL авторизації АвтоНова-Д', 'https://autonovad.ua'],
          ['autonovaCatalogUrl', 'URL каталогу АвтоНова-Д', 'https://autonovad.ua'],
        ];
        for (const [field, label, fallback] of urlFields) {
          if (typeof body[field] === 'string') {
            const trimmed = (body[field] as string).trim();
            if (trimmed) {
              const check = validateExternalUrl(trimmed);
              if (!check.ok) {
                sendJson(res, 400, { error: `${label}: ${check.error}` });
                return;
              }
            }
            (db as unknown as Record<string, unknown>)[field] = trimmed || fallback;
          }
        }

        if (typeof body.uniqueTradeLogin === 'string')
          db.uniqueTradeLogin = body.uniqueTradeLogin.trim().slice(0, 120);
        if (body.uniqueTradeMode === 'demo' || body.uniqueTradeMode === 'live')
          db.uniqueTradeMode = body.uniqueTradeMode;
        if (typeof body.uniqueTradeApiKey === 'string' && body.uniqueTradeApiKey.trim() !== '') {
          db.uniqueTradeApiKey = body.uniqueTradeApiKey.trim();
        } else if (body.clearUniqueTradeKey === true) {
          db.uniqueTradeApiKey = '';
        }
        if (typeof body.autonovaLogin === 'string')
          db.autonovaLogin = body.autonovaLogin.trim().slice(0, 120);
        if (typeof body.autonovaClientId === 'string')
          db.autonovaClientId = body.autonovaClientId.trim().slice(0, 120);
        if (typeof body.autonovaPassword === 'string' && body.autonovaPassword.trim() !== '') {
          db.autonovaPassword = body.autonovaPassword.trim();
        } else if (body.clearAutonovaPassword === true) {
          db.autonovaPassword = '';
        }
        if (typeof body.googleOAuthClientId === 'string') {
          db.googleOAuthClientId = body.googleOAuthClientId.trim().slice(0, 200);
        }
        if (typeof body.telegramBotToken === 'string' && body.telegramBotToken.trim() !== '') {
          db.telegramBotToken = body.telegramBotToken.trim().slice(0, 200);
        } else if (body.clearTelegramToken === true) {
          db.telegramBotToken = '';
        }
        if (typeof body.telegramChatId === 'string') {
          db.telegramChatId = body.telegramChatId.trim().slice(0, 200);
        }
        if (typeof body.laximoApiUrl === 'string') {
          const trimmed = body.laximoApiUrl.trim();
          if (trimmed) {
            const check = validateExternalUrl(trimmed);
            if (!check.ok) {
              sendJson(res, 400, {
                error: `URL API каталогу схем (Laximo / Parts-Catalogs): ${check.error}`,
              });
              return;
            }
          }
          db.laximoApiUrl = trimmed;
        }
        if (typeof body.laximoApiKey === 'string' && body.laximoApiKey.trim() !== '') {
          db.laximoApiKey = body.laximoApiKey.trim();
        } else if (body.clearLaximoKey === true) {
          db.laximoApiKey = '';
        }

        if (body.storefront && typeof body.storefront === 'object') {
          const sf = body.storefront as Record<string, unknown>;
          const logoUrl = typeof sf.logoUrl === 'string' ? sf.logoUrl.trim() : db.storefront.logoUrl;
          if (!isSafeDisplayUrl(logoUrl)) {
            sendJson(res, 400, { error: 'Небезпечний або некоректний URL логотипа.' });
            return;
          }
          db.storefront = {
            storeName:
              typeof sf.storeName === 'string' && sf.storeName.trim()
                ? sf.storeName.trim().slice(0, 60)
                : db.storefront.storeName,
            shortLogo:
              typeof sf.shortLogo === 'string' && sf.shortLogo.trim()
                ? sf.shortLogo.trim().slice(0, 8).toUpperCase()
                : db.storefront.shortLogo,
            logoUrl,
            phonePrimary:
              typeof sf.phonePrimary === 'string'
                ? sf.phonePrimary.trim().slice(0, 40)
                : db.storefront.phonePrimary,
            phoneSecondary:
              typeof sf.phoneSecondary === 'string'
                ? sf.phoneSecondary.trim().slice(0, 40)
                : db.storefront.phoneSecondary,
            email:
              typeof sf.email === 'string' ? sf.email.trim().slice(0, 80) : db.storefront.email,
            city: typeof sf.city === 'string' ? sf.city.trim().slice(0, 60) : db.storefront.city,
            pickupAddress:
              typeof sf.pickupAddress === 'string'
                ? sf.pickupAddress.trim().slice(0, 180)
                : db.storefront.pickupAddress,
            workHours:
              typeof sf.workHours === 'string'
                ? sf.workHours.trim().slice(0, 120)
                : db.storefront.workHours,
            ibanRecipient:
              typeof sf.ibanRecipient === 'string'
                ? sf.ibanRecipient.trim().slice(0, 120)
                : db.storefront.ibanRecipient,
            ibanCode:
              typeof sf.ibanCode === 'string'
                ? sf.ibanCode.trim().slice(0, 40)
                : db.storefront.ibanCode,
            ibanEdrpou:
              typeof sf.ibanEdrpou === 'string'
                ? sf.ibanEdrpou.trim().slice(0, 20)
                : db.storefront.ibanEdrpou,
            heroTitle:
              typeof sf.heroTitle === 'string' && sf.heroTitle.trim()
                ? sf.heroTitle.trim().slice(0, 140)
                : db.storefront.heroTitle,
            heroSubtitle:
              typeof sf.heroSubtitle === 'string'
                ? sf.heroSubtitle.trim().slice(0, 260)
                : db.storefront.heroSubtitle,
            heroCta:
              typeof sf.heroCta === 'string' && sf.heroCta.trim()
                ? sf.heroCta.trim().slice(0, 40)
                : db.storefront.heroCta,
          };
        }

        saveDb(db);
        let sheetSynced = false;
        if (db.storeSheetScriptUrl) {
          const snapshot = buildPersistedSettingsSnapshot({ includeAdminAccounts: false });
          const [saveRes] = await Promise.all([
            saveSettingsToStoreSheet(db.storeSheetScriptUrl, snapshot).catch(() => ({ ok: false as const })),
            pushToStoreSheet(db.storeSheetScriptUrl, {
              action: 'settings_updated',
              data: {
                tab: 'Налаштування',
                storeName: db.storefront.storeName,
                logoUrl: db.storefront.logoUrl.length <= 45_000 ? db.storefront.logoUrl : '',
                phonePrimary: db.storefront.phonePrimary,
                email: db.storefront.email,
                workHours: db.storefront.workHours,
                markupPercent: db.markupPercent,
                shopMarkupPercent: db.shopMarkupPercent,
                shopCustomDiscountPercent: db.shopCustomDiscountPercent,
                shopCustomDiscountName: db.shopCustomDiscountName,
                googleOAuthClientId: (db.googleOAuthClientId || '').trim(),
                telegramChatId: (db.telegramChatId || '').trim(),
                productPhotos: getSheetSafeProductPhotos(),
              },
            }).catch(() => ({ ok: false as const })),
          ]);
          sheetSynced = saveRes.ok;
          if (sheetSynced) {
            db.storeSheetLastPush = new Date().toISOString();
            saveDb(db);
          }
        }
        sendJson(res, 200, {
          settings: getAdminSettingsResponse(admin.id),
          sheetSynced,
          publicWarehouseItems: getPublicWarehouseProducts(),
          warehouseItems: getAdminWarehouseItems(),
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/test-unique-trade') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { ok: false, error: bodyResult.error });
          return;
        }
        const db = getDb();
        const b = bodyResult.data;
        const apiUrl =
          typeof b.apiUrl === 'string' && b.apiUrl.trim()
            ? b.apiUrl.trim()
            : db.uniqueTradeApiUrl || UTR_BASE;
        const login =
          typeof b.login === 'string' && b.login.trim() ? b.login.trim() : db.uniqueTradeLogin;
        const apiKey =
          typeof b.apiKey === 'string' && b.apiKey.trim() ? b.apiKey.trim() : db.uniqueTradeApiKey;
        const query =
          typeof b.query === 'string' && b.query.trim() ? b.query.trim().slice(0, 60) : 'VKM31271';
        const markup =
          typeof b.markupPercent === 'number' && Number.isFinite(b.markupPercent) && b.markupPercent >= 0
            ? b.markupPercent
            : db.markupPercent;

        const diag = await testUniqueTradeConnection({ apiUrl, login, apiKey, query });
        if (!diag.ok) {
          sendJson(res, 502, {
            ok: false,
            error: diag.error || 'Помилка перевірки зʼєднання з Юнік Трейд.',
            authStatus: diag.authStatus,
            endpointUsed: diag.endpointUsed,
            totalRows: diag.totalRows,
            inStockCount: 0,
          });
          return;
        }

        const sample = diag.items[0];
        const samplePrice = sample ? Math.round(sample.wholesalePrice * (1 + Math.max(0, markup) / 100)) : 0;
        sendJson(res, 200, {
          ok: true,
          query,
          totalRows: diag.totalRows,
          inStockCount: diag.inStockCount,
          endpointUsed: diag.endpointUsed,
          sample: sample
            ? {
                brand: sample.brand,
                sku: sample.sku,
                title: sample.title,
                wholesalePrice: sample.wholesalePrice,
                retailPrice: samplePrice,
                stock: sample.stock,
              }
            : null,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/test-autonova') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { ok: false, error: bodyResult.error });
          return;
        }
        const db = getDb();
        const b = bodyResult.data;
        const authUrl =
          typeof b.authUrl === 'string' && b.authUrl.trim()
            ? b.authUrl.trim()
            : db.autonovaAuthUrl || AUTONOVA_AUTH;
        const catalogUrl =
          typeof b.catalogUrl === 'string' && b.catalogUrl.trim()
            ? b.catalogUrl.trim()
            : db.autonovaCatalogUrl || AUTONOVA_BASE;
        const login =
          typeof b.login === 'string' && b.login.trim() ? b.login.trim() : db.autonovaLogin;
        const password =
          typeof b.password === 'string' && b.password.trim()
            ? b.password.trim()
            : db.autonovaPassword;
        const clientId =
          typeof b.clientId === 'string' && b.clientId.trim()
            ? b.clientId.trim()
            : db.autonovaClientId;
        const query =
          typeof b.query === 'string' && b.query.trim() ? b.query.trim().slice(0, 60) : '06A115561B';
        const markup =
          typeof b.markupPercent === 'number' && Number.isFinite(b.markupPercent) && b.markupPercent >= 0
            ? b.markupPercent
            : db.markupPercent;

        const diag = await testAutonovaConnection({
          authUrl,
          catalogUrl,
          login,
          password,
          clientId,
          query,
        });

        if (!diag.ok) {
          sendJson(res, 502, {
            ok: false,
            apiVersion: diag.apiVersion || 'v6',
            query,
            error: diag.error || 'Помилка перевірки зʼєднання з АвтоНова-Д.',
            authStatus: diag.authStatus,
            catalogStatus: diag.catalogStatus ?? 0,
            catalogCount: diag.catalogCount,
            priceStatuses: diag.priceStatuses,
            priceResponseNote: diag.priceResponseNote,
            uniqueAnaloguesCount: diag.uniqueAnaloguesCount ?? 0,
            inStockCount: 0,
          });
          return;
        }

        const sample = diag.items[0];
        const samplePrice = sample ? Math.round(sample.wholesalePrice * (1 + Math.max(0, markup) / 100)) : 0;
        sendJson(res, 200, {
          ok: true,
          apiVersion: diag.apiVersion || 'v6',
          query,
          authStatus: diag.authStatus,
          catalogStatus: diag.catalogStatus ?? 200,
          catalogCount: diag.catalogCount,
          priceStatuses: diag.priceStatuses,
          priceResponseNote: diag.priceResponseNote,
          uniqueAnaloguesCount: diag.uniqueAnaloguesCount ?? 0,
          ...(diag.rawPricePreview ? { rawPricePreview: diag.rawPricePreview } : {}),
          inStockCount: diag.inStockCount,
          sample: sample
            ? {
                brand: sample.brand,
                sku: sample.sku,
                title: sample.title,
                wholesalePrice: sample.wholesalePrice,
                retailPrice: samplePrice,
                stock: sample.stock,
                deliveryDaysMin: sample.deliveryDaysMin,
              }
            : null,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/test-telegram') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { ok: false, error: bodyResult.error });
          return;
        }
        const b = bodyResult.data;
        const saved = resolveTelegramCredentials();
        const botToken =
          typeof b.botToken === 'string' && b.botToken.trim() ? b.botToken.trim() : saved.botToken;
        const chatId =
          typeof b.chatId === 'string' && b.chatId.trim() ? b.chatId.trim() : saved.chatId;

        if (!botToken) {
          sendJson(res, 400, {
            ok: false,
            error: 'Введіть Telegram Bot Token або збережіть його спочатку.',
          });
          return;
        }
        if (!chatId) {
          sendJson(res, 400, {
            ok: false,
            error: 'Введіть Telegram Chat ID (наприклад, -5377721016).',
          });
          return;
        }

        const result = await sendTelegramAdminNotification(
          [
            '✅ Тестове повідомлення від Car Dream Custom (CDC)',
            `👤 Перевірив: ${admin.displayName || 'Адміністратор'}`,
            `🕒 Час: ${new Date().toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' })}`,
            'Сповіщення про нові замовлення та записи на СТО підключено успішно!',
          ],
          { botToken, chatId, timeoutMs: 6500 }
        );

        if (!result.ok) {
          sendJson(res, result.skipped ? 400 : 502, {
            ok: false,
            error: result.error || 'Не вдалося надіслати тестове повідомлення в Telegram.',
          });
          return;
        }

        sendJson(res, 200, {
          ok: true,
          sentCount: result.sentCount || 1,
          failedCount: result.failedCount || 0,
          ...(result.error ? { warning: result.error } : {}),
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/test-store-sheet') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const db = getDb();
        const overrideUrl =
          typeof bodyResult.data.scriptUrl === 'string' ? bodyResult.data.scriptUrl.trim() : '';
        const targetUrl = overrideUrl || db.storeSheetScriptUrl;
        if (!targetUrl) {
          sendJson(res, 400, { error: 'Вкажіть URL Google Apps Script для Таблиці магазину.' });
          return;
        }
        const result = await pushToStoreSheet(targetUrl, {
          action: 'test_ping',
          data: { customersCount: db.customers.length, ordersCount: db.orders.length },
        });
        if (!result.ok) {
          sendJson(res, 502, { error: result.error });
          return;
        }
        db.storeSheetScriptUrl = targetUrl;
        db.storeSheetLastPush = new Date().toISOString();
        saveDb(db);
        sendJson(res, 200, { ok: true, settings: getAdminSettingsResponse(admin.id) });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/sync-warehouse') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const db = getDb();
        const overrideUrl =
          typeof bodyResult.data.scriptUrl === 'string' ? bodyResult.data.scriptUrl.trim() : '';
        const targetUrl = overrideUrl || db.warehouseScriptUrl;
        if (!targetUrl) {
          sendJson(res, 400, { error: 'Вкажіть URL Google Apps Script для Складу СТО.' });
          return;
        }
        const check = validateExternalUrl(targetUrl);
        if (!check.ok) {
          sendJson(res, 400, { error: check.error });
          return;
        }
        try {
          const items = await syncWarehouseFromAppsScript(targetUrl);
          if (items.length === 0) {
            sendJson(res, 422, {
              error: 'Google Apps Script повернув 0 позицій із ціною > 0.',
            });
            return;
          }
          db.warehouseScriptUrl = targetUrl;
          db.warehouseItems = applyStoredPhotosToSyncedWarehouse(items, db.warehousePhotos);
          db.warehouseLastSync = new Date().toISOString();
          const hadManualPrices = Object.keys(db.manualPrices || {}).length > 0;
          clearManualPrices();
          saveDb(db);
          let sheetSaved = false;
          if (db.storeSheetScriptUrl) {
            const safeItems = getSheetSafeWarehouseItems(db.warehouseItems);
            const snapshot = buildPersistedSettingsSnapshot({
              includeAdminAccounts: false,
              includeWarehouse: true,
            });
            const [whRes] = await Promise.all([
              saveWarehouseToStoreSheet(
                db.storeSheetScriptUrl,
                safeItems,
                db.warehouseLastSync
              ).catch(() => ({ ok: false as const })),
              saveSettingsToStoreSheet(db.storeSheetScriptUrl, snapshot).catch(() => ({
                ok: false as const,
              })),
            ]);
            sheetSaved = whRes.ok;
          }
          const inStockCount = db.warehouseItems.filter((i) => i.stock > 0).length;
          const clearedNote = hadManualPrices ? ', тимчасові ручні ціни очищено' : '';
          sendJson(res, 200, {
            syncedCount: db.warehouseItems.length,
            inStockCount,
            warehouseLastSync: db.warehouseLastSync,
            sheetSaved,
            manualPrices: {},
            warehouseItems: getAdminWarehouseItems(),
            publicWarehouseItems: getPublicWarehouseProducts(),
            message: sheetSaved
              ? `Успішно синхронізовано ${inStockCount} позицій зі Складу СТО та збережено в Google Таблиці магазину${clearedNote}`
              : `Успішно синхронізовано ${inStockCount} позицій зі Складу СТО (збережено прикріплені фото${clearedNote})`,
            settings: getAdminSettingsResponse(admin.id),
          });
        } catch {
          sendJson(res, 502, {
            error:
              'Не вдалося отримати дані зі Складу СТО. Переконайтеся, що веб-додаток опубліковано з доступом «Усі користувачі».',
          });
        }
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/warehouse-items') {
        await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
        sendJson(res, 200, {
          items: getAdminWarehouseItems(),
          warehouseLastSync: getDb().warehouseLastSync || null,
          productPhotos: getPublicProductPhotos(),
          manualPrices: getManualPricesMap(),
        });
        return;
      }

      if (method === 'PUT' && pathname === '/api/admin/warehouse-price') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const b = bodyResult.data;
        const id = typeof b.id === 'string' ? b.id.trim() : '';
        const sku = typeof b.sku === 'string' ? b.sku.trim() : '';
        const rawPrice = b.price;
        let parsedPrice: number | null = null;
        if (rawPrice !== null && rawPrice !== undefined && String(rawPrice).trim() !== '') {
          const normalized =
            typeof rawPrice === 'number'
              ? rawPrice
              : Number(String(rawPrice).replace(/\s+/g, '').replace(',', '.'));
          if (!Number.isFinite(normalized) || normalized < 0) {
            sendJson(res, 400, { error: 'Вкажіть коректну ціну в гривнях.' });
            return;
          }
          parsedPrice = normalized > 0 ? normalized : null;
        }

        const result = setWarehouseItemManualPrice({ id, sku, price: parsedPrice });
        if (!result.ok) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        const db = getDb();
        let sheetSynced = false;
        if (db.storeSheetScriptUrl) {
          const snapshot = buildPersistedSettingsSnapshot({ includeAdminAccounts: false });
          const saveRes = await saveSettingsToStoreSheet(db.storeSheetScriptUrl, snapshot).catch(
            () => ({ ok: false as const })
          );
          sheetSynced = saveRes.ok;
        }
        sendJson(res, 200, {
          items: result.items,
          publicWarehouseItems: result.publicWarehouseItems,
          manualPrices: result.manualPrices,
          sheetSynced,
        });
        return;
      }

      if (method === 'PUT' && pathname === '/api/admin/warehouse-photo') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const b = bodyResult.data;
        const result = setWarehouseItemPhoto({
          id: typeof b.id === 'string' ? b.id.trim() : '',
          sku: typeof b.sku === 'string' ? b.sku.trim() : '',
          photoUrl: typeof b.photoUrl === 'string' ? b.photoUrl : '',
        });
        if (!result.ok) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        const db = getDb();
        const productPhotos = getPublicProductPhotos();
        let sheetSynced = false;
        if (db.storeSheetScriptUrl) {
          const snapshot = buildPersistedSettingsSnapshot({ includeAdminAccounts: false });
          const [saveRes] = await Promise.all([
            saveSettingsToStoreSheet(db.storeSheetScriptUrl, snapshot).catch(() => ({ ok: false as const })),
            pushToStoreSheet(db.storeSheetScriptUrl, {
              action: 'settings_updated',
              data: {
                tab: 'Налаштування',
                storeName: db.storefront.storeName,
                phonePrimary: db.storefront.phonePrimary,
                email: db.storefront.email,
                workHours: db.storefront.workHours,
                markupPercent: db.markupPercent,
                productPhotos: getSheetSafeProductPhotos(),
                warehousePhotos: getSheetSafeWarehousePhotos(),
              },
            }).catch(() => ({ ok: false as const })),
          ]);
          sheetSynced = saveRes.ok;
        }
        sendJson(res, 200, { items: result.items, productPhotos, sheetSynced });
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/upload-csv') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const csvContent =
          typeof bodyResult.data.csvContent === 'string' ? bodyResult.data.csvContent : '';
        const filename =
          typeof bodyResult.data.filename === 'string'
            ? bodyResult.data.filename.trim().slice(0, 120)
            : 'autotechnics.csv';
        if (!csvContent.trim()) {
          sendJson(res, 400, { error: 'CSV-файл порожній.' });
          return;
        }
        const parsed = parseAutotechnicsCsv(csvContent);
        if (parsed.length === 0) {
          sendJson(res, 422, {
            error: 'Не вдалося розпізнати позиції з залишком > 0.',
          });
          return;
        }
        const db = getDb();
        db.autotechnicsItems = parsed;
        db.autotechnicsCsvUpdatedAt = new Date().toISOString();
        db.autotechnicsCsvFilename = filename;
        saveDb(db);
        sendJson(res, 200, {
          importedCount: parsed.length,
          settings: getAdminSettingsResponse(admin.id),
        });
        return;
      }

      if (method === 'DELETE' && pathname === '/api/admin/upload-csv') {
        const db = getDb();
        db.autotechnicsItems = [];
        db.autotechnicsCsvUpdatedAt = null;
        db.autotechnicsCsvFilename = null;
        saveDb(db);
        sendJson(res, 200, { settings: getAdminSettingsResponse(admin.id) });
        return;
      }

      if (method === 'GET' && pathname === '/api/admin/csv-template') {
        const sample = [
          'Артикул;OEM;Бренд;Назва;Закупка;Залишок;Строк',
          'GDB1550;1K0698151A;TRW;Колодки гальмівні передні;1180;14;2',
          'HU7008z;03L115562;MANN-FILTER;Фільтр масляний 2.0 TDI;295;32;1',
          '04465-02220;0446502220;Toyota;Колодки гальмівні передні Corolla;1640;5;3',
          'VKMA01259;03L198119F;SKF;Комплект ГРМ із помпою 2.0 TDI;4290;4;3',
        ].join('\n');
        sendText(res, 200, 'text/csv; charset=utf-8', `\uFEFF${sample}`, {
          'Content-Disposition': 'attachment; filename="autotechnics-template.csv"',
        });
        return;
      }

      if (
        (method === 'POST' && pathname === '/api/admin/profile') ||
        (method === 'PUT' && pathname === '/api/admin/accounts')
      ) {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          sendJson(res, bodyResult.status, { error: bodyResult.error });
          return;
        }
        const b = bodyResult.data;
        if (b.targetAccountId !== undefined && b.targetAccountId !== admin.id) {
          sendJson(res, 403, {
            error: 'Ви можете змінювати лише власний обліковий запис адміністратора.',
          });
          return;
        }
        const result = await updateAdminAccountCredentials({
          actingAdminId: admin.id,
          confirmPassword: typeof b.confirmPassword === 'string' ? b.confirmPassword : '',
          newLogin: typeof b.newLogin === 'string' ? b.newLogin : '',
          newPassword: typeof b.newPassword === 'string' ? b.newPassword : '',
          confirmNewPassword:
            typeof b.confirmNewPassword === 'string' ? b.confirmNewPassword : undefined,
        });
        if (!result.ok) {
          sendJson(res, 400, { error: result.error });
          return;
        }
        sendJson(res, 200, {
          token: result.token,
          admin: result.account,
          sheetSynced: result.sheetSynced,
          settings: getAdminSettingsResponse(admin.id),
        });
        return;
      }
    }

    sendJson(res, 404, { success: false, error: 'API-маршрут не знайдено.' });
  } catch (err) {
    console.error('[CDC Vercel api/index error]', err);
    sendJson(res, 500, { success: false, error: 'Тимчасова помилка сервера. Спробуйте ще раз.' });
  }
}
