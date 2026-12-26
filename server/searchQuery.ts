/**
 * Helpers for cleaning Ukrainian/Russian/English auto-parts search queries,
 * detecting direct OEM article codes, building supplier API queries without
 * filler noise ("для", "(2012)", "· Електро"), and root-stem matching against
 * local STO warehouse & Autotechnics CSV records.
 */

export interface PreparedCatalogSearch {
  rawQuery: string;
  cleanedPartQuery: string;
  isOemArticle: boolean;
  /** Pure normalized article token (only meaningful when isOemArticle === true) */
  pureArticle: string;
  /** Clean vehicle brand (without year/engine/noise), empty for OEM queries */
  vehicleMake: string;
  /** Clean vehicle model (without year/engine/noise), empty for OEM queries */
  vehicleModel: string;
  /** Ordered queries to send to UniqueTrade / Autonova-D APIs */
  supplierQueries: string[];
  /** Core part keywords for local CSV / warehouse matching (in any word order) */
  partKeywords: string[];
  /** Vehicle keywords for local CSV / warehouse matching (match any: make OR model) */
  vehicleKeywords: string[];
}

const CYRILLIC_RE = /[а-яіїєґёыэъ]/i;
const DIGIT_RE = /\d/;
const ASCII_ARTICLE_RE = /^[A-Za-z0-9][A-Za-z0-9\-_./\s]*$/;

const FILLER_WORDS = new Set([
  // Ukrainian / Russian / English prepositions & conjunctions
  'для',
  'на',
  'до',
  'під',
  'под',
  'від',
  'от',
  'про',
  'при',
  'без',
  'біля',
  'через',
  'або',
  'или',
  'та',
  'і',
  'й',
  'и',
  'в',
  'у',
  'з',
  'із',
  'зі',
  'с',
  'со',
  'по',
  'за',
  'к',
  'ко',
  'for',
  'of',
  'to',
  'in',
  'with',
  'and',
  'or',
  'by',
  'on',
  'from',
  // Generic shopping filler words
  'авто',
  'автомобіль',
  'автомобіля',
  'автомобиль',
  'автомобиля',
  'машина',
  'машини',
  'машину',
  'купити',
  'купить',
  'ціна',
  'цена',
  'деталь',
  'запчастина',
  'запчастини',
  'запчасть',
  'запчасти',
  'підбір',
  'подбор',
  'оригінал',
  'оригинал',
  'аналог',
  'новий',
  'новый',
  'нова',
  'новая',
  'нові',
  'новые',
  'шт',
  'компл',
  'к-т',
]);

/**
 * Redundant descriptive/positional adjectives stripped when building clean
 * supplier API text search phrases (e.g. "Повітряний фільтр салона" -> "фільтр салону").
 */
const REDUNDANT_ADJECTIVES = new Set([
  // повітряний / воздушный
  'повітряний',
  'повітряна',
  'повітряне',
  'повітряні',
  'повітряного',
  'повітряної',
  'воздушный',
  'воздушная',
  'воздушное',
  'воздушные',
  // передній / передний
  'передній',
  'передня',
  'переднє',
  'передні',
  'переднього',
  'передньої',
  'передний',
  'передняя',
  'переднее',
  'передние',
  // задній / задний
  'задній',
  'задня',
  'заднє',
  'задні',
  'заднього',
  'задньої',
  'задний',
  'задняя',
  'заднее',
  'задние',
  // лівий / левый
  'лівий',
  'ліва',
  'ліве',
  'ліві',
  'лівого',
  'лівої',
  'левый',
  'левая',
  'левое',
  'левые',
  // правий / правый
  'правий',
  'права',
  'праве',
  'праві',
  'правого',
  'правої',
  'правый',
  'правая',
  'правое',
  'правые',
]);

function normalizeSupplierWordForm(word: string): string {
  const lower = word.toLowerCase();
  // Autonova-D and Ukrainian catalogs use standard genitive "салону"
  if (lower === 'салона' || lower === 'салонний' || lower === 'салонный' || lower === 'салон') {
    return 'салону';
  }
  return lower;
}

