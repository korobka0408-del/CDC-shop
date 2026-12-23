/**
 * Compresses an uploaded raster image in the browser to a compact data URL.
 * Preserves transparency when exporting PNG/WebP (useful for store logos).
 */
export async function compressImageFile(
  file: File,
  options: { maxDimension?: number; quality?: number; preserveTransparency?: boolean } = {}
): Promise<string> {
  const maxDimension = options.maxDimension ?? 600;
  const quality = options.quality ?? 0.82;
  const preserveTransparency = options.preserveTransparency ?? false;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxDimension) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxDimension) * scale));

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
      return canvas.toDataURL('image/png');
    }

    const jpeg = canvas.toDataURL('image/jpeg', quality);
    return webp.startsWith('data:image/webp') && webp.length < jpeg.length ? webp : jpeg;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
