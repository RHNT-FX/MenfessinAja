// =====================================================================
// CONTEXT-AWARE ITK NIM & PHONE SANITIZER UTILITY (NFR-002)
// Mendukung:
// 1. NIM ITK 8 digit (ekor < 100, contoh: 11241059, 11241077)
// 2. NIM ITK 9 digit (ekor >= 100, contoh: 112411077)
// 3. Singkatan NIM/Ekor ala ITK (contoh: 1159, 1077, 11077) saat merujuk orang
// 4. Mode 'partial' (konteks positif/netral: digit awal & akhir tampil, singkatan pujian utuh)
//    vs Mode 'full' (konteks negatif/iseng/flagged: seluruh digit NIM & No HP disensor penuh!)
// =====================================================================

export type SanitizeMaskMode = 'partial' | 'full';

export interface SanitizeOptions {
  mode?: SanitizeMaskMode;
  extraNims?: string[];
}

export interface SanitizationResult {
  sanitizedText: string;
  nimMaskedCount: number;
  phoneMaskedCount: number;
  totalMasked: number;
  mode: SanitizeMaskMode;
}

/**
 * Regex format NIM lengkap kampus ITK:
 * - 2 digit Kode Prodi (01 - 24)
 * - 2 digit Tahun Angkatan (16 - 26)
 * - Ekor 4 digit (<100, misal 1059, 1077) ATAU 5 digit (>=100, misal 11077, 10120)
 */
export const NIM_REGEX = /\b((?:0[1-9]|1\d|2[0-4])(?:1[6-9]|2[0-6]))(1[01]\d{3}|\d{4})\b/g;

/**
 * Regex NIM berlabel eksplisit dari kampus mana pun (7 - 15 digit)
 * Contoh: "NIM 23051204012", "nim: 11251059", "NRP 5025211012"
 */
