import { useEffect } from 'react';
import { CATEGORY_MAP, type CategoryId, type PublicProduct, type StorefrontConfig } from '../types';

interface SeoHeadProps {
  storefront: StorefrontConfig;
  selectedCategory: CategoryId | 'all';
  searchQuery: string;
  activeProduct: PublicProduct | null;
  visibleProducts: PublicProduct[];
  isAdminRoute: boolean;
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let link = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.href = href;
}

function upsertJsonLd(id: string, data: Record<string, unknown> | null) {
  const existing = document.getElementById(id);
  if (!data) {
    if (existing) existing.remove();
    return;
  }
  const script = (existing as HTMLScriptElement | null) ?? document.createElement('script');
  script.id = id;
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(script);
}

const DEFAULT_CDC_FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%232D3748'/%3E%3Cstop offset='50%25' stop-color='%2312161C'/%3E%3Cstop offset='100%25' stop-color='%23050608'/%3E%3C/linearGradient%3E%3ClinearGradient id='rim' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23E2E8F0'/%3E%3Cstop offset='50%25' stop-color='%2394A3B8'/%3E%3Cstop offset='100%25' stop-color='%23475569'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='2' y='2' width='60' height='60' rx='14' fill='url(%23bg)' stroke='url(%23rim)' stroke-width='3'/%3E%3Ctext x='32' y='40' text-anchor='middle' font-family='Arial,Helvetica,sans-serif' font-size='22' font-weight='800' letter-spacing='1' fill='%23F8FAFC'%3ECDC%3C/text%3E%3C/svg%3E";

function isSafeIconUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:')) {
    return /^data:image\/(jpeg|jpg|png|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)(;|,)/i.test(
      trimmed
    );
  }
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function detectIconMimeType(href: string): string | null {
  const dataMatch = href.match(/^data:(image\/[a-z0-9.+-]+)[;,]/i);
  if (dataMatch) return dataMatch[1].toLowerCase();
  const clean = href.split('?')[0].split('#')[0].toLowerCase();
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.ico')) return 'image/x-icon';
  return null;
}

function upsertFaviconLinks(href: string) {
  const mime = detectIconMimeType(href);
  const rels: Array<{ rel: string; setType: boolean }> = [
    { rel: 'icon', setType: true },
    { rel: 'shortcut icon', setType: true },
    { rel: 'apple-touch-icon', setType: false },
  ];
  for (const { rel, setType } of rels) {
    let link = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement('link');
      link.setAttribute('rel', rel);
      document.head.appendChild(link);
    }
    if (setType) {
      if (mime) {
        link.setAttribute('type', mime);
      } else {
        link.removeAttribute('type');
      }
    }
    if (link.getAttribute('href') !== href) {
      link.setAttribute('href', href);
    }
  }
}

function resolveEffectiveEmblemUrl(storefront: StorefrontConfig): string {
  const direct = (storefront.logoUrl || '').trim();
  if (direct && isSafeIconUrl(direct)) return direct;
  const emblemAlias = (storefront as StorefrontConfig & { emblemUrl?: unknown }).emblemUrl;
  if (typeof emblemAlias === 'string' && isSafeIconUrl(emblemAlias)) {
    return emblemAlias.trim();
  }
  return DEFAULT_CDC_FAVICON;
}

