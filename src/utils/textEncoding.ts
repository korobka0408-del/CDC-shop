/**
 * Exact Windows-1251 Unicode codepoints for byte values 0x80..0xFF.
 * Bytes 0x00..0x7F map 1:1 to ASCII.
 */
const CP1251_HIGH_TO_UNICODE: readonly number[] = [
  0x0402, 0x0403, 0x201a, 0x0453, 0x201e, 0x2026, 0x2020, 0x2021, // 0x80..0x87
  0x20ac, 0x2030, 0x0409, 0x2039, 0x040a, 0x040c, 0x040b, 0x040f, // 0x88..0x8F
  0x0452, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, // 0x90..0x97
  0x0098, 0x2122, 0x0459, 0x203a, 0x045a, 0x045c, 0x045b, 0x045f, // 0x98..0x9F
  0x00a0, 0x040e, 0x045e, 0x0408, 0x00a4, 0x0490, 0x00a6, 0x00a7, // 0xA0..0xA7
  0x0401, 0x00a9, 0x0404, 0x00ab, 0x00ac, 0x00ad, 0x00ae, 0x0407, // 0xA8..0xAF
  0x00b0, 0x00b1, 0x0406, 0x0456, 0x0491, 0x00b5, 0x00b6, 0x00b7, // 0xB0..0xB7
  0x0451, 0x2116, 0x0454, 0x00bb, 0x0458, 0x0405, 0x0455, 0x0457, // 0xB8..0xBF
  // 0xC0..0xFF -> U+0410..U+044F (А..я)
  ...Array.from({ length: 64 }, (_, i) => 0x0410 + i),
];

const CP1251_UNICODE_TO_BYTE = new Map<number, number>();
for (let i = 0; i < CP1251_HIGH_TO_UNICODE.length; i += 1) {
  CP1251_UNICODE_TO_BYTE.set(CP1251_HIGH_TO_UNICODE[i], 0x80 + i);
}

const QUICK_MOJIBAKE_CHAR_RE = /[РСТУÐÑÃ]/;
const LATIN1_MOJIBAKE_RE = /(?:Ð[\u0080-\u00BF]|Ñ[\u0080-\u00BF]|Ã[\u0080-\u00BF])/g;
const CYRILLIC_RE = /[А-Яа-яІіЇїЄєҐґ]/g;

/**
 * Unambiguous second bytes of CP1251-misread UTF-8 Cyrillic characters.
 * Excludes normal Ukrainian lowercase letters (`і`, `ї`, `є`, `ґ`) so real words
 * like "Рідина", "Сітка", "Сіль" are never falsely flagged.
 */
function isUnambiguousMojibakeLeadPair(b1: number, b2: number): boolean {
  if (b1 === 0xd0) {
    // 0x90..0xBF minus normal lowercase Ukrainian letters that exist in CP1251 A0..BF
    // (0xB3 = і, 0xBA = є, 0xBF = ї, 0xB4 = ґ, 0xB8 = ё)
    if (b2 >= 0x90 && b2 <= 0xbf) {
      return b2 !== 0xb3 && b2 !== 0xba && b2 !== 0xbf && b2 !== 0xb4 && b2 !== 0xb8;
    }
    return b2 === 0x81 || b2 === 0x84 || b2 === 0x86 || b2 === 0x87;
  }
  if (b1 === 0xd1) {
    // 0x80..0x9F: all CP1251 bytes 0x80..0x9F are symbols or Serbian/Macedonian letters
    return b2 >= 0x80 && b2 <= 0x9f;
  }
  if (b1 === 0xd2) {
    return b2 === 0x90 || b2 === 0x91; // Ґ / ґ
  }
  return false;
}

function isValidUtf8CyrillicPair(b1: number, b2: number): boolean {
  if (b1 === 0xd0) {
    return (b2 >= 0x90 && b2 <= 0xbf) || b2 === 0x81 || b2 === 0x84 || b2 === 0x86 || b2 === 0x87;
  }
  if (b1 === 0xd1) {
    return (b2 >= 0x80 && b2 <= 0x8f) || b2 === 0x91 || b2 === 0x94 || b2 === 0x96 || b2 === 0x97;
  }
  if (b1 === 0xd2) {
    return b2 === 0x90 || b2 === 0x91;
  }
  return false;
}