const FUEL_NOISE_WORDS = new Set([
  'електро',
  'электро',
  'electric',
  'ev',
  'гібрид',
  'гибрид',
  'hybrid',
  'бензин',
  'gasoline',
  'petrol',
  'дизель',
  'diesel',
  'газ',
  'lpg',
  'cng',
  'рестайлінг',
  'рестайлинг',
  'дорестайлінг',
  'дорестайлинг',
  'універсал',
  'седан',
  'хетчбек',
  'кросовер',
  'suv',
]);

const CORE_PART_NOUN_ROOTS = [
  'фільтр',
  'фильтр',
  'filter',
  'колодк',
  'диск',
  'амортизатор',
  'стійк',
  'стойк',
  'важіл',
  'важел',
  'ричаг',
  'рычаг',
  'підшипник',
  'подшипник',
  'ступиц',
  'накінеч',
  'наконеч',
  'тяг',
  'ремін',
  'ремен',
  'ремн',
  'ролик',
  'помп',
  'насос',
  'термостат',
  'радіатор',
  'радиатор',
  'свічк',
  'свеч',
  'котушк',
  'катушк',
  'датчик',
  'супорт',
  'суппорт',
  'шланг',
  'патрубок',
  'прокладк',
  'сальник',
  'пильовик',
  'пильник',
  'пыльник',
  'кульов',
  'шаров',
  'опор',
  'пружин',
  'генератор',
  'стартер',
  'компресор',
  'компрессор',
  'актуатор',
  'ламп',
  'запобіж',
  'предохран',
  'реле',
  'олив',
  'масл',
  'мастил',
  'антифриз',
  'рідин',
  'жидкост',
  'акумулятор',
  'акб',
  'бачок',
  'втулк',
  'сайлентблок',
  'подушк',
  'двірник',
  'дворник',
  'щітк',
  'щетк',
  'рейк',
  'шрус',
  'привід',
  'привод',
  'трос',
  'клапан',
  'форсунк',
  'термомуфт',
  'вентилятор',
  'фара',
  'ліхтар',
  'дзеркал',
  'зеркал',
  'кліпс',
  'клипс',
  'пістон',
  'розєм',
  'разъем',
  'конектор',
  'коннектор',
  'зчеплен',
  'сцеплен',
  'маховик',
  'турбін',
  'турбин',
  'грм',
];

