import type { VinDecodeResult } from '../src/types';

const WMI_MAP: Record<string, { manufacturer: string; country: string; brands: string[] }> = {
  // VAG
  WVW: { manufacturer: 'Volkswagen', country: 'Німеччина', brands: ['Volkswagen', 'VW', 'Audi', 'Skoda', 'SEAT'] },
  WV1: { manufacturer: 'Volkswagen Commercial', country: 'Німеччина', brands: ['Volkswagen', 'VW'] },
  WV2: { manufacturer: 'Volkswagen Bus/MPV', country: 'Німеччина', brands: ['Volkswagen', 'VW'] },
  WVG: { manufacturer: 'Volkswagen SUV', country: 'Німеччина', brands: ['Volkswagen', 'VW', 'Audi', 'Skoda'] },
  '1VW': { manufacturer: 'Volkswagen', country: 'США', brands: ['Volkswagen', 'VW'] },
  '3VW': { manufacturer: 'Volkswagen', country: 'Мексика', brands: ['Volkswagen', 'VW'] },
  WAU: { manufacturer: 'Audi', country: 'Німеччина', brands: ['Audi', 'Volkswagen', 'VW', 'Skoda'] },
  WA1: { manufacturer: 'Audi SUV', country: 'Німеччина', brands: ['Audi', 'Volkswagen', 'VW'] },
  TRU: { manufacturer: 'Audi Hungaria', country: 'Угорщина', brands: ['Audi', 'Volkswagen', 'VW'] },
  TMB: { manufacturer: 'Skoda', country: 'Чехія', brands: ['Skoda', 'Volkswagen', 'VW', 'Audi'] },
  VSS: { manufacturer: 'SEAT', country: 'Іспанія', brands: ['SEAT', 'Volkswagen', 'VW', 'Skoda'] },
  WP0: { manufacturer: 'Porsche', country: 'Німеччина', brands: ['Porsche', 'Volkswagen', 'Audi'] },
  WP1: { manufacturer: 'Porsche SUV', country: 'Німеччина', brands: ['Porsche', 'Volkswagen', 'Audi'] },
  // BMW & MINI
  WBA: { manufacturer: 'BMW', country: 'Німеччина', brands: ['BMW'] },
  WBS: { manufacturer: 'BMW M', country: 'Німеччина', brands: ['BMW'] },
  WBY: { manufacturer: 'BMW i', country: 'Німеччина', brands: ['BMW'] },
  '5UX': { manufacturer: 'BMW SUV', country: 'США', brands: ['BMW'] },
  WMW: { manufacturer: 'MINI', country: 'Велика Британія', brands: ['MINI', 'BMW'] },
  // Mercedes-Benz
  WDB: { manufacturer: 'Mercedes-Benz', country: 'Німеччина', brands: ['Mercedes-Benz', 'Mercedes'] },
  WDD: { manufacturer: 'Mercedes-Benz', country: 'Німеччина', brands: ['Mercedes-Benz', 'Mercedes'] },
  WDC: { manufacturer: 'Mercedes-Benz SUV', country: 'Німеччина', brands: ['Mercedes-Benz', 'Mercedes'] },
  W1K: { manufacturer: 'Mercedes-Benz', country: 'Німеччина', brands: ['Mercedes-Benz', 'Mercedes'] },
  W1N: { manufacturer: 'Mercedes-Benz SUV', country: 'Німеччина', brands: ['Mercedes-Benz', 'Mercedes'] },
  '4JG': { manufacturer: 'Mercedes-Benz SUV', country: 'США', brands: ['Mercedes-Benz', 'Mercedes'] },
  // Opel / Stellantis / French
  W0L: { manufacturer: 'Opel', country: 'Німеччина', brands: ['Opel'] },
  W0V: { manufacturer: 'Opel', country: 'Німеччина', brands: ['Opel', 'Peugeot'] },
  VF1: { manufacturer: 'Renault', country: 'Франція', brands: ['Renault', 'Dacia', 'Nissan'] },
  UU1: { manufacturer: 'Dacia / Renault', country: 'Румунія', brands: ['Dacia', 'Renault'] },
  VF3: { manufacturer: 'Peugeot', country: 'Франція', brands: ['Peugeot', 'Citroen'] },
  VF7: { manufacturer: 'Citroen', country: 'Франція', brands: ['Citroen', 'Peugeot'] },
  ZFA: { manufacturer: 'Fiat', country: 'Італія', brands: ['Fiat'] },
  ZAR: { manufacturer: 'Alfa Romeo', country: 'Італія', brands: ['Alfa Romeo', 'Fiat'] },
  // Ford
  WF0: { manufacturer: 'Ford', country: 'Німеччина', brands: ['Ford'] },
  '1FA': { manufacturer: 'Ford', country: 'США', brands: ['Ford'] },
  '1FM': { manufacturer: 'Ford SUV', country: 'США', brands: ['Ford'] },
  '1FT': { manufacturer: 'Ford Truck', country: 'США', brands: ['Ford'] },
  '3FA': { manufacturer: 'Ford', country: 'Мексика', brands: ['Ford'] },
  // Japanese
  JTD: { manufacturer: 'Toyota', country: 'Японія', brands: ['Toyota', 'Lexus'] },
  JTE: { manufacturer: 'Toyota', country: 'Японія', brands: ['Toyota', 'Lexus'] },
  '4T1': { manufacturer: 'Toyota', country: 'США', brands: ['Toyota', 'Lexus'] },
  '5TD': { manufacturer: 'Toyota SUV', country: 'США', brands: ['Toyota', 'Lexus'] },
  '2T3': { manufacturer: 'Toyota', country: 'Канада', brands: ['Toyota', 'Lexus'] },
  SB1: { manufacturer: 'Toyota', country: 'Велика Британія', brands: ['Toyota'] },
  NMT: { manufacturer: 'Toyota', country: 'Туреччина', brands: ['Toyota'] },
  JTJ: { manufacturer: 'Lexus', country: 'Японія', brands: ['Lexus', 'Toyota'] },
  '2T2': { manufacturer: 'Lexus', country: 'Канада', brands: ['Lexus', 'Toyota'] },
  JMZ: { manufacturer: 'Mazda', country: 'Японія', brands: ['Mazda'] },
  JM1: { manufacturer: 'Mazda', country: 'Японія', brands: ['Mazda'] },
  '3MZ': { manufacturer: 'Mazda', country: 'Мексика', brands: ['Mazda'] },
  JHM: { manufacturer: 'Honda', country: 'Японія', brands: ['Honda'] },
  '1HG': { manufacturer: 'Honda', country: 'США', brands: ['Honda'] },
  '2HG': { manufacturer: 'Honda', country: 'Канада', brands: ['Honda'] },
  SHH: { manufacturer: 'Honda', country: 'Велика Британія', brands: ['Honda'] },
  SJN: { manufacturer: 'Nissan', country: 'Велика Британія', brands: ['Nissan', 'Renault'] },
  JN1: { manufacturer: 'Nissan', country: 'Японія', brands: ['Nissan'] },
  '1N4': { manufacturer: 'Nissan', country: 'США', brands: ['Nissan'] },
  '3N1': { manufacturer: 'Nissan', country: 'Мексика', brands: ['Nissan'] },
  JF1: { manufacturer: 'Subaru', country: 'Японія', brands: ['Subaru'] },
  JF2: { manufacturer: 'Subaru SUV', country: 'Японія', brands: ['Subaru'] },
  JMB: { manufacturer: 'Mitsubishi', country: 'Японія', brands: ['Mitsubishi'] },
  TSM: { manufacturer: 'Suzuki', country: 'Угорщина', brands: ['Suzuki'] },
  JSA: { manufacturer: 'Suzuki', country: 'Японія', brands: ['Suzuki'] },
  // Korean
  KMH: { manufacturer: 'Hyundai', country: 'Південна Корея', brands: ['Hyundai', 'Kia'] },
  KM8: { manufacturer: 'Hyundai SUV', country: 'Південна Корея', brands: ['Hyundai', 'Kia'] },
  '5NP': { manufacturer: 'Hyundai', country: 'США', brands: ['Hyundai', 'Kia'] },
  TMA: { manufacturer: 'Hyundai', country: 'Чехія', brands: ['Hyundai', 'Kia'] },
  KNA: { manufacturer: 'Kia', country: 'Південна Корея', brands: ['Kia', 'Hyundai'] },
  KNM: { manufacturer: 'Kia', country: 'Південна Корея', brands: ['Kia', 'Hyundai'] },
  '5XY': { manufacturer: 'Kia', country: 'США', brands: ['Kia', 'Hyundai'] },
  U5Y: { manufacturer: 'Kia', country: 'Словаччина', brands: ['Kia', 'Hyundai'] },
  // Swedish / UK / US / EV
  YV1: { manufacturer: 'Volvo', country: 'Швеція', brands: ['Volvo'] },
  YV4: { manufacturer: 'Volvo SUV', country: 'Швеція', brands: ['Volvo'] },
  SAL: { manufacturer: 'Land Rover', country: 'Велика Британія', brands: ['Land Rover', 'Jaguar'] },
  '1G1': { manufacturer: 'Chevrolet', country: 'США', brands: ['Chevrolet', 'Opel'] },
  KL1: { manufacturer: 'Chevrolet', country: 'Південна Корея', brands: ['Chevrolet', 'Opel'] },
  '1C4': { manufacturer: 'Jeep', country: 'США', brands: ['Jeep', 'Dodge', 'Chrysler'] },
  '2C3': { manufacturer: 'Dodge / Chrysler', country: 'Канада', brands: ['Dodge', 'Chrysler', 'Jeep'] },
  '5YJ': { manufacturer: 'Tesla', country: 'США', brands: ['Tesla'] },
  '7SA': { manufacturer: 'Tesla', country: 'США', brands: ['Tesla'] },
  LRW: { manufacturer: 'Tesla', country: 'Китай', brands: ['Tesla'] },
  XP7: { manufacturer: 'Tesla', country: 'Німеччина', brands: ['Tesla'] },
};

