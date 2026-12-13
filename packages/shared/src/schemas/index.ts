// =====================================================================
// SHARED VALIDATION SCHEMAS (Zod) - MENFESSIN AJA
// =====================================================================

import { z } from 'zod';

// 1. Auth Schemas
export const RequestRegisterOtpSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  turnstile_token: z.string().optional(),
  previous_otp_token: z.string().optional()
});

export const RegisterSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(6, 'Password minimal 6 karakter'),
  turnstile_token: z.string().optional().default(''),
  otp_code: z.string().trim().regex(/^\d{6}$/, 'Kode OTP harus 6 digit angka').optional(),
  otp_token: z.string().optional()
});

export const LoginSchema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
  turnstile_token: z.string().min(1, 'Validasi Turnstile anti-bot wajib diisi')
});

export const RequestPasswordResetOtpSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  turnstile_token: z.string().optional(),
  previous_otp_token: z.string().optional()
});

export const ResetPasswordSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  otp_code: z.string().trim().regex(/^\d{6}$/, 'Kode OTP harus 6 digit angka'),
  otp_token: z.string().min(1, 'Sesi verifikasi OTP wajib disertakan'),
  new_password: z.string().min(6, 'Kata sandi baru minimal 6 karakter')
});

export type RequestRegisterOtpInput = z.infer<typeof RequestRegisterOtpSchema>;
export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type RequestPasswordResetOtpInput = z.infer<typeof RequestPasswordResetOtpSchema>;
export type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;

// 2. Post Schemas
export const CreateMenfessSchema = z.object({
  teks_konten: z.string().min(5, 'Menfess minimal 5 karakter').max(2000, 'Menfess maksimal 2000 karakter')
});

export const CreateMarketplaceSchema = z.object({
  judul: z.string().min(3, 'Judul barang minimal 3 karakter').max(150),
  deskripsi: z.string().min(10, 'Deskripsi barang minimal 10 karakter'),
  harga: z.number().positive('Harga harus lebih dari 0'),
  whatsapp: z.string().regex(/^(?:\+62|62|0)8[1-9][0-9]{7,10}$/, 'Format nomor WhatsApp tidak valid'),
  kondisi: z.enum(['baru', 'bekas']).default('bekas'),
  media_url: z.string().url('URL media foto tidak valid')
});

export const CreateLostFoundSchema = z.object({
  judul: z.string().min(3, 'Judul minimal 3 karakter').max(150),
  deskripsi: z.string().min(10, 'Deskripsi minimal 10 karakter'),
  tipe_laporan: z.enum(['hilang', 'ditemukan']),
  lokasi: z.string().min(3, 'Lokasi kejadian wajib diisi'),
  whatsapp: z.string().optional(),
  media_url: z.string().url().optional().nullable()
});

export const CreateCommentSchema = z.object({
  isi_komentar: z.string().min(1, 'Komentar tidak boleh kosong').max(1000, 'Komentar maksimal 1000 karakter'),
  parent_id: z.string().uuid('ID komentar yang dibalas tidak valid').optional().nullable()
});

export const REPORT_REASON_CATEGORIES = [
  'doxxing',
  'ujaran_kebencian',
  'penipuan_spam',
  'konten_tidak_pantas',
  'lainnya'
] as const;

export type ReportReasonCategory = (typeof REPORT_REASON_CATEGORIES)[number];

export const ReportPostSchema = z.object({
  alasan_kategori: z.enum(REPORT_REASON_CATEGORIES, {
    errorMap: () => ({ message: 'Pilih alasan pelaporan yang valid' })
  }),
  detail: z.string().max(500, 'Keterangan tambahan maksimal 500 karakter').optional()
});

// 3. Transaction Schemas
export const CheckoutTransactionSchema = z.object({
  post_id: z.string().uuid('ID Postingan tidak valid'),
  feature_type: z.enum(['superchat', 'boost_listing']),
  gross_amount: z.number().positive(),
  duration_days: z.number().int().min(1).max(15).optional()
});

// 4. Admin Moderation Schemas
export const ModeratePostSchema = z.object({
  post_id: z.string().uuid('ID Postingan tidak valid'),
  keputusan: z.enum(['approve', 'reject']),
  alasan: z.string().optional()
});

export const BanUserSchema = z.object({
  user_id: z.string().uuid('ID User tidak valid'),
  alasan: z.string().min(3, 'Alasan pemblokiran minimal 3 karakter').optional()
});

export const FlagUserSchema = z.object({
  user_id: z.string().uuid('ID User tidak valid'),
  alasan: z.string().optional()
});

export const UnbanUserSchema = z.object({
  user_id: z.string().uuid('ID User tidak valid')
});

export const DeletePostSchema = z.object({
  alasan: z.string().optional()
});