const UA_RU_SYNONYMS: Array<{ triggers: string[]; stems: string[] }> = [
  { triggers: ['фільтр', 'фильтр', 'filter'], stems: ['фільтр', 'фильтр', 'filter'] },
  { triggers: ['салон', 'салону', 'салона', 'салонний', 'салонный', 'cabin'], stems: ['салон', 'cabin'] },
  { triggers: ['повітрян', 'повітряний', 'воздушн', 'air'], stems: ['повітрян', 'воздушн', 'air'] },
  { triggers: ['маслян', 'оливн', 'oil'], stems: ['маслян', 'оливн', 'oil'] },
  { triggers: ['паливн', 'топливн', 'fuel'], stems: ['паливн', 'топливн', 'fuel'] },
  { triggers: ['олив', 'масл', 'мастил'], stems: ['олив', 'масл', 'мастил', 'oil'] },
  { triggers: ['колодк', 'колодки', 'колодок'], stems: ['колодк', 'pad'] },
  { triggers: ['гальмівн', 'гальм', 'тормозн', 'brake'], stems: ['гальмівн', 'тормозн', 'brake'] },
  { triggers: ['диск', 'диски', 'дисків'], stems: ['диск', 'disc', 'rotor'] },
  { triggers: ['супорт', 'суппорт', 'caliper'], stems: ['супорт', 'суппорт', 'caliper'] },
  { triggers: ['амортизатор', 'стійк', 'стойк'], stems: ['амортизатор', 'стійк', 'стойк', 'shock'] },
  { triggers: ['важіл', 'важел', 'ричаг', 'рычаг'], stems: ['важіл', 'важел', 'ричаг', 'рычаг', 'arm'] },
  { triggers: ['підшипник', 'подшипник', 'ступиц'], stems: ['підшипник', 'подшипник', 'ступиц', 'bearing'] },
  { triggers: ['накінеч', 'наконеч'], stems: ['накінеч', 'наконеч', 'рульов', 'рулев'] },
  { triggers: ['тяг', 'рульов', 'рулев'], stems: ['тяг', 'наконеч', 'накінеч'] },
  { triggers: ['кульов', 'шаров'], stems: ['кульов', 'шаров', 'опор'] },
  { triggers: ['свічк', 'свеч'], stems: ['свічк', 'свеч', 'spark'] },
  { triggers: ['котушк', 'катушк', 'ignition', 'coil'], stems: ['котушк', 'катушк', 'coil'] },
  { triggers: ['ремін', 'ремен', 'ремн', 'belt'], stems: ['ремін', 'ремен', 'ремн', 'belt'] },
  { triggers: ['помп', 'насос', 'pump'], stems: ['помп', 'насос', 'pump'] },
  { triggers: ['радіатор', 'радиатор', 'radiator'], stems: ['радіатор', 'радиатор', 'radiator'] },
  { triggers: ['термостат', 'thermostat'], stems: ['термостат', 'thermostat'] },
  { triggers: ['запобіж', 'предохран', 'fuse'], stems: ['запобіж', 'предохран', 'fuse'] },
  { triggers: ['ламп', 'автоламп', 'lamp', 'bulb'], stems: ['ламп', 'автоламп', 'lamp', 'bulb'] },
  { triggers: ['led-лампи', 'led'], stems: ['led', 'світлодіод', 'ламп'] },
  { triggers: ['ізоляційна', 'ізолента', 'стрічка'], stems: ['ізолент', 'ізоляційн', 'стрічк', 'термоусадка', 'гофра'] },
  { triggers: ['3d-деталь', '3d'], stems: ['3d', 'друк', 'кліпс', 'кріплен'] },
  { triggers: ['кліпс', 'клипс', 'пістон'], stems: ['кліпс', 'клипс', 'пістон'] },
  { triggers: ['роз\'єм', 'розєм', 'разъем', 'клем', 'конектор', 'коннектор'], stems: ['роз\'єм', 'розєм', 'разъем', 'клем', 'конектор', 'коннектор'] },
  { triggers: ['обігрівач', 'отопител', 'пічк', 'печк', 'актуатор', 'заслонк'], stems: ['обігрівач', 'отопител', 'пічк', 'печк', 'актуатор', 'заслонк'] },
  { triggers: ['дзеркал', 'зеркал'], stems: ['дзеркал', 'зеркал', 'шестерн'] },
  { triggers: ['передн', 'передній', 'передні', 'front'], stems: ['передн', 'перед', 'front'] },
  { triggers: ['задн', 'задній', 'задні', 'rear'], stems: ['задн', 'rear'] },
  { triggers: ['лів', 'лівий', 'левый', 'left'], stems: ['лів', 'лев', 'left'] },
  { triggers: ['прав', 'правий', 'правый', 'right'], stems: ['прав', 'right'] },
];

export function normalizeSearchToken(s: string): string {
  return s.toLowerCase().replace(/[\s\-_./]+/g, '');
}

/**
 * Strips parenthetical years/notes like "(2012)", middle-dot engine suffixes like "· Електро",
 * quotes, and excessive whitespace/punctuation.
 */
