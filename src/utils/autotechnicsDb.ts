import type { CategoryId, PublicProduct } from '../types';

export const AUTOTECHNICS_IDB_NAME = 'cdc_shop_autotechnics_db';
export const AUTOTECHNICS_IDB_VERSION = 3;
const ITEMS_STORE = 'items';
const META_STORE = 'meta';
const META_KEY = 'summary';

export interface AutotechnicsIndexedRow {
  id: string;
  brand: string;
  sku: string;
  oem: string;
  skuNorm: string;
  oemNorm: string;
  title: string;
  titleLower: string;
  categoryId: CategoryId;
  wholesalePrice: number;
  stock: number;
  warehouses: string[];
  deliveryDaysMin: number;
  deliveryDaysMax: number;
}

export interface AutotechnicsDbSummary {
  count: number;
  filename: string;
  updatedAt: string;
  encoding: 'utf-8' | 'windows-1251';
  markupPercent: number;
  warehouses: string[];
}

function normalizeCode(value: string): string {
  return (value || '').toUpperCase().replace(/[^A-Z0-9А-ЯІЇЄҐ]/g, '');
}

function toNumber(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/\s+/g, '').replace(/[^\d.,-]/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseStockCell(raw: string): number {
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

function inferCategory(text: string): CategoryId {
  const t = text.toLowerCase();
  if (/(гальм|колодк|диск гальм|супорт|brake|pad|rotor|abs)/.test(t)) return 'brake-system';
  if (/(аморт|стойк|важіль|шаров|сайлент|тяга|наконеч|руль|підшипн|маточ|пружин|шрус|suspension|shock|arm|bearing)/.test(t)) {
    return 'suspension-steering';
  }
  if (/(свіч|катуш|акумул|ламп|фара|датчик|генератор|стартер|провод|реле|запобіж|лямбда|sensor|lamp|bulb|starter|alternator)/.test(t)) {
    return 'electrics-lighting';
  }
  if (/(радіатор|термостат|помпа|вентилятор|патрубок|пічк|кондиціон|компресор|осуш|radiator|thermostat|water pump|cooler)/.test(t)) {
    return 'cooling-heating';
  }
  if (/(олива|масло|антифриз|тосол|гальмівна рідина|присад|акумулятор|oil|atf|coolant|fluid|battery)/.test(t)) {
    return 'oils-chemicals-batteries';
  }
  return 'engine-service';
}

function formatDeliveryLabel(minDays: number, maxDays: number): string {
  if (minDays <= 1 && maxDays <= 1) return 'Доставка: 1 день';
  if (minDays === maxDays) {
    const word = minDays >= 2 && minDays <= 4 ? 'дні' : 'днів';
    return `Доставка: ${minDays} ${word}`;
  }
  const word = maxDays >= 2 && maxDays <= 4 ? 'дні' : 'днів';
  return `Доставка: ${minDays}–${maxDays} ${word}`;
}

function countCyrillic(str: string): number {
  const matches = str.match(/[А-Яа-яІіЇїЄєҐґ]/g);
  return matches ? matches.length : 0;
}

function countMojibake(str: string): number {
  const matches = str.match(/(?:Ð[\u0080-\u00BF]|Ñ[\u0080-\u00BF]|Ã[\u0080-\u00BF])/g);
  return matches ? matches.length : 0;
}

/**
 * Decodes an ArrayBuffer automatically detecting UTF-8 vs Windows-1251
 * so Ukrainian part names and warehouse labels render without garbled text.
 */
export function decodeAutotechnicsBuffer(buffer: ArrayBuffer): {
  text: string;
  encoding: 'utf-8' | 'windows-1251';
} {
  const bytes = new Uint8Array(buffer);
  const hasUtf8Bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (hasUtf8Bom) {
    const text = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    return { text, encoding: 'utf-8' };
  }

  let utf8Text = '';
  let utf8Ok = false;
  try {
    utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    utf8Ok = !utf8Text.includes('\uFFFD');
  } catch {
    utf8Ok = false;
  }

  if (utf8Ok) {
    const utf8Mojibake = countMojibake(utf8Text.slice(0, 8000));
    if (utf8Mojibake === 0) {
      return { text: utf8Text.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
    }
    try {
      const winText = new TextDecoder('windows-1251').decode(bytes);
      if (countCyrillic(winText.slice(0, 8000)) > countCyrillic(utf8Text.slice(0, 8000))) {
        return { text: winText.replace(/^\uFEFF/, ''), encoding: 'windows-1251' };
      }
    } catch {
      // Keep UTF-8 if Windows-1251 isn't supported
    }
    return { text: utf8Text.replace(/^\uFEFF/, ''), encoding: 'utf-8' };
  }

  try {
    const winText = new TextDecoder('windows-1251').decode(bytes);
    return { text: winText.replace(/^\uFEFF/, ''), encoding: 'windows-1251' };
  } catch {
    return {
      text: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''),
      encoding: 'utf-8',
    };
  }
}

export function parseAutotechnicsCsvRows(csvContent: string): {
  rows: AutotechnicsIndexedRow[];
  warehouses: string[];
} {
  const cleaned = csvContent.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { rows: [], warehouses: [] };

  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return { rows: [], warehouses: [] };

  const headerLine = lines[0];
  const counts = {
    ';': (headerLine.match(/;/g) || []).length,
    ',': (headerLine.match(/,/g) || []).length,
    '\t': (headerLine.match(/\t/g) || []).length,
  };
  const delimiter =
    counts[';'] >= counts[','] && counts[';'] >= counts['\t']
      ? ';'
      : counts['\t'] > counts[',']
        ? '\t'
        : ',';

  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.replace(/^"|"$/g, '').trim());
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

  const detectedWarehouses = stockColIdxs
    .map((i) => headers[i])
    .filter((w) => Boolean(w));

  const rows: AutotechnicsIndexedRow[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
    if (cols.length < 2) continue;

    const brand = (brandIdx >= 0 ? cols[brandIdx] : '') || 'OEM';
    const itemNo = itemNoIdx >= 0 ? cols[itemNoIdx] : '';
    const catItemNo = catItemNoIdx >= 0 ? cols[catItemNoIdx] : '';
    const rawSku = itemNo || catItemNo;
    const rawOem = catItemNo || itemNo;
    const price = priceIdx >= 0 ? toNumber(cols[priceIdx]) : 0;
    if (!rawSku || price <= 0) continue;

    let totalStock = 0;
    const activeWarehouses: string[] = [];
    for (const sIdx of stockColIdxs) {
      const val = parseStockCell(cols[sIdx] ?? '');
      if (val > 0) {
        totalStock += val;
        if (headers[sIdx] && activeWarehouses.length < 6) {
          activeWarehouses.push(headers[sIdx]);
        }
      }
    }
    if (totalStock <= 0) continue;

    const cleanSku = rawSku.toUpperCase().replace(/\s+/g, '');
    const cleanOem = (rawOem || rawSku).toUpperCase().replace(/\s+/g, '');
    const title = (nameIdx >= 0 ? cols[nameIdx] : '') || `${brand} ${cleanSku}`;
    const daysRaw = daysIdx >= 0 ? toNumber(cols[daysIdx]) : 0;
    const minDays = daysRaw > 0 ? Math.max(1, Math.round(daysRaw)) : 2;
    const maxDays = daysRaw > 0 ? Math.max(minDays, Math.round(daysRaw)) : 4;
    const catStr = catIdx >= 0 ? cols[catIdx] : '';

    rows.push({
      id: `at_idb_${brand}_${cleanSku}_${i - 1}`.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
      brand,
      sku: cleanSku,
      oem: cleanOem,
      skuNorm: normalizeCode(cleanSku),
      oemNorm: normalizeCode(cleanOem),
      title,
      titleLower: `${brand} ${cleanSku} ${cleanOem} ${title}`.toLowerCase(),
      categoryId: inferCategory(`${catStr} ${title}`),
      wholesalePrice: Math.round(price),
      stock: totalStock,
      warehouses: activeWarehouses,
      deliveryDaysMin: minDays,
      deliveryDaysMax: maxDays,
    });
  }

  return { rows, warehouses: detectedWarehouses };
}

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openAutotechnicsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(AUTOTECHNICS_IDB_NAME, AUTOTECHNICS_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (db.objectStoreNames.contains(ITEMS_STORE)) {
        db.deleteObjectStore(ITEMS_STORE);
      }
      const store = db.createObjectStore(ITEMS_STORE, { keyPath: 'id' });
      store.createIndex('skuNorm', 'skuNorm', { unique: false });
      store.createIndex('oemNorm', 'oemNorm', { unique: false });
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveAutotechnicsCsvFileToDb(
  file: File,
  markupPercent = 25
): Promise<{
  summary: AutotechnicsDbSummary;
  decodedText: string;
}> {
  const buffer = await file.arrayBuffer();
  const { text, encoding } = decodeAutotechnicsBuffer(buffer);
  const { rows, warehouses } = parseAutotechnicsCsvRows(text);

  const summary: AutotechnicsDbSummary = {
    count: rows.length,
    filename: file.name,
    updatedAt: new Date().toISOString(),
    encoding,
    markupPercent: Number.isFinite(markupPercent) && markupPercent >= 0 ? markupPercent : 25,
    warehouses,
  };

  if (isIndexedDbAvailable()) {
    const db = await openAutotechnicsDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([ITEMS_STORE, META_STORE], 'readwrite');
        tx.objectStore(ITEMS_STORE).clear();
        tx.objectStore(META_STORE).put({ key: META_KEY, ...summary });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to clear IndexedDB'));
      });

      const chunkSize = 500;
      for (let i = 0; i < rows.length; i += chunkSize) {
        const chunk = rows.slice(i, i + chunkSize);
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(ITEMS_STORE, 'readwrite');
          const store = tx.objectStore(ITEMS_STORE);
          for (const row of chunk) {
            store.put(row);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Failed to write chunk to IndexedDB'));
        });
      }
    } finally {
      db.close();
    }
  }

  return { summary, decodedText: text };
}