function toCp1251Byte(codePoint: number): number {
  if (codePoint < 0x80) return codePoint;
  const mapped = CP1251_UNICODE_TO_BYTE.get(codePoint);
  return mapped !== undefined ? mapped : -1;
}

export function countCyrillic(str: string): number {
  const matches = str.match(CYRILLIC_RE);
  return matches ? matches.length : 0;
}

/**
 * Counts likely mojibake sequences from both:
 *  - UTF-8 bytes misread as Windows-1251 (e.g. `Р¤С–Р»СЊС‚СЂ`, `Р°`, `Рµ`, `Рѕ`, `С‚`, `СЂ`)
 *  - UTF-8 bytes misread as Latin-1 (e.g. `Ð¤Ð¸Ð»ÑŒÑ‚Ñ€`)
 */
export function countMojibake(str: string): number {
  if (!str || !QUICK_MOJIBAKE_CHAR_RE.test(str)) return 0;

  let score = 0;
  const latinMatches = str.match(LATIN1_MOJIBAKE_RE);
  if (latinMatches) score += latinMatches.length;

  for (let i = 0; i < str.length - 1; i += 1) {
    const c1 = str.charCodeAt(i);
    // Fast check: 0x0420='Р' (0xD0), 0x0421='С' (0xD1), 0x0422='Т' (0xD2)
    if (c1 !== 0x0420 && c1 !== 0x0421 && c1 !== 0x0422) continue;
    const b1 = toCp1251Byte(c1);
    const b2 = toCp1251Byte(str.charCodeAt(i + 1));
    if (b2 < 0) continue;
    if (isUnambiguousMojibakeLeadPair(b1, b2)) {
      score += 1;
      i += 1;
    } else if (c1 === 0x0420 && b2 === 0xbf) {
      // 'Рї' (0xD0 0xBF = 'п') never starts a real Ukrainian word, only flag if
      // adjacent to another mojibake pattern or mid-word after a mojibake byte
      const prevIsMojibake = i > 0 && toCp1251Byte(str.charCodeAt(i - 1)) >= 0x80;
      const nextIsMojibake =
        i + 2 < str.length &&
        (str.charCodeAt(i + 2) === 0x0420 || str.charCodeAt(i + 2) === 0x0421);
      if (prevIsMojibake || nextIsMojibake) {
        score += 1;
        i += 1;
      }
    }
  }

  return score;
}

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });
const utf8LooseDecoder = new TextDecoder('utf-8');

