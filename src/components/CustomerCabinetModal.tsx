import { useEffect, useState } from 'react';
import {
  Car,
  Eye,
  EyeOff,
  LogOut,
  Package,
  Plus,
  Save,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  DELIVERY_METHOD_LABELS,
  formatPriceUAH,
  type CustomerGarageCar,
  type CustomerOrderSummary,
  type CustomerProfile,
  type DeliveryMethod,
  type OrderStatus,
} from '../types';

export type CustomerCabinetTab = 'orders' | 'garage' | 'profile';

interface CustomerCabinetModalProps {
  open: boolean;
  initialTab?: CustomerCabinetTab;
  onClose: () => void;
  customer: CustomerProfile | null;
  customerToken: string | null;
  orders: CustomerOrderSummary[];
  onProfileUpdated: (profile: CustomerProfile) => void;
  onTokenRefreshed?: (token: string) => void;
  onSelectGarageCar?: (car: CustomerGarageCar) => void;
  onLogout: () => void;
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  awaiting_payment: 'Очікує оплату',
  new: 'Нове',
  processing: 'В роботі',
  shipped: 'Відправлено',
  completed: 'Виконано',
  cancelled: 'Скасовано',
};

const GARAGE_STORAGE_KEY = 'cdc_customer_garage_v1';

function saveGarageCache(customerId: string, garage: CustomerGarageCar[]) {
  try {
    localStorage.setItem(`${GARAGE_STORAGE_KEY}_${customerId}`, JSON.stringify(garage));
  } catch {
    // Ignore quota errors
  }
}

