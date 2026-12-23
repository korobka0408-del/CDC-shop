import { useState } from 'react';
import { LogOut, Package, Save, X } from 'lucide-react';
import {
  DELIVERY_METHOD_LABELS,
  formatPriceUAH,
  type CustomerOrderSummary,
  type CustomerProfile,
  type DeliveryMethod,
  type OrderStatus,
} from '../types';

interface CustomerCabinetModalProps {
  open: boolean;
  onClose: () => void;
  customer: CustomerProfile | null;
  customerToken: string | null;
  orders: CustomerOrderSummary[];
  onProfileUpdated: (profile: CustomerProfile) => void;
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

export function CustomerCabinetModal({
  open,
  onClose,
  customer,
  customerToken,
  orders,
  onProfileUpdated,
  onLogout,
}: CustomerCabinetModalProps) {
  const [tab, setTab] = useState<'orders' | 'address'>('orders');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>(
    customer?.savedDelivery.deliveryMethod || 'nova-poshta'
  );
  const [city, setCity] = useState(customer?.savedDelivery.city || '');
  const [postalIndex, setPostalIndex] = useState(customer?.savedDelivery.postalIndex || '');
  const [branch, setBranch] = useState(customer?.savedDelivery.branch || '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!open || !customer) return null;

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerToken) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch('/api/customer/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          savedDelivery: { deliveryMethod, city, postalIndex, branch },
        }),
      });
      const data = await res.json();
      if (res.ok && data.customer) {
        onProfileUpdated(data.customer as CustomerProfile);
        setMsg('Дані доставки збережено.');
      } else {
        setMsg(data.error || 'Не вдалося оновити адресу.');
      }
    } catch {
      setMsg('Помилка зʼєднання.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Кабінет покупця"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-xl border border-[#E2E6EC] shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-[#111827]">
              {customer.firstName} {customer.lastName}
            </h2>
            <p className="text-xs text-[#5B6472] font-mono">{customer.phone}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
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
          <div className="inline-flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'orders' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
              }`}
            >
              Історія замовлень ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setDeliveryMethod(customer.savedDelivery.deliveryMethod || 'nova-poshta');
                setCity(customer.savedDelivery.city || '');
                setPostalIndex(customer.savedDelivery.postalIndex || '');
                setBranch(customer.savedDelivery.branch || '');
                setTab('address');
              }}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'address' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
              }`}
            >
              Збережена доставка
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {tab === 'orders' ? (
            orders.length === 0 ? (
              <div className="text-center py-10 text-sm text-[#5B6472]">
                <Package className="w-8 h-8 mx-auto text-[#9CA3AF] mb-2" />
                <p>У вас ще немає оформлених замовлень.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => (
                  <article
                    key={order.id}
                    className="border border-[#E2E6EC] rounded-xl p-4 space-y-2.5"
                  >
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
                            {it.brand} {it.title} <span className="text-[#64748B]">× {it.quantity}</span>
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
            )
          ) : (
            <form onSubmit={handleSaveAddress} className="space-y-4">
              <div>
                <span className="block text-xs font-medium text-[#374151] mb-1.5">Служба доставки</span>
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
              </div>

              {deliveryMethod !== 'pickup-cherkasy' && (
                <>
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
                      <label className="block text-xs font-medium text-[#374151] mb-1">Поштовий індекс</label>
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
                </>
              )}

              {msg && <p className="text-xs text-[#15803D]">{msg}</p>}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Збереження...' : 'Зберегти адресу'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