export function SeoHead({
  storefront,
  selectedCategory,
  searchQuery,
  activeProduct,
  visibleProducts,
  isAdminRoute,
}: SeoHeadProps) {
  useEffect(() => {
    const storeName = storefront.storeName || 'Car Dream Custom';
    const origin = window.location.origin;

    // Always keep browser tab icon & apple-touch-icon in sync with the uploaded emblem
    upsertFaviconLinks(resolveEffectiveEmblemUrl(storefront));

    if (isAdminRoute) {
      document.title = `Налаштування — ${storeName}`;
      upsertMeta('name', 'robots', 'noindex, nofollow');
      upsertJsonLd('ld-product', null);
      return;
    }

    upsertMeta('name', 'robots', 'index, follow');

    let title = `${storeName} (${storefront.shortLogo || 'CDC'}) — Автозапчастини в Україні`;
    let description = `Купити автозапчастини в ${storeName} за OEM-артикулом, назвою або 17-значним VIN-кодом. Доставка Новою Поштою, Укрпоштою, Meest Пошта та самовивіз у м. ${storefront.city}.`;
    let canonical = `${origin}/`;

    if (activeProduct) {
      title = `${activeProduct.brand} ${activeProduct.sku} — ${activeProduct.title} | ${storeName}`;
      description = `Купити ${activeProduct.title} ${activeProduct.brand} (${activeProduct.sku}, OEM ${activeProduct.oem}) за ціною ${activeProduct.price} грн. ${activeProduct.deliveryLabel}. Доставка по Україні.`;
      canonical = `${origin}/?product=${encodeURIComponent(activeProduct.id)}`;
    } else if (searchQuery.trim()) {
      title = `Пошук «${searchQuery.trim()}» — автозапчастини | ${storeName}`;
      description = `Результати підбору автозапчастин за запитом ${searchQuery.trim()}. Актуальна ціна та доставка по Україні від ${storeName}.`;
    } else if (selectedCategory !== 'all') {
      const cat = CATEGORY_MAP[selectedCategory];
      title = `${cat.title} — купити в Україні | ${storeName}`;
      description = `${cat.description} Швидка доставка по Україні та самовивіз у м. ${storefront.city}.`;
      canonical = `${origin}/?category=${encodeURIComponent(cat.slug)}`;
    }

    document.title = title;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:title', title);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:site_name', storeName);
    upsertMeta('property', 'og:url', canonical);
    upsertMeta('name', 'twitter:title', title);
    upsertMeta('name', 'twitter:description', description);
    upsertCanonical(canonical);

    upsertJsonLd('ld-store', {
      '@context': 'https://schema.org',
      '@type': 'AutoPartsStore',
      name: storeName,
      alternateName: storefront.shortLogo || 'CDC',
      url: origin,
      telephone: storefront.phonePrimary,
      email: storefront.email,
      areaServed: 'UA',
      currenciesAccepted: 'UAH',
      paymentAccepted: 'Cash on Delivery, Bank Transfer IBAN',
      address: {
        '@type': 'PostalAddress',
        streetAddress: storefront.pickupAddress,
        addressLocality: storefront.city,
        addressCountry: 'UA',
      },
    });

    if (activeProduct) {
      upsertJsonLd('ld-product', {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: `${activeProduct.brand} ${activeProduct.title}`,
        sku: activeProduct.sku,
        mpn: activeProduct.oem,
        brand: {
          '@type': 'Brand',
          name: activeProduct.brand,
        },
        description: activeProduct.description,
        image: activeProduct.image ? `${origin}${activeProduct.image}` : undefined,
        offers: {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'UAH',
          price: activeProduct.price,
          availability: activeProduct.inWarehouseNow
            ? 'https://schema.org/InStock'
            : 'https://schema.org/LimitedAvailability',
          itemCondition: 'https://schema.org/NewCondition',
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'UA',
            },
            deliveryTime: {
              '@type': 'ShippingDeliveryTime',
              transitTime: {
                '@type': 'QuantitativeValue',
                minValue: activeProduct.deliveryDaysMin,
                maxValue: Math.max(activeProduct.deliveryDaysMin, activeProduct.deliveryDaysMax),
                unitCode: 'DAY',
              },
            },
          },
        },
      });
    } else if (visibleProducts.length > 0) {
      upsertJsonLd('ld-product', {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: visibleProducts.slice(0, 12).map((p, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          item: {
            '@type': 'Product',
            name: `${p.brand} ${p.title}`,
            sku: p.sku,
            mpn: p.oem,
            brand: { '@type': 'Brand', name: p.brand },
            offers: {
              '@type': 'Offer',
              priceCurrency: 'UAH',
              price: p.price,
              availability: p.inWarehouseNow
                ? 'https://schema.org/InStock'
                : 'https://schema.org/LimitedAvailability',
            },
          },
        })),
      });
    } else {
      upsertJsonLd('ld-product', null);
    }
  }, [storefront, selectedCategory, searchQuery, activeProduct, visibleProducts, isAdminRoute]);

  return null;
}
