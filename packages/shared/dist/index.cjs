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
  DeletePostSchema: () => DeletePostSchema,
  FlagUserSchema: () => FlagUserSchema,
  LoginSchema: () => LoginSchema,
  ModeratePostSchema: () => ModeratePostSchema,
  RegisterSchema: () => RegisterSchema,
  UnbanUserSchema: () => UnbanUserSchema
});
module.exports = __toCommonJS(index_exports);

// src/schemas/index.ts
var import_zod = require("zod");
var RegisterSchema = import_zod.z.object({
  email: import_zod.z.string().email("Format email tidak valid"),
  password: import_zod.z.string().min(6, "Password minimal 6 karakter"),
  turnstile_token: import_zod.z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
});
var LoginSchema = import_zod.z.object({
  email: import_zod.z.string().email("Format email tidak valid"),
  password: import_zod.z.string().min(1, "Password wajib diisi"),
  turnstile_token: import_zod.z.string().min(1, "Validasi Turnstile anti-bot wajib diisi")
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
  isi_komentar: import_zod.z.string().min(1, "Komentar tidak boleh kosong").max(1e3, "Komentar maksimal 1000 karakter")
});
var CheckoutTransactionSchema = import_zod.z.object({
  post_id: import_zod.z.string().uuid("ID Postingan tidak valid"),
  feature_type: import_zod.z.enum(["superchat", "boost_listing"]),
  gross_amount: import_zod.z.number().positive()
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
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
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
});
