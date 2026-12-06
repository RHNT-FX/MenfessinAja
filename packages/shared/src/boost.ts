// =====================================================================
// BOOST & SUPERCHAT PRICING + EXPIRATION HELPERS
// Superchat Menfess: Rp5.000 (aktif 24 jam, setelah itu jadi menfess biasa)
// Boost Marketplace: Slider 1 - 15 hari (Rp1.000 s/d Rp10.000)
// =====================================================================

export const SUPERCHAT_PRICE = 5000;
export const SUPERCHAT_DURATION_DAYS = 1;

export const MARKETPLACE_BOOST_MIN_DAYS = 1;
export const MARKETPLACE_BOOST_MAX_DAYS = 15;
export const MARKETPLACE_BOOST_MIN_PRICE = 1000;
export const MARKETPLACE_BOOST_MAX_PRICE = 10000;

export const MINUTE_MS = 60 * 1000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/**
 * Memastikan durasi hari boost berada pada rentang bulat 1..15 hari.
 */
export function clampBoostDays(days: unknown, fallback = 1): number {
  const num = typeof days === 'number' ? days : Number(days);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(
    MARKETPLACE_BOOST_MAX_DAYS,
    Math.max(MARKETPLACE_BOOST_MIN_DAYS, Math.round(num))
  );
}

/**
 * Menghitung tarif Boost Marketplace berdasarkan durasi hari (1 - 15 hari):
 * - 1 hari  = Rp1.000
 * - 7 hari  = Rp5.000
 * - 15 hari = Rp10.000
 * Dibulatkan ke kelipatan Rp500 terdekat secara monotonik.
 */
export function calculateMarketplaceBoostPrice(days: number): number {
  const d = clampBoostDays(days);
  if (d <= MARKETPLACE_BOOST_MIN_DAYS) return MARKETPLACE_BOOST_MIN_PRICE;
  if (d >= MARKETPLACE_BOOST_MAX_DAYS) return MARKETPLACE_BOOST_MAX_PRICE;

  const raw =
    MARKETPLACE_BOOST_MIN_PRICE +
    ((d - MARKETPLACE_BOOST_MIN_DAYS) *
      (MARKETPLACE_BOOST_MAX_PRICE - MARKETPLACE_BOOST_MIN_PRICE)) /
      (MARKETPLACE_BOOST_MAX_DAYS - MARKETPLACE_BOOST_MIN_DAYS);
  return Math.round(raw / 500) * 500;
}

/**
 * Menghitung penghematan dibandingkan harga harian normal (Rp1.000/hari).
 */
export function calculateMarketplaceBoostDiscount(days: number): number {
  const d = clampBoostDays(days);
  return Math.max(0, d * MARKETPLACE_BOOST_MIN_PRICE - calculateMarketplaceBoostPrice(d));
}

/**
 * Menghasilkan ISO timestamp kedaluwarsa boost berdasarkan jumlah hari (N * 24 jam).
 */
export function computeBoostExpiresAt(durationDays: number, startMs = Date.now()): string {
  const validDays = Math.max(1, Math.round(durationDays));
  return new Date(startMs + validDays * DAY_MS).toISOString();
}

export interface BoostCheckTarget {
  is_boosted?: boolean;
  created_at?: string;
  extra_meta?: Record<string, unknown> | null;
}

/**
 * Mengambil timestamp kedaluwarsa boost (ms epoch).
 * Mendukung field eksplisit `extra_meta.boost_expires_at` maupun fallback `created_at + durasi`
 * untuk postingan lama yang dibuat sebelum kolom kedaluwarsa ditambahkan.
 */
export function getEffectiveBoostExpiresMs(post: BoostCheckTarget | null | undefined): number | null {
  if (!post || !post.is_boosted) return null;

  const meta = post.extra_meta || {};
  const explicitExpires = meta.boost_expires_at;
  if (typeof explicitExpires === 'string' && explicitExpires.trim().length > 0) {
    const parsed = Date.parse(explicitExpires);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  const baseIso =
    typeof meta.boosted_at === 'string' && meta.boosted_at.trim().length > 0
      ? meta.boosted_at
      : post.created_at;
  if (!baseIso) return null;

  const baseMs = Date.parse(baseIso);
  if (Number.isNaN(baseMs)) return null;

  const durationDays = clampBoostDays(meta.boost_duration_days, 1);
  return baseMs + durationDays * DAY_MS;
}

/**
 * Mengecek apakah status Superchat / Boost masih aktif pada waktu `nowMs`.
 * Jika sudah melewati batas waktu (24 jam untuk Superchat, N hari untuk Marketplace),
 * mengembalikan `false` sehingga otomatis diperlakukan sebagai postingan biasa.
 */
export function isPostBoostActive(
  post: BoostCheckTarget | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!post || !post.is_boosted) return false;
  const expiresMs = getEffectiveBoostExpiresMs(post);
  if (expiresMs === null) return false;
  return expiresMs > nowMs;
}

/**
 * Memformat sisa waktu aktif Superchat / Boost dalam Bahasa Indonesia singkat.
 */
export function formatRemainingBoostTime(
  post: BoostCheckTarget | null | undefined,
  nowMs = Date.now()
): string {
  const expiresMs = getEffectiveBoostExpiresMs(post);
  if (expiresMs === null) return '';

  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) return '';

  if (diffMs >= DAY_MS) {
    const days = Math.floor(diffMs / DAY_MS);
    const hours = Math.floor((diffMs % DAY_MS) / HOUR_MS);
    return hours > 0 ? `${days} hari ${hours} jam lagi` : `${days} hari lagi`;
  }

  if (diffMs >= HOUR_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    const mins = Math.floor((diffMs % HOUR_MS) / MINUTE_MS);
    return mins > 0 ? `${hours} jam ${mins} mnt lagi` : `${hours} jam lagi`;
  }

  const mins = Math.max(1, Math.ceil(diffMs / MINUTE_MS));
  return `${mins} menit lagi`;
}
