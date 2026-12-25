import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Image as ImageIcon, Link2, Package, Search, Trash2, Upload, X } from 'lucide-react';
import { formatPriceUAH, type AdminWarehouseItem } from '../types';
import {
  applyPhotoEntryToMap,
  isLikelyDirectImageUrl,
  loadCachedProductPhotos,
  mergeProductPhotos,
  normalizePhotoSkuKey,
  saveCachedProductPhotos,
} from '../utils/productPhotos';
import { extractWarehouseSku, resolveWarehousePricing } from '../utils/warehouseMapping';

interface AdminWarehousePhotosProps {
  token: string;
  refreshSignal: number;
  warehouseScriptUrl?: string;
  productPhotos: Record<string, string>;
  onProductPhotosUpdated: (next: Record<string, string>) => void;
  onPhotosChanged: () => void;
}

const INVALID_IMAGE_URL_WARNING = 'Вставте пряме посилання на зображення (.jpg, .png, .webp)';
const WAREHOUSE_ITEMS_CACHE_KEY = 'cdc_warehouse_items_v1';
const PUBLIC_WAREHOUSE_ITEMS_KEY = 'cdc_warehouse_items';
const MANUAL_PRICES_CACHE_KEY = 'cdc_manual_prices';
const WAREHOUSE_SCRIPT_URL_CACHE_KEY = 'cdc_warehouse_script_url';
const MAX_DIMENSION = 480;

