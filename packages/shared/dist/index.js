// src/schemas/index.ts
import { z } from "zod";
var RegisterSchema = z.object({
  email: z.string().email("Format email tidak valid"),
  password: z.string().min(6, "Password minimal 6 karakter"),
  turnstile_token: z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
});
var LoginSchema = z.object({
  email: z.string().email("Format email tidak valid"),
  password: z.string().min(1, "Password wajib diisi"),
  turnstile_token: z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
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
  isi_komentar: z.string().min(1, "Komentar tidak boleh kosong").max(1e3, "Komentar maksimal 1000 karakter")
});
var CheckoutTransactionSchema = z.object({
  post_id: z.string().uuid("ID Postingan tidak valid"),
  feature_type: z.enum(["superchat", "boost_listing"]),
  gross_amount: z.number().positive()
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
export {
  BanUserSchema,
  CheckoutTransactionSchema,
  CreateCommentSchema,
  CreateLostFoundSchema,
  CreateMarketplaceSchema,
  CreateMenfessSchema,
  DeletePostSchema,
  FlagUserSchema,
  LoginSchema,
  ModeratePostSchema,
  RegisterSchema,
  UnbanUserSchema
};
