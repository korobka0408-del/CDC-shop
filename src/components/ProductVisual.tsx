import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { CATEGORY_MAP, type CategoryId } from '../types';
import { OilsBatteryIllustration } from './OilsBatteryIllustration';

interface ProductVisualProps {
  image?: string;
  categoryId: CategoryId;
  alt: string;
  brand?: string;
  sku?: string;
  variant?: 'default' | 'card' | 'thumb' | 'modal';
  className?: string;
  isCategoryCard?: boolean;
}

export function ProductVisual({
  image,
  categoryId,
  alt,
  brand,
  sku,
  variant = 'default',
  className = '',
  isCategoryCard = false,
}: ProductVisualProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [image]);

  if (isCategoryCard) {
    if (categoryId === 'oils-chemicals-batteries' && !image) {
      return <OilsBatteryIllustration className={className} />;
    }
    const categorySrc = image || CATEGORY_MAP[categoryId]?.image;
    if (!categorySrc || failed) {
      return <OilsBatteryIllustration className={className} />;
    }
    return (
      <img
        src={categorySrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
        loading="lazy"
      />
    );
  }

  const trimmed = (image || '').trim();
  const hasRealImage = Boolean(trimmed) && !failed;
  const cleanBrand = (brand || '').trim();
  const cleanSku = (sku || '').trim();
  const hasLabel = Boolean(cleanBrand || cleanSku);

  if (!hasRealImage) {
    if (variant === 'card' && hasLabel) {
      return (
        <div
          role="img"
          aria-label={alt}
          className={`relative w-full h-28 bg-gradient-to-br from-[#F8FAFC] via-[#F1F5F9] to-[#E6EDF5] border-b border-[#E2E8F0] px-4 flex flex-col items-center justify-center text-center overflow-hidden select-none ${className}`}
        >
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-[#1D4ED8] via-[#3B82F6] to-[#93C5FD]"
          />
          {cleanBrand && (
            <span className="text-[13px] sm:text-sm font-extrabold tracking-[0.09em] text-[#0F172A] uppercase leading-tight line-clamp-1 max-w-full">
              {cleanBrand}
            </span>
          )}
          {cleanSku && (
            <span className="mt-1.5 inline-block max-w-full truncate px-2.5 py-0.5 rounded bg-white border border-[#CBD5E1] font-mono text-xs font-bold text-[#1D4ED8] tracking-wide tabular-nums shadow-[0_1px_1px_rgba(15,23,42,0.04)]">
              {cleanSku}
            </span>
          )}
        </div>
      );
    }

    if (variant === 'modal' && hasLabel) {
      return (
        <div
          role="img"
          aria-label={alt}
          className={`relative w-full h-28 md:h-full md:min-h-[240px] bg-gradient-to-br from-[#F8FAFC] via-[#F1F5F9] to-[#E6EDF5] px-6 flex flex-col items-center justify-center text-center overflow-hidden select-none ${className}`}
        >
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[3px] bg-gradient-to-r from-[#1D4ED8] via-[#3B82F6] to-[#93C5FD]"
          />
          {cleanBrand && (
            <span className="text-base sm:text-lg font-extrabold tracking-[0.09em] text-[#0F172A] uppercase leading-tight max-w-full">
              {cleanBrand}
            </span>
          )}
          {cleanSku && (
            <span className="mt-2 inline-block max-w-full truncate px-3 py-1 rounded-md bg-white border border-[#CBD5E1] font-mono text-sm font-bold text-[#1D4ED8] tracking-wide tabular-nums shadow-sm">
              {cleanSku}
            </span>
          )}
        </div>
      );
    }

    if (variant === 'thumb' && hasLabel) {
      return (
        <div
          role="img"
          aria-label={alt}
          className={`relative w-full h-full bg-gradient-to-br from-[#F8FAFC] to-[#E6EDF5] px-1.5 flex flex-col items-center justify-center text-center overflow-hidden select-none ${className}`}
        >
          <span
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[2px] bg-[#1D4ED8]"
          />
          {cleanBrand && (
            <span className="text-[9px] font-extrabold tracking-[0.06em] text-[#0F172A] uppercase leading-tight line-clamp-1 max-w-full">
              {cleanBrand}
            </span>
          )}
          {cleanSku && (
            <span className="mt-0.5 font-mono text-[9px] font-bold text-[#1D4ED8] leading-tight truncate max-w-full tabular-nums">
              {cleanSku}
            </span>
          )}
        </div>
      );
    }

    return (
      <div
        role="img"
        aria-label={alt}
        className={`w-full ${variant === 'card' ? 'h-28 border-b border-[#E2E8F0]' : 'h-full'} bg-[#F1F5F9] flex items-center justify-center text-[#CBD5E1] select-none ${className}`}
      >
        <Package className="w-9 h-9 stroke-[1.25]" />
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div className={`w-full h-56 bg-white border-b border-[#F1F5F9] flex items-center justify-center overflow-hidden ${className}`}>
        <img
          src={trimmed}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain p-2"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div className={`w-full h-full bg-white flex items-center justify-center overflow-hidden ${className}`}>
      <img
        src={trimmed}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain p-2"
        loading="lazy"
      />
    </div>
  );
}
