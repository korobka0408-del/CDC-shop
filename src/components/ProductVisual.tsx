import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { CATEGORY_MAP, type CategoryId } from '../types';
import { OilsBatteryIllustration } from './OilsBatteryIllustration';

interface ProductVisualProps {
  image?: string;
  categoryId: CategoryId;
  alt: string;
  className?: string;
  isCategoryCard?: boolean;
}

export function ProductVisual({
  image,
  categoryId,
  alt,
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

  if (!hasRealImage) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`w-full h-full bg-[#F1F5F9] flex items-center justify-center text-[#CBD5E1] select-none ${className}`}
      >
        <Package className="w-10 h-10 stroke-[1.25]" />
      </div>
    );
  }

  return (
    <div className={`w-full h-full bg-white flex items-center justify-center ${className}`}>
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
