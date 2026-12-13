// src/schemas/index.ts
import { z } from "zod";
var RequestRegisterOtpSchema = z.object({
  email: z.string().trim().email("Format email tidak valid"),
  turnstile_token: z.string().optional(),
  previous_otp_token: z.string().optional()
});
var RegisterSchema = z.object({
  email: z.string().trim().email("Format email tidak valid"),
  password: z.string().min(6, "Password minimal 6 karakter"),
  turnstile_token: z.string().optional().default(""),
  otp_code: z.string().trim().regex(/^\d{6}$/, "Kode OTP harus 6 digit angka").optional(),
  otp_token: z.string().optional()
});
var LoginSchema = z.object({
  email: z.string().email("Format email tidak valid"),
  password: z.string().min(1, "Password wajib diisi"),
  turnstile_token: z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
});
var RequestPasswordResetOtpSchema = z.object({
  email: z.string().trim().email("Format email tidak valid"),
  turnstile_token: z.string().optional(),
  previous_otp_token: z.string().optional()
});
var ResetPasswordSchema = z.object({
  email: z.string().trim().email("Format email tidak valid"),
  otp_code: z.string().trim().regex(/^\d{6}$/, "Kode OTP harus 6 digit angka"),
  otp_token: z.string().min(1, "Sesi verifikasi OTP wajib disertakan"),
  new_password: z.string().min(6, "Kata sandi baru minimal 6 karakter")
});
var CreateMenfessSchema = z.object({
  teks_konten: z.string().min(5, "Menfess minimal 5 karakter").max(2e3, "Menfess maksimal 2000 karakter")
});
var CreateMarketplaceSchema = z.object({
  judul: z.string().min(3, "Judul barang minimal 3 karakter").max(150),
  deskripsi: z.string().min(10, "Deskripsi barang minimal 10 karakter"),
  harga: z.number().positive("Harga harus lebih dari 0"),
  whatsapp: z.string().regex(/^(?:\+62|62|0)8[1-9][0-9]{7,10}$/, "Format nomor WhatsApp tidak valid"),
  kondisi: z.enum(["baru", "bekas"]).default("bekas"),
  media_url: z.string().url("URL media foto tidak valid")
});
var CreateLostFoundSchema = z.object({
  judul: z.string().min(3, "Judul minimal 3 karakter").max(150),
  deskripsi: z.string().min(10, "Deskripsi minimal 10 karakter"),
  tipe_laporan: z.enum(["hilang", "ditemukan"]),
  lokasi: z.string().min(3, "Lokasi kejadian wajib diisi"),
  whatsapp: z.string().optional(),
  media_url: z.string().url().optional().nullable()
});
var CreateCommentSchema = z.object({
  isi_komentar: z.string().min(1, "Komentar tidak boleh kosong").max(1e3, "Komentar maksimal 1000 karakter"),
  parent_id: z.string().uuid("ID komentar yang dibalas tidak valid").optional().nullable()
});
var REPORT_REASON_CATEGORIES = [
  "doxxing",
  "ujaran_kebencian",
  "penipuan_spam",
  "konten_tidak_pantas",
  "lainnya"
];
var ReportPostSchema = z.object({
  alasan_kategori: z.enum(REPORT_REASON_CATEGORIES, {
    errorMap: () => ({ message: "Pilih alasan pelaporan yang valid" })
  }),
  detail: z.string().max(500, "Keterangan tambahan maksimal 500 karakter").optional()
});
var CheckoutTransactionSchema = z.object({
  post_id: z.string().uuid("ID Postingan tidak valid"),
  feature_type: z.enum(["superchat", "boost_listing"]),
  gross_amount: z.number().positive(),
  duration_days: z.number().int().min(1).max(15).optional()
});
var ModeratePostSchema = z.object({
  post_id: z.string().uuid("ID Postingan tidak valid"),
  keputusan: z.enum(["approve", "reject"]),
  alasan: z.string().optional()
});
var BanUserSchema = z.object({
  user_id: z.string().uuid("ID User tidak valid"),
  alasan: z.string().min(3, "Alasan pemblokiran minimal 3 karakter").optional()
});
var FlagUserSchema = z.object({
  user_id: z.string().uuid("ID User tidak valid"),
  alasan: z.string().optional()
});
var UnbanUserSchema = z.object({
  user_id: z.string().uuid("ID User tidak valid")
});
var DeletePostSchema = z.object({
  alasan: z.string().optional()
});

