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
