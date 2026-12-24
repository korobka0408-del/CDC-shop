import type { PublicProduct } from '../types';

export const PRODUCT_PHOTOS_STORAGE_KEY = 'cdc_product_photos';

const KNOWN_WEBPAGE_HOSTS_RE =
  /^https?:\/\/(docs\.google\.com\/(drawings|document|spreadsheets|presentation)|drive\.google\.com\/file\/|photos\.google\.com\/|photos\.app\.goo\.gl\/|www\.instagram\.com\/|instagram\.com\/|www\.facebook\.com\/|facebook\.com\/)/i;

const DIRECT_IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|bmp|svg)(\?.*|#.*)?$/i;

export function normalizePhotoSkuKey(raw: string | undefined | null): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export function isDataImageUrl(raw: string): boolean {
  return /^data:image\/(jpeg|jpg|png|webp|gif|avif);base64,/i.test(raw.trim());
}

/**
 * Checks whether a URL looks like a direct image link suitable for <img src="...">.
 * Blocks non-http(s) schemes and obvious webpage viewers (e.g. Google Drawings / Drive viewer links),
 * while still allowing legitimate CDN URLs without a file extension.
 */
export function isLikelyDirectImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (isDataImageUrl(trimmed)) return true;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (KNOWN_WEBPAGE_HOSTS_RE.test(trimmed)) return false;
  if (DIRECT_IMAGE_EXT_RE.test(parsed.pathname + parsed.search)) return true;
  // Reject bare homepage links with no path (e.g. https://example.com/)
  if (!parsed.pathname || parsed.pathname === '/') return false;
  return true;
}

export function normalizeProductPhotosMap(
  raw: Record<string, unknown> | null | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string') continue;
    const key = k.trim();
    const val = v.trim();
    if (!key || !val) continue;
    // Keep ID keys as-is and also index SKU/uppercase keys
    out[key] = val;
    if (!key.startsWith('wh-') && !key.startsWith('autonova') && !key.startsWith('unique')) {
      out[key.toUpperCase()] = val;
    }
  }
  return out;
}

export function loadCachedProductPhotos(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PRODUCT_PHOTOS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return normalizeProductPhotosMap(parsed as Record<string, unknown>);
  } catch {
    return {};
  }
}

export function saveCachedProductPhotos(map: Record<string, string>): void {
  try {
    localStorage.setItem(PRODUCT_PHOTOS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Merges incoming server photos with localStorage cache without letting empty server values
 * wipe already saved entries.
 */
export function mergeProductPhotos(
  cached: Record<string, string>,
  incoming: Record<string, unknown> | null | undefined
): Record<string, string> {
  const next: Record<string, string> = { ...cached };
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return next;
  for (const [rawKey, rawVal] of Object.entries(incoming)) {
    if (typeof rawVal !== 'string') continue;
    const key = rawKey.trim();
    const val = rawVal.trim();
    if (!key || !val) continue;
    next[key] = val;
    if (!key.startsWith('wh-') && !key.startsWith('autonova') && !key.startsWith('unique')) {
      next[key.toUpperCase()] = val;
    }
  }
  return next;
}

export function applyPhotoEntryToMap(
  current: Record<string, string>,
  sku: string | undefined,
  id: string | undefined,
  photoUrl: string
): Record<string, string> {
  const next = { ...current };
  const skuKey = normalizePhotoSkuKey(sku);
  const idKey = (id || '').trim();
  const cleanUrl = photoUrl.trim();

  if (cleanUrl) {
    if (skuKey) next[skuKey] = cleanUrl;
    if (idKey) next[idKey] = cleanUrl;
  } else {
    if (skuKey) {
      delete next[skuKey];
      delete next[skuKey.toLowerCase()];
    }
    if (idKey) {
      delete next[idKey];
      delete next[idKey.toUpperCase()];
      delete next[idKey.toLowerCase()];
    }
  }
  return next;
}

export function resolveProductPhotoSrc(
  product: Pick<PublicProduct, 'id' | 'sku' | 'image' | 'imageUrl'>,
  productPhotos: Record<string, string>
): string {
  const skuUpper = normalizePhotoSkuKey(product.sku);
  const skuLower = skuUpper.toLowerCase();
  const idRaw = (product.id || '').trim();
  const idLower = idRaw.toLowerCase();
  return (
    (skuUpper && productPhotos[skuUpper]) ||
    (idRaw && productPhotos[idRaw]) ||
    (skuLower && productPhotos[skuLower]) ||
    (idLower && productPhotos[idLower]) ||
    product.imageUrl ||
    product.image ||
    ''
  ).trim();
}