export async function updateAutotechnicsDbMarkup(markupPercent: number): Promise<void> {
  if (!isIndexedDbAvailable() || !Number.isFinite(markupPercent) || markupPercent < 0) return;
  try {
    const db = await openAutotechnicsDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(META_STORE, 'readwrite');
        const store = tx.objectStore(META_STORE);
        const req = store.get(META_KEY);
        req.onsuccess = () => {
          if (req.result) {
            store.put({ ...req.result, markupPercent });
          }
          resolve();
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Non-fatal metadata update
  }
}

export async function getAutotechnicsDbSummary(): Promise<AutotechnicsDbSummary | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openAutotechnicsDb();
    try {
      return await new Promise<AutotechnicsDbSummary | null>((resolve, reject) => {
        const tx = db.transaction(META_STORE, 'readonly');
        const req = tx.objectStore(META_STORE).get(META_KEY);
        req.onsuccess = () => {
          const res = req.result as (AutotechnicsDbSummary & { key?: string }) | undefined;
          if (!res) {
            resolve(null);
            return;
          }
          resolve({
            count: res.count || 0,
            filename: res.filename || '',
            updatedAt: res.updatedAt || '',
            encoding: res.encoding === 'windows-1251' ? 'windows-1251' : 'utf-8',
            markupPercent: typeof res.markupPercent === 'number' ? res.markupPercent : 25,
            warehouses: Array.isArray(res.warehouses) ? res.warehouses : [],
          });
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearAutotechnicsDb(): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openAutotechnicsDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([ITEMS_STORE, META_STORE], 'readwrite');
        tx.objectStore(ITEMS_STORE).clear();
        tx.objectStore(META_STORE).delete(META_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IndexedDB cleanup errors
  }
}

function rowToPublicProduct(row: AutotechnicsIndexedRow, markupPercent: number): PublicProduct {
  const retailPrice = Math.round(row.wholesalePrice * (1 + Math.max(0, markupPercent) / 100));
  const deliveryLabel = formatDeliveryLabel(row.deliveryDaysMin, row.deliveryDaysMax);
  return {
    id: row.id,
    sku: row.sku,
    oem: row.oem,
    brand: row.brand,
    title: row.title,
    categoryId: row.categoryId,
    price: retailPrice,
    baseSalePrice: retailPrice,
    currency: 'UAH',
    inWarehouseNow: false,
    availabilityLabel: deliveryLabel,
    deliveryLabel,
    deliveryDaysMin: row.deliveryDaysMin,
    deliveryDaysMax: row.deliveryDaysMax,
    compatibility: ['Уточнюйте сумісність за VIN'],
    description: `${row.title} виробництва ${row.brand}. Артикул ${row.sku}.`,
    specs: {
      Артикул: row.sku,
      OEM: row.oem,
      Виробник: row.brand,
      ...(row.warehouses.length > 0 ? { Склади: row.warehouses.join(', ') } : {}),
    },
  };
}

/**
 * Searches IndexedDB (`cdc_shop_autotechnics_db`) for the direct query AND 100% of
 * unique analogue codes returned by the server, without exposing supplier names.
 */
export async function searchAutotechnicsDb(params: {
  query?: string;
  analogueCodes?: string[];
  categoryId?: CategoryId | 'all';
}): Promise<PublicProduct[]> {
  if (!isIndexedDbAvailable()) return [];
  const summary = await getAutotechnicsDbSummary();
  if (!summary || summary.count === 0) return [];

  const targetCodes = new Set<string>();
  const qNorm = normalizeCode(params.query || '');
  if (qNorm.length >= 3) targetCodes.add(qNorm);
  for (const code of params.analogueCodes || []) {
    const norm = normalizeCode(code);
    if (norm.length >= 3) targetCodes.add(norm);
  }

  const queryLower = (params.query || '').trim().toLowerCase();
  const queryWords = queryLower.split(/\s+/).filter((w) => w.length >= 3);
  const categoryId = params.categoryId && params.categoryId !== 'all' ? params.categoryId : null;

  if (targetCodes.size === 0 && queryWords.length === 0 && !categoryId) {
    return [];
  }

  const db = await openAutotechnicsDb();
  try {
    const matched = new Map<string, AutotechnicsIndexedRow>();

    // Fast indexed lookup for 100% of unique analogue codes (skuNorm & oemNorm)
    if (targetCodes.size > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(ITEMS_STORE, 'readonly');
        const store = tx.objectStore(ITEMS_STORE);
        const skuIdx = store.index('skuNorm');
        const oemIdx = store.index('oemNorm');
        for (const code of targetCodes) {
          const r1 = skuIdx.getAll(IDBKeyRange.only(code));
          r1.onsuccess = () => {
            for (const row of r1.result as AutotechnicsIndexedRow[]) {
              if (!categoryId || row.categoryId === categoryId) {
                matched.set(row.id, row);
              }
            }
          };
          const r2 = oemIdx.getAll(IDBKeyRange.only(code));
          r2.onsuccess = () => {
            for (const row of r2.result as AutotechnicsIndexedRow[]) {
              if (!categoryId || row.categoryId === categoryId) {
                matched.set(row.id, row);
              }
            }
          };
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    // Substring/text fallback when searching by Ukrainian words or category
    if (matched.size === 0 && (queryWords.length > 0 || categoryId)) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(ITEMS_STORE, 'readonly');
        const req = tx.objectStore(ITEMS_STORE).openCursor();
        let scanned = 0;
        req.onsuccess = () => {
          const cursor = req.result;
          if (!cursor || matched.size >= 60 || scanned >= 50000) {
            resolve();
            return;
          }
          scanned += 1;
          const row = cursor.value as AutotechnicsIndexedRow;
          const catOk = !categoryId || row.categoryId === categoryId;
          const textOk =
            queryWords.length === 0 || queryWords.every((w) => row.titleLower.includes(w));
          if (catOk && textOk) {
            matched.set(row.id, row);
          }
          cursor.continue();
        };
        req.onerror = () => resolve();
      });
    }

    return Array.from(matched.values()).map((r) => rowToPublicProduct(r, summary.markupPercent));
  } catch {
    return [];
  } finally {
    db.close();
  }
}