function loadCachedManualPrices(): Record<string, number> {
  try {
    const raw = localStorage.getItem(MANUAL_PRICES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = typeof v === 'number' ? v : Number(v);
      if (k.trim() && Number.isFinite(n) && n > 0) {
        out[k.trim()] = Math.round(n * 100) / 100;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveCachedManualPrices(map: Record<string, number>) {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(MANUAL_PRICES_CACHE_KEY);
    } else {
      localStorage.setItem(MANUAL_PRICES_CACHE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedWarehouseItems(): AdminWarehouseItem[] {
  try {
    const raw = localStorage.getItem(WAREHOUSE_ITEMS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (it): it is AdminWarehouseItem =>
        Boolean(it) && typeof it === 'object' && typeof it.id === 'string' && typeof it.sku === 'string'
    );
  } catch {
    return [];
  }
}

function saveCachedWarehouseItems(items: AdminWarehouseItem[]) {
  try {
    localStorage.setItem(WAREHOUSE_ITEMS_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedWarehouseScriptUrl(propUrl?: string): string {
  const fromProp = (propUrl || '').trim();
  if (fromProp) return fromProp;
  try {
    return (localStorage.getItem(WAREHOUSE_SCRIPT_URL_CACHE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function toNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/\s+/g, '').replace(',', '.').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function pickField(row: Record<string, unknown>, keys: string[]): string {
  const entries = Object.entries(row).map(([k, v]) => [k.toLowerCase().trim(), v] as const);
  for (const wanted of keys) {
    const hit = entries.find(([k]) => k === wanted || k.includes(wanted));
    if (hit && hit[1] !== undefined && hit[1] !== null && String(hit[1]).trim() !== '') {
      return String(hit[1]).trim();
    }
  }
  return '';
}

function extractRawWarehouseRows(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
  }
  if (!payload || typeof payload !== 'object') return [];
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
        return (nested[key] as unknown[]).filter(
          (r): r is Record<string, unknown> => typeof r === 'object' && r !== null
        );
      }
    }
  }
  for (const key of ['items', 'data', 'rows', 'products', 'results', 'sklad']) {
    if (Array.isArray(obj[key])) {
      return (obj[key] as unknown[]).filter(
        (r): r is Record<string, unknown> => typeof r === 'object' && r !== null
      );
    }
  }
  return [];
}

function mapDirectWarehouseRows(
  rows: Array<Record<string, unknown>>,
  photos: Record<string, string>
): AdminWarehouseItem[] {
  const mapped: AdminWarehouseItem[] = [];
  rows.forEach((item, idx) => {
    const { rawId, cleanSku } = extractWarehouseSku(item, idx);
    const rawTitle =
      (typeof item.name === 'string' && item.name.trim()) ||
      (typeof item.title === 'string' && item.title.trim()) ||
      pickField(item, ['name', 'title', 'назва', 'найменування']);
    const hasAnySkuSource = cleanSku && !/^CDC-\d+$/.test(cleanSku);
    if (!hasAnySkuSource && !rawTitle) return;

    const brand =
      (typeof item.brand === 'string' && item.brand.trim()) ||
      pickField(item, ['brand', 'бренд', 'виробник']) ||
      'CDC';
    const title = rawTitle || `${brand} ${cleanSku}`;
    const hasExplicitStockFields = item.stockQty !== undefined || item.reservedQty !== undefined;
    const stock = hasExplicitStockFields
      ? Math.max(0, Math.round(toNumber(item.stockQty) - toNumber(item.reservedQty)))
      : Math.max(
          0,
          Math.round(
            toNumber(
              pickField(item, ['stock', 'qty', 'quantity', 'залишок', 'наявність', 'кількість', 'count', 'rest'])
            )
          )
        );
    const pricing = resolveWarehousePricing(item);
    const rawImage =
      typeof item.imageUrl === 'string'
        ? item.imageUrl.trim()
        : pickField(item, ['imageurl', 'image', 'photo', 'img']);
    const safeId = `wh-${rawId || cleanSku}-${idx}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const customPhotoUrl = (photos[cleanSku] || photos[safeId] || '').trim();

    mapped.push({
      id: safeId,
      sku: cleanSku,
      brand,
      title,
      price: pricing.retailPrice,
      baseSalePrice: pricing.baseSalePrice,
      discountPercent: pricing.discountPercent,
      discountTitle: pricing.discountTitle,
      stock,
      sourceImageUrl: rawImage,
      customPhotoUrl,
      effectivePhotoUrl: customPhotoUrl || rawImage,
    });
  });
  return mapped;
}

async function compressImageToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || MAX_DIMENSION;
    const natH = img.naturalHeight || MAX_DIMENSION;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не підтримує стиснення зображень.');

    const scaleSteps = [1, 0.8, 0.65, 0.5];
    const qualitySteps = [0.8, 0.7, 0.58, 0.45];
    let best = '';

    for (const stepScale of scaleSteps) {
      const scale = Math.min(1, MAX_DIMENSION / Math.max(natW, natH)) * stepScale;
      const width = Math.max(1, Math.round(natW * scale));
      const height = Math.max(1, Math.round(natH * scale));
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const q of qualitySteps) {
        const webp = canvas.toDataURL('image/webp', q);
        const jpeg = canvas.toDataURL('image/jpeg', q);
        const chosen = webp.startsWith('data:image/webp') && webp.length < jpeg.length ? webp : jpeg;
        best = chosen;
        if (chosen.length <= 42_000) {
          return chosen;
        }
      }
    }

    if (best.length > 45_000) {
      throw new Error(
        'Фото занадто велике для збереження в Google Таблиці. Вставте пряме URL-посилання (.jpg, .png, .webp).'
      );
    }
    return best;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getEffectiveItemPhoto(
  item: AdminWarehouseItem,
  productPhotos: Record<string, string>
): string {
  const skuUpper = normalizePhotoSkuKey(item.sku);
  return (
    (skuUpper && productPhotos[skuUpper]) ||
    productPhotos[item.id] ||
    item.effectivePhotoUrl ||
    item.customPhotoUrl ||
    item.sourceImageUrl ||
    ''
  ).trim();
}

export function AdminWarehousePhotos({
  token,
  refreshSignal,
  warehouseScriptUrl,
  productPhotos,
  onProductPhotosUpdated,
  onPhotosChanged,
}: AdminWarehousePhotosProps) {
  const initialCachedItems = useMemo(() => loadCachedWarehouseItems(), []);
  const [items, setItems] = useState<AdminWarehouseItem[]>(initialCachedItems);
  const [loading, setLoading] = useState<boolean>(initialCachedItems.length === 0);
  const [search, setSearch] = useState('');
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>(() => {
    const drafts: Record<string, string> = {};
    const cachedPhotos = loadCachedProductPhotos();
    initialCachedItems.forEach((it) => {
      const effective = getEffectiveItemPhoto(it, cachedPhotos);
      drafts[it.id] = effective.startsWith('data:') ? '' : effective;
    });
    return drafts;
  });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [priceBusyId, setPriceBusyId] = useState<string | null>(null);
  const [manualPrices, setManualPrices] = useState<Record<string, number>>(() => loadCachedManualPrices());
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [failedPreviewSrc, setFailedPreviewSrc] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const onProductPhotosUpdatedRef = useRef(onProductPhotosUpdated);
  onProductPhotosUpdatedRef.current = onProductPhotosUpdated;
  const warehouseScriptUrlRef = useRef(warehouseScriptUrl);
  warehouseScriptUrlRef.current = warehouseScriptUrl;

  const hydrateList = useCallback((list: AdminWarehouseItem[], mergedPhotos: Record<string, string>) => {
    saveCachedWarehouseItems(list);
    setItems(list);
    setUrlDrafts((prev) => {
      const next: Record<string, string> = { ...prev };
      list.forEach((it) => {
        if (next[it.id] !== undefined) return;
        const effective = getEffectiveItemPhoto(it, mergedPhotos);
        next[it.id] = effective.startsWith('data:') ? '' : effective;
      });
      return next;
    });
    setFailedPreviewSrc({});
  }, []);

  const fetchItems = useCallback(async () => {
    const cachedList = loadCachedWarehouseItems();
    if (cachedList.length === 0) {
      setLoading(true);
    }

    let loaded = false;
    try {
      const res = await fetch('/api/admin/warehouse-items', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const list = (data.items || []) as AdminWarehouseItem[];
        const serverManualPrices =
          data.manualPrices && typeof data.manualPrices === 'object' && !Array.isArray(data.manualPrices)
            ? (data.manualPrices as Record<string, number>)
            : null;
        if (serverManualPrices) {
          saveCachedManualPrices(serverManualPrices);
          setManualPrices(serverManualPrices);
          setPriceDrafts({});
        }
        const mergedPhotos = mergeProductPhotos(
          loadCachedProductPhotos(),
          data.productPhotos as Record<string, unknown> | undefined
        );
        saveCachedProductPhotos(mergedPhotos);
        onProductPhotosUpdatedRef.current(mergedPhotos);

        if (list.length > 0) {
          const cachedSyncRaw = (() => {
            try {
              return (localStorage.getItem('cdc_warehouse_last_sync') || '').trim();
            } catch {
              return '';
            }
          })();
          const serverSyncRaw =
            typeof data.warehouseLastSync === 'string' ? data.warehouseLastSync.trim() : '';
          const cachedTs = cachedSyncRaw ? Date.parse(cachedSyncRaw) : 0;
          const serverTs = serverSyncRaw ? Date.parse(serverSyncRaw) : 0;
          const keepCached =
            cachedList.length > 0 &&
            Number.isFinite(cachedTs) &&
            cachedTs > 0 &&
            cachedTs > (Number.isFinite(serverTs) ? serverTs : 0);
          if (keepCached) {
            hydrateList(cachedList, mergedPhotos);
          } else {
            hydrateList(list, mergedPhotos);
            if (serverSyncRaw) {
              try {
                localStorage.setItem('cdc_warehouse_last_sync', serverSyncRaw);
              } catch {
                // Ignore storage quota errors
              }
            }
          }
          loaded = true;
        }
      }
    } catch {
      // Fall through to direct Google Apps Script fetch below
    }

    if (!loaded) {
      const directUrl = readCachedWarehouseScriptUrl(warehouseScriptUrlRef.current);
      if (directUrl) {
        try {
          const directRes = await fetch(directUrl);
          if (directRes.ok) {
            const payload = await directRes.json();
            const rawRows = extractRawWarehouseRows(payload);
            const cachedPhotos = loadCachedProductPhotos();
            const mapped = mapDirectWarehouseRows(rawRows, cachedPhotos);
            if (mapped.length > 0) {
              hydrateList(mapped, cachedPhotos);
              loaded = true;
            }
          }
        } catch {
          // Leave existing cached items intact and show gentle error if none exist
        }
      }
    }

    if (!loaded && cachedList.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Не вдалося завантажити товари складу. Перевірте URL Google Apps Script у розділі «Налаштування та інтеграції».',
      });
    }
  }, [token, hydrateList]);

  useEffect(() => {
    let active = true;
    fetchItems().finally(() => {
      if (active) {
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [fetchItems, refreshSignal]);

  const savePhoto = async (item: AdminWarehouseItem, photoUrl: string, successText: string) => {
    const cleanUrl = photoUrl.trim();
    if (cleanUrl && !isLikelyDirectImageUrl(cleanUrl)) {
      setFeedback({ type: 'err', text: INVALID_IMAGE_URL_WARNING });
      return;
    }

    setFeedback(null);
    setBusyId(item.id);
    try {
      const res = await fetch('/api/admin/warehouse-photo', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: item.id,
          sku: item.sku,
          photoUrl: cleanUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося зберегти фото.' });
        return;
      }

      const baseMap = mergeProductPhotos(
        loadCachedProductPhotos(),
        data.productPhotos as Record<string, unknown> | undefined
      );
      const nextMap = applyPhotoEntryToMap(baseMap, item.sku, item.id, cleanUrl);
      saveCachedProductPhotos(nextMap);
      onProductPhotosUpdatedRef.current(nextMap);

      const updatedList = ((data.items || items) as AdminWarehouseItem[]).map((it) => {
        if (it.id !== item.id) return it;
        return {
          ...it,
          customPhotoUrl: cleanUrl,
          effectivePhotoUrl: cleanUrl,
        };
      });
      saveCachedWarehouseItems(updatedList);
      setItems(updatedList);
      setUrlDrafts((prev) => ({
        ...prev,
        [item.id]: cleanUrl.startsWith('data:') ? '' : cleanUrl,
      }));
      setFailedPreviewSrc((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      setFeedback({ type: 'ok', text: successText });
      onPhotosChanged();
    } catch {
      setFeedback({ type: 'err', text: 'Помилка мережі під час збереження фото.' });
    } finally {
      setBusyId(null);
    }
  };

  const getItemManualPrice = (item: AdminWarehouseItem): number | undefined => {
    const skuUpper = item.sku.trim().toUpperCase();
    if (typeof item.manualPrice === 'number' && item.manualPrice > 0) return item.manualPrice;
    const fromMap = manualPrices[item.id] ?? manualPrices[skuUpper];
    return typeof fromMap === 'number' && fromMap > 0 ? fromMap : undefined;
  };

  const saveManualPrice = async (item: AdminWarehouseItem, rawPrice: string | null) => {
    let numericPrice: number | null = null;
    if (rawPrice !== null && rawPrice.trim() !== '') {
      const parsed = Number(rawPrice.replace(/\s+/g, '').replace(',', '.'));
      if (!Number.isFinite(parsed) || parsed < 0) {
        setFeedback({ type: 'err', text: 'Вкажіть коректну ціну в гривнях (наприклад, 3005).' });
        return;
      }
      numericPrice = parsed > 0 ? Math.round(parsed * 100) / 100 : null;
    }

    setFeedback(null);
    setPriceBusyId(item.id);
    try {
      const res = await fetch('/api/admin/warehouse-price', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: item.id,
          sku: item.sku,
          price: numericPrice,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося оновити ціну товару.' });
        return;
      }
      const nextManualMap =
        data.manualPrices && typeof data.manualPrices === 'object'
          ? (data.manualPrices as Record<string, number>)
          : {};
      saveCachedManualPrices(nextManualMap);
      setManualPrices(nextManualMap);
      if (Array.isArray(data.items) && data.items.length > 0) {
        saveCachedWarehouseItems(data.items as AdminWarehouseItem[]);
        setItems(data.items as AdminWarehouseItem[]);
      }
      if (Array.isArray(data.publicWarehouseItems) && data.publicWarehouseItems.length > 0) {
        try {
          localStorage.setItem(PUBLIC_WAREHOUSE_ITEMS_KEY, JSON.stringify(data.publicWarehouseItems));
        } catch {
          // Ignore storage quota errors
        }
      }
      setPriceDrafts((prev) => {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      });
      setFeedback({
        type: 'ok',
        text:
          numericPrice !== null
            ? `Ручну ціну ${formatPriceUAH(numericPrice)} для «${item.sku}» збережено${data.sheetSynced ? ' та синхронізовано з Google Таблицею' : ''}. Діє до наступної синхронізації складу.`
            : `Ручну ціну для «${item.sku}» скинуто — повернуто розрахункову ціну СТО.`,
      });
      onPhotosChanged();
    } catch {
      setFeedback({ type: 'err', text: 'Помилка мережі під час збереження ручної ціни.' });
    } finally {
      setPriceBusyId(null);
    }
  };

  const handleFileChange = async (item: AdminWarehouseItem, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Підтримуються лише файли JPEG, PNG або WebP.' });
      return;
    }
    setFeedback(null);
    setBusyId(item.id);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await savePhoto(item, dataUrl, `Фото для «${item.sku}» стиснуто та збережено.`);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не вдалося обробити зображення.',
      });
      setBusyId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.sku.toLowerCase().includes(q) ||
        it.brand.toLowerCase().includes(q) ||
        it.title.toLowerCase().includes(q)
    );
  }, [items, search]);

  const withPhotoCount = items.filter((it) => {
    const src = getEffectiveItemPhoto(it, productPhotos);
    return Boolean(src) && isLikelyDirectImageUrl(src);
  }).length;

  return (
    <div className="mt-6 space-y-5">
      <section className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-[#1D4ED8]" />
              <span>Фотографії товарів зі Складу СТО</span>
            </h2>
            <p className="text-xs text-[#5B6472] mt-1">
              Вставте пряме URL-посилання (<span className="font-mono">https://...</span>) на фото з інтернету
              (.jpg, .png, .webp) — посилання одразу зберігається у браузері та синхронізується з вкладкою
              «Налаштування» Google Таблиці.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15803D] bg-[#DCFCE7] border border-[#86EFAC] rounded-lg px-2.5 py-2 whitespace-nowrap">
              ⚡ Зберігається автоматично одразу після дії
            </span>
            <div className="text-xs font-semibold text-[#334155] bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg px-3 py-2 tabular-nums">
              Із фото: {withPhotoCount} / {items.length}
            </div>
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Пошук за артикулом, брендом або назвою..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-lg border text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {loading && items.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-8 text-center text-sm text-[#5B6472]">
          Завантаження списку товарів складу...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-8 text-center text-sm text-[#5B6472]">
          {items.length === 0
            ? 'Склад СТО ще не синхронізовано. Перейдіть у «Налаштування та інтеграції» і натисніть «Синхронізувати склад».'
            : 'За вашим фільтром товарів не знайдено.'}
        </div>
      ) : (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-semibold text-[#475569]">
                  <th className="py-3 px-4 min-w-[220px]">Товар зі складу</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Залишок / Ціна</th>
                  <th className="py-3 px-4 min-w-[440px]">Пряме URL-посилання на фото (https://...) та превʼю</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredItems.map((item) => {
                  const isBusy = busyId === item.id;
                  const savedPhoto = getEffectiveItemPhoto(item, productPhotos);
                  const draft = urlDrafts[item.id] ?? '';
                  const trimmedDraft = draft.trim();
                  const previewSrc = trimmedDraft || savedPhoto;
                  const draftHasSyntaxError =
                    trimmedDraft.length > 0 && !isLikelyDirectImageUrl(trimmedDraft);
                  const savedHasSyntaxError =
                    !trimmedDraft && savedPhoto.length > 0 && !isLikelyDirectImageUrl(savedPhoto);
                  const previewFailed =
                    Boolean(previewSrc) && failedPreviewSrc[item.id] === previewSrc;
                  const showInvalidWarning =
                    draftHasSyntaxError || savedHasSyntaxError || previewFailed;
                  const canShowImage =
                    Boolean(previewSrc) && !draftHasSyntaxError && !savedHasSyntaxError && !previewFailed;
                  const isDataUrl = savedPhoto.startsWith('data:') && !trimmedDraft;

                  return (
                    <tr key={item.id} className="align-middle hover:bg-[#F8FAFC]/60">
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#111827] leading-snug line-clamp-2">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          <span className="font-semibold text-[#334155]">{item.brand}</span>
                          {' · '}
                          <span className="font-mono font-semibold text-[#1E3A8A]">{item.sku}</span>
                        </p>
                        {isDataUrl && !showInvalidWarning && (
                          <p className="text-[11px] font-medium text-[#15803D] mt-1">
                            Збережено стиснуте фото з пристрою
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap tabular-nums">
                        {(() => {
                          const activeManual = getItemManualPrice(item);
                          const priceDraft = priceDrafts[item.id] ?? (activeManual !== undefined ? String(activeManual) : '');
                          const isPriceBusy = priceBusyId === item.id;
                          return (
                            <div className="flex flex-col items-end gap-1.5">
                              <div>
                                {item.baseSalePrice && item.baseSalePrice > item.price && (
                                  <p className="text-[11px] line-through text-slate-400">
                                    {formatPriceUAH(item.baseSalePrice)}
                                  </p>
                                )}
                                <p className={`font-bold ${item.discountPercent && item.discountPercent > 0 ? 'text-red-600' : 'text-[#111827]'}`}>
                                  {formatPriceUAH(item.price)}
                                </p>
                                {item.discountPercent && item.discountPercent > 0 && (
                                  <p className="text-[11px] font-semibold text-red-600">
                                    -{item.discountPercent}%
                                    {item.discountTitle ? ` · ${item.discountTitle}` : ''}
                                  </p>
                                )}
                                <p
                                  className={`text-xs mt-0.5 font-medium ${
                                    item.stock > 0 ? 'text-[#15803D]' : 'text-[#64748B]'
                                  }`}
                                >
                                  {item.stock > 0 ? `В наявності: ${item.stock}` : 'Немає в наявності'}
                                </p>
                              </div>

                              <div className="pt-1 border-t border-[#E5E7EB] w-full min-w-[168px]">
                                <label className="block text-[10px] font-semibold text-[#475569] mb-1 text-left">
                                  Ціна в магазині (₴)
                                  {activeManual !== undefined && (
                                    <span className="ml-1 text-[#B45309]">· ручна</span>
                                  )}
                                </label>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    disabled={isPriceBusy}
                                    value={priceDraft}
                                    placeholder={String(item.price)}
                                    onChange={(e) =>
                                      setPriceDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        saveManualPrice(item, priceDraft);
                                      }
                                    }}
                                    aria-label={`Ціна в магазині для ${item.sku}`}
                                    className={`w-[96px] px-2 py-1 text-xs font-semibold tabular-nums border rounded-md bg-white focus:outline-none focus:ring-2 ${
                                      activeManual !== undefined
                                        ? 'border-[#F59E0B] focus:ring-[#F59E0B]/30 text-[#92400E]'
                                        : 'border-[#CBD5E1] focus:ring-[#1D4ED8]/30 text-[#111827]'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    disabled={isPriceBusy || priceDraft.trim() === ''}
                                    onClick={() => saveManualPrice(item, priceDraft)}
                                    title="Зберегти ручну ціну"
                                    aria-label={`Зберегти ручну ціну для ${item.sku}`}
                                    className="p-1.5 text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-40 rounded-md cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                  {(activeManual !== undefined || (priceDrafts[item.id] ?? '') !== '') && (
                                    <button
                                      type="button"
                                      disabled={isPriceBusy}
                                      onClick={() => saveManualPrice(item, null)}
                                      title="Скинути ручну ціну до ціни СТО"
                                      aria-label={`Скинути ручну ціну для ${item.sku}`}
                                      className="p-1.5 text-[#64748B] hover:text-[#DC2626] bg-[#F1F5F9] hover:bg-[#FEF2F2] border border-[#E2E8F0] disabled:opacity-40 rounded-md cursor-pointer"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-start gap-3">
                          <div className="flex-1 min-w-0 space-y-2">
                            <label className="block">
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[#334155] mb-1">
                                <Link2 className="w-3.5 h-3.5 text-[#1D4ED8]" />
                                <span>Пряме посилання на фото (https://...)</span>
                              </span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="url"
                                  value={draft}
                                  onChange={(e) => {
                                    const nextVal = e.target.value;
                                    setUrlDrafts((prev) => ({ ...prev, [item.id]: nextVal }));
                                    setFailedPreviewSrc((prev) => {
                                      if (!prev[item.id]) return prev;
                                      const copy = { ...prev };
                                      delete copy[item.id];
                                      return copy;
                                    });
                                  }}
                                  placeholder="https://example.com/part.jpg"
                                  disabled={isBusy}
                                  className={`flex-1 min-w-0 px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 ${
                                    showInvalidWarning
                                      ? 'border-[#DC2626] focus:ring-[#DC2626]/30'
                                      : 'border-[#93C5FD] focus:ring-[#1D4ED8]'
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={isBusy || !trimmedDraft || draftHasSyntaxError || previewFailed}
                                  onClick={() =>
                                    savePhoto(
                                      item,
                                      trimmedDraft,
                                      `Фото для «${item.sku}» збережено та синхронізовано.`
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer shrink-0 min-h-[38px]"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Зберегти</span>
                                </button>
                              </div>
                            </label>

                            {showInvalidWarning && (
                              <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#B91C1C]">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>{INVALID_IMAGE_URL_WARNING}</span>
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <input
                                ref={(el) => {
                                  fileInputRefs.current[item.id] = el;
                                }}
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="hidden"
                                onChange={(e) => handleFileChange(item, e)}
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => fileInputRefs.current[item.id]?.click()}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#334155] bg-[#F1F5F9] hover:bg-[#E2E8F0] disabled:opacity-60 border border-[#E2E6EC] rounded-lg whitespace-nowrap cursor-pointer"
                              >
                                <Upload className="w-3.5 h-3.5" />
                                <span>{isBusy ? 'Обробка...' : 'Або файл з пристрою'}</span>
                              </button>

                              {savedPhoto && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    savePhoto(item, '', `Фото для «${item.sku}» видалено.`)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] bg-white hover:bg-[#FEF2F2] border border-[#FECACA] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Видалити</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div
                            className={`w-20 h-20 rounded-lg border overflow-hidden flex items-center justify-center shrink-0 ${
                              showInvalidWarning
                                ? 'border-[#FCA5A5] bg-[#FEF2F2]'
                                : 'border-[#E2E6EC] bg-white'
                            }`}
                            title={previewSrc ? 'Превʼю фото товару' : 'Фото не вказано'}
                          >
                            {canShowImage ? (
                              <img
                                src={previewSrc}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedPreviewSrc((prev) => ({
                                    ...prev,
                                    [item.id]: previewSrc,
                                  }))
                                }
                                className="w-full h-full object-contain p-1.5"
                              />
                            ) : (
                              <Package className="w-6 h-6 text-[#CBD5E1]" />
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
