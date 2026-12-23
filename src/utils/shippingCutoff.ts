export interface ShippingCutoffInfo {
  isBeforeCutoff: boolean;
  headerLabel: string;
  label: string;
  shortLabel: string;
}

export interface CartShippingEstimate {
  allInStock: boolean;
  hasOrderItems: boolean;
  message: string;
  daysLabel: string;
}

export const HEADER_SHIPPING_RULE =
  'Товари в наявності відправляємо в день оплати (до 16:00), під замовлення — за 1–3 дні';

/**
 * Returns the live shipping cutoff status using Europe/Kyiv local time.
 */
export function getShippingCutoffStatus(now: Date = new Date()): ShippingCutoffInfo {
  let hour = now.getHours();
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Kyiv',
      hour: '2-digit',
      hour12: false,
    }).format(now);
    const parsed = Number.parseInt(formatted, 10);
    if (!Number.isNaN(parsed)) {
      hour = parsed === 24 ? 0 : parsed;
    }
  } catch {
    // Fallback to client local hour if timezone data is unavailable
  }

  const isBeforeCutoff = hour < 16;
  return {
    isBeforeCutoff,
    headerLabel: HEADER_SHIPPING_RULE,
    label: isBeforeCutoff
      ? 'Усі товари в наявності: при оплаті до 16:00 відправимо сьогодні (після 16:00 — завтра)'
      : 'Товари в наявності, оплачені зараз, відправляємо завтра',
    shortLabel: isBeforeCutoff ? 'Відправка сьогодні (до 16:00)' : 'Відправка завтра',
  };
}

function formatBusinessDaysUk(minDays: number, maxDays: number): string {
  const safeMin = Math.max(1, Math.round(minDays));
  const safeMax = Math.max(safeMin, Math.round(maxDays));
  if (safeMin === safeMax) {
    if (safeMax === 1) return '1 робочий день';
    if (safeMax >= 2 && safeMax <= 4) return `${safeMax} робочі дні`;
    return `${safeMax} робочих днів`;
  }
  const unit = safeMax >= 5 ? 'робочих днів' : 'робочі дні';
  return `${safeMin}–${safeMax} ${unit}`;
}

/**
 * Computes an honest dispatch estimate for a cart/order based on whether all items
 * are physically in stock on our own warehouse or include on-demand items.
 */
export function getCartShippingEstimate(
  items: Array<{
    inWarehouseNow: boolean;
    deliveryDaysMin: number;
    deliveryDaysMax: number;
  }>
): CartShippingEstimate {
  if (items.length === 0) {
    return {
      allInStock: true,
      hasOrderItems: false,
      daysLabel: '',
      message: HEADER_SHIPPING_RULE,
    };
  }

  const orderItems = items.filter((it) => !it.inWarehouseNow);
  if (orderItems.length === 0) {
    return {
      allInStock: true,
      hasOrderItems: false,
      daysLabel: '',
      message:
        'Усі товари в наявності: при оплаті до 16:00 відправимо сьогодні (після 16:00 — завтра)',
    };
  }

  const maxMin = Math.max(1, ...orderItems.map((it) => it.deliveryDaysMin || 1));
  const maxMax = Math.max(
    maxMin,
    ...orderItems.map((it) => it.deliveryDaysMax || it.deliveryDaysMin || 1)
  );
  const daysLabel = formatBusinessDaysUk(maxMin, maxMax);

  return {
    allInStock: false,
    hasOrderItems: true,
    daysLabel,
    message: `Замовлення містить позиції під замовлення: відправка через ${daysLabel} після зарахування оплати`,
  };
}
