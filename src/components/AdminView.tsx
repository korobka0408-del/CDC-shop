import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Upload,
  UserCog,
  Zap,
} from 'lucide-react';
import {
  DELIVERY_METHOD_LABELS,
  PAYMENT_METHOD_LABEL,
  formatPriceUAH,
  type AdminAccountPublic,
  type AdminOrder,
  type AdminSettingsResponse,
  type OrderStatus,
  type StorefrontConfig,
  type UniqueTradeMode,
} from '../types';
import { AdminWarehousePhotos } from './AdminWarehousePhotos';
import { compressImageFile } from '../utils/imageCompress';
import {
  clearAutotechnicsDb,
  getAutotechnicsDbSummary,
  saveAutotechnicsCsvFileToDb,
  updateAutotechnicsDbMarkup,
  type AutotechnicsDbSummary,
} from '../utils/autotechnicsDb';

interface AdminViewProps {
  productPhotos: Record<string, string>;
  onProductPhotosUpdated: (next: Record<string, string>) => void;
  onGoogleOAuthClientIdUpdated: (clientId: string) => void;
  onStorefrontUpdated: (storefront: StorefrontConfig) => void;
  onCatalogMutated: () => void;
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Очікує оплату',
  new: 'Нове',
  processing: 'В роботі',
  shipped: 'Відправлено',
  completed: 'Виконано',
  cancelled: 'Скасовано',
};

const ORDER_STATUS_CLASSES: Record<OrderStatus, string> = {
  awaiting_payment: 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]',
  new: 'text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]',
  processing: 'text-[#4338CA] bg-[#EEF2FF] border-[#C7D2FE]',
  shipped: 'text-[#0369A1] bg-[#F0F9FF] border-[#BAE6FD]',
  completed: 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]',
  cancelled: 'text-[#4B5563] bg-[#F3F4F6] border-[#D1D5DB]',
};