const BRAND_FAMILY_MAP: Record<string, string[]> = {
  volkswagen: ['Volkswagen', 'VW', 'Audi', 'Skoda', 'SEAT'],
  audi: ['Audi', 'Volkswagen', 'VW', 'Skoda'],
  skoda: ['Skoda', 'Volkswagen', 'VW', 'Audi'],
  seat: ['SEAT', 'Volkswagen', 'VW', 'Skoda'],
  porsche: ['Porsche', 'Volkswagen', 'Audi'],
  'mercedes-benz': ['Mercedes-Benz', 'Mercedes'],
  hyundai: ['Hyundai', 'Kia'],
  kia: ['Kia', 'Hyundai'],
  toyota: ['Toyota', 'Lexus'],
  lexus: ['Lexus', 'Toyota'],
  renault: ['Renault', 'Dacia', 'Nissan'],
  dacia: ['Dacia', 'Renault'],
  peugeot: ['Peugeot', 'Citroen'],
  citroen: ['Citroen', 'Peugeot'],
  mini: ['MINI', 'BMW'],
  chevrolet: ['Chevrolet', 'Opel'],
  jeep: ['Jeep', 'Dodge', 'Chrysler'],
  dodge: ['Dodge', 'Chrysler', 'Jeep'],
  chrysler: ['Chrysler', 'Dodge', 'Jeep'],
};