// src/boost.ts
var SUPERCHAT_PRICE = 5e3;
var SUPERCHAT_DURATION_DAYS = 1;
var MARKETPLACE_BOOST_MIN_DAYS = 1;
var MARKETPLACE_BOOST_MAX_DAYS = 15;
var MARKETPLACE_BOOST_MIN_PRICE = 1e3;
var MARKETPLACE_BOOST_MAX_PRICE = 1e4;
var MINUTE_MS = 60 * 1e3;
var HOUR_MS = 60 * MINUTE_MS;
var DAY_MS = 24 * HOUR_MS;
function clampBoostDays(days, fallback = 1) {
  const num = typeof days === "number" ? days : Number(days);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(
    MARKETPLACE_BOOST_MAX_DAYS,
    Math.max(MARKETPLACE_BOOST_MIN_DAYS, Math.round(num))
  );
}
function calculateMarketplaceBoostPrice(days) {
  const d = clampBoostDays(days);
  if (d <= MARKETPLACE_BOOST_MIN_DAYS) return MARKETPLACE_BOOST_MIN_PRICE;
  if (d >= MARKETPLACE_BOOST_MAX_DAYS) return MARKETPLACE_BOOST_MAX_PRICE;
  const raw = MARKETPLACE_BOOST_MIN_PRICE + (d - MARKETPLACE_BOOST_MIN_DAYS) * (MARKETPLACE_BOOST_MAX_PRICE - MARKETPLACE_BOOST_MIN_PRICE) / (MARKETPLACE_BOOST_MAX_DAYS - MARKETPLACE_BOOST_MIN_DAYS);
  return Math.round(raw / 500) * 500;
}
function calculateMarketplaceBoostDiscount(days) {
  const d = clampBoostDays(days);
  return Math.max(0, d * MARKETPLACE_BOOST_MIN_PRICE - calculateMarketplaceBoostPrice(d));
}
function computeBoostExpiresAt(durationDays, startMs = Date.now()) {
  const validDays = Math.max(1, Math.round(durationDays));
  return new Date(startMs + validDays * DAY_MS).toISOString();
}
function getEffectiveBoostExpiresMs(post) {
  if (!post || !post.is_boosted) return null;
  const meta = post.extra_meta || {};
  const explicitExpires = meta.boost_expires_at;
  if (typeof explicitExpires === "string" && explicitExpires.trim().length > 0) {
    const parsed = Date.parse(explicitExpires);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  const baseIso = typeof meta.boosted_at === "string" && meta.boosted_at.trim().length > 0 ? meta.boosted_at : post.created_at;
  if (!baseIso) return null;
  const baseMs = Date.parse(baseIso);
  if (Number.isNaN(baseMs)) return null;
  const durationDays = clampBoostDays(meta.boost_duration_days, 1);
  return baseMs + durationDays * DAY_MS;
}
function isPostBoostActive(post, nowMs = Date.now()) {
  if (!post || !post.is_boosted) return false;
  const expiresMs = getEffectiveBoostExpiresMs(post);
  if (expiresMs === null) return false;
  return expiresMs > nowMs;
}
function formatRemainingBoostTime(post, nowMs = Date.now()) {
  const expiresMs = getEffectiveBoostExpiresMs(post);
  if (expiresMs === null) return "";
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) return "";
  if (diffMs >= DAY_MS) {
    const days = Math.floor(diffMs / DAY_MS);
    const hours = Math.floor(diffMs % DAY_MS / HOUR_MS);
    return hours > 0 ? `${days} hari ${hours} jam lagi` : `${days} hari lagi`;
  }
  if (diffMs >= HOUR_MS) {
    const hours = Math.floor(diffMs / HOUR_MS);
    const mins2 = Math.floor(diffMs % HOUR_MS / MINUTE_MS);
    return mins2 > 0 ? `${hours} jam ${mins2} mnt lagi` : `${hours} jam lagi`;
  }
  const mins = Math.max(1, Math.ceil(diffMs / MINUTE_MS));
  return `${mins} menit lagi`;
}
export {
  BanUserSchema,
  CheckoutTransactionSchema,
  CreateCommentSchema,
  CreateLostFoundSchema,
  CreateMarketplaceSchema,
  CreateMenfessSchema,
  DAY_MS,
  DeletePostSchema,
  FlagUserSchema,
  HOUR_MS,
  LoginSchema,
  MARKETPLACE_BOOST_MAX_DAYS,
  MARKETPLACE_BOOST_MAX_PRICE,
  MARKETPLACE_BOOST_MIN_DAYS,
  MARKETPLACE_BOOST_MIN_PRICE,
  MINUTE_MS,
  ModeratePostSchema,
  REPORT_REASON_CATEGORIES,
  RegisterSchema,
  ReportPostSchema,
  RequestPasswordResetOtpSchema,
  RequestRegisterOtpSchema,
  ResetPasswordSchema,
  SUPERCHAT_DURATION_DAYS,
  SUPERCHAT_PRICE,
  UnbanUserSchema,
  calculateMarketplaceBoostDiscount,
  calculateMarketplaceBoostPrice,
  clampBoostDays,
  computeBoostExpiresAt,
  formatRemainingBoostTime,
  getEffectiveBoostExpiresMs,
  isPostBoostActive
};