export function AdminView({
  productPhotos,
  onProductPhotosUpdated,
  onGoogleOAuthClientIdUpdated,
  onStorefrontUpdated,
  onCatalogMutated,
}: AdminViewProps) {
  // Admin Bearer token kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [currentAdmin, setCurrentAdmin] = useState<AdminAccountPublic | null>(null);

  const [loginName, setLoginName] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<'orders' | 'photos' | 'settings'>('orders');
  const [photosRefreshSignal, setPhotosRefreshSignal] = useState(0);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [settings, setSettings] = useState<AdminSettingsResponse | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Settings draft state
  const [markupPercent, setMarkupPercent] = useState('0');
  const [shopMarkupPercent, setShopMarkupPercent] = useState('0');
  const [storeSheetScriptUrl, setStoreSheetScriptUrl] = useState('');
  const [warehouseScriptUrl, setWarehouseScriptUrl] = useState('');
  const [uniqueTradeApiUrl, setUniqueTradeApiUrl] = useState('');
  const [uniqueTradeLogin, setUniqueTradeLogin] = useState('');
  const [uniqueTradeApiKey, setUniqueTradeApiKey] = useState('');
  const [uniqueTradeMode, setUniqueTradeMode] = useState<UniqueTradeMode>('demo');
  const [autonovaAuthUrl, setAutonovaAuthUrl] = useState(
    'https://auth.autonovad.ua/realms/AutonovaD/protocol/openid-connect/token'
  );
  const [autonovaCatalogUrl, setAutonovaCatalogUrl] = useState('https://api.autonovad.ua/dev/api/v1');
  const [autonovaLogin, setAutonovaLogin] = useState('');
  const [autonovaPassword, setAutonovaPassword] = useState('');
  const [autonovaClientId, setAutonovaClientId] = useState('');
  const [laximoApiUrl, setLaximoApiUrl] = useState('');
  const [laximoApiKey, setLaximoApiKey] = useState('');
  const [googleOAuthClientId, setGoogleOAuthClientId] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [showTelegramToken, setShowTelegramToken] = useState(false);
  const [telegramChatId, setTelegramChatId] = useState('');
  const [storefrontDraft, setStorefrontDraft] = useState<StorefrontConfig | null>(null);

  // Isolated self-service admin account editing (current session user only)
  const [myLogin, setMyLogin] = useState('');
  const [myNewPassword, setMyNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [myConfirmNewPassword, setMyConfirmNewPassword] = useState('');
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);

  const [savingSettings, setSavingSettings] = useState(false);
  const [testingSheet, setTestingSheet] = useState(false);
  const [testingUtr, setTestingUtr] = useState(false);
  const [utrTestResult, setUtrTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingAutonova, setTestingAutonova] = useState(false);
  const [autonovaTestResult, setAutonovaTestResult] = useState<{
    ok: boolean;
    text: string;
    details?: string;
    rawPreview?: string;
  } | null>(null);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramTestResult, setTelegramTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncingWarehouse, setSyncingWarehouse] = useState(false);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [autotechnicsIdb, setAutotechnicsIdb] = useState<AutotechnicsDbSummary | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const logoClearedRef = useRef(false);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const readCachedStorefront = useCallback((): Partial<StorefrontConfig> | null => {
    try {
      const raw =
        localStorage.getItem('cdc_shop_settings') ||
        localStorage.getItem('cdc_storefront_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<StorefrontConfig> | null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      return parsed;
    } catch {
      return null;
    }
  }, []);

  const readCachedLogoUrl = useCallback((): string => {
    const parsed = readCachedStorefront() as { logoUrl?: unknown; emblemUrl?: unknown } | null;
    if (!parsed) return '';
    if (typeof parsed.logoUrl === 'string' && parsed.logoUrl.trim()) {
      return parsed.logoUrl.trim();
    }
    if (typeof parsed.emblemUrl === 'string' && parsed.emblemUrl.trim()) {
      return parsed.emblemUrl.trim();
    }
    return '';
  }, [readCachedStorefront]);

  const WAREHOUSE_ITEMS_KEY = 'cdc_warehouse_items';
  const WAREHOUSE_ITEMS_ADMIN_KEY = 'cdc_warehouse_items_v1';
  const WAREHOUSE_LAST_SYNC_KEY = 'cdc_warehouse_last_sync';
  const WAREHOUSE_SYNC_META_KEY = 'cdc_warehouse_sync_meta';

  const readCachedWarehouseMeta = useCallback((): {
    warehouseItemCount: number;
    warehouseLastSync: string | null;
  } | null => {
    try {
      const rawLastSync = (localStorage.getItem(WAREHOUSE_LAST_SYNC_KEY) || '').trim();
      const rawItems = localStorage.getItem(WAREHOUSE_ITEMS_KEY) || localStorage.getItem(WAREHOUSE_ITEMS_ADMIN_KEY);
      let itemsCount = -1;
      if (rawItems) {
        try {
          const parsedItems = JSON.parse(rawItems);
          if (Array.isArray(parsedItems)) itemsCount = parsedItems.length;
        } catch {
          // Ignore malformed items JSON
        }
      }
      const rawMeta = localStorage.getItem(WAREHOUSE_SYNC_META_KEY);
      let metaCount = -1;
      let metaSync: string | null = null;
      if (rawMeta) {
        try {
          const parsed = JSON.parse(rawMeta) as { warehouseItemCount?: unknown; warehouseLastSync?: unknown };
          if (typeof parsed?.warehouseItemCount === 'number' && Number.isFinite(parsed.warehouseItemCount)) {
            metaCount = parsed.warehouseItemCount;
          }
          if (typeof parsed?.warehouseLastSync === 'string' && parsed.warehouseLastSync.trim()) {
            metaSync = parsed.warehouseLastSync.trim();
          }
        } catch {
          // Ignore malformed meta JSON
        }
      }
      const lastSync = rawLastSync || metaSync;
      const count = itemsCount >= 0 ? itemsCount : metaCount;
      if (count < 0 || !lastSync) return null;
      return { warehouseItemCount: count, warehouseLastSync: lastSync };
    } catch {
      return null;
    }
  }, []);

  const persistWarehouseMeta = useCallback((warehouseItemCount: number, warehouseLastSync: string | null) => {
    if (!warehouseLastSync || !Number.isFinite(warehouseItemCount) || warehouseItemCount < 0) return;
    try {
      localStorage.setItem(WAREHOUSE_LAST_SYNC_KEY, warehouseLastSync);
      localStorage.setItem(
        WAREHOUSE_SYNC_META_KEY,
        JSON.stringify({ warehouseItemCount, warehouseLastSync })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const pickFreshestWarehouseMeta = useCallback(
    (
      prev: Pick<AdminSettingsResponse, 'warehouseItemCount' | 'warehouseLastSync'> | null,
      incoming: Pick<AdminSettingsResponse, 'warehouseItemCount' | 'warehouseLastSync'>
    ): { warehouseItemCount: number; warehouseLastSync: string | null } => {
      const candidates: Array<{ warehouseItemCount: number; warehouseLastSync: string | null; ts: number }> = [];
      const pushCandidate = (
        src: Pick<AdminSettingsResponse, 'warehouseItemCount' | 'warehouseLastSync'> | null
      ) => {
        if (!src) return;
        const ts = src.warehouseLastSync ? Date.parse(src.warehouseLastSync) : NaN;
        candidates.push({
          warehouseItemCount: src.warehouseItemCount,
          warehouseLastSync: src.warehouseLastSync,
          ts: Number.isFinite(ts) ? ts : 0,
        });
      };
      pushCandidate(incoming);
      pushCandidate(prev);
      pushCandidate(readCachedWarehouseMeta());

      let best = candidates[0];
      for (let i = 1; i < candidates.length; i += 1) {
        if (candidates[i].ts > best.ts) {
          best = candidates[i];
        }
      }
      return {
        warehouseItemCount: best.warehouseItemCount,
        warehouseLastSync: best.warehouseLastSync,
      };
    },
    [readCachedWarehouseMeta]
  );

  const hydrateSettings = useCallback(
    (s: AdminSettingsResponse) => {
      setSettings((prev) => {
        const freshest = pickFreshestWarehouseMeta(prev, s);
        if (freshest.warehouseLastSync) {
          persistWarehouseMeta(freshest.warehouseItemCount, freshest.warehouseLastSync);
        }
        return {
          ...s,
          warehouseItemCount: freshest.warehouseItemCount,
          warehouseLastSync: freshest.warehouseLastSync,
        };
      });
      setMarkupPercent(String(s.markupPercent));
      if (Number.isFinite(s.markupPercent) && s.markupPercent >= 0) {
        void updateAutotechnicsDbMarkup(s.markupPercent);
      }
      setShopMarkupPercent(String(s.shopMarkupPercent ?? 0));
      setStoreSheetScriptUrl(s.storeSheetScriptUrl || '');
      const serverWarehouseUrl = (s.warehouseScriptUrl || '').trim();
      setWarehouseScriptUrl(serverWarehouseUrl);
      if (serverWarehouseUrl) {
        try {
          localStorage.setItem('cdc_warehouse_script_url', serverWarehouseUrl);
        } catch {
          // Ignore storage quota errors
        }
      }
      setUniqueTradeApiUrl(s.uniqueTradeApiUrl || 'https://order24-api.utr.ua');
      setUniqueTradeLogin(s.uniqueTradeLogin || '');
      setUniqueTradeApiKey('');
      setUniqueTradeMode(s.uniqueTradeMode || 'demo');
      setAutonovaAuthUrl(
        s.autonovaAuthUrl ||
          'https://auth.autonovad.ua/realms/AutonovaD/protocol/openid-connect/token'
      );
      setAutonovaCatalogUrl(s.autonovaCatalogUrl || 'https://api.autonovad.ua/dev/api/v1');
      setAutonovaLogin(s.autonovaLogin || '');
      setAutonovaPassword('');
      setAutonovaClientId(s.autonovaClientId || '');
      setLaximoApiUrl(s.laximoApiUrl || '');
      setLaximoApiKey('');
      const cachedClientId = (() => {
        try {
          return (localStorage.getItem('cdc_google_oauth_client_id') || '').trim();
        } catch {
          return '';
        }
      })();
      setGoogleOAuthClientId((s.googleOAuthClientId || '').trim() || cachedClientId);
      setTelegramBotToken('');
      setShowTelegramToken(false);
      const cachedSf = readCachedStorefront();
      const cachedTgChatId =
        cachedSf && typeof (cachedSf as { telegramChatId?: unknown }).telegramChatId === 'string'
          ? String((cachedSf as { telegramChatId?: string }).telegramChatId || '').trim()
          : '';
      setTelegramChatId((s.telegramChatId || '').trim() || cachedTgChatId);
      const serverLogo = (s.storefront.logoUrl || '').trim();
      const preservedLogo =
        serverLogo || (!logoClearedRef.current ? readCachedLogoUrl() : '');
      const mergedDraft: StorefrontConfig = {
        ...s.storefront,
        logoUrl: preservedLogo,
      };
      if (cachedSf) {
        (Object.keys(mergedDraft) as Array<keyof StorefrontConfig>).forEach((key) => {
          if (key === 'logoUrl') return;
          const serverVal = typeof s.storefront[key] === 'string' ? s.storefront[key].trim() : '';
          const cachedVal = typeof cachedSf[key] === 'string' ? (cachedSf[key] as string).trim() : '';
          if (!serverVal && cachedVal) {
            mergedDraft[key] = cachedVal;
          }
        });
      }
      setStorefrontDraft(mergedDraft);
    },
    [persistWarehouseMeta, pickFreshestWarehouseMeta, readCachedLogoUrl, readCachedStorefront]
  );

  const fetchAdminData = useCallback(
    async (bearer: string) => {
      setLoadingData(true);
      try {
        const [ordersRes, settingsRes] = await Promise.all([
          fetch('/api/admin/orders', { headers: { Authorization: `Bearer ${bearer}` } }),
          fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${bearer}` } }),
        ]);
        if (ordersRes.status === 401 || settingsRes.status === 401) {
          setToken(null);
          setCurrentAdmin(null);
          return;
        }
        const ordersData = await ordersRes.json();
        const settingsData = await settingsRes.json();
        setOrders(ordersData.orders || []);
        if (settingsData.settings) {
          hydrateSettings(settingsData.settings as AdminSettingsResponse);
        }
      } catch {
        setFeedback({ type: 'err', text: 'Не вдалося завантажити дані.' });
      } finally {
        setLoadingData(false);
      }
    },
    [hydrateSettings]
  );

  useEffect(() => {
    if (token) {
      fetchAdminData(token);
    }
  }, [token, fetchAdminData]);

  useEffect(() => {
    const activeLogin = settings?.currentAdminAccount?.login || currentAdmin?.login || '';
    if (activeLogin) setMyLogin(activeLogin);
  }, [settings?.currentAdminAccount?.login, currentAdmin?.login]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const cleanedLogin = loginName.trim();
    if (!cleanedLogin || !loginPassword) {
      setLoginError('Вкажіть логін та пароль.');
      return;
    }
    setLoginLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: cleanedLogin, password: loginPassword }),
      });
      const rawText = await res.text();
      let data: {
        error?: string;
        token?: string;
        admin?: AdminAccountPublic;
        settings?: AdminSettingsResponse;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          setLoginError(`Не вдалося обробити відповідь сервера (${res.status}). Спробуйте ще раз.`);
          return;
        }
      }
      if (!res.ok) {
        setLoginError(data.error || `Помилка авторизації (${res.status}).`);
        return;
      }
      if (!data.token || !data.admin) {
        setLoginError('Сервер не повернув дані сесії. Спробуйте ще раз.');
        return;
      }
      setLoginPassword('');
      setShowLoginPassword(false);
      setToken(data.token);
      setCurrentAdmin(data.admin);
      if (data.settings) {
        hydrateSettings(data.settings);
      }
    } catch {
      setLoginError('Помилка зʼєднання із сервером.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleStatusChange = async (orderId: string, status: OrderStatus) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося змінити статус.' });
        return;
      }
      setOrders((prev) => prev.map((o) => (o.id === orderId ? (data.order as AdminOrder) : o)));
    } catch {
      setFeedback({ type: 'err', text: 'Помилка оновлення статусу.' });
    }
  };

  const handleDeleteOrder = async (order: AdminOrder) => {
    if (!token) return;
    setFeedback(null);
    setDeletingOrderId(order.id);
    try {
      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося видалити замовлення.' });
        return;
      }
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      setConfirmDeleteOrderId(null);
      setFeedback({ type: 'ok', text: `Замовлення №${order.number} видалено.` });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка зʼєднання під час видалення замовлення.' });
    } finally {
      setDeletingOrderId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !storefrontDraft) return;
    setFeedback(null);
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          markupPercent: Number(markupPercent),
          shopMarkupPercent: Number(shopMarkupPercent),
          shopCustomDiscountPercent: 0,
          shopCustomDiscountName: '',
          storeSheetScriptUrl,
          warehouseScriptUrl,
          uniqueTradeApiUrl,
          uniqueTradeLogin,
          uniqueTradeMode,
          uniqueTradeApiKey: uniqueTradeApiKey.trim() || undefined,
          autonovaAuthUrl,
          autonovaCatalogUrl,
          autonovaLogin,
          autonovaClientId,
          autonovaPassword: autonovaPassword.trim() || undefined,
          laximoApiUrl: laximoApiUrl.trim(),
          laximoApiKey: laximoApiKey.trim() || undefined,
          googleOAuthClientId: googleOAuthClientId.trim(),
          telegramBotToken: telegramBotToken.trim() || undefined,
          telegramChatId: telegramChatId.trim(),
          storefront: storefrontDraft,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Помилка збереження налаштувань.' });
        return;
      }
      const nextSettings = data.settings as AdminSettingsResponse;
      const effectiveLogo =
        (nextSettings.storefront.logoUrl || '').trim() ||
        (!logoClearedRef.current ? (storefrontDraft.logoUrl || '').trim() || readCachedLogoUrl() : '');
      const effectiveStorefront: StorefrontConfig = {
        ...nextSettings.storefront,
        ...storefrontDraft,
        logoUrl: effectiveLogo,
      };
      const nextTelegramChatId = (telegramChatId.trim() || nextSettings.telegramChatId || '').trim();
      try {
        localStorage.setItem(
          'cdc_shop_settings',
          JSON.stringify({
            ...effectiveStorefront,
            telegramChatId: nextTelegramChatId,
          })
        );
      } catch {
        // Ignore storage quota errors
      }
      const nextClientId = (googleOAuthClientId.trim() || nextSettings.googleOAuthClientId || '').trim();
      const preservedWarehouse = pickFreshestWarehouseMeta(settings, nextSettings);
      // Update cached warehouse prices immediately without touching sync timestamp
      try {
        if (Array.isArray(data.publicWarehouseItems) && data.publicWarehouseItems.length > 0) {
          localStorage.setItem(WAREHOUSE_ITEMS_KEY, JSON.stringify(data.publicWarehouseItems));
        }
        if (Array.isArray(data.warehouseItems) && data.warehouseItems.length > 0) {
          localStorage.setItem(WAREHOUSE_ITEMS_ADMIN_KEY, JSON.stringify(data.warehouseItems));
        }
      } catch {
        // Ignore storage quota errors
      }
      hydrateSettings({
        ...nextSettings,
        warehouseItemCount: preservedWarehouse.warehouseItemCount,
        warehouseLastSync: preservedWarehouse.warehouseLastSync,
        googleOAuthClientId: nextClientId,
        telegramChatId: nextTelegramChatId,
        storefront: effectiveStorefront,
      });
      onGoogleOAuthClientIdUpdated(nextClientId);
      onStorefrontUpdated(effectiveStorefront);
      logoClearedRef.current = false;
      setPhotosRefreshSignal((n) => n + 1);
      onCatalogMutated();
      setFeedback({
        type: 'ok',
        text: data.sheetSynced
          ? 'Налаштування збережено в браузері та Google Таблиці магазину. Вітрина оновлена.'
          : 'Налаштування збережено. Вітрина та ціни оновлено (для постійного хмарного збереження перевірте URL Google Apps Script).',
      });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка зʼєднання при збереженні.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestStoreSheet = async () => {
    if (!token) return;
    setFeedback(null);
    setTestingSheet(true);
    try {
      const res = await fetch('/api/admin/test-store-sheet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scriptUrl: storeSheetScriptUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося перевірити Google Таблицю.' });
        return;
      }
      hydrateSettings(data.settings as AdminSettingsResponse);
      setFeedback({ type: 'ok', text: 'Тестовий запис успішно надіслано до Google Таблиці магазину.' });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка зʼєднання.' });
    } finally {
      setTestingSheet(false);
    }
  };

  const handleTestUniqueTrade = async () => {
    if (!token) return;
    setUtrTestResult(null);
    setTestingUtr(true);
    try {
      const res = await fetch('/api/admin/test-unique-trade', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          apiUrl: uniqueTradeApiUrl.trim(),
          login: uniqueTradeLogin.trim(),
          apiKey: uniqueTradeApiKey.trim() || undefined,
          query: 'VKM31271',
          markupPercent: Number.isFinite(Number(markupPercent)) ? Number(markupPercent) : 0,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUtrTestResult({
          ok: false,
          text: data.error || 'Не вдалося підключитися до Юнік Трейд.',
        });
        return;
      }
      if (data.inStockCount > 0) {
        const sample = data.sample
          ? ` (напр. ${data.sample.brand} ${data.sample.sku} — ${formatPriceUAH(data.sample.retailPrice)} з націнкою, залишок ${data.sample.stock})`
          : '';
        setUtrTestResult({
          ok: true,
          text: `Успішно! Знайдено позицій із наявністю > 0: ${data.inStockCount}${sample}.`,
        });
      } else {
        setUtrTestResult({
          ok: true,
          text: `Авторизація успішна, але за запитом VKM31271 знайдено 0 позицій у наявності (усього рядків: ${data.totalRows ?? 0}).`,
        });
      }
    } catch {
      setUtrTestResult({ ok: false, text: 'Помилка зʼєднання із сервером під час тесту Юнік Трейд.' });
    } finally {
      setTestingUtr(false);
    }
  };

  const handleTestAutonova = async () => {
    if (!token) return;
    setAutonovaTestResult(null);
    setTestingAutonova(true);
    try {
      const res = await fetch('/api/admin/test-autonova', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          authUrl: autonovaAuthUrl.trim(),
          catalogUrl: autonovaCatalogUrl.trim(),
          login: autonovaLogin.trim(),
          clientId: autonovaClientId.trim(),
          password: autonovaPassword.trim() || undefined,
          query: '06A115561B',
          markupPercent: Number.isFinite(Number(markupPercent)) ? Number(markupPercent) : 0,
        }),
      });
      const data = await res.json();
      const apiVer = typeof data.apiVersion === 'string' && data.apiVersion.trim() ? data.apiVersion.trim() : 'v3';
      const versionTag = `[${apiVer}]`;
      const authStatusText = data.authStatus ? `HTTP ${data.authStatus}` : 'немає відповіді';
      const catalogText = `${data.catalogCount ?? 0} шт.${data.catalogStatus ? ` (HTTP ${data.catalogStatus})` : ''}`;
      const priceText = data.priceResponseNote || (Array.isArray(data.priceStatuses) && data.priceStatuses.length > 0 ? `HTTP ${data.priceStatuses.join(', ')}` : '—');
      const detailsLine = `${versionTag} Авторизація: ${authStatusText} · Артикулів у каталозі: ${catalogText} · Сервер цін: ${priceText}`;

      const rawPreview =
        typeof data.rawPricePreview === 'string' && data.rawPricePreview.trim()
          ? data.rawPricePreview.trim().slice(0, 150)
          : undefined;

      if (!res.ok || !data.ok) {
        setAutonovaTestResult({
          ok: false,
          text: `${versionTag} ${data.error || 'Не вдалося підключитися до АвтоНова-Д.'}`,
          details: detailsLine,
          rawPreview,
        });
        return;
      }
      if (data.inStockCount > 0) {
        const sample = data.sample
          ? ` (напр. ${data.sample.brand} ${data.sample.sku} — ${formatPriceUAH(data.sample.retailPrice)} з націнкою, залишок ${data.sample.stock}, строк ${data.sample.deliveryDaysMin ?? 2} дн.)`
          : '';
        setAutonovaTestResult({
          ok: true,
          text: `${versionTag} Успішно! Знайдено позицій із наявністю > 0: ${data.inStockCount}${sample}.`,
          details: detailsLine,
        });
      } else {
        setAutonovaTestResult({
          ok: true,
          text: `${versionTag} Авторизація успішна, але за запитом 06A115561B знайдено 0 позицій у наявності (артикулів у каталозі: ${data.catalogCount ?? 0}).`,
          details: detailsLine,
          rawPreview,
        });
      }
    } catch {
      setAutonovaTestResult({
        ok: false,
        text: '[v3] Помилка зʼєднання із сервером під час тесту АвтоНова-Д.',
      });
    } finally {
      setTestingAutonova(false);
    }
  };

  const handleSyncWarehouse = async () => {
    if (!token) return;
    setFeedback(null);
    setSyncingWarehouse(true);
    try {
      const res = await fetch('/api/admin/sync-warehouse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scriptUrl: warehouseScriptUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Помилка синхронізації Складу СТО.' });
        return;
      }
      const syncedSettings = data.settings as AdminSettingsResponse;
      const freshLastSync =
        (typeof data.warehouseLastSync === 'string' && data.warehouseLastSync.trim()) ||
        syncedSettings.warehouseLastSync ||
        new Date().toISOString();
      const freshPublicItems = Array.isArray(data.publicWarehouseItems)
        ? data.publicWarehouseItems
        : null;
      const freshAdminItems = Array.isArray(data.warehouseItems) ? data.warehouseItems : null;
      const freshCount =
        typeof data.syncedCount === 'number' && Number.isFinite(data.syncedCount)
          ? data.syncedCount
          : freshPublicItems
            ? freshPublicItems.length
            : syncedSettings.warehouseItemCount;
      const syncedUrl = (syncedSettings.warehouseScriptUrl || warehouseScriptUrl || '').trim();
      if (syncedUrl) {
        setWarehouseScriptUrl(syncedUrl);
        try {
          localStorage.setItem('cdc_warehouse_script_url', syncedUrl);
        } catch {
          // Ignore storage quota errors
        }
      }
      // Immediately persist synced warehouse items and timestamp in localStorage
      // and clear any temporary manual price overrides from the previous sync
      try {
        localStorage.removeItem('cdc_manual_prices');
        if (freshPublicItems && freshPublicItems.length > 0) {
          localStorage.setItem(WAREHOUSE_ITEMS_KEY, JSON.stringify(freshPublicItems));
        } else if (freshAdminItems && freshAdminItems.length > 0) {
          localStorage.setItem(WAREHOUSE_ITEMS_KEY, JSON.stringify(freshAdminItems));
        }
        if (freshAdminItems && freshAdminItems.length > 0) {
          localStorage.setItem(WAREHOUSE_ITEMS_ADMIN_KEY, JSON.stringify(freshAdminItems));
        }
        localStorage.setItem(WAREHOUSE_LAST_SYNC_KEY, freshLastSync);
      } catch {
        // Ignore storage quota errors
      }
      persistWarehouseMeta(freshCount, freshLastSync);
      // Update warehouse metadata without overwriting unsaved edits in the settings form
      setSettings((prev) => ({
        ...(prev || syncedSettings),
        warehouseScriptUrl: syncedUrl || (prev || syncedSettings).warehouseScriptUrl,
        warehouseItemCount: freshCount,
        warehouseLastSync: freshLastSync,
      }));
      setPhotosRefreshSignal((n) => n + 1);
      onCatalogMutated();
      const count = typeof data.inStockCount === 'number' ? data.inStockCount : data.syncedCount;
      setFeedback({
        type: 'ok',
        text: data.message || `Успішно синхронізовано ${count} позицій зі Складу СТО`,
      });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка мережі під час синхронізації.' });
    } finally {
      setSyncingWarehouse(false);
    }
  };

  const handleTestTelegram = async () => {
    if (!token) return;
    setTelegramTestResult(null);
    setTestingTelegram(true);
    try {
      const res = await fetch('/api/admin/test-telegram', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          botToken: telegramBotToken.trim() || undefined,
          chatId: telegramChatId.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setTelegramTestResult({
          ok: false,
          text: data.error || 'Не вдалося надіслати тестове повідомлення в Telegram.',
        });
        return;
      }
      const count = typeof data.sentCount === 'number' ? data.sentCount : 1;
      const warning = typeof data.warning === 'string' && data.warning ? ` (увага: ${data.warning})` : '';
      setTelegramTestResult({
        ok: true,
        text: `Успішно! Тестове повідомлення надіслано в ${count} ${count === 1 ? 'чат' : 'чати'}${warning}.`,
      });
    } catch {
      setTelegramTestResult({
        ok: false,
        text: 'Помилка зʼєднання із сервером під час тесту Telegram.',
      });
    } finally {
      setTestingTelegram(false);
    }
  };

  const handleClearKey = async (provider: 'uniqueTrade' | 'autonova' | 'laximo' | 'telegram') => {
    if (!token) return;
    const payload =
      provider === 'uniqueTrade'
        ? { clearUniqueTradeKey: true }
        : provider === 'autonova'
          ? { clearAutonovaPassword: true }
          : provider === 'laximo'
            ? { clearLaximoKey: true }
            : { clearTelegramToken: true };
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (res.ok && data.settings) {
      hydrateSettings(data.settings as AdminSettingsResponse);
      setFeedback({
        type: 'ok',
        text:
          provider === 'uniqueTrade'
            ? 'API-ключ Юнік Трейд видалено.'
            : provider === 'autonova'
              ? 'Пароль АвтоНова-Д видалено.'
              : provider === 'laximo'
                ? 'API-ключ Laximo / Parts-Catalogs видалено.'
                : 'Telegram Bot Token видалено.',
      });
    }
  };

  useEffect(() => {
    void getAutotechnicsDbSummary().then((summary) => {
      setAutotechnicsIdb(summary);
    });
  }, []);

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !token) return;
    setFeedback(null);
    setUploadingCsv(true);
    try {
      const currentMarkup = settings?.markupPercent ?? (Number(markupPercent) || 25);
      const { summary, decodedText } = await saveAutotechnicsCsvFileToDb(file, currentMarkup);
      setAutotechnicsIdb(summary);

      const encLabel = summary.encoding === 'windows-1251' ? 'Windows-1251' : 'UTF-8';
      const whNote =
        summary.warehouses.length > 0
          ? `, складів: ${summary.warehouses.length}`
          : '';

      let serverCount: number | null = null;
      if (file.size <= 5 * 1024 * 1024) {
        const res = await fetch('/api/admin/upload-csv', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ csvContent: decodedText, filename: file.name }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.settings) {
          hydrateSettings(data.settings as AdminSettingsResponse);
          serverCount = typeof data.importedCount === 'number' ? data.importedCount : null;
        }
      }

      onCatalogMutated();
      setFeedback({
        type: 'ok',
        text: `Збережено ${summary.count} позицій у IndexedDB (${file.name}, кодування ${encLabel}${whNote})${
          serverCount !== null ? ` та синхронізовано ${serverCount} на сервер.` : '.'
        }`,
      });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка читання або збереження CSV-файлу в IndexedDB.' });
    } finally {
      setUploadingCsv(false);
      e.target.value = '';
    }
  };

  const handleClearCsv = async () => {
    if (!token) return;
    await clearAutotechnicsDb();
    setAutotechnicsIdb(null);
    const res = await fetch('/api/admin/upload-csv', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.settings) {
      hydrateSettings(data.settings as AdminSettingsResponse);
    }
    onCatalogMutated();
    setFeedback({ type: 'ok', text: 'CSV-прайс Автотехнікс очищено (сервер та IndexedDB).' });
  };

  const handleDownloadTemplate = async () => {
    if (!token) return;
    const res = await fetch('/api/admin/csv-template', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'autotechnics-template.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !storefrontDraft) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Для емблеми підтримуються файли JPEG, PNG або WebP.' });
      return;
    }
    setFeedback(null);
    setUploadingLogo(true);
    try {
      const dataUrl = await compressImageFile(file, {
        maxDimension: 360,
        maxHeight: 120,
        quality: 0.85,
        maxLength: 15_000,
        preserveTransparency: true,
      });
      if (dataUrl.length > 45_000) {
        setFeedback({
          type: 'err',
          text: 'Емблема занадто велика навіть після стиснення (перевищує ліміт комірки Google Таблиці). Спробуйте простіше зображення.',
        });
        return;
      }
      logoClearedRef.current = false;
      const updatedDraft: StorefrontConfig = { ...storefrontDraft, logoUrl: dataUrl };
      setStorefrontDraft(updatedDraft);
      onStorefrontUpdated(updatedDraft);
      setFeedback({
        type: 'ok',
        text: `Емблему стиснено (${dataUrl.length.toLocaleString('uk-UA')} символів) та одразу збережено в браузері. Натисніть «Зберегти всі налаштування», щоб записати її в Google Таблицю.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не вдалося обробити емблему.',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !currentAdmin) return;
    setFeedback(null);
    const trimmedNewPassword = myNewPassword.trim();
    const trimmedConfirmNewPassword = myConfirmNewPassword.trim();
    if (trimmedNewPassword && trimmedNewPassword !== trimmedConfirmNewPassword) {
      setFeedback({ type: 'err', text: 'Новий пароль та його підтвердження не збігаються.' });
      return;
    }
    setSavingAccount(true);
    try {
      const res = await fetch('/api/admin/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          newLogin: myLogin.trim(),
          newPassword: trimmedNewPassword || undefined,
          confirmNewPassword: trimmedNewPassword ? trimmedConfirmNewPassword : undefined,
          confirmPassword: confirmAdminPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося оновити дані входу.' });
        return;
      }
      if (typeof data.token === 'string' && data.token) {
        setToken(data.token);
      }
      if (data.admin) {
        setCurrentAdmin(data.admin as AdminAccountPublic);
        setMyLogin((data.admin as AdminAccountPublic).login);
      }
      if (data.settings) hydrateSettings(data.settings as AdminSettingsResponse);
      setMyNewPassword('');
      setMyConfirmNewPassword('');
      setConfirmAdminPassword('');
      setShowNewPassword(false);
      setShowConfirmNewPassword(false);
      setShowConfirmPassword(false);
      setFeedback({
        type: 'ok',
        text: data.sheetSynced
          ? 'Новий логін і пароль збережено та синхронізовано з Google Таблицею.'
          : 'Новий логін і пароль успішно оновлено.',
      });
    } catch {
      setFeedback({ type: 'err', text: 'Помилка зʼєднання.' });
    } finally {
      setSavingAccount(false);
    }
  };

  // Restricted Login Gate (Tetiana & Andriy only)
  if (!token || !currentAdmin) {
    return (
      <main className="min-h-[calc(100vh-6rem)] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-white rounded-2xl border border-[#E2E6EC] p-8 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] text-[#1D4ED8] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#111827]">Вхід для адміністраторів</h1>
              <p className="text-xs text-[#5B6472]">Car Dream Custom (CDC)</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="admin-login" className="block text-xs font-medium text-[#374151] mb-1.5">
                Логін
              </label>
              <input
                id="admin-login"
                type="text"
                required
                autoFocus
                value={loginName}
                onChange={(e) => setLoginName(e.target.value)}
                placeholder="Введіть логін"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="admin-pass" className="block text-xs font-medium text-[#374151] mb-1.5">
                Пароль
              </label>
              <div className="relative">
                <input
                  id="admin-pass"
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Введіть пароль"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword((prev) => !prev)}
                  aria-label={showLoginPassword ? 'Приховати пароль' : 'Показати пароль'}
                  title={showLoginPassword ? 'Приховати пароль' : 'Показати пароль'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-[#64748B] hover:text-[#111827] cursor-pointer"
                >
                  {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {loginError && (
              <p className="text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer min-h-[44px]"
            >
              {loginLoading ? 'Перевірка...' : 'Увійти в Налаштування'}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const totalRevenue = orders.reduce((s, o) => s + o.totalRetail, 0);
  const totalProfit = orders.reduce((s, o) => s + o.totalProfit, 0);
  const pendingOrdersCount = orders.filter(
    (o) => o.status === 'awaiting_payment' || o.status === 'new'
  ).length;
  const previewMarkup = Number.isFinite(Number(markupPercent)) ? Math.max(0, Number(markupPercent)) : 0;
  const previewShopMarkup = Number.isFinite(Number(shopMarkupPercent))
    ? Math.max(-90, Math.min(500, Number(shopMarkupPercent)))
    : 0;
  const exampleStoBasePrice = 2442;
  const exampleStoDiscountPct = 20;
  const exampleStoDiscountName = 'Різдвяна знижка';
  const exampleAdjustedBase = Math.round(exampleStoBasePrice * (1 + previewShopMarkup / 100) * 100) / 100;
  const exampleFinalPrice =
    Math.round(exampleAdjustedBase * (1 - exampleStoDiscountPct / 100) * 100) / 100;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#E2E6EC]">
        <div>
          <h1 className="text-2xl font-bold text-[#111827] tracking-tight">
            Налаштування Car Dream Custom
          </h1>
          <p className="text-sm text-[#5B6472] mt-0.5">
            Адміністратор: <span className="font-semibold text-[#111827]">{currentAdmin.displayName}</span>
            {settings ? ` · Зареєстрованих покупців: ${settings.customersCount}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchAdminData(token)}
            disabled={loadingData}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#334155] bg-white border border-[#D1D5DB] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer min-h-[40px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>Оновити</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setCurrentAdmin(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#334155] bg-white border border-[#D1D5DB] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer min-h-[40px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Вийти</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="mt-6 flex items-center gap-1 p-1 bg-[#EAECEF] rounded-lg w-fit overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => {
            setActiveTab('orders');
            setFeedback(null);
          }}
          className={`px-4 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'orders'
              ? 'bg-white text-[#111827] shadow-sm'
              : 'text-[#4B5563] hover:text-[#111827]'
          }`}
        >
          Замовлення покупців ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('photos');
            setFeedback(null);
          }}
          className={`px-4 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'photos'
              ? 'bg-white text-[#111827] shadow-sm'
              : 'text-[#4B5563] hover:text-[#111827]'
          }`}
        >
          Фото товарів складу{settings ? ` (${settings.warehouseItemCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('settings');
            setFeedback(null);
          }}
          className={`px-4 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-white text-[#111827] shadow-sm'
              : 'text-[#4B5563] hover:text-[#111827]'
          }`}
        >
          Налаштування та інтеграції
        </button>
      </div>

      {feedback && (
        <div
          className={`mt-5 p-3.5 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'photos' ? (
        <AdminWarehousePhotos
          token={token}
          refreshSignal={photosRefreshSignal}
          warehouseScriptUrl={warehouseScriptUrl}
          productPhotos={productPhotos}
          onProductPhotosUpdated={onProductPhotosUpdated}
          onPhotosChanged={onCatalogMutated}
        />
      ) : activeTab === 'orders' ? (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
              <p className="text-xs text-[#5B6472]">Усього замовлень</p>
              <p className="text-2xl font-bold text-[#111827] tabular-nums mt-1">{orders.length}</p>
            </div>
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
              <p className="text-xs text-[#5B6472]">Очікують оплату</p>
              <p className="text-2xl font-bold text-[#B45309] tabular-nums mt-1">{pendingOrdersCount}</p>
            </div>
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
              <p className="text-xs text-[#5B6472]">Загальний оборот</p>
              <p className="text-2xl font-bold text-[#111827] tabular-nums mt-1">
                {formatPriceUAH(totalRevenue)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-4">
              <p className="text-xs text-[#5B6472]">Очікуваний прибуток</p>
              <p className="text-2xl font-bold text-[#15803D] tabular-nums mt-1">
                {formatPriceUAH(totalProfit)}
              </p>
            </div>
          </div>

          {orders.length === 0 ? (
            <div className="bg-white border border-[#E2E6EC] rounded-xl p-10 text-center text-sm text-[#5B6472]">
              Замовлень ще немає. Нові замовлення покупців із Кошика автоматично зʼявлятимуться тут.
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <article
                  key={order.id}
                  className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden"
                >
                  <div className="px-5 py-4 bg-[#F8FAFC] border-b border-[#E2E6EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="font-bold text-[#111827] tabular-nums">
                        Замовлення №{order.number}
                      </span>
                      <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                      <span className="text-[#5B6472] tabular-nums">
                        {new Date(order.createdAt).toLocaleString('uk-UA')}
                      </span>
                      <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                      <span className="font-medium text-[#111827]">{order.customerName}</span>
                      <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                      <a href={`tel:${order.customerPhone}`} className="font-mono text-[#1D4ED8] hover:underline">
                        {order.customerPhone}
                      </a>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`Статус замовлення ${order.number}`}
                        value={order.status}
                        onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                        className={`text-xs font-semibold px-3 py-1.5 rounded-lg border cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] ${ORDER_STATUS_CLASSES[order.status]}`}
                      >
                        {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
                          <option key={st} value={st}>
                            {ORDER_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>

                      {confirmDeleteOrderId === order.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingOrderId === order.id}
                            onClick={() => handleDeleteOrder(order)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            {deletingOrderId === order.id ? 'Видалення...' : 'Видалити'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingOrderId === order.id}
                            onClick={() => setConfirmDeleteOrderId(null)}
                            className="px-2 py-1.5 text-xs font-medium text-[#4B5563] bg-white border border-[#D1D5DB] hover:bg-[#F3F4F6] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                          >
                            Скасувати
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOrderId(order.id)}
                          aria-label={`Видалити замовлення ${order.number}`}
                          title="Видалити замовлення"
                          className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] border border-transparent hover:border-[#FECACA] rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-5 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-[#4B5563]">
                      <p>
                        <span className="text-[#64748B]">Доставка: </span>
                        <span className="font-medium text-[#111827]">
                          {DELIVERY_METHOD_LABELS[order.deliveryMethod]}
                          {order.city ? ` · ${order.city}` : ''}
                          {order.postalIndex ? ` (${order.postalIndex})` : ''}
                          {order.novaPoshtaBranch ? `, ${order.novaPoshtaBranch}` : ''}
                        </span>
                      </p>
                      <p>
                        <span className="text-[#64748B]">Оплата: </span>
                        <span className="font-medium text-[#111827]">
                          {PAYMENT_METHOD_LABEL}
                        </span>
                      </p>
                      {(order.vin || order.vehicleLabel) && (
                        <p>
                          <span className="text-[#64748B]">Авто / VIN: </span>
                          <span className="font-medium text-[#111827]">
                            {order.vehicleLabel || ''}
                            {order.vehicleLabel && order.vin ? ' · ' : ''}
                            {order.vin ? <span className="font-mono">{order.vin}</span> : ''}
                          </span>
                        </p>
                      )}
                      {order.comment && (
                        <p>
                          <span className="text-[#64748B]">Коментар: </span>
                          <span className="text-[#111827]">{order.comment}</span>
                        </p>
                      )}
                    </div>

                    <div className="overflow-x-auto border border-[#E2E6EC] rounded-lg">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-semibold text-[#475569]">
                            <th className="py-2.5 px-3">Артикул / Деталь</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Джерело</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">К-сть</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Закупка</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Продаж</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Прибуток</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {order.items.map((item, idx) => {
                            const margin = (item.retailPrice - item.wholesalePrice) * item.quantity;
                            return (
                              <tr key={`${item.productId}-${idx}`}>
                                <td className="py-2.5 px-3">
                                  <p className="font-medium text-[#111827]">
                                    {item.brand} {item.title}
                                  </p>
                                  <p className="text-xs text-[#64748B] font-mono">
                                    {item.sku} · OEM {item.oem}
                                  </p>
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <span
                                    className={`text-xs font-semibold ${
                                      item.source === 'Наш склад' ? 'text-[#15803D]' : 'text-[#1E40AF]'
                                    }`}
                                  >
                                    {item.source}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-[#111827]">
                                  {item.quantity}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums text-[#4B5563]">
                                  {formatPriceUAH(item.wholesalePrice)}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums font-medium text-[#111827]">
                                  {formatPriceUAH(item.retailPrice)}
                                </td>
                                <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#15803D]">
                                  +{formatPriceUAH(margin)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-[#F8FAFC] border-t border-[#E2E6EC] text-xs font-semibold">
                            <td colSpan={3} className="py-2.5 px-3 text-[#475569]">
                              Підсумок замовлення
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-[#475569]">
                              {formatPriceUAH(order.totalWholesale)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-[#111827]">
                              {formatPriceUAH(order.totalRetail)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-[#15803D]">
                              +{formatPriceUAH(order.totalProfit)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          {/* SECTOR A: Instant Actions (Auto-saved immediately) */}
          <div className="border-2 border-[#86EFAC] bg-[#F0FDF4]/60 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#BBF7D0]">
              <div>
                <h2 className="text-lg font-bold text-[#14532D]">
                  Сектор А — Миттєві дії та синхронізація
                </h2>
                <p className="text-xs text-[#166534] mt-0.5">
                  Кнопки у цьому блоці виконуються та зберігають результат одразу — натискати нижню кнопку збереження не потрібно.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#15803D] bg-[#DCFCE7] border border-[#86EFAC] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center">
                <Zap className="w-3.5 h-3.5" />
                <span>Зберігається автоматично одразу після дії</span>
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Instant Warehouse Sync */}
              <div className="bg-white border border-[#BBF7D0] rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#111827]">Склад СТО</h3>
                  <p className="text-xs text-[#475569] tabular-nums">
                    {settings ? (
                      <>
                        Позицій у базі:{' '}
                        <span className="font-bold text-[#111827]">{settings.warehouseItemCount}</span>
                        {settings.warehouseLastSync
                          ? ` · Оновлено ${new Date(settings.warehouseLastSync).toLocaleString('uk-UA')}`
                          : ''}
                      </>
                    ) : (
                      'Синхронізація товарів та акцій зі Складу СТО'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSyncWarehouse}
                  disabled={syncingWarehouse}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer min-h-[42px]"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingWarehouse ? 'animate-spin' : ''}`} />
                  <span>{syncingWarehouse ? 'Синхронізація...' : 'Синхронізувати склад'}</span>
                </button>
              </div>

              {/* Instant Store Sheet Test */}
              <div className="bg-white border border-[#BBF7D0] rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#111827]">Google Таблиця магазину</h3>
                  <p className="text-xs text-[#475569] tabular-nums">
                    {settings?.storeSheetLastPush
                      ? `Остання відправка: ${new Date(settings.storeSheetLastPush).toLocaleString('uk-UA')}`
                      : 'Тестова перевірка звʼязку з таблицею магазину'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestStoreSheet}
                  disabled={testingSheet}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer min-h-[42px]"
                >
                  <Send className="w-4 h-4" />
                  <span>{testingSheet ? 'Перевірка...' : 'Перевірити звʼязок'}</span>
                </button>
              </div>

              {/* Instant Telegram Test */}
              <div className="bg-white border border-[#BBF7D0] rounded-xl p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#111827]">Telegram-сповіщення</h3>
                  <p className="text-xs text-[#475569]">
                    Надіслати тестове повідомлення, використовуючи вказані нижче або збережені токен та Chat ID.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={testingTelegram}
                  onClick={handleTestTelegram}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#1E3A8A] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#93C5FD] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {testingTelegram
                      ? 'Надсилаємо тест...'
                      : 'Надіслати тестове повідомлення в Telegram'}
                  </span>
                </button>
              </div>
            </div>

            {telegramTestResult && (
              <div
                className={`p-3 rounded-lg border text-xs leading-relaxed ${
                  telegramTestResult.ok
                    ? 'bg-[#F0FDF4] border-[#86EFAC] text-[#15803D]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                }`}
              >
                {telegramTestResult.text}
              </div>
            )}

            {/* Instant Autotechnics CSV Upload (IndexedDB v3 + Windows-1251/UTF-8 auto-decode) */}
            <div className="bg-white border border-[#BBF7D0] rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#111827]">CSV-прайс Автотехнікс</h3>
                  <p className="text-xs text-[#5B6472] mt-0.5">
                    Розділювачі <span className="font-mono">;</span>, <span className="font-mono">,</span> або tab. Автовизначення{' '}
                    <span className="font-semibold">Windows-1251 / UTF-8</span>, колонки{' '}
                    <span className="font-mono">Brand, ItemNo, CatItemNo, Name, Price</span> і залишки (<span className="font-mono">&gt;9</span> та цифри). Зберігається у IndexedDB (<span className="font-mono">cdc_shop_autotechnics_db</span>).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg cursor-pointer self-start"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Зразок CSV</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 p-3 bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-lg">
                <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingCsv ? 'Імпорт...' : 'Завантажити CSV-файл'}</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileChange}
                    className="sr-only"
                    disabled={uploadingCsv}
                  />
                </label>
                <div className="text-xs text-[#4B5563] flex-1 space-y-0.5">
                  {autotechnicsIdb && autotechnicsIdb.count > 0 ? (
                    <p>
                      IndexedDB:{' '}
                      <span className="font-semibold text-[#111827]">{autotechnicsIdb.count}</span>{' '}
                      позицій
                      {autotechnicsIdb.filename ? ` (${autotechnicsIdb.filename})` : ''} ·{' '}
                      <span className="font-medium text-[#166534]">
                        {autotechnicsIdb.encoding === 'windows-1251' ? 'Windows-1251' : 'UTF-8'}
                      </span>
                      {autotechnicsIdb.warehouses.length > 0
                        ? ` · складів: ${autotechnicsIdb.warehouses.length}`
                        : ''}
                    </p>
                  ) : null}
                  {settings?.autotechnicsCsvCount ? (
                    <p>
                      Сервер:{' '}
                      <span className="font-semibold text-[#111827]">{settings.autotechnicsCsvCount}</span>{' '}
                      позицій
                      {settings.autotechnicsCsvFilename ? ` (${settings.autotechnicsCsvFilename})` : ''}
                    </p>
                  ) : !autotechnicsIdb?.count ? (
                    <p>CSV-прайс ще не завантажено.</p>
                  ) : null}
                </div>
                {((settings && settings.autotechnicsCsvCount > 0) ||
                  (autotechnicsIdb && autotechnicsIdb.count > 0)) && (
                  <button
                    type="button"
                    onClick={handleClearCsv}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#B91C1C] hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Очистити</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* SECTOR B: Form fields requiring manual Save */}
          <form
            onSubmit={handleSaveSettings}
            className="border-2 border-[#FCD34D] bg-[#FFFBEB]/40 rounded-2xl p-5 sm:p-6 space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#FDE68A]">
              <div>
                <h2 className="text-lg font-bold text-[#78350F]">
                  Сектор Б — Параметри магазину та інтеграцій
                </h2>
                <p className="text-xs text-[#92400E] mt-0.5">
                  Після редагування будь-яких полів нижче обовʼязково натисніть кнопку «Зберегти всі налаштування» внизу цього блоку.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#92400E] bg-[#FEF3C7] border border-[#FCD34D] rounded-lg whitespace-nowrap shrink-0 self-start sm:self-center">
                <Save className="w-3.5 h-3.5" />
                <span>Потребує натискання кнопки «Зберегти всі налаштування» внизу</span>
              </span>
            </div>

            {/* Store Google Sheet & STO Warehouse Google Sheet URLs */}
            <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#111827]">Посилання Google Таблиць та Google Входу</h2>
                <p className="text-sm text-[#5B6472] mt-0.5">
                  Адреси веб-додатків Apps Script для таблиці магазину та Складу СТО, а також Google OAuth Client ID.
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-semibold text-[#111827]">
                  URL Google Apps Script — Таблиця інтернет-магазину (покупці, замовлення, налаштування)
                </label>
                <input
                  type="url"
                  value={storeSheetScriptUrl}
                  onChange={(e) => setStoreSheetScriptUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="pt-4 border-t border-[#E5E7EB] space-y-2">
                <label className="block text-sm font-semibold text-[#111827]">
                  URL Google Apps Script — Склад СТО (перевіряється першим)
                </label>
                <input
                  type="url"
                  value={warehouseScriptUrl}
                  onChange={(e) => setWarehouseScriptUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div className="pt-4 border-t border-[#E5E7EB] space-y-2">
                <label
                  htmlFor="google-oauth-client-id"
                  className="block text-sm font-semibold text-[#111827]"
                >
                  Google OAuth Client ID (для входу покупців через Google)
                </label>
                <p className="text-xs text-[#5B6472]">
                  Створіть Web OAuth Client ID у Google Cloud Console та додайте домен сайту в
                  Authorized JavaScript origins. Після збереження покупці зможуть натискати «Продовжити
                  через Google» у кошику.
                </p>
                <input
                  id="google-oauth-client-id"
                  type="text"
                  value={googleOAuthClientId}
                  onChange={(e) => setGoogleOAuthClientId(e.target.value)}
                  placeholder="1234567890-xxxxxxxxxxxx.apps.googleusercontent.com"
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            </section>

            {/* Telegram Notifications Fields */}
            <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#111827]">
                    Telegram-сповіщення про замовлення та запис на СТО
                  </h2>
                  <p className="text-sm text-[#5B6472] mt-0.5">
                    Токен і Chat ID для миттєвих сповіщень при нових замовленнях та заявках «Записатися до автоелектрика/діагноста (м. Черкаси)». Перевірити відправку можна кнопкою у Секторі А вище.
                  </p>
                </div>
                {settings?.telegramHasToken && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('telegram')}
                    className="text-xs text-[#B91C1C] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Очистити токен
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="telegram-bot-token"
                    className="block text-sm font-semibold text-[#111827] mb-1.5"
                  >
                    Telegram Bot Token
                  </label>
                  <div className="relative">
                    <input
                      id="telegram-bot-token"
                      type={showTelegramToken ? 'text' : 'password'}
                      value={telegramBotToken}
                      onChange={(e) => setTelegramBotToken(e.target.value)}
                      autoComplete="off"
                      placeholder={
                        settings?.telegramHasToken
                          ? `Збережено: ${settings.telegramTokenMasked}`
                          : '123456789:AAHxxxxxxxxxxxxxxxxxxxxx'
                      }
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowTelegramToken((prev) => !prev)}
                      aria-label={showTelegramToken ? 'Приховати токен' : 'Показати токен'}
                      title={showTelegramToken ? 'Приховати токен' : 'Показати токен'}
                      className="absolute inset-y-0 right-0 px-3 flex items-center text-[#64748B] hover:text-[#111827] cursor-pointer"
                    >
                      {showTelegramToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <p className="text-xs text-[#5B6472] mt-1">
                    Отримайте токен у <span className="font-mono">@BotFather</span> та додайте бота в групу.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="telegram-chat-id"
                    className="block text-sm font-semibold text-[#111827] mb-1.5"
                  >
                    Telegram Chat ID
                  </label>
                  <input
                    id="telegram-chat-id"
                    type="text"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
                    autoComplete="off"
                    placeholder="-5377721016"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <p className="text-xs text-[#5B6472] mt-1">
                    Можна вказати ID спільної групи, напр. <span className="font-mono">-5377721016</span>, або кілька ID через кому.
                  </p>
                </div>
              </div>
            </section>

            {/* Markup & Store Price Correction */}
            <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-[#111827]">
                  Націнка та корекція цін магазину
                </h2>
                <p className="text-sm text-[#5B6472] mt-1">
                  Керуйте окремо націнкою на постачальників (API) та власною корекцією/акційною знижкою поверх синхронізованих цін Складу СТО.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-xl space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#111827]">
                      1. Націнка / знижка магазину на товари Складу СТО (%)
                    </h3>
                    <p className="text-xs text-[#5B6472] mt-0.5">
                      Накладається пропорційно і на стару перекреслену ціну, і на фінальну акційну ціну. Бейдж акції СТО залишається без змін.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="shop-markup-input" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Націнка / знижка магазину на товари Складу СТО (%)
                    </label>
                    <div className="relative max-w-[200px]">
                      <input
                        id="shop-markup-input"
                        type="number"
                        min="-90"
                        max="500"
                        step="0.5"
                        value={shopMarkupPercent}
                        onChange={(e) => setShopMarkupPercent(e.target.value)}
                        className="w-full px-3.5 py-2 pr-9 text-sm font-semibold tabular-nums bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#64748B]">%</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-1">
                      Введіть додатне число для націнки (напр. <span className="font-mono">10</span>), відʼємне для знижки (напр. <span className="font-mono">-10</span>) або <span className="font-mono">0</span>.
                    </p>
                  </div>

                  <div className="bg-white border border-[#E2E6EC] rounded-lg p-3 text-xs space-y-1">
                    <p className="font-semibold text-[#111827]">
                      Приклад для товару СТО {formatPriceUAH(exampleStoBasePrice)} (акція СТО -{exampleStoDiscountPct}%):
                    </p>
                    <p className="text-[#4B5563] tabular-nums">
                      Нова перекреслена ціна:{' '}
                      <span className="line-through text-[#94A3B8]">{formatPriceUAH(exampleAdjustedBase)}</span>
                      {' → '}Фінальна ціна:{' '}
                      <span className="font-bold text-[#DC2626]">{formatPriceUAH(exampleFinalPrice)}</span>
                    </p>
                    <p className="text-[#64748B]">
                      Бейдж: <span className="font-semibold text-[#DC2626]">-{exampleStoDiscountPct}% · {exampleStoDiscountName}</span>
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-xl space-y-4">
                  <div>
                    <h3 className="text-sm font-bold text-[#111827]">
                      2. Націнка на пропозиції постачальників
                    </h3>
                    <p className="text-xs text-[#5B6472] mt-0.5">
                      Додається до оптових цін (Юнік Трейд, АвтоНова-Д, Автотехнікс). За замовчуванням — 0%.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="markup-input" className="block text-xs font-medium text-[#374151] mb-1.5">
                      Відсоток націнки (від 0% і вище)
                    </label>
                    <div className="relative max-w-[200px]">
                      <input
                        id="markup-input"
                        type="number"
                        min="0"
                        max="500"
                        step="0.5"
                        required
                        value={markupPercent}
                        onChange={(e) => setMarkupPercent(e.target.value)}
                        className="w-full px-3.5 py-2 pr-9 text-sm font-semibold tabular-nums bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#64748B]">%</span>
                    </div>
                  </div>

                  <div className="bg-white border border-[#E2E6EC] rounded-lg p-3 text-xs space-y-1.5">
                    <p className="font-semibold text-[#111827]">Приклад розрахунку для постачальників</p>
                    <p className="text-[#4B5563] tabular-nums">
                      Закупка 1 000 ₴ → Ціна покупцю:{' '}
                      <span className="font-bold text-[#111827]">
                        {formatPriceUAH(1000 * (1 + previewMarkup / 100))}
                      </span>
                    </p>
                    <p className="text-[#4B5563] tabular-nums">
                      Закупка 2 500 ₴ → Ціна покупцю:{' '}
                      <span className="font-bold text-[#111827]">
                        {formatPriceUAH(2500 * (1 + previewMarkup / 100))}
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Suppliers API */}
            <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#111827]">Постачальники (API)</h2>
                <p className="text-sm text-[#5B6472] mt-0.5">
                  Усі облікові дані зберігаються виключно на сервері та ніколи не передаються у браузер покупців.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#111827]">Юнік Трейд (UniqueTrade)</h3>
                    {settings?.uniqueTradeHasKey && (
                      <button
                        type="button"
                        onClick={() => handleClearKey('uniqueTrade')}
                        className="text-xs text-[#B91C1C] hover:underline cursor-pointer"
                      >
                        Очистити ключ
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-1 bg-[#E5E7EB]/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setUniqueTradeMode('demo')}
                      className={`py-1.5 px-2 text-xs font-semibold rounded-md cursor-pointer ${
                        uniqueTradeMode === 'demo' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
                      }`}
                    >
                      Тестовий (демо)
                    </button>
                    <button
                      type="button"
                      onClick={() => setUniqueTradeMode('live')}
                      className={`py-1.5 px-2 text-xs font-semibold rounded-md cursor-pointer ${
                        uniqueTradeMode === 'live' ? 'bg-white text-[#1D4ED8] shadow-sm' : 'text-[#4B5563]'
                      }`}
                    >
                      Бойовий API
                    </button>
                  </div>
                  <input
                    type="url"
                    value={uniqueTradeApiUrl}
                    onChange={(e) => setUniqueTradeApiUrl(e.target.value)}
                    placeholder="https://order24-api.utr.ua"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="text"
                    value={uniqueTradeLogin}
                    onChange={(e) => setUniqueTradeLogin(e.target.value)}
                    placeholder="Email / Логін UniqueTrade"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="password"
                    value={uniqueTradeApiKey}
                    onChange={(e) => setUniqueTradeApiKey(e.target.value)}
                    placeholder={
                      settings?.uniqueTradeHasKey
                        ? `Збережено: ${settings.uniqueTradeKeyMasked}`
                        : 'API-ключ / Токен або пароль'
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    disabled={testingUtr}
                    onClick={handleTestUniqueTrade}
                    className="w-full py-2 px-3 text-xs font-semibold text-[#1E3A8A] bg-white hover:bg-[#EFF6FF] border border-[#93C5FD] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    {testingUtr ? 'Перевіряємо пошук VKM31271...' : 'Перевірити пошук (VKM31271)'}
                  </button>
                  {utrTestResult && (
                    <div
                      className={`p-2.5 rounded-lg border text-xs leading-relaxed ${
                        utrTestResult.ok
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      {utrTestResult.text}
                    </div>
                  )}
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#111827]">АвтоНова-Д</h3>
                    {settings?.autonovaHasPassword && (
                      <button
                        type="button"
                        onClick={() => handleClearKey('autonova')}
                        className="text-xs text-[#B91C1C] hover:underline cursor-pointer"
                      >
                        Очистити пароль
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="url"
                      value={autonovaAuthUrl}
                      onChange={(e) => setAutonovaAuthUrl(e.target.value)}
                      placeholder="https://auth.autonovad.ua/realms/AutonovaD/protocol/openid-connect/token"
                      aria-label="URL авторизації АвтоНова-Д"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                    <input
                      type="url"
                      value={autonovaCatalogUrl}
                      onChange={(e) => setAutonovaCatalogUrl(e.target.value)}
                      placeholder="https://api.autonovad.ua/dev/api/v1"
                      aria-label="URL каталогу АвтоНова-Д"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={autonovaLogin}
                      onChange={(e) => setAutonovaLogin(e.target.value)}
                      placeholder="Логін"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                    <input
                      type="text"
                      value={autonovaClientId}
                      onChange={(e) => setAutonovaClientId(e.target.value)}
                      placeholder="ID клієнта"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <input
                    type="password"
                    value={autonovaPassword}
                    onChange={(e) => setAutonovaPassword(e.target.value)}
                    placeholder={
                      settings?.autonovaHasPassword
                        ? `Збережено: ${settings.autonovaPasswordMasked}`
                        : 'Пароль АвтоНова-Д'
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    disabled={testingAutonova}
                    onClick={handleTestAutonova}
                    className="w-full py-2 px-3 text-xs font-semibold text-[#1E3A8A] bg-white hover:bg-[#EFF6FF] border border-[#93C5FD] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    {testingAutonova
                      ? 'Перевіряємо пошук 06A115561B...'
                      : 'Перевірити пошук (06A115561B)'}
                  </button>
                  {autonovaTestResult && (
                    <div
                      className={`p-2.5 rounded-lg border text-xs leading-relaxed space-y-1 ${
                        autonovaTestResult.ok
                          ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                          : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
                      }`}
                    >
                      <p className="font-medium">{autonovaTestResult.text}</p>
                      {autonovaTestResult.details && (
                        <p className="text-[11px] opacity-85 font-mono break-words">
                          {autonovaTestResult.details}
                        </p>
                      )}
                      {autonovaTestResult.rawPreview && (
                        <p className="text-[11px] opacity-90 font-mono break-all bg-black/5 rounded px-2 py-1">
                          Сирий JSON (перші 150 симв.): {autonovaTestResult.rawPreview}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#111827]">
                      Каталог оригінальних схем за VIN (Laximo / Parts-Catalogs API)
                    </h3>
                    <p className="text-xs text-[#5B6472] mt-0.5">
                      Після підключення у вікні підбору за VIN автоматично відкриватимуться клікабельні оригінальні креслення вузлів. Ключ зберігається лише на сервері.
                    </p>
                  </div>
                  {settings?.laximoHasKey && (
                    <button
                      type="button"
                      onClick={() => handleClearKey('laximo')}
                      className="text-xs text-[#B91C1C] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Очистити ключ
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="url"
                    value={laximoApiUrl}
                    onChange={(e) => setLaximoApiUrl(e.target.value)}
                    placeholder="URL API (напр. https://api.parts-catalogs.com/v1)"
                    aria-label="URL API каталогу оригінальних схем"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="password"
                    value={laximoApiKey}
                    onChange={(e) => setLaximoApiKey(e.target.value)}
                    placeholder={
                      settings?.laximoHasKey
                        ? `Збережено: ${settings.laximoKeyMasked}`
                        : 'API-ключ Laximo / Parts-Catalogs'
                    }
                    aria-label="API-ключ каталогу оригінальних схем"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>
            </section>

            {/* Contacts & Branding */}
            {storefrontDraft && (
              <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-5">
                <div>
                  <h2 className="text-lg font-bold text-[#111827]">Контакти та оформлення вітрини</h2>
                  <p className="text-sm text-[#5B6472] mt-0.5">
                    Телефон магазину, email, графік роботи, IBAN та заголовки на головній.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Назва магазину</label>
                    <input
                      type="text"
                      value={storefrontDraft.storeName}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, storeName: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Короткий логотип / абревіатура</label>
                    <input
                      type="text"
                      value={storefrontDraft.shortLogo}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, shortLogo: e.target.value })}
                      placeholder="CDC"
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div className="md:col-span-2 p-4 bg-[#F8FAFC] border border-[#E2E6EC] rounded-xl space-y-3">
                    <p className="text-sm font-semibold text-[#111827]">Емблема / Логотип магазину</p>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                      <div className="w-16 h-16 rounded-lg border border-[#E2E6EC] bg-white flex items-center justify-center overflow-hidden shrink-0">
                        {storefrontDraft.logoUrl ? (
                          <img
                            src={storefrontDraft.logoUrl}
                            alt="Попередній перегляд емблеми"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain p-1"
                          />
                        ) : (
                          <span className="text-sm font-extrabold text-[#1D4ED8]">
                            {storefrontDraft.shortLogo || 'CDC'}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 space-y-2 min-w-0">
                        <input
                          type="text"
                          value={storefrontDraft.logoUrl.startsWith('data:') ? '' : storefrontDraft.logoUrl}
                          onChange={(e) =>
                            setStorefrontDraft({ ...storefrontDraft, logoUrl: e.target.value })
                          }
                          placeholder={
                            storefrontDraft.logoUrl.startsWith('data:')
                              ? 'Емблему завантажено з пристрою (можна замінити URL)'
                              : 'https://example.com/logo.png'
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={logoInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={handleLogoFileChange}
                          />
                          <button
                            type="button"
                            disabled={uploadingLogo}
                            onClick={() => logoInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111827] bg-white hover:bg-[#E2E8F0] border border-[#D1D5DB] rounded-lg cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{uploadingLogo ? 'Стиснення...' : 'Завантажити емблему з пристрою'}</span>
                          </button>
                          {storefrontDraft.logoUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                logoClearedRef.current = true;
                                setStorefrontDraft({ ...storefrontDraft, logoUrl: '' });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] bg-white hover:bg-[#FEF2F2] border border-[#FECACA] rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Видалити емблему</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Основний телефон магазину</label>
                    <input
                      type="text"
                      value={storefrontDraft.phonePrimary}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, phonePrimary: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Додатковий телефон</label>
                    <input
                      type="text"
                      value={storefrontDraft.phoneSecondary}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, phoneSecondary: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Email магазину</label>
                    <input
                      type="email"
                      value={storefrontDraft.email}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, email: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Графік роботи</label>
                    <input
                      type="text"
                      value={storefrontDraft.workHours}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, workHours: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">Адреса самовивозу (м. Черкаси)</label>
                    <input
                      type="text"
                      value={storefrontDraft.pickupAddress}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, pickupAddress: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Отримувач IBAN</label>
                    <input
                      type="text"
                      value={storefrontDraft.ibanRecipient}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, ibanRecipient: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">ЄДРПОУ / ІПН</label>
                    <input
                      type="text"
                      value={storefrontDraft.ibanEdrpou}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, ibanEdrpou: e.target.value })}
                      className="w-full px-3 py-2 font-mono text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">Номер рахунку IBAN</label>
                    <input
                      type="text"
                      value={storefrontDraft.ibanCode}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, ibanCode: e.target.value })}
                      className="w-full px-3 py-2 font-mono text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-[#374151] mb-1">Заголовок на головній</label>
                    <input
                      type="text"
                      value={storefrontDraft.heroTitle}
                      onChange={(e) => setStorefrontDraft({ ...storefrontDraft, heroTitle: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                </div>
              </section>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer min-h-[44px]"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'Збереження...' : 'Зберегти всі налаштування'}</span>
              </button>
            </div>
          </form>

          {/* Isolated Admin Profile Card (current authenticated admin ONLY) */}
          <section className="bg-white border border-[#E2E6EC] rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <UserCog className="w-4 h-4 text-[#1D4ED8]" />
                <h2 className="text-base font-bold text-[#111827]">
                  Мій обліковий запис (Зміна логіна та пароля)
                </h2>
              </div>
              <span className="text-xs font-medium text-[#475569]">
                Авторизовано: <strong className="text-[#111827]">{currentAdmin.displayName}</strong>
              </span>
            </div>

            <p className="text-xs text-[#5B6472]">
              Ви бачите та можете змінювати виключно власний логін і пароль. Дані іншого адміністратора приховані для безпеки. Зміни автоматично синхронізуються з Google Таблицею магазину.
            </p>

            <form onSubmit={handleUpdateAccount} className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-end">
              <div>
                <label htmlFor="my-admin-login" className="block text-xs font-medium text-[#374151] mb-1">
                  Новий логін
                </label>
                <input
                  id="my-admin-login"
                  type="text"
                  required
                  autoComplete="username"
                  value={myLogin}
                  onChange={(e) => setMyLogin(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>

              <div>
                <label htmlFor="my-admin-confirm-pass" className="block text-xs font-medium text-[#374151] mb-1">
                  Поточний пароль для підтвердження
                </label>
                <div className="relative">
                  <input
                    id="my-admin-confirm-pass"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    placeholder="Введіть поточний пароль"
                    className="w-full pl-3 pr-10 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Приховати поточний пароль' : 'Показати поточний пароль'}
                    title={showConfirmPassword ? 'Приховати пароль' : 'Показати пароль'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-[#64748B] hover:text-[#111827] cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="my-admin-new-pass" className="block text-xs font-medium text-[#374151] mb-1">
                  Новий пароль (необовʼязково)
                </label>
                <div className="relative">
                  <input
                    id="my-admin-new-pass"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={myNewPassword}
                    onChange={(e) => setMyNewPassword(e.target.value)}
                    placeholder="Залиште порожнім, щоб не змінювати"
                    className="w-full pl-3 pr-10 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Приховати новий пароль' : 'Показати новий пароль'}
                    title={showNewPassword ? 'Приховати пароль' : 'Показати пароль'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-[#64748B] hover:text-[#111827] cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="my-admin-confirm-new-pass" className="block text-xs font-medium text-[#374151] mb-1">
                  Підтвердження нового пароля
                </label>
                <div className="relative">
                  <input
                    id="my-admin-confirm-new-pass"
                    type={showConfirmNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required={myNewPassword.trim().length > 0}
                    value={myConfirmNewPassword}
                    onChange={(e) => setMyConfirmNewPassword(e.target.value)}
                    placeholder="Повторіть новий пароль"
                    className="w-full pl-3 pr-10 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmNewPassword((prev) => !prev)}
                    aria-label={
                      showConfirmNewPassword
                        ? 'Приховати підтвердження нового пароля'
                        : 'Показати підтвердження нового пароля'
                    }
                    title={showConfirmNewPassword ? 'Приховати пароль' : 'Показати пароль'}
                    className="absolute inset-y-0 right-0 px-2.5 flex items-center text-[#64748B] hover:text-[#111827] cursor-pointer"
                  >
                    {showConfirmNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="md:col-span-2 flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={savingAccount}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors cursor-pointer min-h-[42px]"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingAccount ? 'Збереження...' : 'Зберегти новий логін і пароль'}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
