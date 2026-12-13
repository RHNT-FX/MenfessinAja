"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  BanUserSchema: () => BanUserSchema,
  CheckoutTransactionSchema: () => CheckoutTransactionSchema,
  CreateCommentSchema: () => CreateCommentSchema,
  CreateLostFoundSchema: () => CreateLostFoundSchema,
  CreateMarketplaceSchema: () => CreateMarketplaceSchema,
  CreateMenfessSchema: () => CreateMenfessSchema,
  DAY_MS: () => DAY_MS,
  DeletePostSchema: () => DeletePostSchema,
  FlagUserSchema: () => FlagUserSchema,
  HOUR_MS: () => HOUR_MS,
  LoginSchema: () => LoginSchema,
  MARKETPLACE_BOOST_MAX_DAYS: () => MARKETPLACE_BOOST_MAX_DAYS,
  MARKETPLACE_BOOST_MAX_PRICE: () => MARKETPLACE_BOOST_MAX_PRICE,
  MARKETPLACE_BOOST_MIN_DAYS: () => MARKETPLACE_BOOST_MIN_DAYS,
  MARKETPLACE_BOOST_MIN_PRICE: () => MARKETPLACE_BOOST_MIN_PRICE,
  MINUTE_MS: () => MINUTE_MS,
  ModeratePostSchema: () => ModeratePostSchema,
  REPORT_REASON_CATEGORIES: () => REPORT_REASON_CATEGORIES,
  RegisterSchema: () => RegisterSchema,
  ReportPostSchema: () => ReportPostSchema,
  RequestPasswordResetOtpSchema: () => RequestPasswordResetOtpSchema,
  RequestRegisterOtpSchema: () => RequestRegisterOtpSchema,
  ResetPasswordSchema: () => ResetPasswordSchema,
  SUPERCHAT_DURATION_DAYS: () => SUPERCHAT_DURATION_DAYS,
  SUPERCHAT_PRICE: () => SUPERCHAT_PRICE,
  UnbanUserSchema: () => UnbanUserSchema,
  calculateMarketplaceBoostDiscount: () => calculateMarketplaceBoostDiscount,
  calculateMarketplaceBoostPrice: () => calculateMarketplaceBoostPrice,
  clampBoostDays: () => clampBoostDays,
  computeBoostExpiresAt: () => computeBoostExpiresAt,
  formatRemainingBoostTime: () => formatRemainingBoostTime,
  getEffectiveBoostExpiresMs: () => getEffectiveBoostExpiresMs,
  isPostBoostActive: () => isPostBoostActive
});
module.exports = __toCommonJS(index_exports);

