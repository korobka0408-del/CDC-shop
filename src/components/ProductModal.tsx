import { useEffect } from 'react';
import { Check, ShoppingCart, Truck, X } from 'lucide-react';
import { CATEGORY_MAP, formatPriceUAH, getProductDiscountInfo, type PublicProduct } from '../types';
import { resolveProductPhotoSrc } from '../utils/productPhotos';
import { ProductVisual } from './ProductVisual';

interface ProductModalProps {
  product: PublicProduct | null;
  productPhotos: Record<string, string>;
  onClose: () => void;
  onAddToCart: (product: PublicProduct) => void;
}

export function ProductModal({ product, productPhotos, onClose, onAddToCart }: ProductModalProps) {
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  if (!product) return null;

  const category = CATEGORY_MAP[product.categoryId];
  const photoSrc = resolveProductPhotoSrc(product, productPhotos);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl bg-white rounded-xl border border-[#E2E6EC] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E6EC]">
          <div className="flex items-center gap-2 text-xs text-[#5B6472] min-w-0">
            <span className="truncate">{category?.title}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-[#334155]">OEM {product.oem}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="p-2 -mr-2 text-[#5B6472] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto grid grid-cols-1 md:grid-cols-12">
          {(() => {
            const modalDiscount = getProductDiscountInfo(product);
            const modalBadge =
              modalDiscount.percent > 0
                ? modalDiscount.title
                  ? `-${modalDiscount.percent}% · ${modalDiscount.title}`
                  : `-${modalDiscount.percent}%`
                : modalDiscount.title;
            return (
              <div className="relative md:col-span-5 bg-white border-b md:border-b-0 md:border-r border-[#F1F5F9]">
                {modalDiscount.hasDiscount && modalBadge && (
                  <span className="absolute top-3 left-3 z-10 max-w-[calc(100%-24px)] truncate bg-red-600 text-white text-xs font-bold px-2.5 py-1 rounded-md shadow-sm leading-none tabular-nums">
                    {modalBadge}
                  </span>
                )}
                <ProductVisual
                  image={photoSrc}
                  categoryId={product.categoryId}
                  alt={`${product.brand} ${product.title}`}
                  brand={product.brand}
                  sku={product.sku}
                  variant="modal"
                />
              </div>
            );
          })()}

          <div className="md:col-span-7 p-6 flex flex-col gap-5">
            <div>
              <p className="text-xs font-medium text-[#5B6472] tracking-wide mb-1">
                {product.brand} <span aria-hidden="true">·</span>{' '}
                <span className="font-mono">{product.sku}</span>
              </p>
              <h2
                id="product-modal-title"
                className="text-xl font-bold text-[#111827] leading-snug"
              >
                {product.title}
              </h2>
            </div>

            <p className="text-sm text-[#4B5563] leading-relaxed">{product.description}</p>

            {/* Contiguous purchase summary */}
            {(() => {
              const discount = getProductDiscountInfo(product);
              return (
                <div className="p-4 bg-[#F6F7F9] rounded-lg border border-[#E2E6EC] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {discount.hasDiscount && discount.oldPrice > 0 && (
                        <span className="line-through text-slate-400 text-sm tabular-nums whitespace-nowrap">
                          {formatPriceUAH(discount.oldPrice)}
                        </span>
                      )}
                      <span
                        className={`text-2xl font-bold tabular-nums leading-tight whitespace-nowrap ${
                          discount.hasDiscount ? 'text-red-600' : 'text-[#111827]'
                        }`}
                      >
                        {formatPriceUAH(discount.finalPrice)}
                      </span>
                    </div>
                    {discount.hasDiscount && discount.title && (
                      <p className="text-xs font-medium text-red-600 mt-0.5">{discount.title}</p>
                    )}
                    <div
                      className={`mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium ${
                        product.inWarehouseNow ? 'text-[#15803D]' : 'text-[#1D4ED8]'
                      }`}
                    >
                  {product.inWarehouseNow ? (
                    <Check className="w-4 h-4 shrink-0" />
                  ) : (
                    <Truck className="w-4 h-4 shrink-0" />
                  )}
                  <span>{product.deliveryLabel}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onAddToCart(product);
                  onClose();
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>Додати в кошик</span>
                  </button>
                </div>
              );
            })()}

            {/* Technical specifications */}
            {Object.keys(product.specs).length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-[#111827] mb-2">Характеристики</h3>
                <dl className="divide-y divide-[#E5E7EB] border-t border-b border-[#E5E7EB] text-sm">
                  {Object.entries(product.specs).map(([key, value]) => (
                    <div key={key} className="py-2 flex justify-between gap-4">
                      <dt className="text-[#5B6472]">{key.replace(/_/g, ' ')}</dt>
                      <dd className="text-[#111827] font-medium tabular-nums text-right">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* Vehicle compatibility */}
            {product.compatibility.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-[#111827] mb-1.5">Сумісність</h3>
                <p className="text-xs text-[#4B5563] leading-relaxed">
                  {product.compatibility.join(' · ')}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
