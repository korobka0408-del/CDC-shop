import express, { type Request, type Response, type NextFunction } from 'express';
import {
  CATEGORIES,
  type AdminAccountPublic,
  type CategoryId,
  type CreateOrderPayload,
  type OrderStatus,
} from '../src/types';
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
} from './integrations';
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
} from './store';
import { decodeVinAsync, isLikelyVin } from './vin';
import { WAREHOUSE_GROUP_ORDER, type WarehouseGroupId } from '../src/utils/dynamicCatalog';

interface AdminRequest extends Request {
  admin?: AdminAccountPublic;
}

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

function getBaseUrl(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function requireAdmin(req: AdminRequest, res: Response, next: NextFunction) {
  const admin = verifyAdminToken(req.headers.authorization);
  if (!admin) {
    res.status(401).json({ error: 'Необхідна авторизація адміністратора.' });
    return;
  }
  req.admin = admin;
  next();
}

function wrapRouteHandler(fn: express.RequestHandler): express.RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = fn(req, res, next) as unknown;
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        (result as Promise<unknown>).catch((err: unknown) => {
          console.error('[CDC API route error]', req.method, req.path, err);
          if (!res.headersSent) {
            res.status(500).json({
              success: false,
              error: 'Тимчасова помилка сервера. Спробуйте ще раз.',
            });
          }
        });
      }
    } catch (err) {
      console.error('[CDC API route sync error]', req.method, req.path, err);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          error: 'Тимчасова помилка сервера. Спробуйте ще раз.',
        });
      }
    }
  };
}

