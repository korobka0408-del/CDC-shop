export interface SelectedCar {
  year: number;
  make: string;
  model: string;
  engine: string;
}

export const CAR_YEARS: number[] = Array.from({ length: 2026 - 1990 + 1 }, (_, i) => 2026 - i);

export const CAR_MAKES: string[] = [
  'Volkswagen',
  'Skoda',
  'Audi',
  'BMW',
  'Mercedes-Benz',
  'Toyota',
  'Honda',
  'Hyundai',
  'Kia',
  'Renault',
  'Peugeot',
  'Citroen',
  'Opel',
  'Ford',
  'Nissan',
  'Mazda',
  'Dacia',
  'Volvo',
  'Seat',
  'Fiat',
  'Mitsubishi',
  'Subaru',
  'Chevrolet',
  'Jeep',
  'Land Rover',
  'Lexus',
  'Suzuki',
  'Porsche',
  'Alfa Romeo',
  'Tesla',
  'Dodge',
  'Chrysler',
];

export const EUROPEAN_POPULAR_MODELS: Record<string, string[]> = {
  Volkswagen: [
    'Golf',
    'Passat',
    'Tiguan',
    'Jetta',
    'Polo',
    'Touran',
    'Touareg',
    'Transporter',
    'Caddy',
    'Arteon',
    'T-Roc',
    'T-Cross',
    'Sharan',
    'Crafter',
    'Amarok',
    'ID.4',
  ],
  Skoda: ['Octavia', 'Superb', 'Fabia', 'Kodiaq', 'Karoq', 'Rapid', 'Scala', 'Yeti', 'Kamiq', 'Enyaq', 'Roomster'],
  Audi: ['A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'Q3', 'Q5', 'Q7', 'Q8', 'TT', 'e-tron'],
  BMW: ['1 Series', '2 Series', '3 Series', '4 Series', '5 Series', '6 Series', '7 Series', 'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7'],
  'Mercedes-Benz': ['A-Class', 'B-Class', 'C-Class', 'CLA', 'CLS', 'E-Class', 'S-Class', 'GLA', 'GLB', 'GLC', 'GLE', 'GLS', 'Sprinter', 'Vito', 'V-Class'],
  Toyota: ['Camry', 'Corolla', 'RAV4', 'Land Cruiser', 'Land Cruiser Prado', 'Avensis', 'Auris', 'Yaris', 'Highlander', 'Hilux', 'C-HR', 'Prius', 'Sienna'],
  Honda: ['CR-V', 'Civic', 'Accord', 'HR-V', 'Pilot', 'Jazz', 'Fit', 'Odyssey'],
  Hyundai: ['Tucson', 'Santa Fe', 'Elantra', 'Sonata', 'i30', 'i20', 'i10', 'Accent', 'Kona', 'Palisade', 'Creta', 'Ioniq 5'],
  Kia: ['Sportage', 'Sorento', 'Ceed', 'Optima', 'K5', 'Cerato', 'Forte', 'Rio', 'Niro', 'Soul', 'Stinger', 'Stonic'],
  Renault: ['Megane', 'Scenic', 'Kadjar', 'Captur', 'Clio', 'Duster', 'Logan', 'Sandero', 'Laguna', 'Kangoo', 'Trafic', 'Master', 'Koleos', 'Talisman', 'Zoe'],
  Peugeot: ['208', '308', '408', '508', '2008', '3008', '5008', 'Partner', 'Rifter', 'Expert', 'Boxer', '301', '307'],
  Citroen: ['C3', 'C4', 'C4 Cactus', 'C4 Picasso', 'C5', 'C5 Aircross', 'C-Elysee', 'Berlingo', 'Jumpy', 'Jumper', 'DS3', 'DS4', 'DS5'],
  Opel: ['Astra', 'Insignia', 'Vectra', 'Zafira', 'Corsa', 'Mokka', 'Crossland', 'Grandland', 'Meriva', 'Combo', 'Vivaro', 'Movano'],
  Ford: ['Focus', 'Fiesta', 'Mondeo', 'Kuga', 'Fusion', 'Escape', 'Edge', 'Explorer', 'C-Max', 'S-Max', 'Galaxy', 'Transit', 'Tourneo', 'Mustang'],
  Nissan: ['Qashqai', 'X-Trail', 'Juke', 'Rogue', 'Leaf', 'Navara', 'Pathfinder', 'Note', 'Tiida', 'Murano', 'Micra', 'Patrol'],
  Mazda: ['CX-5', 'Mazda6', 'Mazda3', 'CX-3', 'CX-30', 'CX-9', 'CX-50', 'Mazda2', 'CX-7'],
  Dacia: ['Duster', 'Logan', 'Sandero', 'Lodgy', 'Dokker', 'Jogger', 'Spring'],
  Volvo: ['XC60', 'XC90', 'XC40', 'S60', 'S80', 'S90', 'V60', 'V70', 'V90', 'V40', 'V50'],
  Seat: ['Leon', 'Ibiza', 'Ateca', 'Altea', 'Toledo', 'Arona', 'Tarraco', 'Alhambra'],
  Fiat: ['Doblo', 'Ducato', '500', '500X', 'Tipo', 'Punto', 'Fiorino', 'Scudo', 'Panda', 'Linea', 'Bravo'],
  Mitsubishi: ['Outlander', 'Lancer', 'Pajero', 'Pajero Sport', 'ASX', 'L200', 'Eclipse Cross', 'Colt'],
  Subaru: ['Forester', 'Outback', 'Crosstrek', 'XV', 'Impreza', 'Legacy', 'WRX', 'Tribeca'],
  Chevrolet: ['Cruze', 'Aveo', 'Lacetti', 'Equinox', 'Malibu', 'Captiva', 'Trax', 'Bolt', 'Volt', 'Traverse', 'Tahoe'],
  Jeep: ['Grand Cherokee', 'Cherokee', 'Compass', 'Renegade', 'Wrangler', 'Patriot'],
  'Land Rover': ['Range Rover', 'Range Rover Sport', 'Range Rover Velar', 'Range Rover Evoque', 'Discovery', 'Discovery Sport', 'Defender'],
  Lexus: ['RX', 'NX', 'ES', 'IS', 'GS', 'LX', 'GX', 'UX'],
  Suzuki: ['Vitara', 'Grand Vitara', 'SX4', 'S-Cross', 'Swift', 'Jimny', 'Ignis'],
  Porsche: ['Cayenne', 'Macan', 'Panamera', '911', 'Taycan'],
  'Alfa Romeo': ['Giulia', 'Stelvio', 'Giulietta', '159', '147', 'MiTo'],
  Tesla: ['Model 3', 'Model Y', 'Model S', 'Model X'],
  Dodge: ['Journey', 'Charger', 'Challenger', 'Durango', 'RAM 1500', 'Grand Caravan', 'Caliber'],
  Chrysler: ['300', 'Pacifica', 'Town & Country', '200', 'Voyager'],
};

export const ENGINE_SUGGESTIONS: string[] = [
  '1.2 TSI',
  '1.4 TSI',
  '1.4 T-Jet',
  '1.5 dCi',
  '1.6 MPI',
  '1.6 TDI',
  '1.6 HDi',
  '1.8 TSI',
  '2.0 TDI',
  '2.0 TSI',
  '2.0 TFSI',
  '2.0 HDi',
  '2.0 d',
  '2.0 i',
  '2.2 CDI',
  '2.4',
  '2.5',
  '3.0 TDI',
  '3.0 d',
  '3.5',
  'Гібрид',
  'Електро',
];

const MODEL_CACHE = new Map<string, string[]>();

function mergeAndSortModels(make: string, apiModels: string[]): string[] {
  const popular = EUROPEAN_POPULAR_MODELS[make] || [];
  const seen = new Set<string>();
  const out: string[] = [];

  for (const m of popular) {
    const clean = m.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }

  const extras: string[] = [];
  for (const m of apiModels) {
    const clean = m.trim();
    const key = clean.toLowerCase();
    if (clean && !seen.has(key)) {
      seen.add(key);
      extras.push(clean);
    }
  }
  extras.sort((a, b) => a.localeCompare(b, 'en'));

  return [...out, ...extras];
}

export async function fetchModelsForMakeYear(make: string, year: number): Promise<string[]> {
  const cleanMake = make.trim();
  if (!cleanMake || !year) return [];
  const cacheKey = `${cleanMake.toLowerCase()}|${year}`;
  const cached = MODEL_CACHE.get(cacheKey);
  if (cached) return cached;

  const fallback = mergeAndSortModels(cleanMake, []);
  const url =
    'https://' +
    'vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/' +
    encodeURIComponent(cleanMake) +
    '/modelyear/' +
    encodeURIComponent(String(year)) +
    '?format=json';

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      MODEL_CACHE.set(cacheKey, fallback);
      return fallback;
    }
    const json = (await res.json()) as {
      Results?: Array<{ Model_Name?: string }>;
    };
    const apiModels = Array.isArray(json.Results)
      ? json.Results.map((r) => String(r.Model_Name || '').trim()).filter(Boolean)
      : [];
    const merged = mergeAndSortModels(cleanMake, apiModels);
    MODEL_CACHE.set(cacheKey, merged);
    return merged;
  } catch {
    MODEL_CACHE.set(cacheKey, fallback);
    return fallback;
  } finally {
    window.clearTimeout(timer);
  }
}

export function formatSelectedCarLabel(car: SelectedCar): string {
  const base = `${car.make} ${car.model} (${car.year})`;
  const eng = car.engine.trim();
  return eng ? `${base} · ${eng}` : base;
}
