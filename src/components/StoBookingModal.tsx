import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, MapPin, Phone, Wrench, X } from 'lucide-react';
import type { ActiveVinVehicle, CustomerProfile, StorefrontConfig } from '../types';
import { formatSelectedCarLabel, type SelectedCar } from '../utils/carCatalog';

interface StoBookingModalProps {
  open: boolean;
  onClose: () => void;
  storefront: StorefrontConfig;
  customer: CustomerProfile | null;
  selectedCar: SelectedCar | null;
  activeVin: ActiveVinVehicle | null;
}

export function StoBookingModal({
  open,
  onClose,
  storefront,
  customer,
  selectedCar,
  activeVin,
}: StoBookingModalProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bookingId, setBookingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBookingId(null);
    setName((prev) =>
      prev.trim()
        ? prev
        : customer
          ? `${customer.firstName} ${customer.lastName}`.trim()
          : ''
    );
    setPhone((prev) => (prev.trim() ? prev : customer?.phone || ''));
    setVehicle((prev) => {
      if (prev.trim()) return prev;
      if (activeVin?.make || activeVin?.model) {
        return [activeVin.make, activeVin.model, activeVin.year ? `(${activeVin.year})` : '']
          .filter(Boolean)
          .join(' ');
      }
      if (selectedCar) {
        return formatSelectedCarLabel(selectedCar);
      }
      return '';
    });
  }, [open, customer, selectedCar, activeVin]);

  if (!open) return null;

  const todayStr = new Date().toISOString().split('T')[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/sto-booking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          vehicle: vehicle.trim(),
          preferredDate: preferredDate.trim(),
          comment: comment.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Не вдалося надіслати заявку. Спробуйте ще раз.');
        return;
      }
      setBookingId(String(data.bookingId || ''));
    } catch {
      setError('Помилка зʼєднання. Спробуйте ще раз або зателефонуйте нам.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetAndClose = () => {
    if (bookingId) {
      setComment('');
      setPreferredDate('');
      setBookingId(null);
    }
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Запис на СТО (м. Черкаси)"
      onClick={handleResetAndClose}
    >
      <div
        className="w-full max-w-lg bg-white rounded-xl border border-[#E2E6EC] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#12161C] text-white flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <Wrench className="w-5 h-5 text-[#93C5FD] shrink-0" />
              <span>Записатися на СТО (м. Черкаси)</span>
            </h2>
            <p className="text-xs text-[#CBD5E1] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-[#93C5FD]" />
              <span>{storefront.pickupAddress || 'м. Черкаси, вул. Смілянська, 144/2'}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Закрити"
            className="p-1.5 -mr-1.5 text-[#CBD5E1] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {bookingId ? (
            <div className="text-center py-6 space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-[#DCFCE7] text-[#15803D] flex items-center justify-center">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-[#111827]">Заявку на СТО прийнято!</h3>
                <p className="text-sm text-[#4B5563]">
                  Номер запису: <span className="font-mono font-semibold text-[#111827]">{bookingId}</span>
                </p>
                <p className="text-xs text-[#64748B] max-w-sm mx-auto">
                  Адміністратор сервісу звʼяжеться з вами найближчим часом, щоб підтвердити точний час візиту.
                </p>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                <a
                  href={`tel:${storefront.phonePrimary.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{storefront.phonePrimary}</span>
                </a>
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
                >
                  Готово
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sto-name" className="block text-xs font-medium text-[#374151] mb-1">
                    Імʼя *
                  </label>
                  <input
                    id="sto-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Олександр"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label htmlFor="sto-phone" className="block text-xs font-medium text-[#374151] mb-1">
                    Телефон *
                  </label>
                  <input
                    id="sto-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+38 (067) 000-00-00"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sto-vehicle" className="block text-xs font-medium text-[#374151] mb-1">
                    Авто / держномер *
                  </label>
                  <input
                    id="sto-vehicle"
                    type="text"
                    required
                    value={vehicle}
                    onChange={(e) => setVehicle(e.target.value)}
                    placeholder="Volkswagen Passat B8, CA1234AB"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label htmlFor="sto-date" className="block text-xs font-medium text-[#374151] mb-1">
                    Бажана дата
                  </label>
                  <div className="relative">
                    <input
                      id="sto-date"
                      type="date"
                      min={todayStr}
                      value={preferredDate}
                      onChange={(e) => setPreferredDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="sto-comment" className="block text-xs font-medium text-[#374151] mb-1">
                  Коментар / необхідні роботи
                </label>
                <textarea
                  id="sto-comment"
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Наприклад: заміна масла та фільтрів, діагностика ходової, заміна передніх колодок..."
                  className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] resize-none"
                />
              </div>

              <div className="text-[11px] text-[#64748B] flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 shrink-0 text-[#94A3B8]" />
                <span>Графік роботи СТО: {storefront.workHours}</span>
              </div>

              {error && (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-4 py-2 text-sm font-medium text-[#4B5563] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
                >
                  <Wrench className="w-4 h-4" />
                  <span>{submitting ? 'Надсилання...' : 'Надіслати заявку'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
