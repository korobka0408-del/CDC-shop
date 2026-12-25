import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import type { DynamicCatalogGroup, WarehouseGroupId } from '../utils/dynamicCatalog';

export interface CatalogDrawerSelection {
  query: string;
  group: WarehouseGroupId | 'all';
  heading: string;
  chips?: Array<{ label: string; query: string }>;
}

interface CatalogDrawerProps {
  open: boolean;
  groups: DynamicCatalogGroup[];
  totalInStock: number;
  onClose: () => void;
  onSelect: (selection: CatalogDrawerSelection) => void;
}

export function CatalogDrawer({
  open,
  groups,
  totalInStock,
  onClose,
  onSelect,
}: CatalogDrawerProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const toggleGroup = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAllStock = () => {
    onSelect({
      query: '',
      group: 'all',
      heading: 'Усі товари в наявності',
    });
    onClose();
  };

  const handlePickGroup = (group: DynamicCatalogGroup) => {
    onSelect({
      query: '',
      group: group.id,
      heading: group.label,
      chips:
        group.subcategories.length > 0
          ? group.subcategories.map((sub) => ({ label: sub.label, query: sub.query }))
          : undefined,
    });
    onClose();
  };

  const handlePickSub = (
    group: DynamicCatalogGroup,
    sub: { label: string; query: string }
  ) => {
    onSelect({
      query: sub.query,
      group: group.id,
      heading: `${group.label}: ${sub.label}`,
      chips: group.subcategories.map((s) => ({ label: s.label, query: s.query })),
    });
    onClose();
  };

  return (
    <div
      className={`fixed inset-0 z-50 transition-opacity duration-200 ${
        open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-[#0F172A]/55 backdrop-blur-[2px]"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      />

      {/* Left slide-out Drawer — strictly populated with non-empty in-stock groups */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Каталог автозапчастин"
        className={`absolute top-0 left-0 h-full w-full max-w-xs sm:max-w-sm bg-white shadow-2xl border-r border-[#E2E6EC] flex flex-col transition-transform duration-250 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-5 py-4 border-b border-[#E2E6EC] flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827] tracking-tight">
            Каталог автозапчастин
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити каталог"
            className="p-2 -mr-2 text-[#5B6472] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav
          aria-label="Категорії запчастин в наявності"
          className="flex-1 overflow-y-auto px-3 py-3 divide-y divide-[#F1F5F9]"
        >
          <div className="py-1">
            <button
              type="button"
              onClick={handleAllStock}
              className="w-full flex items-center justify-between gap-2 text-left px-3 py-2.5 text-sm font-bold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors cursor-pointer"
            >
              <span>Усі товари в наявності</span>
              {totalInStock > 0 && (
                <span className="text-xs font-semibold tabular-nums text-[#1E40AF]">
                  {totalInStock}
                </span>
              )}
            </button>
          </div>

          {groups.map((group) => {
            const hasSubs = group.subcategories.length > 0;
            const isExpanded = expandedIds[group.id] ?? hasSubs;

            return (
              <div key={group.id} className="py-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handlePickGroup(group)}
                    className="flex-1 flex items-center justify-between gap-2 text-left px-3 py-2.5 text-sm font-semibold text-[#111827] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="truncate">{group.label}</span>
                    <span className="text-xs font-medium tabular-nums text-[#64748B] shrink-0">
                      {group.count}
                    </span>
                  </button>
                  {hasSubs && (
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isExpanded}
                      aria-label={`Підкатегорії: ${group.label}`}
                      className="p-2 text-[#64748B] hover:text-[#111827] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>

                {hasSubs && isExpanded && (
                  <ul className="pl-5 pr-2 pb-1.5 space-y-0.5">
                    {group.subcategories.map((sub) => (
                      <li key={`${group.id}-${sub.label}`}>
                        <button
                          type="button"
                          onClick={() => handlePickSub(group, sub)}
                          className="w-full flex items-center justify-between gap-2 text-left px-3 py-1.5 text-xs font-medium text-[#4B5563] hover:text-[#1D4ED8] hover:bg-[#F8FAFC] rounded-md transition-colors cursor-pointer"
                        >
                          <span className="truncate">{sub.label}</span>
                          <span className="tabular-nums text-[#94A3B8] shrink-0">
                            {sub.count}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#E2E6EC] text-xs text-[#475569] leading-relaxed">
          Потрібна інша деталь під замовлення? Введіть OEM-артикул деталі або VIN-код авто у пошук — підберемо з доставкою 1–3 дні.
        </div>
      </aside>
    </div>
  );
}
