import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  DELIVERY_METHOD_LABELS,
  MIN_ORDER_AMOUNT,
  PAYMENT_METHOD_FULL_LABEL,
  SHIPPING_PAYMENT_GUARANTEE,
  formatPriceUAH,
  formatVinVehicleTitle,
  getProductDiscountInfo,
  type ActiveVinVehicle,
  type CartItem,
  type CustomerOrderSummary,
  type CustomerProfile,
  type DeliveryMethod,
  type OrderConfirmation,
  type StorefrontConfig,
} from '../types';
import {
  getCartShippingEstimate,
  type CartShippingEstimate,
  type ShippingCutoffInfo,
} from '../utils/shippingCutoff';
import { ProductVisual } from './ProductVisual';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  items: CartItem[];
  storefront: StorefrontConfig;
  cutoff: ShippingCutoffInfo;
  activeVin: ActiveVinVehicle | null;
  customer: CustomerProfile | null;
  customerToken: string | null;
  onCustomerAuthenticated: (token: string, customer: CustomerProfile, orders: CustomerOrderSummary[]) => void;
  onOrderCreated: (customer: CustomerProfile, orders: CustomerOrderSummary[]) => void;
  onOpenCabinet: () => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
}

export function CartDrawer({
  open,
  onClose,
  items,
  storefront,
  cutoff,
  activeVin,
  customer,
  customerToken,
  onCustomerAuthenticated,
  onOrderCreated,
  onOpenCabinet,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: CartDrawerProps) {
  // Cart drawer steps: 'cart' -> if unauthenticated show 'auth', else 'checkout'
  const [step, setStep] = useState<'cart' | 'auth' | 'checkout'>('cart');
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');

  // Quick registration / login fields
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Checkout fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('nova-poshta');
  const [city, setCity] = useState('');
  const [postalIndex, setPostalIndex] = useState('');
  const [branch, setBranch] = useState('');
  const [orderVin, setOrderVin] = useState('');
  const [orderVehicleLabel, setOrderVehicleLabel] = useState('');
  const [comment, setComment] = useState('');

  const [copiedIban, setCopiedIban] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<OrderConfirmation | null>(null);
  const [confirmedShipping, setConfirmedShipping] = useState<CartShippingEstimate | null>(null);

  // Sync decoded client VIN into checkout automatically
  useEffect(() => {
    if (activeVin) {
      setOrderVin(activeVin.vin);
      setOrderVehicleLabel(formatVinVehicleTitle(activeVin));
    } else {
      setOrderVin('');
      setOrderVehicleLabel('');
    }
  }, [activeVin]);

  // Hydrate saved customer address whenever customer logs in / updates
  useEffect(() => {
    if (customer) {
      setCustomerName(`${customer.firstName} ${customer.lastName}`.trim());
      setCustomerPhone(customer.phone);
      setDeliveryMethod(customer.savedDelivery.deliveryMethod || 'nova-poshta');
      setCity(customer.savedDelivery.city || '');
      setPostalIndex(customer.savedDelivery.postalIndex || '');
      setBranch(customer.savedDelivery.branch || '');
    }
  }, [customer]);

  if (!open) return null;

  const subtotal = items.reduce((sum, it) => sum + it.product.price * it.quantity, 0);
  const belowMinimum = subtotal < MIN_ORDER_AMOUNT;
  const remainingToMinimum = Math.max(0, Math.ceil(MIN_ORDER_AMOUNT - subtotal));
  const cartShipping = getCartShippingEstimate(items.map((it) => it.product));
  const activeShipping = confirmation && confirmedShipping ? confirmedShipping : cartShipping;

  const handleCopyIban = async (iban: string) => {
    const clean = iban.trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = clean;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    }
    setCopiedIban(true);
    window.setTimeout(() => setCopiedIban(false), 2000);
  };

  const handleClose = () => {
    setError(null);
    onClose();
  };

  const handleProceedClick = () => {
    if (belowMinimum) return;
    setError(null);
    if (!customer || !customerToken) {
      setStep('auth');
    } else {
      setStep('checkout');
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAuthSubmitting(true);
    try {
      const endpoint = authTab === 'register' ? '/api/customer/register' : '/api/customer/login';
      const payload =
        authTab === 'register'
          ? {
              firstName: regFirstName,
              lastName: regLastName,
              phone: authPhone,
              password: authPassword,
            }
          : {
              phone: authPhone,
              password: authPassword,
            };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не вдалося авторизуватись.');
        return;
      }
      onCustomerAuthenticated(
        data.token as string,
        data.customer as CustomerProfile,
        (data.orders || []) as CustomerOrderSummary[]
      );
      setAuthPassword('');
      setStep('checkout');
    } catch {
      setError('Помилка зʼєднання. Спробуйте ще раз.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleResetAfterOrder = () => {
    setConfirmation(null);
    setConfirmedShipping(null);
    setCopiedIban(false);
    setStep('cart');
    setComment('');
    onClose();
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerToken) {
      setStep('auth');
      return;
    }
    if (belowMinimum) {
      setError(
        `Мінімальна сума замовлення — ${formatPriceUAH(MIN_ORDER_AMOUNT)}. Додайте товарів ще на ${formatPriceUAH(remainingToMinimum)}`
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    const snapshotShipping = cartShipping;
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerToken}`,
        },
        body: JSON.stringify({
          customerName,
          customerPhone,
          deliveryMethod,
          city,
          postalIndex,
          novaPoshtaBranch: branch,
          paymentMethod: 'iban',
          vin: orderVin.trim(),
          vehicleLabel: orderVehicleLabel.trim(),
          comment,
          items: items.map((it) => ({
            productId: it.product.id,
            quantity: it.quantity,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не вдалося оформити замовлення.');
        return;
      }
      setConfirmedShipping(snapshotShipping);
      setConfirmation(data.order as OrderConfirmation);
      if (data.customer) {
        onOrderCreated(
          data.customer as CustomerProfile,
          (data.orders || []) as CustomerOrderSummary[]
        );
      }
      onClearCart();
    } catch {
      setError('Помилка зʼєднання. Спробуйте ще раз.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Кошик замовлення"
      onClick={handleClose}
    >
      <aside
        className="w-full max-w-lg bg-white h-full flex flex-col shadow-2xl border-l border-[#E2E6EC]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#111827]">
              {confirmation
                ? 'Замовлення оформлено'
                : step === 'auth'
                  ? 'Вхід або швидка реєстрація'
                  : step === 'checkout'
                    ? 'Доставка та оплата'
                    : 'Кошик'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Закрити кошик"
            className="p-2 -mr-2 text-[#5B6472] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Smart shipping estimate banner based on cart contents */}
        <div
          className={`px-6 py-2.5 flex items-start gap-2 text-xs font-medium border-b leading-snug ${
            items.length === 0 && !confirmation
              ? 'bg-[#F8FAFC] text-[#334155] border-[#E2E6EC]'
              : activeShipping.hasOrderItems
                ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                : 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
          }`}
        >
          {activeShipping.hasOrderItems && (items.length > 0 || confirmation) ? (
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          ) : (
            <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          )}
          <span>{items.length === 0 && !confirmation ? cutoff.headerLabel : activeShipping.message}</span>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {confirmation ? (
            <div className="space-y-5">
              <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#15803D] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-bold text-[#111827]">
                    Замовлення №{confirmation.number} прийнято
                  </h3>
                  <p className="text-xs font-semibold text-[#B45309] mt-1">
                    Статус: Очікує оплату
                  </p>
                  <p className="text-sm text-[#374151] mt-1">
                    {activeShipping.message}
                  </p>
                </div>
              </div>

              <div className="border-t border-b border-[#E5E7EB] divide-y divide-[#E5E7EB]">
                {confirmation.items.map((it, idx) => (
                  <div key={`${it.sku}-${idx}`} className="py-3 flex justify-between gap-4 text-sm">
                    <div>
                      <p className="font-medium text-[#111827]">
                        {it.brand} {it.title}
                      </p>
                      <p className="text-xs text-[#5B6472] mt-0.5">
                        <span className="font-mono">{it.sku}</span> · {it.quantity} шт. · {it.deliveryLabel}
                      </p>
                    </div>
                    <span className="font-semibold text-[#111827] tabular-nums whitespace-nowrap">
                      {formatPriceUAH(it.price * it.quantity)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-between items-center text-base font-bold text-[#111827]">
                <span>Разом до сплати</span>
                <span className="tabular-nums">{formatPriceUAH(confirmation.total)}</span>
              </div>

              <div className="p-4 bg-[#F6F7F9] rounded-xl border border-[#E2E6EC] text-sm space-y-1.5">
                <p>
                  <span className="text-[#5B6472]">Отримання: </span>
                  <span className="font-medium text-[#111827]">
                    {DELIVERY_METHOD_LABELS[confirmation.deliveryMethod]}
                    {confirmation.city ? ` · ${confirmation.city}` : ''}
                    {confirmation.postalIndex ? ` (${confirmation.postalIndex})` : ''}
                    {confirmation.novaPoshtaBranch ? `, ${confirmation.novaPoshtaBranch}` : ''}
                  </span>
                </p>
                <p>
                  <span className="text-[#5B6472]">Оплата: </span>
                  <span className="font-medium text-[#111827]">
                    {PAYMENT_METHOD_FULL_LABEL}
                  </span>
                </p>
                {(confirmation.vin || confirmation.vehicleLabel) && (
                  <p>
                    <span className="text-[#5B6472]">Авто / VIN: </span>
                    <span className="font-medium text-[#111827]">
                      {confirmation.vehicleLabel ? `${confirmation.vehicleLabel}` : ''}
                      {confirmation.vehicleLabel && confirmation.vin ? ' · ' : ''}
                      {confirmation.vin ? <span className="font-mono">{confirmation.vin}</span> : ''}
                    </span>
                  </p>
                )}
              </div>

              <div className="p-4 bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl text-sm space-y-2">
                <p className="font-bold text-[#1E3A8A]">Офіційні реквізити для оплати IBAN (ФОП)</p>
                <div className="text-xs text-[#1E293B] space-y-1">
                  <p>
                    <span className="text-[#475569]">Отримувач: </span>
                    <span className="font-semibold">{confirmation.ibanRecipient}</span>
                  </p>
                  <p>
                    <span className="text-[#475569]">ЄДРПОУ / ІПН: </span>
                    <span className="font-mono font-semibold">{confirmation.ibanEdrpou}</span>
                  </p>
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[#475569]">IBAN: </span>
                      <span className="font-mono text-xs font-bold text-[#111827] break-all select-all">
                        {confirmation.ibanCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyIban(confirmation.ibanCode)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#DBEAFE] rounded-md transition-colors cursor-pointer shrink-0"
                    >
                      {copiedIban ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#15803D]" />
                          <span className="text-[#15803D]">Скопійовано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Скопіювати IBAN</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="pt-1">
                    <span className="text-[#475569]">Призначення платежу: </span>
                    <span className="font-medium text-[#111827]">
                      Оплата за автозапчастини, замовлення №{confirmation.number}
                    </span>
                  </p>
                </div>
                <p className="pt-2 border-t border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed">
                  {SHIPPING_PAYMENT_GUARANTEE}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleResetAfterOrder();
                    onOpenCabinet();
                  }}
                  className="py-3 text-sm font-semibold text-[#111827] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg transition-colors cursor-pointer min-h-[44px]"
                >
                  Мої замовлення
                </button>
                <button
                  type="button"
                  onClick={handleResetAfterOrder}
                  className="py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer min-h-[44px]"
                >
                  До каталогу
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="w-10 h-10 text-[#9CA3AF] mb-3" />
              <p className="text-base font-semibold text-[#111827]">Ваш кошик порожній</p>
              <p className="text-sm text-[#5B6472] mt-1 max-w-xs">
                Знайдіть потрібну деталь за OEM-артикулом, назвою або 17-значним VIN-кодом.
              </p>
            </div>
          ) : step === 'auth' ? (
            <div className="space-y-5">
              <p className="text-sm text-[#4B5563]">
                Швидка реєстрація дозволяє зберегти адресу доставки та переглядати історію замовлень.
              </p>

              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    authTab === 'register' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
                  }`}
                >
                  Новий покупець
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    authTab === 'login' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
                  }`}
                >
                  Вже є акаунт
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                {authTab === 'register' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="reg-first" className="block text-xs font-medium text-[#374151] mb-1">
                        Імʼя
                      </label>
                      <input
                        id="reg-first"
                        type="text"
                        required
                        value={regFirstName}
                        onChange={(e) => setRegFirstName(e.target.value)}
                        placeholder="Олег"
                        className="w-full px-3 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-last" className="block text-xs font-medium text-[#374151] mb-1">
                        Прізвище
                      </label>
                      <input
                        id="reg-last"
                        type="text"
                        required
                        value={regLastName}
                        onChange={(e) => setRegLastName(e.target.value)}
                        placeholder="Коваль"
                        className="w-full px-3 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-medium text-[#374151] mb-1">
                    Номер телефону
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    required
                    value={authPhone}
                    onChange={(e) => setAuthPhone(e.target.value)}
                    placeholder="+380 67 000 00 00"
                    className="w-full px-3 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label htmlFor="auth-pass" className="block text-xs font-medium text-[#374151] mb-1">
                    Пароль {authTab === 'register' ? '(від 6 символів)' : ''}
                  </label>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={authTab === 'register' ? 6 : 1}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>

                {error && (
                  <p className="text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full py-3 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer min-h-[44px]"
                >
                  {authSubmitting
                    ? 'Зачекайте...'
                    : authTab === 'register'
                      ? 'Зареєструватись і продовжити'
                      : 'Увійти і продовжити'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep('cart');
                    setError(null);
                  }}
                  className="w-full py-2 text-xs font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
                >
                  Повернутись до списку товарів
                </button>
              </form>
            </div>
          ) : step === 'checkout' ? (
            <form id="checkout-form" onSubmit={handleOrderSubmit} className="space-y-4">
              {customer && (
                <div className="p-3 bg-[#F6F7F9] border border-[#E2E6EC] rounded-lg flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#111827]">
                    <User className="w-3.5 h-3.5 text-[#1D4ED8]" />
                    <span>
                      {customer.firstName} {customer.lastName} · {customer.phone}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenCabinet}
                    className="text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Кабінет
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label htmlFor="ck-name" className="block text-xs font-medium text-[#374151] mb-1">
                    Імʼя та прізвище отримувача
                  </label>
                  <input
                    id="ck-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label htmlFor="ck-phone" className="block text-xs font-medium text-[#374151] mb-1">
                    Телефон отримувача
                  </label>
                  <input
                    id="ck-phone"
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>

              {/* 4 Delivery options */}
              <div>
                <span className="block text-xs font-medium text-[#374151] mb-1.5">Спосіб доставки</span>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] rounded-lg">
                  {(['nova-poshta', 'ukrposhta', 'meest', 'pickup-cherkasy'] as DeliveryMethod[]).map(
                    (method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setDeliveryMethod(method)}
                        className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          deliveryMethod === method
                            ? 'bg-white text-[#111827] shadow-sm'
                            : 'text-[#4B5563] hover:text-[#111827]'
                        }`}
                      >
                        {DELIVERY_METHOD_LABELS[method]}
                      </button>
                    )
                  )}
                </div>
              </div>

              {deliveryMethod === 'pickup-cherkasy' ? (
                <p className="text-xs text-[#374151] bg-[#F6F7F9] border border-[#E2E6EC] rounded-lg p-3">
                  Пункт видачі: <span className="font-medium text-[#111827]">{storefront.pickupAddress}</span>
                  <br />
                  {storefront.workHours}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <label htmlFor="ck-city" className="block text-xs font-medium text-[#374151] mb-1">
                      Місто
                    </label>
                    <input
                      id="ck-city"
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Київ, Львів, Дніпро, Одеса..."
                      className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                  {deliveryMethod === 'ukrposhta' && (
                    <div>
                      <label htmlFor="ck-index" className="block text-xs font-medium text-[#374151] mb-1">
                        Поштовий індекс
                      </label>
                      <input
                        id="ck-index"
                        type="text"
                        required
                        value={postalIndex}
                        onChange={(e) => setPostalIndex(e.target.value)}
                        placeholder="Наприклад, 18000"
                        className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="ck-branch" className="block text-xs font-medium text-[#374151] mb-1">
                      {deliveryMethod === 'nova-poshta'
                        ? 'Номер відділення або поштомату Нової Пошти'
                        : deliveryMethod === 'ukrposhta'
                          ? 'Відділення Укрпошти'
                          : 'Відділення Meest Пошта'}
                    </label>
                    <input
                      id="ck-branch"
                      type="text"
                      required
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      placeholder="Наприклад, Відділення №12"
                      className="w-full px-3.5 py-2.5 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                    />
                  </div>
                </div>
              )}

              {/* Single official payment method: 100% IBAN FOP */}
              <div className="p-4 bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
                      Спосіб оплати
                    </span>
                    <p className="text-sm font-bold text-[#1E3A8A] mt-0.5">
                      {PAYMENT_METHOD_FULL_LABEL}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#BFDBFE] text-xs text-[#1E293B] space-y-1">
                  <p>
                    <span className="text-[#475569]">Отримувач: </span>
                    <span className="font-semibold">{storefront.ibanRecipient}</span>
                  </p>
                  <p>
                    <span className="text-[#475569]">ЄДРПОУ / ІПН: </span>
                    <span className="font-mono font-semibold">{storefront.ibanEdrpou}</span>
                  </p>
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[#475569]">IBAN: </span>
                      <span className="font-mono text-xs font-bold text-[#111827] break-all select-all">
                        {storefront.ibanCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyIban(storefront.ibanCode)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#1D4ED8] bg-white border border-[#BFDBFE] hover:bg-[#DBEAFE] rounded-md transition-colors cursor-pointer shrink-0"
                    >
                      {copiedIban ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#15803D]" />
                          <span className="text-[#15803D]">Скопійовано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Скопіювати IBAN</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="pt-1">
                    <span className="text-[#475569]">Призначення платежу: </span>
                    <span className="font-medium text-[#111827]">
                      Оплата за автозапчастини, замовлення № (присвоїться після оформлення)
                    </span>
                  </p>
                </div>

                <p className="pt-2 border-t border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed">
                  {SHIPPING_PAYMENT_GUARANTEE}
                </p>

                {cartShipping.hasOrderItems && (
                  <div className="p-2.5 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex items-start gap-2 text-xs text-[#92400E] leading-snug">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
                    <span>{cartShipping.message}</span>
                  </div>
                )}
              </div>

              <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E6EC] rounded-xl space-y-2">
                <label htmlFor="ck-vin" className="block text-xs font-semibold text-[#1E3A8A]">
                  VIN-код автомобіля (додається автоматично)
                </label>
                <input
                  id="ck-vin"
                  type="text"
                  maxLength={22}
                  value={orderVin}
                  onChange={(e) => {
                    setOrderVin(e.target.value.toUpperCase());
                    if (!e.target.value.trim()) {
                      setOrderVehicleLabel('');
                    }
                  }}
                  placeholder="17 символів VIN для перевірки сумісності"
                  className="w-full px-3 py-2 text-xs sm:text-sm font-mono uppercase tracking-wider bg-white border border-[#CBD5E1] rounded-lg placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                {orderVehicleLabel && (
                  <p className="text-xs text-[#334155]">
                    Авто: <span className="font-semibold text-[#111827]">{orderVehicleLabel}</span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ck-comment" className="block text-xs font-medium text-[#374151] mb-1">
                  Коментар до замовлення (необовʼязково)
                </label>
                <textarea
                  id="ck-comment"
                  rows={2}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] resize-none"
                />
              </div>

              {belowMinimum && (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex items-start gap-2 text-xs font-medium text-[#92400E]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
                  <span>
                    Мінімальна сума замовлення — {formatPriceUAH(MIN_ORDER_AMOUNT)}. Додайте товарів ще на{' '}
                    {formatPriceUAH(remainingToMinimum)}
                  </span>
                </div>
              )}

              {error && (
                <p className="text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || belowMinimum}
                className="w-full py-3.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#CBD5E1] disabled:text-[#64748B] disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer min-h-[44px]"
              >
                {submitting ? 'Оформлення...' : `Підтвердити замовлення · ${formatPriceUAH(subtotal)}`}
              </button>

              <button
                type="button"
                onClick={() => setStep('cart')}
                className="w-full py-2 text-xs font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
              >
                Змінити товари в кошику
              </button>
            </form>
          ) : (
            <div className="space-y-6">
              <ul className="divide-y divide-[#E5E7EB]">
                {items.map(({ product, quantity }) => (
                  <li key={product.id} className="py-4 first:pt-0 flex gap-3.5">
                    <div className="w-20 h-16 rounded-lg overflow-hidden bg-[#EEF1F5] border border-[#E2E6EC] shrink-0">
                      <ProductVisual
                        image={product.image}
                        categoryId={product.categoryId}
                        alt={product.title}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs text-[#5B6472] truncate">
                            {product.brand} · <span className="font-mono">{product.sku}</span>
                          </p>
                          <p className="text-sm font-semibold text-[#111827] leading-snug line-clamp-2">
                            {product.title}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(product.id)}
                          aria-label={`Видалити ${product.title}`}
                          className="p-1.5 text-[#9CA3AF] hover:text-[#DC2626] rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p
                        className={`text-xs font-medium mt-1 ${
                          product.inWarehouseNow ? 'text-[#15803D]' : 'text-[#1D4ED8]'
                        }`}
                      >
                        {product.deliveryLabel}
                      </p>
                      <div className="mt-2.5 flex items-center justify-between">
                        <div className="inline-flex items-center border border-[#D1D5DB] rounded-lg overflow-hidden">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, -1)}
                            aria-label="Зменшити кількість"
                            className="p-1.5 hover:bg-[#F3F4F6] text-[#374151] cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-2.5 text-sm font-medium tabular-nums text-[#111827]">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, 1)}
                            aria-label="Збільшити кількість"
                            className="p-1.5 hover:bg-[#F3F4F6] text-[#374151] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {(() => {
                          const discount = getProductDiscountInfo(product);
                          return (
                            <div className="text-right">
                              {discount.hasDiscount && discount.oldPrice > 0 && (
                                <span className="block line-through text-slate-400 text-[11px] tabular-nums leading-tight">
                                  {formatPriceUAH(discount.oldPrice * quantity)}
                                </span>
                              )}
                              <span className="block text-sm font-bold text-[#111827] tabular-nums leading-tight">
                                {formatPriceUAH(product.price * quantity)}
                              </span>
                              {discount.hasDiscount && discount.title && (
                                <span className="block text-[11px] font-medium text-red-600 mt-0.5 leading-tight">
                                  {discount.title}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="pt-4 border-t border-[#E5E7EB] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-[#4B5563]">Сума замовлення</span>
                  <span className="text-xl font-bold text-[#111827] tabular-nums">
                    {formatPriceUAH(subtotal)}
                  </span>
                </div>

                <p className="text-xs text-[#475569]">
                  {PAYMENT_METHOD_FULL_LABEL}.
                </p>

                {belowMinimum && (
                  <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex items-start gap-2 text-xs font-medium text-[#92400E]">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
                    <span>
                      Мінімальна сума замовлення — {formatPriceUAH(MIN_ORDER_AMOUNT)}. Додайте товарів ще на{' '}
                      {formatPriceUAH(remainingToMinimum)}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={belowMinimum}
                  onClick={handleProceedClick}
                  className="w-full py-3.5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-[#CBD5E1] disabled:text-[#64748B] disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer min-h-[44px]"
                >
                  Оформити замовлення
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