export function createApiRouter() {
  const router = express.Router();

  // Wrap every registered handler so Express 4 never crashes on sync or async throws
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = router[method].bind(router);
    (router as unknown as Record<string, (...args: unknown[]) => express.Router>)[method] = (
      routePath: unknown,
      ...handlers: unknown[]
    ) => {
      const wrapped = handlers.map((h) =>
        typeof h === 'function' ? wrapRouteHandler(h as express.RequestHandler) : h
      );
      return orig(routePath as string, ...(wrapped as express.RequestHandler[]));
    };
  }

  // Dynamic robots.txt for custom domain SEO readiness on Vercel
  router.get('/robots.txt', (req, res) => {
    const base = getBaseUrl(req);
    const body = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /api/admin/',
      `Sitemap: ${base}/sitemap.xml`,
      '',
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.status(200).send(body);
  });

  // Dynamic sitemap.xml with categories and available parts
  router.get('/sitemap.xml', (req, res) => {
    const base = getBaseUrl(req);
    const today = new Date().toISOString().split('T')[0];
    const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
      { loc: `${base}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      ...CATEGORIES.map((cat) => ({
        loc: `${base}/?category=${encodeURIComponent(cat.slug)}`,
        lastmod: today,
        changefreq: 'daily',
        priority: '0.9',
      })),
      ...getSitemapProductEntries().map((item) => ({
        loc: `${base}/?product=${encodeURIComponent(item.id)}`,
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
          `  <url><loc>${escapeXml(u.loc)}</loc><lastmod>${escapeXml(u.lastmod)}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`
      ),
      '</urlset>',
    ].join('\n');

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.status(200).send(xml);
  });

  router.get('/api/health', (_req, res) => {
    res.json({ ok: true, runtime: 'express' });
  });

  // Public storefront configuration (never contains secrets, URLs, or admin accounts)
  router.get('/api/config', async (_req, res) => {
    await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
    const db = getDb();
    const { groups, totalInStock } = getActiveWarehouseGroups();
    res.json({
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
  });

  // Public smart catalog & search (supports GET and POST)
  const handlePublicSearch = async (req: express.Request, res: express.Response) => {
    try {
      const b = req.method === 'POST' && req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
      const rawQuery =
        req.method === 'POST'
          ? (typeof b.query === 'string' && b.query) ||
            (typeof b.q === 'string' && b.q) ||
            (typeof b.article === 'string' && b.article) ||
            (typeof b.vin === 'string' && b.vin) ||
            ''
          : (typeof req.query.q === 'string' && req.query.q) ||
            (typeof req.query.query === 'string' && req.query.query) ||
            (typeof req.query.article === 'string' && req.query.article) ||
            (typeof req.query.vin === 'string' && req.query.vin) ||
            '';
      const q = rawQuery.slice(0, 120);
      const rawCat =
        req.method === 'POST'
          ? (typeof b.category === 'string' ? b.category : 'all')
          : (typeof req.query.category === 'string' ? req.query.category : 'all');
      const validCat = CATEGORIES.some((c) => c.id === rawCat)
        ? (rawCat as CategoryId)
        : rawCat === 'all'
          ? 'all'
          : (CATEGORIES.find((c) => c.slug === rawCat)?.id ?? 'all');
      const rawGroup =
        req.method === 'POST'
          ? (typeof b.group === 'string' ? b.group : 'all')
          : (typeof req.query.group === 'string' ? req.query.group : 'all');
      const validGroup =
        rawGroup !== 'all' && WAREHOUSE_GROUP_ORDER.includes(rawGroup as WarehouseGroupId)
          ? (rawGroup as WarehouseGroupId)
          : 'all';
      const rawMake =
        req.method === 'POST'
          ? (typeof b.make === 'string' && b.make) ||
            (typeof b.vehicleMake === 'string' && b.vehicleMake) ||
            ''
          : (typeof req.query.make === 'string' && req.query.make) ||
            (typeof req.query.vehicleMake === 'string' && req.query.vehicleMake) ||
            '';
      const rawModel =
        req.method === 'POST'
          ? (typeof b.model === 'string' && b.model) ||
            (typeof b.vehicleModel === 'string' && b.vehicleModel) ||
            ''
          : (typeof req.query.model === 'string' && req.query.model) ||
            (typeof req.query.vehicleModel === 'string' && req.query.vehicleModel) ||
            '';

      const result = await searchCatalog({
        query: q,
        categoryId: validCat,
        group: validGroup,
        vehicleMake: rawMake.slice(0, 60),
        vehicleModel: rawModel.slice(0, 60),
      });
      res.json(result);
    } catch {
      res.status(500).json({ error: 'Тимчасова помилка пошуку. Спробуйте ще раз.' });
    }
  };

  router.get('/api/search', handlePublicSearch);
  router.post('/api/search', handlePublicSearch);

  // Public 17-character VIN decoder (NHTSA vPIC API + local ISO 3779 fallback)
  router.get('/api/vin/decode', async (req, res) => {
    const rawVin = typeof req.query.vin === 'string' ? req.query.vin.slice(0, 40) : '';
    if (!isLikelyVin(rawVin)) {
      res.status(400).json({
        error: 'VIN-код має містити рівно 17 латинських символів або цифр (без літер I, O, Q).',
      });
      return;
    }
    try {
      const vinInfo = await decodeVinAsync(rawVin);
      res.json({ vinInfo });
    } catch {
      res.status(500).json({ error: 'Не вдалося розшифрувати VIN-код. Спробуйте ще раз.' });
    }
  });

  // Public product details
  router.get('/api/products/:id', async (req, res) => {
    const product = await getPublicProductById(req.params.id);
    if (!product) {
      res.status(404).json({ error: 'Товар не знайдено.' });
      return;
    }
    res.json({ product });
  });

  /* ===========================
   * CUSTOMER AUTH & CABINET ROUTES
   * =========================== */

  router.post('/api/customer/register', async (req, res) => {
    const body = req.body ?? {};
    const result = await registerCustomer({
      firstName: typeof body.firstName === 'string' ? body.firstName : '',
      lastName: typeof body.lastName === 'string' ? body.lastName : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      password: typeof body.password === 'string' ? body.password : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({
      token: result.token,
      customer: result.customer,
      orders: [],
    });
  });

  router.post('/api/customer/login', (req, res) => {
    const body = req.body ?? {};
    const result = loginCustomer({
      phone: typeof body.phone === 'string' ? body.phone : '',
      password: typeof body.password === 'string' ? body.password : '',
    });
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({
      token: result.token,
      customer: result.customer,
      orders: getCustomerOrders(result.customer.id),
    });
  });

  router.post('/api/customer/google', async (req, res) => {
    const body = req.body ?? {};
    const result = await loginOrRegisterGoogleCustomer({
      credential: typeof body.credential === 'string' ? body.credential : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      token: result.token,
      customer: result.customer,
      orders: getCustomerOrders(result.customer.id),
      isNew: result.isNew,
    });
  });

  router.get('/api/customer/me', (req, res) => {
    const customer = verifyCustomerToken(req.headers.authorization);
    if (!customer) {
      res.status(401).json({ error: 'Необхідний вхід у кабінет покупця.' });
      return;
    }
    res.json({
      customer: getCustomerProfilePublic(customer),
      orders: getCustomerOrders(customer.id),
    });
  });

  router.put('/api/customer/profile', async (req, res) => {
    const customer = verifyCustomerToken(req.headers.authorization);
    if (!customer) {
      res.status(401).json({ error: 'Необхідний вхід у кабінет покупця.' });
      return;
    }
    const result = await updateCustomerProfile(customer.id, req.body ?? {});
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      customer: result.customer,
      ...(result.token ? { token: result.token } : {}),
      sheetSynced: result.sheetSynced,
    });
  });

  // Public STO booking request (Cherkasy service) → Telegram admins + Google Sheet
  router.post('/api/sto-booking', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const result = await createStoBooking({
      name: typeof body.name === 'string' ? body.name : '',
      phone: typeof body.phone === 'string' ? body.phone : '',
      vehicle: typeof body.vehicle === 'string' ? body.vehicle : '',
      preferredDate: typeof body.preferredDate === 'string' ? body.preferredDate : '',
      comment: typeof body.comment === 'string' ? body.comment : '',
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({
      ok: true,
      bookingId: result.bookingId,
      telegramSent: result.telegramSent,
      sheetSynced: result.sheetSynced,
    });
  });

  // Checkout endpoint — requires authenticated registered customer
  router.post('/api/orders', async (req, res) => {
    const customer = verifyCustomerToken(req.headers.authorization);
    if (!customer) {
      res.status(401).json({
        error: 'Для оформлення замовлення увійдіть або швидко зареєструйтесь у Кошику.',
      });
      return;
    }
    try {
      const result = await createOrder(req.body as CreateOrderPayload, customer);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.status(201).json({
        order: result.order,
        customer: result.updatedCustomer,
        orders: getCustomerOrders(customer.id),
      });
    } catch {
      res.status(500).json({ error: 'Не вдалося оформити замовлення. Спробуйте ще раз.' });
    }
  });

  /* ===========================
   * ADMIN ROUTES (Tetiana & Andriy ONLY)
   * =========================== */

  router.post('/api/admin/login', async (req, res) => {
    const login = typeof req.body?.login === 'string' ? req.body.login : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = await authenticateAdminAsync(login, password);
    if (!result.ok) {
      res.status(401).json({ success: false, error: result.error });
      return;
    }
    res.json({
      success: true,
      token: result.token,
      admin: result.admin,
      settings: getAdminSettingsResponse(result.admin.id),
    });
  });

  router.get('/api/admin/orders', requireAdmin, (_req, res) => {
    const db = getDb();
    res.json({ orders: db.orders });
  });

  router.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const status =
      typeof req.body?.status === 'string' ? (req.body.status as OrderStatus) : 'awaiting_payment';
    const updated = updateOrderStatus(req.params.id, status);
    if (!updated) {
      res.status(404).json({ error: 'Замовлення не знайдено або некоректний статус.' });
      return;
    }
    res.json({ order: updated });
  });

  router.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const orderId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
    if (!orderId || orderId.length > 120) {
      res.status(400).json({ error: 'Некоректний ідентифікатор замовлення.' });
      return;
    }
    const removed = deleteOrder(orderId);
    if (!removed) {
      res.status(404).json({ error: 'Замовлення не знайдено.' });
      return;
    }
    res.json({ ok: true, deletedId: removed.id, deletedNumber: removed.number });
  });

  router.get('/api/admin/settings', requireAdmin, async (req: AdminRequest, res) => {
    await syncStoreSettingsFromSheetIfNeeded(true).catch(() => {});
    res.json({ settings: getAdminSettingsResponse(req.admin!.id) });
  });

  router.put('/api/admin/settings', requireAdmin, async (req: AdminRequest, res) => {
    const db = getDb();
    const body = req.body ?? {};

    if (body.markupPercent !== undefined) {
      const m = Number(body.markupPercent);
      if (!Number.isFinite(m) || m < 0 || m > 500) {
        res.status(400).json({ error: 'Націнка має бути числом від 0% до 500%.' });
        return;
      }
      db.markupPercent = Math.round(m * 10) / 10;
    }

    if (body.shopMarkupPercent !== undefined) {
      const sm = Number(body.shopMarkupPercent);
      if (!Number.isFinite(sm) || sm < -90 || sm > 500) {
        res.status(400).json({ error: 'Корекція цін магазину має бути числом від -90% до +500%.' });
        return;
      }
      db.shopMarkupPercent = Math.round(sm * 10) / 10;
    }

    if (body.shopCustomDiscountPercent !== undefined) {
      const cd = Number(body.shopCustomDiscountPercent);
      if (!Number.isFinite(cd) || cd < 0 || cd >= 100) {
        res.status(400).json({ error: 'Власна акційна знижка магазину має бути від 0% до 99%.' });
        return;
      }
      db.shopCustomDiscountPercent = Math.round(cd * 10) / 10;
    }

    if (typeof body.shopCustomDiscountName === 'string') {
      db.shopCustomDiscountName = body.shopCustomDiscountName.trim().slice(0, 80);
    }

    if (typeof body.storeSheetScriptUrl === 'string') {
      const trimmed = body.storeSheetScriptUrl.trim();
      if (trimmed) {
        const check = validateExternalUrl(trimmed);
        if (!check.ok) {
          res.status(400).json({ error: `URL Google Таблиці магазину: ${check.error}` });
          return;
        }
      }
      db.storeSheetScriptUrl = trimmed;
    }

    if (typeof body.warehouseScriptUrl === 'string') {
      const trimmed = body.warehouseScriptUrl.trim();
      if (trimmed) {
        const check = validateExternalUrl(trimmed);
        if (!check.ok) {
          res.status(400).json({ error: `URL Складу СТО: ${check.error}` });
          return;
        }
      }
      db.warehouseScriptUrl = trimmed;
    }

    if (typeof body.uniqueTradeApiUrl === 'string') {
      const trimmed = body.uniqueTradeApiUrl.trim();
      if (trimmed) {
        const check = validateExternalUrl(trimmed);
        if (!check.ok) {
          res.status(400).json({ error: `URL API Юнік Трейд: ${check.error}` });
          return;
        }
      }
      db.uniqueTradeApiUrl = trimmed;
    }
    if (typeof body.uniqueTradeLogin === 'string') {
      db.uniqueTradeLogin = body.uniqueTradeLogin.trim().slice(0, 120);
    }
    if (body.uniqueTradeMode === 'demo' || body.uniqueTradeMode === 'live') {
      db.uniqueTradeMode = body.uniqueTradeMode;
    }
    if (typeof body.uniqueTradeApiKey === 'string' && body.uniqueTradeApiKey.trim() !== '') {
      db.uniqueTradeApiKey = body.uniqueTradeApiKey.trim();
    } else if (body.clearUniqueTradeKey === true) {
      db.uniqueTradeApiKey = '';
    }

    if (typeof body.autonovaAuthUrl === 'string') {
      const trimmed = body.autonovaAuthUrl.trim();
      if (trimmed) {
        const check = validateExternalUrl(trimmed);
        if (!check.ok) {
          res.status(400).json({ error: `URL авторизації АвтоНова-Д: ${check.error}` });
          return;
        }
      }
      db.autonovaAuthUrl = trimmed || 'https://autonovad.ua';
    }
    if (typeof body.autonovaCatalogUrl === 'string') {
      const trimmed = body.autonovaCatalogUrl.trim();
      if (trimmed) {
        const check = validateExternalUrl(trimmed);
        if (!check.ok) {
          res.status(400).json({ error: `URL каталогу АвтоНова-Д: ${check.error}` });
          return;
        }
      }
      db.autonovaCatalogUrl = trimmed || 'https://autonovad.ua';
    }
    if (typeof body.autonovaLogin === 'string') {
      db.autonovaLogin = body.autonovaLogin.trim().slice(0, 120);
    }
    if (typeof body.autonovaClientId === 'string') {
      db.autonovaClientId = body.autonovaClientId.trim().slice(0, 120);
    }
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
          res.status(400).json({ error: `URL API каталогу схем (Laximo / Parts-Catalogs): ${check.error}` });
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
        res.status(400).json({ error: 'Небезпечний або некоректний URL логотипа.' });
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
        phonePrimary: typeof sf.phonePrimary === 'string' ? sf.phonePrimary.trim().slice(0, 40) : db.storefront.phonePrimary,
        phoneSecondary: typeof sf.phoneSecondary === 'string' ? sf.phoneSecondary.trim().slice(0, 40) : db.storefront.phoneSecondary,
        email: typeof sf.email === 'string' ? sf.email.trim().slice(0, 80) : db.storefront.email,
        city: typeof sf.city === 'string' ? sf.city.trim().slice(0, 60) : db.storefront.city,
        pickupAddress: typeof sf.pickupAddress === 'string' ? sf.pickupAddress.trim().slice(0, 180) : db.storefront.pickupAddress,
        workHours: typeof sf.workHours === 'string' ? sf.workHours.trim().slice(0, 120) : db.storefront.workHours,
        ibanRecipient: typeof sf.ibanRecipient === 'string' ? sf.ibanRecipient.trim().slice(0, 120) : db.storefront.ibanRecipient,
        ibanCode: typeof sf.ibanCode === 'string' ? sf.ibanCode.trim().slice(0, 40) : db.storefront.ibanCode,
        ibanEdrpou: typeof sf.ibanEdrpou === 'string' ? sf.ibanEdrpou.trim().slice(0, 20) : db.storefront.ibanEdrpou,
        heroTitle:
          typeof sf.heroTitle === 'string' && sf.heroTitle.trim()
            ? sf.heroTitle.trim().slice(0, 140)
            : db.storefront.heroTitle,
        heroSubtitle: typeof sf.heroSubtitle === 'string' ? sf.heroSubtitle.trim().slice(0, 260) : db.storefront.heroSubtitle,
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

    res.json({
      settings: getAdminSettingsResponse(req.admin!.id),
      sheetSynced,
      publicWarehouseItems: getPublicWarehouseProducts(),
      warehouseItems: getAdminWarehouseItems(),
    });
  });

  // Admin diagnostic test for UniqueTrade (UTR) search using VKM31271
  router.post('/api/admin/test-unique-trade', requireAdmin, async (req, res) => {
    const db = getDb();
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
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
      res.status(502).json({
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
    res.json({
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
  });

  // Admin diagnostic test for Autonova-D search using 06A115561B
  router.post('/api/admin/test-autonova', requireAdmin, async (req, res) => {
    const db = getDb();
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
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
      typeof b.password === 'string' && b.password.trim() ? b.password.trim() : db.autonovaPassword;
    const clientId =
      typeof b.clientId === 'string' && b.clientId.trim() ? b.clientId.trim() : db.autonovaClientId;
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
      res.status(502).json({
        ok: false,
        apiVersion: diag.apiVersion || 'v4',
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
    res.json({
      ok: true,
      apiVersion: diag.apiVersion || 'v4',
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
  });

  // Admin test message for Telegram bot notifications
  router.post('/api/admin/test-telegram', requireAdmin, async (req: AdminRequest, res) => {
    const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const saved = resolveTelegramCredentials();
    const botToken =
      typeof body.botToken === 'string' && body.botToken.trim()
        ? body.botToken.trim()
        : saved.botToken;
    const chatId =
      typeof body.chatId === 'string' && body.chatId.trim()
        ? body.chatId.trim()
        : saved.chatId;

    if (!botToken) {
      res.status(400).json({ ok: false, error: 'Введіть Telegram Bot Token або збережіть його спочатку.' });
      return;
    }
    if (!chatId) {
      res.status(400).json({ ok: false, error: 'Введіть Telegram Chat ID (наприклад, -5377721016).' });
      return;
    }

    const result = await sendTelegramAdminNotification(
      [
        '✅ Тестове повідомлення від Car Dream Custom (CDC)',
        `👤 Перевірив: ${req.admin?.displayName || 'Адміністратор'}`,
        `🕒 Час: ${new Date().toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' })}`,
        'Сповіщення про нові замовлення та записи на СТО підключено успішно!',
      ],
      { botToken, chatId, timeoutMs: 6500 }
    );

    if (!result.ok) {
      res.status(result.skipped ? 400 : 502).json({
        ok: false,
        error: result.error || 'Не вдалося надіслати тестове повідомлення в Telegram.',
      });
      return;
    }

    res.json({
      ok: true,
      sentCount: result.sentCount || 1,
      failedCount: result.failedCount || 0,
      ...(result.error ? { warning: result.error } : {}),
    });
  });

  // Test ping to the store's Google Apps Script Sheet
  router.post('/api/admin/test-store-sheet', requireAdmin, async (req: AdminRequest, res) => {
    const db = getDb();
    const overrideUrl = typeof req.body?.scriptUrl === 'string' ? req.body.scriptUrl.trim() : '';
    const targetUrl = overrideUrl || db.storeSheetScriptUrl;
    if (!targetUrl) {
      res.status(400).json({ error: 'Вкажіть URL Google Apps Script для Таблиці магазину.' });
      return;
    }
    const result = await pushToStoreSheet(targetUrl, {
      action: 'test_ping',
      data: {
        customersCount: db.customers.length,
        ordersCount: db.orders.length,
      },
    });
    if (!result.ok) {
      res.status(502).json({ error: result.error });
      return;
    }
    db.storeSheetScriptUrl = targetUrl;
    db.storeSheetLastPush = new Date().toISOString();
    saveDb(db);
    res.json({ ok: true, settings: getAdminSettingsResponse(req.admin!.id) });
  });

  // Sync own STO warehouse from Google Apps Script URL
  router.post('/api/admin/sync-warehouse', requireAdmin, async (req: AdminRequest, res) => {
    const db = getDb();
    const overrideUrl = typeof req.body?.scriptUrl === 'string' ? req.body.scriptUrl.trim() : '';
    const targetUrl = overrideUrl || db.warehouseScriptUrl;
    if (!targetUrl) {
      res.status(400).json({ error: 'Вкажіть URL Google Apps Script для Складу СТО.' });
      return;
    }
    const check = validateExternalUrl(targetUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    try {
      const items = await syncWarehouseFromAppsScript(targetUrl);
      if (items.length === 0) {
        res.status(422).json({
          error: 'Google Apps Script повернув 0 позицій із ціною > 0. Перевірте масив warehouse (id/sku, name, brand, stockQty, reservedQty, salePrice).',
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
          saveWarehouseToStoreSheet(db.storeSheetScriptUrl, safeItems, db.warehouseLastSync).catch(
            () => ({ ok: false as const })
          ),
          saveSettingsToStoreSheet(db.storeSheetScriptUrl, snapshot).catch(() => ({
            ok: false as const,
          })),
        ]);
        sheetSaved = whRes.ok;
      }
      const inStockCount = db.warehouseItems.filter((i) => i.stock > 0).length;
      const clearedNote = hadManualPrices ? ', тимчасові ручні ціни очищено' : '';
      res.json({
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
        settings: getAdminSettingsResponse(req.admin!.id),
      });
    } catch {
      res.status(502).json({
        error: 'Не вдалося отримати дані зі Складу СТО. Переконайтеся, що веб-додаток опубліковано з доступом «Усі користувачі».',
      });
    }
  });

  // Admin: list STO warehouse items with attached photo management fields
  router.get('/api/admin/warehouse-items', requireAdmin, async (_req, res) => {
    await syncStoreSettingsFromSheetIfNeeded(false).catch(() => {});
    res.json({
      items: getAdminWarehouseItems(),
      warehouseLastSync: getDb().warehouseLastSync || null,
      productPhotos: getPublicProductPhotos(),
      manualPrices: getManualPricesMap(),
    });
  });

  // Admin: set or clear a manual store price override for a single STO warehouse item
  router.put('/api/admin/warehouse-price', requireAdmin, async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : '';
    const rawPrice = req.body?.price;
    let parsedPrice: number | null = null;
    if (rawPrice !== null && rawPrice !== undefined && String(rawPrice).trim() !== '') {
      const normalized =
        typeof rawPrice === 'number'
          ? rawPrice
          : Number(String(rawPrice).replace(/\s+/g, '').replace(',', '.'));
      if (!Number.isFinite(normalized) || normalized < 0) {
        res.status(400).json({ error: 'Вкажіть коректну ціну в гривнях.' });
        return;
      }
      parsedPrice = normalized > 0 ? normalized : null;
    }

    const result = setWarehouseItemManualPrice({ id, sku, price: parsedPrice });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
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

    res.json({
      items: result.items,
      publicWarehouseItems: result.publicWarehouseItems,
      manualPrices: result.manualPrices,
      sheetSynced,
    });
  });

  // Admin: attach, replace, or remove a single photo for an STO warehouse item
  router.put('/api/admin/warehouse-photo', requireAdmin, async (req, res) => {
    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : '';
    const photoUrl = typeof req.body?.photoUrl === 'string' ? req.body.photoUrl : '';
    const result = setWarehouseItemPhoto({ id, sku, photoUrl });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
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

    res.json({ items: result.items, productPhotos, sheetSynced });
  });

  // Upload Autotechnics CSV price list
  router.post('/api/admin/upload-csv', requireAdmin, (req: AdminRequest, res) => {
    const csvContent = typeof req.body?.csvContent === 'string' ? req.body.csvContent : '';
    const filename = typeof req.body?.filename === 'string' ? req.body.filename.trim().slice(0, 120) : 'autotechnics.csv';
    if (!csvContent.trim()) {
      res.status(400).json({ error: 'CSV-файл порожній.' });
      return;
    }
    const parsed = parseAutotechnicsCsv(csvContent);
    if (parsed.length === 0) {
      res.status(422).json({
        error: 'Не вдалося розпізнати позиції з залишком > 0. Очікуються колонки: Артикул;Бренд;Назва;Ціна;Залишок;Строк.',
      });
      return;
    }
    const db = getDb();
    db.autotechnicsItems = parsed;
    db.autotechnicsCsvUpdatedAt = new Date().toISOString();
    db.autotechnicsCsvFilename = filename;
    saveDb(db);
    res.json({
      importedCount: parsed.length,
      settings: getAdminSettingsResponse(req.admin!.id),
    });
  });

  router.delete('/api/admin/upload-csv', requireAdmin, (req: AdminRequest, res) => {
    const db = getDb();
    db.autotechnicsItems = [];
    db.autotechnicsCsvUpdatedAt = null;
    db.autotechnicsCsvFilename = null;
    saveDb(db);
    res.json({ settings: getAdminSettingsResponse(req.admin!.id) });
  });

  router.get('/api/admin/csv-template', requireAdmin, (_req, res) => {
    const sample = [
      'Артикул;OEM;Бренд;Назва;Закупка;Залишок;Строк',
      'GDB1550;1K0698151A;TRW;Колодки гальмівні передні;1180;14;2',
      'HU7008z;03L115562;MANN-FILTER;Фільтр масляний 2.0 TDI;295;32;1',
      '04465-02220;0446502220;Toyota;Колодки гальмівні передні Corolla;1640;5;3',
      'VKMA01259;03L198119F;SKF;Комплект ГРМ із помпою 2.0 TDI;4290;4;3',
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="autotechnics-template.csv"');
    res.send(`\uFEFF${sample}`);
  });

  // Update login/password strictly for the currently authenticated administrator
  const handleAdminProfileUpdate = async (req: AdminRequest, res: Response) => {
    if (!req.admin) {
      res.status(401).json({ error: 'Необхідна авторизація.' });
      return;
    }
    const requestedTarget = req.body?.targetAccountId;
    if (requestedTarget !== undefined && requestedTarget !== req.admin.id) {
      res.status(403).json({
        error: 'Ви можете змінювати лише власний обліковий запис адміністратора.',
      });
      return;
    }
    const result = await updateAdminAccountCredentials({
      actingAdminId: req.admin.id,
      confirmPassword: typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '',
      newLogin: typeof req.body?.newLogin === 'string' ? req.body.newLogin : '',
      newPassword: typeof req.body?.newPassword === 'string' ? req.body.newPassword : '',
      confirmNewPassword:
        typeof req.body?.confirmNewPassword === 'string' ? req.body.confirmNewPassword : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      token: result.token,
      admin: result.account,
      sheetSynced: result.sheetSynced,
      settings: getAdminSettingsResponse(req.admin.id),
    });
  };

  router.post('/api/admin/profile', requireAdmin, handleAdminProfileUpdate);
  router.put('/api/admin/accounts', requireAdmin, handleAdminProfileUpdate);

  return router;
}