const YEAR_MAP: Record<string, number> = {
  A: 2010, B: 2011, C: 2012, D: 2013, E: 2014, F: 2015, G: 2016, H: 2017,
  J: 2018, K: 2019, L: 2020, M: 2021, N: 2022, P: 2023, R: 2024, S: 2025,
  T: 2026, V: 2027,
  '1': 2001, '2': 2002, '3': 2003, '4': 2004, '5': 2005,
  '6': 2006, '7': 2007, '8': 2008, '9': 2009,
  Y: 2000, X: 1999, W: 1998,
};

const UPPERCASE_MAKES = new Set([
  'BMW', 'VW', 'GMC', 'RAM', 'KIA', 'MG', 'DS', 'BYD', 'JAC', 'MINI', 'SEAT', 'UAZ', 'VAZ', 'ZAZ', 'NIO', 'XPENG',
]);

const FUEL_TYPE_UA: Record<string, string> = {
  gasoline: 'бензин',
  petrol: 'бензин',
  diesel: 'дизель',
  electric: 'електро',
  'flexible fuel vehicle (ffv)': 'бензин / E85',
  'compressed natural gas (cng)': 'газ (CNG)',
  'liquefied petroleum gas (lpg)': 'газ (LPG)',
  'plug-in hybrid': 'plug-in гібрид',
  hybrid: 'гібрид',
};

