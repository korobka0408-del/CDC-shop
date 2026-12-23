import { useState } from 'react';
import { Car, Check, Pencil, Search, X } from 'lucide-react';
import {
  VIN_QUICK_SEARCHES,
  formatVinVehicleTitle,
  type ActiveVinVehicle,
} from '../types';

interface VinVehicleCardProps {
  vehicle: ActiveVinVehicle;
  onUpdateVehicleDetails: (patch: Partial<Pick<ActiveVinVehicle, 'make' | 'model' | 'engine' | 'customNote'>>) => void;
  onClearVin: () => void;
  onSearchForVehicle: (query: string) => void;
}

export function VinVehicleCard({
  vehicle,
  onUpdateVehicleDetails,
  onClearVin,
  onSearchForVehicle,
}: VinVehicleCardProps) {
  const [editing, setEditing] = useState(false);
  const [draftMake, setDraftMake] = useState(vehicle.make);
  const [draftModel, setDraftModel] = useState(vehicle.model);
  const [draftEngine, setDraftEngine] = useState(vehicle.engine);
  const [draftNote, setDraftNote] = useState(vehicle.customNote);
  const [partQuery, setPartQuery] = useState('');

  const handleOpenEdit = () => {
    setDraftMake(vehicle.make);
    setDraftModel(vehicle.model);
    setDraftEngine(vehicle.engine);
    setDraftNote(vehicle.customNote);
    setEditing(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateVehicleDetails({
      make: draftMake.trim(),
      model: draftModel.trim(),
      engine: draftEngine.trim(),
      customNote: draftNote.trim(),
    });
    setEditing(false);
  };

  const handlePartSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = partQuery.trim();
    if (!cleaned) return;
    onSearchForVehicle(cleaned);
  };

  const title = formatVinVehicleTitle(vehicle);
  const needsEuropeanHint = !vehicle.model || !vehicle.engine;

  return (
    <div className="mt-5 p-4 sm:p-5 bg-[#EFF6FF] border border-[#93C5FD] rounded-xl space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 mt-0.5">
            <Car className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm sm:text-base font-bold text-[#111827] leading-snug">
              Ваш автомобіль: <span className="text-[#1E3A8A]">{title}</span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#334155]">
              <span>
                VIN: <span className="font-mono font-semibold text-[#0F172A]">{vehicle.vin}</span>
              </span>
              {vehicle.country && (
                <>
                  <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                  <span>{vehicle.country}</span>
                </>
              )}
              {vehicle.source === 'nhtsa' && (
                <>
                  <span aria-hidden="true" className="text-[#94A3B8]">·</span>
                  <span className="text-[#15803D] font-medium">Перевірено за базою VIN</span>
                </>
              )}
            </div>
            {needsEuropeanHint && !editing && (
              <p className="mt-1.5 text-xs text-[#475569]">
                Для суто європейських модифікацій допишіть модель або обʼєм двигуна, щоб ми точніше перевірили сумісність при замовленні.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!editing && (
            <button
              type="button"
              onClick={handleOpenEdit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-lg transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Уточнити авто</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClearVin}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#475569] hover:text-[#111827] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Змінити авто / Очистити VIN</span>
          </button>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="p-3.5 bg-white border border-[#BFDBFE] rounded-lg space-y-3"
        >
          <p className="text-xs font-semibold text-[#1E3A8A]">
            Уточнити модель або двигун (наприклад, для європейської комплектації)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div>
              <label htmlFor="vin-edit-make" className="block text-[11px] font-medium text-[#475569] mb-1">
                Марка
              </label>
              <input
                id="vin-edit-make"
                type="text"
                value={draftMake}
                onChange={(e) => setDraftMake(e.target.value)}
                placeholder="Volkswagen"
                className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="vin-edit-model" className="block text-[11px] font-medium text-[#475569] mb-1">
                Модель
              </label>
              <input
                id="vin-edit-model"
                type="text"
                value={draftModel}
                onChange={(e) => setDraftModel(e.target.value)}
                placeholder="Passat B8 / Golf 7"
                className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="vin-edit-engine" className="block text-[11px] font-medium text-[#475569] mb-1">
                Двигун / обʼєм
              </label>
              <input
                id="vin-edit-engine"
                type="text"
                value={draftEngine}
                onChange={(e) => setDraftEngine(e.target.value)}
                placeholder="2.0 TDI / 1.4 TSI"
                className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
            <div>
              <label htmlFor="vin-edit-note" className="block text-[11px] font-medium text-[#475569] mb-1">
                Примітка (к.с., КПП)
              </label>
              <input
                id="vin-edit-note"
                type="text"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder="150 к.с., DSG"
                className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-3 py-1.5 text-xs font-medium text-[#475569] hover:text-[#111827] bg-[#F1F5F9] rounded-lg cursor-pointer"
            >
              Скасувати
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Зберегти</span>
            </button>
          </div>
        </form>
      )}

      {/* Quick popular part queries for the selected vehicle */}
      <div className="pt-3 border-t border-[#BFDBFE] space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#1E3A8A] mr-1">
            Популярні запити під це авто:
          </span>
          {VIN_QUICK_SEARCHES.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onSearchForVehicle(item.query)}
              className="px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] bg-white hover:bg-[#1D4ED8] hover:text-white border border-[#93C5FD] rounded-lg transition-colors cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Inline search for any part under this car */}
        <form onSubmit={handlePartSearchSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="w-4 h-4 text-[#64748B] ml-3 shrink-0 pointer-events-none absolute" />
            <input
              type="text"
              value={partQuery}
              onChange={(e) => setPartQuery(e.target.value)}
              placeholder="Пошук будь-якої деталі під це авто (назва або OEM-артикул)..."
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm text-[#111827] bg-white border border-[#93C5FD] rounded-lg placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Знайти деталь
          </button>
        </form>
      </div>
    </div>
  );
}
