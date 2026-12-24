/**
 * Compresses an uploaded raster image in the browser to a compact data URL.
 * Supports maxHeight and maxLength constraints (e.g. keeping store logos under Google Sheets cell limits).
 */
export async function compressImageFile(
  file: File,
  options: {
    maxDimension?: number;
    maxHeight?: number;
    quality?: number;
    maxLength?: number;
    preserveTransparency?: boolean;
  } = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 600;
  const maxHeight = options.maxHeight;
  const baseQuality = options.quality ?? 0.82;
  const maxLength = options.maxLength;
  const preserveTransparency = options.preserveTransparency ?? false;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || maxHeight || maxDimension;
    const natH = img.naturalHeight || maxHeight || maxDimension;
    const baseScale = maxHeight
      ? Math.min(1, maxHeight / natH, maxDimension / natW)
      : Math.min(1, maxDimension / Math.max(natW, natH));

    const render = (scale: number, quality: number): string => {
      const width = Math.max(1, Math.round(natW * scale));
      const height = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Браузер не підтримує стиснення зображень.');

      if (!preserveTransparency) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);

      const webp = canvas.toDataURL('image/webp', quality);
      if (preserveTransparency) {
        if (webp.startsWith('data:image/webp')) {
          return webp;
        }
        const png = canvas.toDataURL('image/png');
        if (!maxLength || png.length <= maxLength) {
          return png;
        }
        return canvas.toDataURL('image/jpeg', quality);
      }

      const jpeg = canvas.toDataURL('image/jpeg', quality);
      return webp.startsWith('data:image/webp') && webp.length < jpeg.length ? webp : jpeg;
    };

    let result = render(baseScale, baseQuality);
    if (!maxLength || result.length <= maxLength) {
      return result;
    }

    // Gradually reduce quality and dimensions until the data URL fits within maxLength
    const qualitySteps = [0.75, 0.65, 0.55, 0.45, 0.35];
    const scaleSteps = [1, 0.85, 0.7, 0.55];
    for (const scaleMult of scaleSteps) {
      for (const q of qualitySteps) {
        result = render(baseScale * scaleMult, q);
        if (result.length <= maxLength) {
          return result;
        }
      }
    }

    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
