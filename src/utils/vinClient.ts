import type { ActiveVinVehicle, VinDecodeResult } from '../types';

export const CLIENT_VIN_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/;

export function normalizeVinInput(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export function isValidVinInput(raw: string): boolean {
  const clean = normalizeVinInput(raw);
  return clean.length === 17 && CLIENT_VIN_REGEX.test(clean);
}

export function hasForbiddenVinLetters(raw: string): boolean {
  return /[IOQ]/i.test(raw);
}

export function vinInfoToActiveVehicle(info: VinDecodeResult): ActiveVinVehicle | null {
  if (!info.valid || !info.vin) return null;
  return {
    vin: info.vin,
    make: info.make || (info.manufacturer.startsWith('Код виробника') ? '' : info.manufacturer),
    model: info.model || '',
    year: info.year ?? null,
    engine: info.engine || '',
    country: info.country || '',
    bodyClass: info.bodyClass || '',
    fuelType: info.fuelType || '',
    customNote: '',
    source: info.source || 'local',
  };
}