const EXPLICIT_LABELED_NIM_REGEX =
  /\b(nim|nrp|npm|stambuk|no\.?\s*induk(?:\s*mahasiswa)?)(\s*(?:[:=#-]\s*|\s+))(\d{4,15})\b/gi;

/**
 * Regex Singkatan NIM / Ekor ala ITK (4-5 digit seperti 1159, 1077, 11077)
 * HANYA aktif jika didahului kata rujukan orang/mahasiswa agar tidak menyensor tahun (2026) atau angka biasa.
 */
const SHORTHAND_PERSON_NIM_REGEX =
  /\b(si|kak|kakak|bang|mas|mba|mbak|anak|mhs|mahasiswa|mahasiswi|ekor|buat)(\s+)((?:0[1-9]|1\d|2[0-4])\d{2}|10\d{2}|110\d{2})\b/gi;

const YEAR_LIKE_RE = /^(?:19\d{2}|20[0-3]\d)$/;

/**
 * Konteks sebelum/sesudah angka yang menandakan BUKAN NIM (harga uang, kode voucher, ID game, dll.)
 */
const NON_NIM_PREFIX_RE =
  /\b(?:rp\.?|idr|harga|biaya|ukt|cicilan|gaji|total|bayar|nominal|saldo|transfer|kode(?:\s+pos|\s+promo|\s+voucher|\s+otp)?|voucher|token|pin|angka|tahun|jam|pukul|ruang|gedung|id(?:\s+game|\s+ml|\s+ff|\s+pubg|\s+mabar)?|mlbb|order|inv)\s*[:=-]?\s*$/i;

const NON_NIM_SUFFIX_RE =
  /^\s*(?:ribu|rb|juta|jt|rupiah|wita|wib|wit|per\s*(?:bulan|tahun|hari)|\/(?:bln|thn|hari))\b/i;

/**
 * Hapus karakter zero-width/invisible unicode agar penyamaran bypass PII tidak lolos
 */
function stripInvisibleChars(text: string): string {
  return text.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

/**
 * Regex untuk mendeteksi nomor telepon seluler Indonesia (10-14 digit):
 * - 08123456789, 0812-3456-7890, 0812 3456 7890
 * - +6281234567890, +62 812-3456-7890, 6281234567890
 */
export const PHONE_REGEX = /(?:\+62|(?<!\d)(?:62|0))[\s.-]?8[1-9](?:[\s.-]?\d){7,11}\b/g;

function maskNimByMode(digits: string, mode: SanitizeMaskMode): string {
  if (mode === 'full') {
    return '*'.repeat(Math.max(4, digits.length));
  }

  // Mode 'partial' (konteks positif / wajar):
  // Singkatan 4-5 digit (misal 1159 / 1077 / 11077) dibiarkan utuh pada konteks positif
  if (digits.length <= 5) {
    return digits;
  }

  // Format NIM ITK: tampilkan 2 digit awal (Kode Prodi) dan sensor angkatan + 2 digit setelahnya.
  // - 8 digit ekor < 100 (misal 11241059) -> 11****59 (sensor 4 digit tengah, tampil 2 digit ekor)
  // - 8 digit ekor >= 100 (misal 11241105) -> 11***105 (sensor 3 digit tengah, tampil 3 digit ekor >= 100)
  // - 9 digit ekor >= 100 (misal 112411077) -> 11****077 (sensor 4 digit tengah, tampil 3 digit ekor)
  const prefix = digits.slice(0, 2);
  let visibleTailLen = 2;

  if (digits.length === 8) {
    const last3 = Number(digits.slice(-3));
    visibleTailLen = last3 >= 100 ? 3 : 2;
  } else if (digits.length === 9) {
    visibleTailLen = 3;
  }

  const suffix = digits.slice(-visibleTailLen);
  const middleStars = '*'.repeat(Math.max(2, digits.length - 2 - visibleTailLen));
  return `${prefix}${middleStars}${suffix}`;
}

/**
 * Menyamarkan nomor telepon seluler Indonesia:
 * - mode 'partial' (positif/netral): 0812****90 (awal & akhir tetap tampil)
 * - mode 'full' (negatif/iseng/flagged): ************ (disensor penuh semua digit!)
 */
export function maskPhone(
  text: string,
  mode: SanitizeMaskMode = 'partial'
): { text: string; count: number } {
  let count = 0;
  const cleanText = stripInvisibleChars(text);
  const masked = cleanText.replace(PHONE_REGEX, (rawMatch) => {
    const cleanDigits = rawMatch.replace(/[\s.-]/g, '');

    let normalized = cleanDigits;
    if (normalized.startsWith('+62')) {
      normalized = '0' + normalized.slice(3);
    } else if (normalized.startsWith('62')) {
      normalized = '0' + normalized.slice(2);
    }

    if (normalized.length < 10 || normalized.length > 14) {
      return rawMatch;
    }

    count++;
    if (mode === 'full') {
      return '*'.repeat(normalized.length);
    }
    const prefix = normalized.slice(0, 4);
    const suffix = normalized.slice(-2);
    return `${prefix}****${suffix}`;
  });

  return { text: masked, count };
}

/**
 * Menyamarkan NIM kampus sesuai mode konteks ('partial' untuk baik/wajar, 'full' untuk negatif/iseng)
 */
export function maskNim(
  text: string,
  mode: SanitizeMaskMode = 'partial'
): { text: string; count: number } {
  let count = 0;
  const cleanText = stripInvisibleChars(text);

  // Lapis 1: Label eksplisit (misal "NIM 11241059", "NIM 112411077", "NIM 1159", "NIM 23051204012")
  let step1 = cleanText.replace(
    EXPLICIT_LABELED_NIM_REGEX,
    (fullMatch, label: string, sep: string, digits: string) => {
      if (/^08[1-9]\d{7,11}$/.test(digits)) {
        return fullMatch;
      }
      // Jika singkatan 4-5 digit dalam mode 'partial' (positif), tidak perlu disensor
      if (mode === 'partial' && digits.length <= 5) {
        return fullMatch;
      }
      count++;
      return `${label}${sep}${maskNimByMode(digits, mode)}`;
    }
  );

  // Lapis 2: Struktur NIM lengkap ITK 8 digit (11241059) atau 9 digit ekor >=100 (112411077)
  let step2 = step1.replace(
    NIM_REGEX,
    (fullMatch, _prefix: string, _tail: string, offset: number, source: string) => {
      const before = source.slice(Math.max(0, offset - 24), offset);
      const after = source.slice(offset + fullMatch.length, offset + fullMatch.length + 18);

      if (NON_NIM_PREFIX_RE.test(before) || NON_NIM_SUFFIX_RE.test(after)) {
        return fullMatch;
      }
      if (before.endsWith('.') || after.startsWith('.000')) {
        return fullMatch;
      }

      count++;
      return maskNimByMode(fullMatch, mode);
    }
  );

  // Lapis 3: Singkatan NIM/Ekor ITK (misal "si 1159", "anak 11077", "kak 1077")
  // Hanya disensor jika mode === 'full' (konteks negatif/iseng); jika positif dibiarkan utuh!
  if (mode === 'full') {
    step2 = step2.replace(
      SHORTHAND_PERSON_NIM_REGEX,
      (fullMatch, cue: string, sep: string, digits: string) => {
        if (YEAR_LIKE_RE.test(digits)) return fullMatch;
        count++;
        return `${cue}${sep}${'*'.repeat(digits.length)}`;
      }
    );
  }

  return { text: step2, count };
}

/**
 * Menyamarkan kandidat NIM tambahan (termasuk singkatan 4-5 digit seperti 1159/11077 atau NIM 10 digit kampus lain)
 * yang dikenali secara kontekstual oleh AI Moderator.
 */
export function maskAdditionalNims(
  text: string,
  candidateNims?: string[],
  mode: SanitizeMaskMode = 'partial'
): { text: string; extraCount: number } {
  if (!text || !Array.isArray(candidateNims) || candidateNims.length === 0) {
    return { text, extraCount: 0 };
  }

  let updated = text;
  let extraCount = 0;

  for (const rawCandidate of candidateNims) {
    const clean = String(rawCandidate || '').replace(/\D/g, '');
    if (clean.length < 4 || clean.length > 15) continue;
    if (/^(?:08|628)/.test(clean)) continue;
    if (clean.length === 4 && YEAR_LIKE_RE.test(clean)) continue;

    // Di konteks positif/partial, singkatan 4-5 digit (misal pujian buat "1159") tidak disensor
    if (mode === 'partial' && clean.length <= 5) continue;

    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'g');
    updated = updated.replace(re, (match, offset: number, source: string) => {
      const before = source.slice(Math.max(0, offset - 20), offset);
      if (NON_NIM_PREFIX_RE.test(before)) return match;
      extraCount++;
      return maskNimByMode(clean, mode);
    });
  }

  return { text: updated, extraCount };
}

/**
 * Pipeline sanitasi gabungan:
 * Nomor HP diproses LEBIH DULU, lalu NIM, sesuai mode ('partial' vs 'full').
 */
export function sanitizeContent(
  content: string,
  options: SanitizeOptions = {}
): SanitizationResult {
  const mode: SanitizeMaskMode = options.mode || 'partial';

  if (!content) {
    return {
      sanitizedText: '',
      nimMaskedCount: 0,
      phoneMaskedCount: 0,
      totalMasked: 0,
      mode,
    };
  }

  const cleanContent = stripInvisibleChars(content);

  // 1. Sanitasi Nomor HP terlebih dahulu
  const phoneResult = maskPhone(cleanContent, mode);

  // 2. Sanitasi NIM (berlabel eksplisit, NIM ITK 8-9 digit, dan singkatan saat mode 'full')
  const nimResult = maskNim(phoneResult.text, mode);

  // 3. Sanitasi NIM kontekstual tambahan dari AI jika ada
  const extraResult = maskAdditionalNims(nimResult.text, options.extraNims, mode);

  const totalNim = nimResult.count + extraResult.extraCount;

  return {
    sanitizedText: extraResult.text,
    nimMaskedCount: totalNim,
    phoneMaskedCount: phoneResult.count,
    totalMasked: totalNim + phoneResult.count,
    mode,
  };
}