const VIN_REGEX = /^[A-HJ-NPR-Z0-9]{17}$/;
const VIN_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const VIN_CACHE_MAX_SIZE = 500;

interface CachedVinEntry {
  result: VinDecodeResult;
  expiresAt: number;
}

const vinCache = new Map<string, CachedVinEntry>();

export function normalizeVin(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export function isLikelyVin(input: string): boolean {
  const clean = normalizeVin(input);
  return clean.length === 17 && VIN_REGEX.test(clean);
}

function formatMakeName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const upper = trimmed.toUpperCase();
  if (UPPERCASE_MAKES.has(upper)) return upper;
  return trimmed
    .toLowerCase()
    .split(/([\s-]+)/)
    .map((part) => (/^[a-z]/.test(part) ? part[0].toUpperCase() + part.slice(1) : part))
    .join('');
}

function translateFuelType(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return '';
  if (FUEL_TYPE_UA[cleaned]) return FUEL_TYPE_UA[cleaned];
  if (cleaned.includes('electric') && cleaned.includes('hybrid')) return 'гібрид';
  if (cleaned.includes('plug-in')) return 'plug-in гібрид';
  if (cleaned.includes('hybrid')) return 'гібрид';
  if (cleaned.includes('electric')) return 'електро';
  if (cleaned.includes('diesel')) return 'дизель';
  if (cleaned.includes('gasoline') || cleaned.includes('petrol')) return 'бензин';
  return raw.trim();
}

function formatEngineLabel(row: Record<string, string>): string {
  const displacementRaw = (row.DisplacementL || '').trim();
  const displacementNum = displacementRaw ? Number.parseFloat(displacementRaw) : NaN;
  const displacementStr =
    Number.isFinite(displacementNum) && displacementNum > 0
      ? `${displacementNum.toFixed(1)} л`
      : '';
  const turbo = (row.Turbo || '').trim().toLowerCase() === 'yes' ? 'турбо' : '';
  const fuel = translateFuelType(row.FuelTypePrimary || '');
  const fuelSecondary = translateFuelType(row.FuelTypeSecondary || '');
  const combinedFuel =
    fuel && fuelSecondary && fuelSecondary !== fuel
      ? `${fuel} / ${fuelSecondary}`
      : fuel || fuelSecondary;
  const engineModel = (row.EngineModel || '').trim();
  const hpRaw = (row.EngineHP || '').trim();
  const hpNum = hpRaw ? Math.round(Number.parseFloat(hpRaw)) : NaN;
  const hpStr = Number.isFinite(hpNum) && hpNum > 30 ? `${hpNum} к.с.` : '';

  const parts: string[] = [];
  if (displacementStr) {
    parts.push(turbo ? `${displacementStr} ${turbo}` : displacementStr);
  } else if (engineModel) {
    parts.push(engineModel);
  }
  if (combinedFuel) {
    if (parts.length === 0 && combinedFuel === 'електро') {
      parts.push('Електро');
    } else {
      parts.push(combinedFuel);
    }
  }
  if (hpStr && !displacementStr) {
    parts.push(hpStr);
  }
  return parts.join(', ');
}

function getBrandsForMake(make: string, wmiFallbackBrands: string[]): string[] {
  const lower = make.toLowerCase();
  if (BRAND_FAMILY_MAP[lower]) return BRAND_FAMILY_MAP[lower];
  if (make) {
    const merged = new Set([make, ...wmiFallbackBrands]);
    return Array.from(merged);
  }
  return wmiFallbackBrands;
}

