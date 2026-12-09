// =====================================================================
// REGEX & CONTEXT-AWARE SANITIZER UTILITY (NFR-002)
// Membedakan Nomor HP, NIM Mahasiswa, serta Angka Biasa (Harga/Uang/ID Game)
// =====================================================================

export interface SanitizationResult {
  sanitizedText: string;
  nimMaskedCount: number;
  phoneMaskedCount: number;
  totalMasked: number;
}

/**
 * Regex format NIM kampus 8 digit standar ([Kode Prodi 01-22][Angkatan 18-24][4 digit urut])
 * Contoh: 11241059, 11231045, 04221018, 10211004
 */
export const NIM_REGEX = /\b((?:0[1-9]|1\d|2[0-2])(?:1[89]|2[0-4]))(\d{4})\b/g;

/**
 * Regex NIM eksplisit didahului kata kunci konteks (mendukung semua kampus 7-15 digit)
 * Contoh: "NIM 23051204012", "nim: 11251059", "NRP 5025211012", "NPM 2106751234"
 */
const EXPLICIT_LABELED_NIM_REGEX =
  /\b(nim|nrp|npm|stambuk|no\.?\s*induk(?:\s*mahasiswa)?)(\s*(?:[:=#-]\s*|\s+))(\d{7,15})\b/gi;

/**
 * Konteks sebelum/sesudah angka yang menandakan BUKAN NIM (harga uang, kode voucher, ID game, dll.)
 */
const NON_NIM_PREFIX_RE =
  /(?:rp\.?|idr|harga|biaya|ukt|cicilan|gaji|total|bayar|nominal|saldo|transfer|kode(?:\s+pos|\s+promo|\s+voucher|\s+otp)?|voucher|token|pin|angka|id(?:\s+game|\s+ml|\s+ff|\s+pubg|\s+mabar)?|mlbb|order|inv)\s*[:=-]?\s*$/i;

const NON_NIM_SUFFIX_RE = /^\s*(?:ribu|rb|juta|jt|rupiah|per\s*(?:bulan|tahun|hari)|\/(?:bln|thn|hari))\b/i;

/**
 * Regex untuk mendeteksi nomor telepon seluler Indonesia (10-13 digit):
 * - 08123456789, 0812-3456-7890, 0812 3456 7890
 * - +6281234567890, +62 812-3456-7890, 6281234567890
 */
export const PHONE_REGEX = /(?:\+62|(?<!\d)(?:62|0))[\s.-]?8[1-9](?:[\s.-]?\d){7,10}\b/g;

function formatMaskedNimDigits(digits: string): string {
  if (digits.length <= 6) {
    return `${digits.slice(0, 2)}****`;
  }
  if (digits.length <= 9) {
    return `${digits.slice(0, 4)}****`;
  }
  // Untuk NIM panjang (10-15 digit): tampilkan 4 digit awal & 2 digit akhir
  return `${digits.slice(0, 4)}****${digits.slice(-2)}`;
}

/**
 * Menyamarkan nomor telepon seluler Indonesia lebih dulu agar tidak pernah bentrok dengan deteksi NIM.
 * Contoh: 08123456789 -> 0812****89, 081211241059 -> 0812****59
 */
export function maskPhone(text: string): { text: string; count: number } {
  let count = 0;
  const masked = text.replace(PHONE_REGEX, (rawMatch) => {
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
    const prefix = normalized.slice(0, 4);
    const suffix = normalized.slice(-2);
    return `${prefix}****${suffix}`;
  });

  return { text: masked, count };
}

/**
 * Menyamarkan NIM kampus dengan 2 lapis:
 * 1. NIM 7-15 digit apa pun yang didahului label eksplisit (NIM / NRP / NPM / Stambuk)
 * 2. NIM 8 digit struktur kampus ([Prodi 01-22][Angkatan 18-24][4 digit]), kecuali konteks harga/ID game
 */
export function maskNim(text: string): { text: string; count: number } {
  let count = 0;

  // Lapis 1: Label eksplisit (misal: "NIM 23051204012" -> "NIM 2305****12", "NIM: 11251059" -> "NIM: 1125****")
  let step1 = text.replace(EXPLICIT_LABELED_NIM_REGEX, (fullMatch, label: string, sep: string, digits: string) => {
    // Pastikan bukan nomor telepon 08xxxxxxxxxx yang kebetulan ditulis setelah kata NIM
    if (/^08[1-9]\d{7,11}$/.test(digits)) {
      return fullMatch;
    }
    count++;
    return `${label}${sep}${formatMaskedNimDigits(digits)}`;
  });

  // Lapis 2: Struktur NIM 8 digit kampus tanpa wajib menulis kata "NIM"
  const step2 = step1.replace(NIM_REGEX, (fullMatch, prefix: string, _rest: string, offset: number, source: string) => {
    const before = source.slice(Math.max(0, offset - 24), offset);
    const after = source.slice(offset + fullMatch.length, offset + fullMatch.length + 18);

    // Abaikan jika berada dalam konteks nominal uang, kode random, atau ID game
    if (NON_NIM_PREFIX_RE.test(before) || NON_NIM_SUFFIX_RE.test(after)) {
      return fullMatch;
    }

    // Abaikan jika menempel dengan pemisah ribuan uang seperti 11.241.059
    if (before.endsWith('.') || after.startsWith('.000')) {
      return fullMatch;
    }

    count++;
    return `${prefix}****`;
  });

  return { text: step2, count };
}

/**
 * Menyamarkan kandidat NIM tambahan (7-15 digit) yang dikenali secara kontekstual oleh AI Moderator
 * (contoh: "si budi 2409106044 anak elektro" tanpa menulis kata "NIM")
 */
export function maskAdditionalNims(
  text: string,
  candidateNims?: string[]
): { text: string; extraCount: number } {
  if (!text || !Array.isArray(candidateNims) || candidateNims.length === 0) {
    return { text, extraCount: 0 };
  }

  let updated = text;
  let extraCount = 0;

  for (const rawCandidate of candidateNims) {
    const clean = String(rawCandidate || '').replace(/\D/g, '');
    if (clean.length < 7 || clean.length > 15) continue;
    // Jangan sentuh nomor HP 08... (sudah ditangani maskPhone)
    if (/^(?:08|628)/.test(clean)) continue;

    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}\\b`, 'g');
    updated = updated.replace(re, (match, offset: number, source: string) => {
      const before = source.slice(Math.max(0, offset - 20), offset);
      if (NON_NIM_PREFIX_RE.test(before)) return match;
      extraCount++;
      return formatMaskedNimDigits(clean);
    });
  }

  return { text: updated, extraCount };
}

/**
 * Pipeline sanitasi gabungan:
 * PENTING: Nomor HP disamarkan LEBIH DULU, baru kemudian NIM agar nomor HP (misal 081211241059)
 * tidak pernah salah terpotong sebagai NIM.
 */
export function sanitizeContent(content: string): SanitizationResult {
  if (!content) {
    return {
      sanitizedText: '',
      nimMaskedCount: 0,
      phoneMaskedCount: 0,
      totalMasked: 0,
    };
  }

  // 1. Sanitasi Nomor HP terlebih dahulu
  const phoneResult = maskPhone(content);

  // 2. Sanitasi NIM (berlabel eksplisit maupun pola 8 digit kampus)
  const nimResult = maskNim(phoneResult.text);

  return {
    sanitizedText: nimResult.text,
    nimMaskedCount: nimResult.count,
    phoneMaskedCount: phoneResult.count,
    totalMasked: nimResult.count + phoneResult.count,
  };
}