// src/schemas/index.ts
var import_zod = require("zod");
var RequestRegisterOtpSchema = import_zod.z.object({
  email: import_zod.z.string().trim().email("Format email tidak valid"),
  turnstile_token: import_zod.z.string().optional(),
  previous_otp_token: import_zod.z.string().optional()
});
var RegisterSchema = import_zod.z.object({
  email: import_zod.z.string().trim().email("Format email tidak valid"),
  password: import_zod.z.string().min(6, "Password minimal 6 karakter"),
  turnstile_token: import_zod.z.string().optional().default(""),
  otp_code: import_zod.z.string().trim().regex(/^\d{6}$/, "Kode OTP harus 6 digit angka").optional(),
  otp_token: import_zod.z.string().optional()
});
var LoginSchema = import_zod.z.object({
  email: import_zod.z.string().email("Format email tidak valid"),
  password: import_zod.z.string().min(1, "Password wajib diisi"),
  turnstile_token: import_zod.z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
});
var RequestPasswordResetOtpSchema = import_zod.z.object({
  email: import_zod.z.string().trim().email("Format email tidak valid"),
  turnstile_token: import_zod.z.string().optional(),
  previous_otp_token: import_zod.z.string().optional()
});
var ResetPasswordSchema = import_zod.z.object({
  email: import_zod.z.string().trim().email("Format email tidak valid"),
  otp_code: import_zod.z.string().trim().regex(/^\d{6}$/, "Kode OTP harus 6 digit angka"),
  otp_token: import_zod.z.string().min(1, "Sesi verifikasi OTP wajib disertakan"),
  new_password: import_zod.z.string().min(6, "Kata sandi baru minimal 6 karakter")
});
var CreateMenfessSchema = import_zod.z.object({
  teks_konten: import_zod.z.string().min(5, "Menfess minimal 5 karakter").max(2e3, "Menfess maksimal 2000 karakter")
});
var CreateMarketplaceSchema = import_zod.z.object({
  judul: import_zod.z.string().min(3, "Judul barang minimal 3 karakter").max(150),
  deskripsi: import_zod.z.string().min(10, "Deskripsi barang minimal 10 karakter"),
  harga: import_zod.z.number().positive("Harga harus lebih dari 0"),
  whatsapp: import_zod.z.string().regex(/^(?:\+62|62|0)8[1-9][0-9]{7,10}$/, "Format nomor WhatsApp tidak valid"),
  kondisi: import_zod.z.enum(["baru", "bekas"]).default("bekas"),
  media_url: import_zod.z.string().url("URL media foto tidak valid")
});
var CreateLostFoundSchema = import_zod.z.object({
  judul: import_zod.z.string().min(3, "Judul minimal 3 karakter").max(150),
  deskripsi: import_zod.z.string().min(10, "Deskripsi minimal 10 karakter"),
  tipe_laporan: import_zod.z.enum(["hilang", "ditemukan"]),
  lokasi: import_zod.z.string().min(3, "Lokasi kejadian wajib diisi"),
  whatsapp: import_zod.z.string().optional(),
  media_url: import_zod.z.string().url().optional().nullable()
});
var CreateCommentSchema = import_zod.z.object({
  isi_komentar: import_zod.z.string().min(1, "Komentar tidak boleh kosong").max(1e3, "Komentar maksimal 1000 karakter"),
  parent_id: import_zod.z.string().uuid("ID komentar yang dibalas tidak valid").optional().nullable()
});
var REPORT_REASON_CATEGORIES = [
  "doxxing",
  "ujaran_kebencian",
  "penipuan_spam",
  "konten_tidak_pantas",
  "lainnya"
];
var ReportPostSchema = import_zod.z.object({
  alasan_kategori: import_zod.z.enum(REPORT_REASON_CATEGORIES, {
    errorMap: () => ({ message: "Pilih alasan pelaporan yang valid" })
  }),
  detail: import_zod.z.string().max(500, "Keterangan tambahan maksimal 500 karakter").optional()
});
var CheckoutTransactionSchema = import_zod.z.object({
  post_id: import_zod.z.string().uuid("ID Postingan tidak valid"),
  feature_type: import_zod.z.enum(["superchat", "boost_listing"]),
  gross_amount: import_zod.z.number().positive(),
  duration_days: import_zod.z.number().int().min(1).max(15).optional()
});
var ModeratePostSchema = import_zod.z.object({
  post_id: import_zod.z.string().uuid("ID Postingan tidak valid"),
  keputusan: import_zod.z.enum(["approve", "reject"]),
  alasan: import_zod.z.string().optional()
});
var BanUserSchema = import_zod.z.object({
  user_id: import_zod.z.string().uuid("ID User tidak valid"),
  alasan: import_zod.z.string().min(3, "Alasan pemblokiran minimal 3 karakter").optional()
});
var FlagUserSchema = import_zod.z.object({
  user_id: import_zod.z.string().uuid("ID User tidak valid"),
  alasan: import_zod.z.string().optional()
});
var UnbanUserSchema = import_zod.z.object({
  user_id: import_zod.z.string().uuid("ID User tidak valid")
});
var DeletePostSchema = import_zod.z.object({
  alasan: import_zod.z.string().optional()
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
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
});
