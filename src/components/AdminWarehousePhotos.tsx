import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Image as ImageIcon, Package, Search, Trash2, Upload } from 'lucide-react';
import { formatPriceUAH, type AdminWarehouseItem } from '../types';

interface AdminWarehousePhotosProps {
  token: string;
  refreshSignal: number;
  onPhotosChanged: () => void;
}

const MAX_DIMENSION = 600;

async function compressImageToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не вдалося прочитати зображення.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || MAX_DIMENSION) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || MAX_DIMENSION) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Браузер не підтримує стиснення зображень.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const webp = canvas.toDataURL('image/webp', 0.82);
    const jpeg = canvas.toDataURL('image/jpeg', 0.82);
    const chosen = webp.startsWith('data:image/webp') && webp.length < jpeg.length ? webp : jpeg;
    if (chosen.length > 800_000) {
      throw new Error('Зображення занадто велике навіть після стиснення.');
    }
    return chosen;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AdminWarehousePhotos({
  token,
  refreshSignal,
  onPhotosChanged,
}: AdminWarehousePhotosProps) {
  const [items, setItems] = useState<AdminWarehouseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [urlDrafts, setUrlDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedPreviews, setFailedPreviews] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/warehouse-items', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося завантажити товари складу.' });
        return;
      }
      const list = (data.items || []) as AdminWarehouseItem[];
      setItems(list);
      setUrlDrafts((prev) => {
        const next: Record<string, string> = { ...prev };
        list.forEach((it) => {
          const val = it.effectivePhotoUrl;
          next[it.id] = val.startsWith('data:') ? '' : val;
        });
        return next;
      });
      setFailedPreviews({});
    } catch {
      setFeedback({ type: 'err', text: 'Помилка зʼєднання при завантаженні складу.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems, refreshSignal]);

  const savePhoto = async (item: AdminWarehouseItem, photoUrl: string, successText: string) => {
    setFeedback(null);
    setBusyId(item.id);
    try {
      const res = await fetch('/api/admin/warehouse-photo', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: item.id,
          sku: item.sku,
          photoUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Не вдалося зберегти фото.' });
        return;
      }
      const updatedList = (data.items || []) as AdminWarehouseItem[];
      setItems(updatedList);
      setUrlDrafts((prev) => ({
        ...prev,
        [item.id]: photoUrl.startsWith('data:') ? '' : photoUrl,
      }));
      setFailedPreviews((prev) => ({ ...prev, [item.id]: false }));
      setFeedback({ type: 'ok', text: successText });
      onPhotosChanged();
    } catch {
      setFeedback({ type: 'err', text: 'Помилка мережі під час збереження фото.' });
    } finally {
      setBusyId(null);
    }
  };

  const handleFileChange = async (item: AdminWarehouseItem, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Підтримуються лише файли JPEG, PNG або WebP.' });
      return;
    }
    setFeedback(null);
    setBusyId(item.id);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      await savePhoto(item, dataUrl, `Фото для «${item.sku}» стиснуто та збережено.`);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не вдалося обробити зображення.',
      });
      setBusyId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.sku.toLowerCase().includes(q) ||
        it.brand.toLowerCase().includes(q) ||
        it.title.toLowerCase().includes(q)
    );
  }, [items, search]);

  const withPhotoCount = items.filter((it) => Boolean(it.effectivePhotoUrl)).length;

  return (
    <div className="mt-6 space-y-5">
      <section className="bg-white border border-[#E2E6EC] rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-[#1D4ED8]" />
              <span>Фотографії товарів зі Складу СТО</span>
            </h2>
            <p className="text-xs text-[#5B6472] mt-1">
              Прикріпіть по 1 фотографії до кожного товару (пряме посилання URL або файл з пристрою до 600×600 px).
              При повторній синхронізації складу всі фото зберігаються.
            </p>
          </div>
          <div className="text-xs font-semibold text-[#334155] bg-[#F8FAFC] border border-[#E2E6EC] rounded-lg px-3 py-2 tabular-nums shrink-0">
            Із фото: {withPhotoCount} / {items.length}
          </div>
        </div>

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Пошук за артикулом, брендом або назвою..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-lg border text-xs font-medium ${
              feedback.type === 'ok'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {loading ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-8 text-center text-sm text-[#5B6472]">
          Завантаження списку товарів складу...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white border border-[#E2E6EC] rounded-xl p-8 text-center text-sm text-[#5B6472]">
          {items.length === 0
            ? 'Склад СТО ще не синхронізовано. Перейдіть у «Налаштування та інтеграції» і натисніть «Синхронізувати склад».'
            : 'За вашим фільтром товарів не знайдено.'}
        </div>
      ) : (
        <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E6EC] text-xs font-semibold text-[#475569]">
                  <th className="py-3 px-4 w-20">Фото</th>
                  <th className="py-3 px-4 min-w-[220px]">Товар зі складу</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Залишок / Ціна</th>
                  <th className="py-3 px-4 min-w-[340px]">URL або завантаження файлу</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {filteredItems.map((item) => {
                  const isBusy = busyId === item.id;
                  const hasPhoto = Boolean(item.effectivePhotoUrl);
                  const previewFailed = Boolean(failedPreviews[item.id]);
                  const draft = urlDrafts[item.id] ?? '';
                  const isDataUrl = item.effectivePhotoUrl.startsWith('data:');

                  return (
                    <tr key={item.id} className="align-middle hover:bg-[#F8FAFC]/60">
                      <td className="py-3 px-4">
                        <div className="w-16 h-16 rounded-lg border border-[#E2E6EC] bg-[#F1F5F9] overflow-hidden flex items-center justify-center shrink-0">
                          {hasPhoto && !previewFailed ? (
                            <img
                              src={item.effectivePhotoUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedPreviews((prev) => ({ ...prev, [item.id]: true }))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-6 h-6 text-[#CBD5E1]" />
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#111827] leading-snug line-clamp-2">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#64748B] mt-0.5">
                          <span className="font-semibold text-[#334155]">{item.brand}</span>
                          {' · '}
                          <span className="font-mono">{item.sku}</span>
                        </p>
                        {hasPhoto && previewFailed && (
                          <p className="text-[11px] font-medium text-[#B91C1C] mt-1">
                            Посилання не відображається як зображення — замініть URL або завантажте файл.
                          </p>
                        )}
                        {isDataUrl && !previewFailed && (
                          <p className="text-[11px] font-medium text-[#15803D] mt-1">
                            Завантажено з пристрою (стиснуто)
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                        <p className="font-bold text-[#111827]">{formatPriceUAH(item.price)}</p>
                        {item.discountPercent && item.discountPercent > 0 && (
                          <p className="text-[11px] font-semibold text-red-600">
                            -{item.discountPercent}%
                          </p>
                        )}
                        <p
                          className={`text-xs mt-0.5 font-medium ${
                            item.stock > 0 ? 'text-[#15803D]' : 'text-[#64748B]'
                          }`}
                        >
                          {item.stock > 0 ? `В наявності: ${item.stock}` : 'Немає в наявності'}
                        </p>
                      </td>

                      <td className="py-3 px-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="url"
                              value={draft}
                              onChange={(e) =>
                                setUrlDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                              placeholder="https://example.com/photo.jpg"
                              disabled={isBusy}
                              className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-[#D1D5DB] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !draft.trim()}
                              onClick={() =>
                                savePhoto(
                                  item,
                                  draft.trim(),
                                  `URL-фото для «${item.sku}» збережено.`
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer shrink-0"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Зберегти</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              ref={(el) => {
                                fileInputRefs.current[item.id] = el;
                              }}
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => handleFileChange(item, e)}
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => fileInputRefs.current[item.id]?.click()}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] disabled:opacity-60 border border-[#E2E6EC] rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>{isBusy ? 'Обробка...' : 'Завантажити фото з пристрою'}</span>
                            </button>

                            {hasPhoto && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  savePhoto(item, '', `Фото для «${item.sku}» видалено.`)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#B91C1C] bg-white hover:bg-[#FEF2F2] border border-[#FECACA] disabled:opacity-60 rounded-lg whitespace-nowrap cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Видалити</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