export function stripQueryNoise(raw: string): string {
  return raw
    // Remove anything starting from middle-dot/bullet separator (e.g. "· Електро", "· 2.0 TDI")
    .replace(/[·•|].*$/u, ' ')
    // Remove parenthetical notes/years like "(2012)", "(2010-2017)", "(ZE0)"
    .replace(/\([^)]*\)/g, ' ')
    // Remove standalone 4-digit model years (1980-2030)
    .replace(/\b(19[89]\d|20[0-3]\d)\b/g, ' ')
    // Remove quotes and punctuation except apostrophe, hyphen, slash, dot inside tokens
    .replace(/[«»",;!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Cleans a vehicle make or model string (e.g. "Nissan (2012) · Електро" -> "Nissan").
 */
export function cleanVehicleToken(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const stripped = stripQueryNoise(raw);
  const words = stripped
    .split(/\s+/)
    .map((w) => w.replace(/^[-–—_./]+|[-–—_./]+$/g, '').trim())
    .filter((w) => {
      if (!w) return false;
      const lower = w.toLowerCase();
      if (FILLER_WORDS.has(lower) || FUEL_NOISE_WORDS.has(lower)) return false;
      return true;
    });
  return words.join(' ').trim();
}

const NON_HOMOGLYPH_CYRILLIC_RE = /[БГДЄЖЗИЙЇЛПФЦЧШЩЬЮЯҐЁЫЭЪ]/i;

/**
 * Replaces Cyrillic look-alike letters in an uppercase OEM article candidate with Latin/digit equivalents:
 * А->A, В->B, С->C, Е->E, І->I, К->K, М->M, Н->H, О->0 (adjacent to a digit, else O), Р->P, Т->T, Х->X.
 */
export function fixOemHomoglyphs(raw: string): string {
  const upper = (raw || '').toUpperCase();
  const mapped = upper
    .replace(/А/g, 'A')
    .replace(/В/g, 'B')
    .replace(/С/g, 'C')
    .replace(/Е/g, 'E')
    .replace(/І/g, 'I')
    .replace(/К/g, 'K')
    .replace(/М/g, 'M')
    .replace(/Н/g, 'H')
    .replace(/Р/g, 'P')
    .replace(/Т/g, 'T')
    .replace(/Х/g, 'X');

  let out = '';
  for (let i = 0; i < mapped.length; i += 1) {
    const ch = mapped[i];
    if (ch === 'О') {
      const prev = i > 0 ? mapped[i - 1] : '';
      const next = i < mapped.length - 1 ? mapped[i + 1] : '';
      const adjacentDigit = (prev >= '0' && prev <= '9') || (next >= '0' && next <= '9');
      out += adjacentDigit ? '0' : 'O';
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Uppercases and fixes Cyrillic homoglyphs ONLY when the input looks like an OEM article code
 * (no non-homoglyph Cyrillic letters, contains at least one digit, valid article token structure).
 * Regular Ukrainian/Russian text queries like "фільтр салону" or "олива 5W-30" are returned unchanged.
 */
export function normalizeOemSearchInput(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const unwrapped = trimmed.replace(/^[«»"']+|[«»"']+$/g, '').trim();
  if (!unwrapped || !DIGIT_RE.test(unwrapped) || NON_HOMOGLYPH_CYRILLIC_RE.test(unwrapped)) {
    return trimmed;
  }
  const fixed = fixOemHomoglyphs(unwrapped);
  if (CYRILLIC_RE.test(fixed) || !ASCII_ARTICLE_RE.test(fixed)) {
    return trimmed;
  }
  const compact = fixed.replace(/[\s\-_./]+/g, '');
  if (compact.length < 3 || compact.length > 28) {
    return trimmed;
  }
  const words = fixed.split(/\s+/).filter(Boolean);
  const looksLikeArticle =
    words.length === 1 ||
    (words.length <= 4 && words.every((w) => /^[A-Z0-9\-_./]{1,6}$/.test(w)));
  return looksLikeArticle ? fixed : trimmed;
}

/**
 * Detects whether a query is a direct OEM / aftermarket article number
 * (e.g. "WP2068", "О6А115561В" -> "06A115561B", "AHC306", "04465-02220", "1K0 698 151 A").
 */
export function isOemArticleQuery(raw: string): boolean {
  const cleaned = normalizeOemSearchInput(raw)
    .replace(/^[«»"']+|[«»"']+$/g, '')
    .trim();
  if (!cleaned) return false;
  if (CYRILLIC_RE.test(cleaned)) return false;
  if (!DIGIT_RE.test(cleaned)) return false;
  if (!ASCII_ARTICLE_RE.test(cleaned)) return false;

  const compact = cleaned.replace(/[\s\-_./]+/g, '');
  if (compact.length < 3 || compact.length > 28) return false;

  const words = cleaned.split(/\s+/).filter(Boolean);
  // Single code token (WP2068, AHC306, VKDY331047, 04465-02220, OSR2825-2BL)
  if (words.length === 1) {
    return true;
  }
  // Spaced OEM code (e.g. "1K0 698 151 A", "03L 115 562", "5Q0 407 151 M")
  if (words.length <= 4 && words.every((w) => /^[A-Za-z0-9\-_./]{1,6}$/.test(w))) {
    const lettersAndDigitsOnly = words.some((w) => DIGIT_RE.test(w));
    return lettersAndDigitsOnly;
  }
  return false;
}

/**
 * Cleans an OEM article (uppercasing and replacing Cyrillic homoglyphs) to send directly
 * to supplier APIs without spaces or noise.
 */
export function extractPureArticle(raw: string): string {
  const stripped = stripQueryNoise(raw);
  const candidate = stripped || raw.trim();
  return fixOemHomoglyphs(candidate).replace(/[\s,;"'«»]+/g, '').toUpperCase();
}

/**
 * Basic Ukrainian / Russian morphological stem for root-based matching.
 */
export function stemWord(raw: string): string {
  const w = raw.toLowerCase().trim();
  if (w.length <= 3) return w;
  // Strip common UA/RU noun/adjective/plural endings
  const stripped = w.replace(
    /(ами|ями|ого|ої|еї|ими|іми|ний|ній|ный|ная|ное|ные|ній|ння|ова|ева|ька|ький|ьке|ського|ської|на|не|ні|ая|ое|ие|ые|ів|ев|ов|ей|іх|их|ых|ом|ем|а|я|и|і|ы|о|у|ю|е|є|ь|й)$/u,
    ''
  );
  if (stripped.length >= 4) return stripped;
  const shorter = w.replace(/(а|я|и|і|ы|о|у|ю|е|ь|й)$/u, '');
  if (shorter.length >= 3) return shorter;
  return w;
}

/**
 * Expands a single word into its UA/RU/EN synonym roots and stem variants.
 */
export function expandWordStems(word: string): string[] {
  const lower = word.toLowerCase().trim();
  if (!lower) return [];
  const variants = new Set<string>([lower]);

  const stemmed = stemWord(lower);
  if (stemmed.length >= 3) variants.add(stemmed);

  for (const entry of UA_RU_SYNONYMS) {
    const matched = entry.triggers.some(
      (tr) => lower === tr || lower.startsWith(tr) || stemmed.startsWith(tr)
    );
    if (matched) {
      entry.stems.forEach((s) => variants.add(s));
    }
  }

  return Array.from(variants);
}

function isCoreNoun(word: string): boolean {
  const lower = word.toLowerCase();
  return CORE_PART_NOUN_ROOTS.some((root) => lower.startsWith(root));
}

function isCabinToken(word: string): boolean {
  const lower = word.toLowerCase();
  return lower.startsWith('салон') || lower === 'cabin';
}

function isAirToken(word: string): boolean {
  const lower = word.toLowerCase();
  return lower.startsWith('повітрян') || lower.startsWith('воздушн') || lower === 'air';
}

/**
 * Selects the 2 most informative keywords from a cleaned Ukrainian/Russian part name.
 * Strips redundant adjectives ("повітряний", "передній", "задній", "лівий", "правий")
 * and preserves natural phrase order for 2-word names (e.g. "фільтр салону", "гальмівні колодки").
 */
export function selectCorePartWords(words: string[]): { primaryPair: string[]; singleCore: string } {
  if (words.length === 0) return { primaryPair: [], singleCore: '' };
  if (words.length === 1) return { primaryPair: [words[0]], singleCore: words[0] };

  // Strip redundant adjectives first ("повітряний", "передній", "задній", "лівий", "правий")
  const withoutRedundant = words.filter((w) => !REDUNDANT_ADJECTIVES.has(w.toLowerCase()));
  const refined = withoutRedundant.length > 0 ? withoutRedundant : words;

  const hasCabin = refined.some(isCabinToken);
  const cabinRefined = hasCabin ? refined.filter((w) => !isAirToken(w)) : refined;
  const pool = cabinRefined.length > 0 ? cabinRefined : refined;

  if (pool.length === 1) {
    return { primaryPair: [pool[0]], singleCore: pool[0] };
  }

  if (pool.length === 2) {
    const noun = pool.find(isCoreNoun) || pool[0];
    return { primaryPair: pool, singleCore: noun };
  }

  // Pick core noun first, then the most specific remaining modifier
  const nounIdx = pool.findIndex(isCoreNoun);
  const noun = nounIdx >= 0 ? pool[nounIdx] : pool[0];
  const rest = pool.filter((_, idx) => idx !== (nounIdx >= 0 ? nounIdx : 0));

  const cabinMod = rest.find(isCabinToken);
  const bestMod = cabinMod || [...rest].sort((a, b) => b.length - a.length)[0];

  if (!bestMod) {
    return { primaryPair: [noun], singleCore: noun };
  }
  const modIdx = pool.indexOf(bestMod);
  const ordered = modIdx >= 0 && nounIdx >= 0 && modIdx < nounIdx ? [bestMod, noun] : [noun, bestMod];

  return {
    primaryPair: ordered,
    singleCore: noun,
  };
}

function splitMeaningfulWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[-–—_./]+|[-–—_./]+$/g, '').trim())
    .filter((w) => {
      if (w.length < 2) return false;
      const lower = w.toLowerCase();
      if (FILLER_WORDS.has(lower)) return false;
      return true;
    });
}

function stripVehicleWordsFromPart(partWords: string[], vehicleTokens: string[]): string[] {
  if (vehicleTokens.length === 0) return partWords;
  const vSet = new Set(vehicleTokens.map((t) => t.toLowerCase()));
  const filtered = partWords.filter((w) => !vSet.has(w.toLowerCase()));
  return filtered.length > 0 ? filtered : partWords;
}

/**
 * Normalizes a search request (with optional selected vehicle Make/Model) into:
 * - Pure OEM article query (WITHOUT vehicle Make/Model) when the user entered an article code.
 * - Clean keyword supplier queries (WITHOUT "для", "(2012)", "· Електро") when searching by part name.
 * - Stemmed keyword lists for order-independent local CSV & STO warehouse matching.
 */
export function prepareCatalogSearch(params: {
  query: string;
  vehicleMake?: string;
  vehicleModel?: string;
}): PreparedCatalogSearch {
  const rawQuery = (params.query || '').trim();
  if (!rawQuery) {
    return {
      rawQuery: '',
      cleanedPartQuery: '',
      isOemArticle: false,
      pureArticle: '',
      vehicleMake: cleanVehicleToken(params.vehicleMake),
      vehicleModel: cleanVehicleToken(params.vehicleModel),
      supplierQueries: [],
      partKeywords: [],
      vehicleKeywords: [],
    };
  }

  // Handle legacy/pasted format like "WP2068 для Nissan Leaf (2012) · Електро"
  // or "Повітряний фільтр салона для Nissan Leaf (2012) · Електро"
  const noiseStrippedFull = stripQueryNoise(rawQuery);
  const forSplitMatch = noiseStrippedFull.match(/^(.+?)\s+(?:для|for)\s+(.+)$/i);
  const partSectionRaw = forSplitMatch ? forSplitMatch[1].trim() : noiseStrippedFull;
  const inlineVehicleRaw = forSplitMatch ? forSplitMatch[2].trim() : '';

  // 1) Direct OEM article check (never append vehicle make/model!)
  if (isOemArticleQuery(partSectionRaw)) {
    const pureArticle = extractPureArticle(partSectionRaw);
    return {
      rawQuery,
      cleanedPartQuery: pureArticle,
      isOemArticle: true,
      pureArticle,
      vehicleMake: '',
      vehicleModel: '',
      supplierQueries: [pureArticle],
      partKeywords: [pureArticle.toLowerCase()],
      vehicleKeywords: [],
    };
  }

  // 2) Vehicle context (explicit params take priority, else extracted tail after "для")
  let vehicleMake = cleanVehicleToken(params.vehicleMake);
  let vehicleModel = cleanVehicleToken(params.vehicleModel);

  if (!vehicleMake && !vehicleModel && inlineVehicleRaw) {
    const inlineTokens = splitMeaningfulWords(inlineVehicleRaw).filter(
      (w) => !FUEL_NOISE_WORDS.has(w.toLowerCase())
    );
    if (inlineTokens.length > 0) {
      vehicleMake = inlineTokens[0];
      vehicleModel = inlineTokens.slice(1).join(' ');
    }
  }

  const vehicleTokens = [
    ...vehicleMake.split(/\s+/).filter(Boolean),
    ...vehicleModel.split(/\s+/).filter(Boolean),
  ].filter((t) => t.length >= 2 && !FILLER_WORDS.has(t.toLowerCase()) && !FUEL_NOISE_WORDS.has(t.toLowerCase()));

  const vehicleLabel = [vehicleMake, vehicleModel].filter(Boolean).join(' ').trim();

  // 3) Clean part name tokens (remove prepositions, filler words, and duplicate make/model words)
  const rawPartWords = splitMeaningfulWords(partSectionRaw);
  const partWordsWithoutNoise = rawPartWords.filter((w) => {
    const lower = w.toLowerCase();
    // Only remove standalone fuel words if a vehicle context is present
    if (vehicleTokens.length > 0 && FUEL_NOISE_WORDS.has(lower)) return false;
    return true;
  });
  const partWords = stripVehicleWordsFromPart(
    partWordsWithoutNoise.length > 0 ? partWordsWithoutNoise : rawPartWords,
    vehicleTokens
  );

  // Special-case existing catalog quick chips like "LED-лампи" / "3D-деталь"
  const joinedPartLower = partWords.join(' ').toLowerCase();
  if (joinedPartLower === 'led-лампи') {
    const q = vehicleLabel ? `LED ${vehicleLabel}` : 'LED';
    return {
      rawQuery,
      cleanedPartQuery: 'LED',
      isOemArticle: false,
      pureArticle: '',
      vehicleMake,
      vehicleModel,
      supplierQueries: vehicleLabel ? [q, 'LED'] : ['LED'],
      partKeywords: ['led'],
      vehicleKeywords: vehicleTokens.map((t) => t.toLowerCase()),
    };
  }
  if (joinedPartLower === '3d-деталь') {
    const q = vehicleLabel ? `3D ${vehicleLabel}` : '3D';
    return {
      rawQuery,
      cleanedPartQuery: '3D',
      isOemArticle: false,
      pureArticle: '',
      vehicleMake,
      vehicleModel,
      supplierQueries: vehicleLabel ? [q, '3D'] : ['3D'],
      partKeywords: ['3d'],
      vehicleKeywords: vehicleTokens.map((t) => t.toLowerCase()),
    };
  }

  const { primaryPair, singleCore } = selectCorePartWords(partWords);
  const lowerPair = primaryPair.map(normalizeSupplierWordForm);
  const lowerSingleCore = normalizeSupplierWordForm(singleCore);
  const cleanedPartQuery = lowerPair.join(' ').trim() || partSectionRaw.trim();

  // Build ordered unique supplier queries:
  // 1) "${cleanPartName} ${Make} ${Model}" (e.g. "фільтр салону Nissan Leaf")
  // 2) "${cleanPartName} ${Make}" (e.g. "фільтр салону Nissan") — automatic make-only fallback
  // 3) "${singleCore} ${Make} ${Model}" (e.g. "фільтр Nissan Leaf")
  const supplierCandidates: string[] = [];
  const pushUnique = (val: string) => {
    const clean = val.replace(/\s+/g, ' ').trim();
    if (clean.length < 2) return;
    if (!supplierCandidates.some((existing) => existing.toLowerCase() === clean.toLowerCase())) {
      supplierCandidates.push(clean);
    }
  };

  if (vehicleLabel) {
    if (lowerPair.length > 0) {
      pushUnique(`${lowerPair.join(' ')} ${vehicleLabel}`);
    }
    if (vehicleMake && vehicleModel && lowerPair.length > 0) {
      pushUnique(`${lowerPair.join(' ')} ${vehicleMake}`);
    }
    if (lowerSingleCore && lowerPair.length > 1) {
      pushUnique(`${lowerSingleCore} ${vehicleLabel}`);
    }
    if (lowerPair.length === 0) {
      pushUnique(vehicleLabel);
    }
  } else {
    if (lowerPair.length > 0) {
      pushUnique(lowerPair.join(' '));
    }
    if (lowerSingleCore && lowerPair.length > 1) {
      pushUnique(lowerSingleCore);
    }
    if (supplierCandidates.length === 0 && partSectionRaw) {
      pushUnique(partSectionRaw);
    }
  }

  return {
    rawQuery,
    cleanedPartQuery,
    isOemArticle: false,
    pureArticle: '',
    vehicleMake,
    vehicleModel,
    supplierQueries: supplierCandidates,
    partKeywords: lowerPair,
    vehicleKeywords: vehicleTokens.map((t) => t.toLowerCase()),
  };
}
