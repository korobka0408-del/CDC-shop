import { Clock, X } from 'lucide-react';

interface SearchHistoryDropdownProps {
  items: string[];
  onSelect: (query: string) => void;
  onRemoveItem: (query: string) => void;
  onClearAll: () => void;
}

export function SearchHistoryDropdown({
  items,
  onSelect,
  onRemoveItem,
  onClearAll,
}: SearchHistoryDropdownProps) {
  if (items.length === 0) return null;

  return (
    <div
      className="absolute left-0 right-0 top-full mt-2 z-50 bg-white border border-[#CBD5E1] rounded-xl shadow-xl overflow-hidden text-left"
      role="listbox"
      aria-label="Останні пошукові запити"
    >
      <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E6EC] flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#475569]">
          Останні запити (до 15)
        </span>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClearAll}
          className="text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] hover:underline cursor-pointer"
        >
          Очистити
        </button>
      </div>

      <ul className="max-h-64 overflow-y-auto divide-y divide-[#F1F5F9]">
        {items.map((item) => (
          <li
            key={item}
            role="option"
            aria-selected="false"
            className="flex items-center gap-1 pr-2 hover:bg-[#EFF6FF] transition-colors"
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelect(item)}
              className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 text-sm text-[#111827] text-left min-w-0 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
              <span className="truncate">{item}</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                onRemoveItem(item);
              }}
              aria-label={`Видалити запит «${item}»`}
              title="Видалити з історії"
              className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