export function CustomerCabinetModal({
  open,
  initialTab = 'orders',
  onClose,
  customer,
  customerToken,
  orders,
  onProfileUpdated,
  onTokenRefreshed,
  onSelectGarageCar,
  onLogout,
}: CustomerCabinetModalProps) {
  const [tab, setTab] = useState<CustomerCabinetTab>(initialTab);

  // Profile form state
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('nova-poshta');
  const [city, setCity] = useState('');
  const [postalIndex, setPostalIndex] = useState('');
  const [branch, setBranch] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Garage state
  const [garage, setGarage] = useState<CustomerGarageCar[]>([]);
  const [newMake, setNewMake] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newYear, setNewYear] = useState('');
  const [newEngine, setNewEngine] = useState('');
  const [newVin, setNewVin] = useState('');
  const [newPlate, setNewPlate] = useState('');
  const [savingGarage, setSavingGarage] = useState(false);
  const [garageMsg, setGarageMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open || !customer) return;
    setTab(initialTab);
    setFirstName(customer.firstName || '');
    setLastName(customer.lastName || '');
    setPhone(customer.phone || '');
    setDeliveryMethod(customer.savedDelivery.deliveryMethod || 'nova-poshta');
    setCity(customer.savedDelivery.city || '');
    setPostalIndex(customer.savedDelivery.postalIndex || '');
    setBranch(customer.savedDelivery.branch || '');
    setGarage(Array.isArray(customer.garage) ? customer.garage : []);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrentPass(false);
    setShowNewPass(false);
    setShowConfirmPass(false);
    setProfileMsg(null);
    setGarageMsg(null);
  }, [open, initialTab, customer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !customer) return null;

  const persistGarage = async (nextGarage: CustomerGarageCar[], successText: string) => {
    if (!customerToken) return false;
    setSavingGarage(true);
    setGarageMsg(null);
    try {
      const res = await fetch('/api/customer/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({ garage: nextGarage }),
      });
      const data = await res.json();
      if (res.ok && data.customer) {
        const updated = data.customer as CustomerProfile;
        const savedList = Array.isArray(updated.garage) ? updated.garage : nextGarage;
        setGarage(savedList);
        saveGarageCache(updated.id, savedList);
        onProfileUpdated(updated);
        setGarageMsg({ ok: true, text: successText });
        return true;
      }
      setGarageMsg({ ok: false, text: data.error || 'Не вдалося оновити гараж.' });
      return false;
    } catch {
      setGarageMsg({ ok: false, text: 'Помилка зʼєднання. Спробуйте ще раз.' });
      return false;
    } finally {
      setSavingGarage(false);
    }
  };

  const handleAddGarageCar = async (e: React.FormEvent) => {
    e.preventDefault();
    const make = newMake.trim();
    const model = newModel.trim();
    if (!make || !model) {
      setGarageMsg({ ok: false, text: 'Вкажіть марку та модель автомобіля.' });
      return;
    }
    const parsedYear = newYear.trim() ? Number(newYear.trim()) : null;
    const year =
      parsedYear && Number.isFinite(parsedYear) && parsedYear >= 1960 && parsedYear <= 2030
        ? Math.round(parsedYear)
        : null;
    const cleanVin = newVin.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
    const car: CustomerGarageCar = {
      id: `car-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      make: make.slice(0, 50),
      model: model.slice(0, 60),
      year,
      engine: newEngine.trim().slice(0, 60) || undefined,
      vin: cleanVin || undefined,
      plate: newPlate.trim().toUpperCase().slice(0, 20) || undefined,
    };
    const ok = await persistGarage([car, ...garage], 'Авто додано до вашого гаража.');
    if (ok) {
      setNewMake('');
      setNewModel('');
      setNewYear('');
      setNewEngine('');
      setNewVin('');
      setNewPlate('');
    }
  };

  const handleRemoveGarageCar = async (carId: string) => {
    const next = garage.filter((c) => c.id !== carId);
    await persistGarage(next, 'Авто видалено з гаража.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerToken) return;
    if (newPassword.trim()) {
      if (newPassword.trim().length < 6) {
        setProfileMsg({ ok: false, text: 'Новий пароль має містити щонайменше 6 символів.' });
        return;
      }
      if (newPassword.trim() !== confirmNewPassword.trim()) {
        setProfileMsg({ ok: false, text: 'Новий пароль та підтвердження не збігаються.' });
        return;
      }
    }

    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const payload: Record<string, unknown> = {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        savedDelivery: { deliveryMethod, city: city.trim(), postalIndex: postalIndex.trim(), branch: branch.trim() },
      };
      if (newPassword.trim()) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword.trim();
        payload.confirmNewPassword = confirmNewPassword.trim();
      }
      const res = await fetch('/api/customer/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.customer) {
        onProfileUpdated(data.customer as CustomerProfile);
        if (typeof data.token === 'string' && data.token && onTokenRefreshed) {
          onTokenRefreshed(data.token);
        }
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setProfileMsg({
          ok: true,
          text: newPassword.trim()
            ? 'Профіль та пароль успішно оновлено.'
            : 'Налаштування профілю збережено.',
        });
      } else {
        setProfileMsg({ ok: false, text: data.error || 'Не вдалося оновити профіль.' });
      }
    } catch {
      setProfileMsg({ ok: false, text: 'Помилка зʼєднання. Спробуйте ще раз.' });
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Кабінет покупця"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white rounded-xl border border-[#E2E6EC] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-[#111827] truncate">
              {customer.firstName} {customer.lastName}
            </h2>
            <p className="text-xs text-[#5B6472] font-mono truncate">
              {customer.phone || customer.email || ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Вийти</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрити"
              className="p-2 -mr-2 text-[#5B6472] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 pt-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'orders' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              <span>Мої замовлення ({orders.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('garage')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'garage' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <Car className="w-3.5 h-3.5" />
              <span>Мій гараж ({garage.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'profile' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Налаштування профілю</span>
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'orders' &&
            (orders.length === 0 ? (
              <div className="text-center py-10 text-sm text-[#5B6472]">
                <Package className="w-8 h-8 mx-auto text-[#9CA3AF] mb-2" />
                <p>У вас ще немає оформлених замовлень.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <article key={order.id} className="border border-[#E2E6EC] rounded-xl p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-bold text-[#111827] tabular-nums">
                        Замовлення №{order.number}
                      </span>
                      <span className="text-xs font-medium text-[#1D4ED8]">
                        {STATUS_LABELS[order.status]}
                      </span>
                    </div>
                    <p className="text-xs text-[#5B6472] tabular-nums">
                      {new Date(order.createdAt).toLocaleString('uk-UA')} ·{' '}
                      {DELIVERY_METHOD_LABELS[order.deliveryMethod]}
                      {order.city ? `, ${order.city}` : ''}
                      {order.postalIndex ? ` (${order.postalIndex})` : ''}
                      {order.branch ? `, ${order.branch}` : ''}
                    </p>
                    {(order.vin || order.vehicleLabel) && (
                      <p className="text-xs text-[#334155]">
                        Авто / VIN:{' '}
                        <span className="font-medium text-[#111827]">
                          {order.vehicleLabel || ''}
                          {order.vehicleLabel && order.vin ? ' · ' : ''}
                          {order.vin ? <span className="font-mono">{order.vin}</span> : ''}
                        </span>
                      </p>
                    )}
                    <ul className="divide-y divide-[#F1F5F9] text-xs pt-1">
                      {order.items.map((it, idx) => (
                        <li key={`${it.sku}-${idx}`} className="py-1.5 flex justify-between gap-3">
                          <span className="text-[#111827]">
                            {it.brand} {it.title}{' '}
                            <span className="text-[#64748B]">× {it.quantity}</span>
                          </span>
                          <span className="font-semibold tabular-nums whitespace-nowrap">
                            {formatPriceUAH(it.price * it.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="pt-2 border-t border-[#E5E7EB] flex justify-between text-sm font-bold">
                      <span>Разом</span>
                      <span className="tabular-nums">{formatPriceUAH(order.total)}</span>
                    </div>
                  </article>
                ))}
              </div>
            ))}

          {tab === 'garage' && (
            <div className="space-y-6">
              {garage.length === 0 ? (
                <div className="text-center py-6 text-sm text-[#5B6472] border border-dashed border-[#CBD5E1] rounded-xl bg-[#F8FAFC]">
                  <Car className="w-8 h-8 mx-auto text-[#94A3B8] mb-2" />
                  <p>Додайте ваше авто та VIN-код для швидкого підбору запчастин в 1 клік.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {garage.map((car) => (
                    <div
                      key={car.id}
                      className="border border-[#E2E6EC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                    >
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-[#111827]">
                          {car.make} {car.model} {car.year ? `(${car.year})` : ''}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B6472]">
                          {car.engine && <span>Двигун: {car.engine}</span>}
                          {car.plate && <span className="font-mono font-medium text-[#111827]">{car.plate}</span>}
                          {car.vin && (
                            <span className="font-mono bg-[#F1F5F9] px-1.5 py-0.5 rounded text-[#334155]">
                              VIN: {car.vin}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onSelectGarageCar && (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectGarageCar(car);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer transition-colors"
                          >
                            <Search className="w-3.5 h-3.5" />
                            <span>Підібрати запчастини</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={savingGarage}
                          onClick={() => handleRemoveGarageCar(car.id)}
                          aria-label="Видалити авто"
                          className="p-1.5 text-[#64748B] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer transition-colors disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddGarageCar}
                className="border border-[#E2E6EC] rounded-xl p-4 bg-[#F8FAFC] space-y-3"
              >
                <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>Додати автомобіль</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={newMake}
                    onChange={(e) => setNewMake(e.target.value)}
                    placeholder="Марка (напр. Nissan)"
                    className="px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="text"
                    required
                    value={newModel}
                    onChange={(e) => setNewModel(e.target.value)}
                    placeholder="Модель (напр. Leaf)"
                    className="px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="number"
                    min={1960}
                    max={2030}
                    value={newYear}
                    onChange={(e) => setNewYear(e.target.value)}
                    placeholder="Рік (напр. 2016)"
                    className="px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={newEngine}
                    onChange={(e) => setNewEngine(e.target.value)}
                    placeholder="Двигун (напр. 2.0 TDI)"
                    className="px-3 py-2 text-sm bg-white border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="text"
                    value={newVin}
                    onChange={(e) => setNewVin(e.target.value.toUpperCase())}
                    maxLength={17}
                    placeholder="VIN-код (17 символів)"
                    className="px-3 py-2 text-sm bg-white font-mono border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                  <input
                    type="text"
                    value={newPlate}
                    onChange={(e) => setNewPlate(e.target.value.toUpperCase())}
                    placeholder="Держномер (CA1234AB)"
                    className="px-3 py-2 text-sm bg-white font-mono border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                {garageMsg && (
                  <p className={`text-xs ${garageMsg.ok ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                    {garageMsg.text}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={savingGarage}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingGarage ? 'Збереження...' : 'Зберегти в гараж'}</span>
                </button>
              </form>
            </div>
          )}

          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="space-y-3">
                <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">
                  Особисті дані та логін
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Імʼя</label>
                    <input
                      type="text"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">Прізвище</label>
                    <input
                      type="text"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#374151] mb-1">
                    Номер телефону (логін)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+38 (067) 000-00-00"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
                <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">
                  Доставка за замовчуванням
                </h3>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
                  {(['nova-poshta', 'ukrposhta', 'meest', 'pickup-cherkasy'] as DeliveryMethod[]).map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDeliveryMethod(m)}
                        className={`py-2 px-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                          deliveryMethod === m ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
                        }`}
                      >
                        {DELIVERY_METHOD_LABELS[m]}
                      </button>
                    )
                  )}
                </div>

                {deliveryMethod !== 'pickup-cherkasy' && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">Місто</label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                    </div>
                    {deliveryMethod === 'ukrposhta' && (
                      <div>
                        <label className="block text-xs font-medium text-[#374151] mb-1">
                          Поштовий індекс
                        </label>
                        <input
                          type="text"
                          value={postalIndex}
                          onChange={(e) => setPostalIndex(e.target.value)}
                          placeholder="Наприклад, 18000"
                          className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium text-[#374151] mb-1">
                        {deliveryMethod === 'nova-poshta'
                          ? 'Відділення або поштомат Нової Пошти'
                          : deliveryMethod === 'ukrposhta'
                            ? 'Відділення Укрпошти'
                            : 'Відділення Meest Пошта'}
                      </label>
                      <input
                        type="text"
                        value={branch}
                        onChange={(e) => setBranch(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
                <h3 className="text-xs font-bold text-[#111827] uppercase tracking-wider">
                  Зміна пароля (необовʼязково)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Поточний пароль
                    </label>
                    <div className="relative">
                      <input
                        type={showCurrentPass ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full px-3 py-2 pr-9 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPass((v) => !v)}
                        aria-label={showCurrentPass ? 'Приховати пароль' : 'Показати пароль'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                      >
                        {showCurrentPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Новий пароль
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPass ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Мін. 6 символів"
                        className="w-full px-3 py-2 pr-9 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass((v) => !v)}
                        aria-label={showNewPass ? 'Приховати пароль' : 'Показати пароль'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                      >
                        {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#374151] mb-1">
                      Підтвердження
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPass ? 'text' : 'password'}
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Повторіть пароль"
                        className="w-full px-3 py-2 pr-9 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPass((v) => !v)}
                        aria-label={showConfirmPass ? 'Приховати пароль' : 'Показати пароль'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                      >
                        {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>
                {customer.authProvider === 'google' && (
                  <p className="text-[11px] text-[#64748B]">
                    Ви увійшли через Google — якщо ще не встановлювали пароль, поле «Поточний пароль» можна залишити порожнім.
                  </p>
                )}
              </div>

              {profileMsg && (
                <p
                  className={`text-xs rounded-lg px-3 py-2 border ${
                    profileMsg.ok
                      ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
                      : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
                  }`}
                >
                  {profileMsg.text}
                </p>
              )}

              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
              >
                <Save className="w-4 h-4" />
                <span>{savingProfile ? 'Збереження...' : 'Зберегти зміни'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