function tryDecodeWholeStringFromCp1251(str: string): string | null {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    const b = toCp1251Byte(str.charCodeAt(i));
    if (b < 0) return null;
    bytes[i] = b;
  }
  try {
    const decoded = utf8FatalDecoder.decode(bytes);
    if (decoded.includes('\uFFFD')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function tryDecodeWholeStringFromLatin1(str: string): string | null {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code > 0xff) return null;
    bytes[i] = code;
  }
  try {
    const decoded = utf8FatalDecoder.decode(bytes);
    if (decoded.includes('\uFFFD')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function repairMojibakePairsInPlace(str: string): string {
  const outBytes: number[] = [];
  let changed = false;
  let i = 0;
  let result = '';

  const flushBytes = () => {
    if (outBytes.length === 0) return;
    result += utf8LooseDecoder.decode(new Uint8Array(outBytes));
    outBytes.length = 0;
  };

  while (i < str.length) {
    const c1 = str.charCodeAt(i);
    if (i + 1 < str.length) {
      // CP1251-misread UTF-8 2-byte Cyrillic pair
      if (c1 === 0x0420 || c1 === 0x0421 || c1 === 0x0422) {
        const b1 = toCp1251Byte(c1);
        const b2 = toCp1251Byte(str.charCodeAt(i + 1));
        if (b2 >= 0 && isValidUtf8CyrillicPair(b1, b2)) {
          outBytes.push(b1, b2);
          changed = true;
          i += 2;
          continue;
        }
      }
      // Latin-1-misread UTF-8 2-byte Cyrillic pair
      if (c1 === 0x00d0 || c1 === 0x00d1 || c1 === 0x00d2) {
        const b2 = str.charCodeAt(i + 1);
        if (b2 <= 0xff && isValidUtf8CyrillicPair(c1, b2)) {
          outBytes.push(c1, b2);
          changed = true;
          i += 2;
          continue;
        }
      }
    }
    flushBytes();
    result += str[i];
    i += 1;
  }

  flushBytes();
  return changed ? result : str;
}

/**
 * Repairs double-encoded UTF-8/Windows-1251 or UTF-8/Latin-1 mojibake
 * (e.g. `Р¤С–Р»СЊС‚СЂ РѕР»РёРІРЅРёР№` -> `Фільтр оливний`) while leaving
 * clean Ukrainian/English text completely untouched.
 */
export function fixMojibakeText(input: string): string {
  if (!input || !QUICK_MOJIBAKE_CHAR_RE.test(input)) return input;

  let current = input;
  for (let pass = 0; pass < 2; pass += 1) {
    const beforeScore = countMojibake(current);
    if (beforeScore === 0) break;

    const beforeCyr = countCyrillic(current);
    let best = current;
    let bestScore = beforeScore;

    // 1) Whole-string CP1251 -> UTF-8 reversal (handles pure double-encoded cells)
    const cpWhole = tryDecodeWholeStringFromCp1251(current);
    if (cpWhole !== null) {
      const s = countMojibake(cpWhole);
      if (s < bestScore) {
        best = cpWhole;
        bestScore = s;
      }
    }

    // 2) Whole-string Latin-1 -> UTF-8 reversal
    if (best === current) {
      const l1Whole = tryDecodeWholeStringFromLatin1(current);
      if (l1Whole !== null) {
        const s = countMojibake(l1Whole);
        if (s < bestScore) {
          best = l1Whole;
          bestScore = s;
        }
      }
    }

    // 3) Pair-level repair (handles mixed cells or whole CSV lines containing clean + mojibake text)
    if (best === current) {
      const repaired = repairMojibakePairsInPlace(current);
      if (repaired !== current) {
        const s = countMojibake(repaired);
        const afterCyr = countCyrillic(repaired);
        if (s < beforeScore && afterCyr >= Math.floor(beforeCyr * 0.4)) {
          best = repaired;
          bestScore = s;
        }
      }
    }

    if (best === current) break;
    current = best;
  }

  return current;
}

/**
 * Decodes a CSV ArrayBuffer using UTF-8 first, then automatically detects and repairs:
 *  - Invalid UTF-8 bytes (`\uFFFD`) -> decodes as Windows-1251
 *  - Double-encoded UTF-8/Windows-1251 mojibake (`Р¤`, `Рї`, `Р°`, `Рµ`, `Рё`, `Рѕ`, `С‚`, `СЂ`, etc.)
 */
export function decodeCsvArrayBuffer(buffer: ArrayBuffer): {
  text: string;
  encoding: 'utf-8' | 'windows-1251';
} {
  const bytes = new Uint8Array(buffer);
  const rawUtf8 = utf8LooseDecoder.decode(bytes).replace(/^\uFEFF/, '');
  const hasReplacementChar = rawUtf8.includes('\uFFFD');

  const tryDecodeWin1251 = (): string | null => {
    try {
      return new TextDecoder('windows-1251').decode(bytes).replace(/^\uFEFF/, '');
    } catch {
      return null;
    }
  };

  // Case 1: Invalid UTF-8 byte sequence (raw Windows-1251 CSV)
  if (hasReplacementChar) {
    const winText = tryDecodeWin1251();
    if (winText !== null) {
      const sample = winText.slice(0, 20000);
      const finalText = countMojibake(sample) > 0 ? fixMojibakeText(winText) : winText;
      return { text: finalText, encoding: 'windows-1251' };
    }
    return { text: rawUtf8, encoding: 'utf-8' };
  }

  // Case 2: Valid UTF-8 bytes, check if text actually contains mojibake
  const utf8Sample = rawUtf8.slice(0, 20000);
  const utf8Mojibake = countMojibake(utf8Sample);
  if (utf8Mojibake === 0) {
    return { text: rawUtf8, encoding: 'utf-8' };
  }

  // Candidate A: reverse CP1251/Latin-1 double-encoding back into UTF-8
  const fixedUtf8 = fixMojibakeText(rawUtf8);
  const fixedSample = fixedUtf8.slice(0, 20000);
  const fixedMojibake = countMojibake(fixedSample);
  const fixedCyr = countCyrillic(fixedSample);

  // Candidate B: interpret raw bytes as Windows-1251 directly (e.g. legacy 1-byte file that happened to pass UTF-8)
  const winText = tryDecodeWin1251();
  const winSample = winText ? winText.slice(0, 20000) : '';
  const winMojibake = winText ? countMojibake(winSample) : Number.POSITIVE_INFINITY;
  const winCyr = winText ? countCyrillic(winSample) : 0;

  if (winText !== null && winMojibake < fixedMojibake && winCyr >= fixedCyr) {
    const cleanedWin = winMojibake > 0 ? fixMojibakeText(winText) : winText;
    return { text: cleanedWin, encoding: 'windows-1251' };
  }

  if (fixedMojibake < utf8Mojibake) {
    return { text: fixedUtf8, encoding: 'windows-1251' };
  }

  if (winText !== null && winMojibake < utf8Mojibake) {
    return { text: winText, encoding: 'windows-1251' };
  }

  return { text: rawUtf8, encoding: 'utf-8' };
}

const NON_HOMOGLYPH_CYRILLIC_RE = /[БГДЄЖЗИЙЇЛПФЦЧШЩЬЮЯҐЁЫЭЪ]/i;
const HOMOGLYPH_CYRILLIC_RE = /[а-яіїєґёыэъ]/i;
const OEM_DIGIT_RE = /\d/;
const OEM_ASCII_RE = /^[A-Z0-9][A-Z0-9\-_./\s]*$/;

/**
 * Converts Cyrillic look-alike characters in an OEM article to Latin letters and digits:
 * А->A, В->B, С->C, Е->E, І->I, К->K, М->M, Н->H, О->0 (when before/after a digit, else O), Р->P, Т->T, Х->X.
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
 * (e.g. "О6А115561В" -> "06A115561B"). Regular text phrases like "фільтр салону" stay untouched.
 */
export function normalizeOemSearchInput(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const unwrapped = trimmed.replace(/^[«»"']+|[«»"']+$/g, '').trim();
  if (!unwrapped || !OEM_DIGIT_RE.test(unwrapped) || NON_HOMOGLYPH_CYRILLIC_RE.test(unwrapped)) {
    return trimmed;
  }
  const fixed = fixOemHomoglyphs(unwrapped);
  if (HOMOGLYPH_CYRILLIC_RE.test(fixed) || !OEM_ASCII_RE.test(fixed)) {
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

export function isOemArticleCode(raw: string): boolean {
  const cleaned = normalizeOemSearchInput(raw)
    .replace(/^[«»"']+|[«»"']+$/g, '')
    .trim();
  if (!cleaned || HOMOGLYPH_CYRILLIC_RE.test(cleaned) || !OEM_DIGIT_RE.test(cleaned)) {
    return false;
  }
  if (!OEM_ASCII_RE.test(cleaned)) return false;
  const compact = cleaned.replace(/[\s\-_./]+/g, '');
  if (compact.length < 3 || compact.length > 28) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  return (
    words.length === 1 ||
    (words.length <= 4 && words.every((w) => /^[A-Z0-9\-_./]{1,6}$/.test(w)))
  );
}

