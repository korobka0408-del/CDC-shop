import { CATEGORIES, type CategoryId } from '../src/types';
import { WAREHOUSE_GROUP_ORDER, type WarehouseGroupId } from '../src/utils/dynamicCatalog';
import { searchCatalog } from '../server/store';
import { getQueryString, parseRequestUrl, readJsonBody, sendJson, type VercelRequest, type VercelResponse } from './_http';

/**
 * Lightweight standalone Vercel Serverless Function for catalog, OEM article, and VIN search.
 * Uses zero Express, zero Vite, and zero filesystem writes.
 * Supplier credentials and markup are strictly read server-side.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { success: false, error: 'Метод не підтримується.' });
    return;
  }

  try {
    const url = parseRequestUrl(req);
    let rawQuery = '';
    let rawCat = 'all';
    let rawGroup = 'all';

    if (req.method === 'POST') {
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
    } else {
      rawQuery =
        getQueryString(req, url, 'q') ||
        getQueryString(req, url, 'query') ||
        getQueryString(req, url, 'article') ||
        getQueryString(req, url, 'vin') ||
        '';
      rawCat = getQueryString(req, url, 'category') || 'all';
      rawGroup = getQueryString(req, url, 'group') || 'all';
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

    const result = await searchCatalog({ query: q, categoryId: validCat, group: validGroup });
    sendJson(res, 200, { success: true, ...result });
  } catch (err) {
    console.error('[CDC api/search error]', err);
    sendJson(res, 500, { success: false, error: 'Тимчасова помилка пошуку. Спробуйте ще раз.' });
  }
}