export function decodeVin(raw: string): VinDecodeResult {
  const vin = normalizeVin(raw);
  if (!VIN_REGEX.test(vin)) {
    return {
      vin,
      valid: false,
      manufacturer: 'Невідомий формат',
      country: '',
      year: null,
      source: 'local',
      brandsMatched: [],
      note: 'VIN-код має містити рівно 17 латинських символів або цифр (без I, O, Q).',
    };
  }

  const wmi = vin.slice(0, 3);
  const wmiInfo = WMI_MAP[wmi];
  const yearChar = vin[9];
  const year = YEAR_MAP[yearChar] ?? null;

  if (wmiInfo) {
    return {
      vin,
      valid: true,
      manufacturer: wmiInfo.manufacturer,
      country: wmiInfo.country,
      year,
      make: wmiInfo.manufacturer,
      model: '',
      engine: '',
      source: 'local',
      brandsMatched: wmiInfo.brands,
      note: `Визначено марку за міжнародним кодом ${wmi}. Якщо це європейська модифікація, уточніть модель та двигун.`,
    };
  }

  return {
    vin,
    valid: true,
    manufacturer: `Код виробника ${wmi}`,
    country: 'Міжнародний стандарт ISO 3779',
    year,
    make: '',
    model: '',
    engine: '',
    source: 'local',
    brandsMatched: [],
    note: 'VIN-код валідний. Уточніть модель і двигун нижче або скористайтеся швидким пошуком запчастин.',
  };
}

function writeVinCache(vin: string, result: VinDecodeResult) {
  if (vinCache.size >= VIN_CACHE_MAX_SIZE) {
    const oldestKey = vinCache.keys().next().value;
    if (oldestKey) vinCache.delete(oldestKey);
  }
  vinCache.set(vin, { result, expiresAt: Date.now() + VIN_CACHE_TTL_MS });
}

/**
 * Decodes any 17-character VIN (including 2023-2026+ model years) via the free NHTSA vPIC API,
 * falling back gracefully to local ISO 3779 WMI + year decoding when offline or for EU-only trims.
 */
export async function decodeVinAsync(raw: string): Promise<VinDecodeResult> {
  const vin = normalizeVin(raw);
  if (!VIN_REGEX.test(vin)) {
    return decodeVin(raw);
  }

  const cached = vinCache.get(vin);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const localFallback = decodeVin(vin);
  const wmi = vin.slice(0, 3);
  const wmiInfo = WMI_MAP[wmi];

  try {
    const VIN_API_URL =
      'https://' + 'vpic.nhtsa.dot.gov/api/vehicles/decodevinvalues/' + encodeURIComponent(vin) + '?format=json';

    const response = await fetch(VIN_API_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      return localFallback;
    }

    const payload = (await response.json()) as { Results?: Array<Record<string, string>> };
    const row = Array.isArray(payload?.Results) && payload.Results.length > 0 ? payload.Results[0] : null;
    if (!row) {
      return localFallback;
    }

    const apiMake = formatMakeName(row.Make || '');
    const apiModel = (row.Model || '').trim();
    const apiYearNum = Number.parseInt((row.ModelYear || '').trim(), 10);
    const validApiYear =
      Number.isFinite(apiYearNum) && apiYearNum >= 1980 && apiYearNum <= 2030 ? apiYearNum : null;
    const engine = formatEngineLabel(row);
    const fuelType = translateFuelType(row.FuelTypePrimary || '');
    const bodyClass = (row.BodyClass || '').trim();
    const plantCountry = (row.PlantCountry || '').trim();

    if (apiMake || apiModel || validApiYear) {
      const make = apiMake || wmiInfo?.manufacturer || '';
      const year = validApiYear ?? localFallback.year;
      const country = plantCountry || localFallback.country;
      const brandsMatched = getBrandsForMake(make, wmiInfo?.brands ?? []);
      const missingModel = !apiModel;

      const result: VinDecodeResult = {
        vin,
        valid: true,
        manufacturer: make || localFallback.manufacturer,
        country,
        year,
        make,
        model: apiModel,
        engine,
        bodyClass,
        fuelType,
        source: 'nhtsa',
        brandsMatched,
        note: missingModel
          ? 'VIN розшифровано. Якщо це європейська модель — допишіть назву моделі та двигун для точнішого підбору.'
          : engine
            ? 'Дані автомобіля успішно розшифровано. Оберіть потрібну категорію або знайдіть деталь за назвою чи артикулом.'
            : 'Дані автомобіля розшифровано. За потреби уточніть обʼєм або тип двигуна нижче.',
      };

      writeVinCache(vin, result);
      return result;
    }
  } catch {
    // Graceful fallback to local ISO 3779 WMI decoding
  }

  return localFallback;
}
