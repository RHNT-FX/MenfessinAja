import { z } from 'zod';

type UserRole = 'member' | 'admin';
type UserStatus = 'active' | 'banned' | 'suspended';
interface User {
    id: string;
    email: string;
    role: UserRole;
    status: UserStatus;
    created_at: string;
}
type PostCategory = 'menfess' | 'marketplace' | 'lost_found';
type PostStatus = 'approved' | 'flagged' | 'rejected' | 'resolved' | 'sold' | 'pending_payment' | 'deleted';
interface PostUserReport {
    user_id: string;
    user_email?: string;
    reason_category: string;
    reason_label: string;
    detail?: string;
    created_at: string;
}
interface PostExtraMeta {
    category_pill?: string;
    is_superchat?: boolean;
    boost_duration_days?: number;
    boost_price?: number;
    boosted_at?: string | null;
    boost_expires_at?: string | null;
    reports_count?: number;
    reported_by_ids?: string[];
    user_reports?: PostUserReport[];
    pending_report_review?: boolean;
    moderation_flags?: string[];
    judul?: string;
    harga?: number;
    whatsapp?: string;
    kondisi?: 'baru' | 'bekas';
    kategori_barang?: string;
    status_barang?: string;
    tipe_laporan?: 'hilang' | 'ditemukan';
    lokasi?: string;
    tanggal_kejadian?: string;
    [key: string]: unknown;
}
interface Post {
    id: string;
    user_id: string;
    kategori: PostCategory;
    teks_konten: string;
    media_url?: string | null;
    ai_score: number;
    status: PostStatus;
    is_boosted: boolean;
    upvotes_count: number;
    extra_meta?: PostExtraMeta;
    created_at: string;
}
interface Comment {
    id: string;
    post_id: string;
    user_id: string;
    parent_id?: string | null;
    isi_komentar: string;
    created_at: string;
}
type TransactionStatus = 'pending' | 'settlement' | 'expire' | 'cancel';
interface Transaction {
    id: string;
    user_id: string;
    post_id: string;
    midtrans_order_id: string;
    gross_amount: number;
    status_pembayaran: TransactionStatus;
    payment_type?: string;
    created_at: string;
    user_email?: string;
    post_kategori?: PostCategory;
    post_snippet?: string;
    feature_type?: 'superchat' | 'boost_listing';
    boost_duration_days?: number;
}
interface ModerationLog {
    id: string;
    admin_id: string;
    post_id: string | null;
    keputusan: 'approve' | 'reject' | 'flagged_ai';
    alasan?: string;
    created_at: string;
}
interface ApiResponse<T = unknown> {
    success: boolean;
    message?: string;
    data?: T;
    error?: string;
}
interface PaginatedResponse<T> {
    items: T[];
    total: number;
    page: number;
    limit: number;
    has_more: boolean;
}

declare const RequestRegisterOtpSchema: z.ZodObject<{
    email: z.ZodString;
    turnstile_token: z.ZodOptional<z.ZodString>;
    previous_otp_token: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email: string;
    turnstile_token?: string | undefined;
    previous_otp_token?: string | undefined;
}, {
    email: string;
    turnstile_token?: string | undefined;
    previous_otp_token?: string | undefined;
}>;
declare const RegisterSchema: z.ZodObject<{
    email: z.ZodString;
    password: z.ZodString;
    turnstile_token: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    otp_code: z.ZodOptional<z.ZodString>;
    otp_token: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email: string;
    turnstile_token: string;
    password: string;
    otp_code?: string | undefined;
    otp_token?: string | undefined;
}, {
    email: string;
    password: string;
    turnstile_token?: string | undefined;
    otp_code?: string | undefined;
    otp_token?: string | undefined;
}>;
declare const LoginSchema: z.ZodObject<{
    email: z.ZodString;
    password: z.ZodString;
    turnstile_token: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
    turnstile_token: string;
    password: string;
}, {
    email: string;
    turnstile_token: string;
    password: string;
}>;
declare const RequestPasswordResetOtpSchema: z.ZodObject<{
    email: z.ZodString;
    turnstile_token: z.ZodOptional<z.ZodString>;
    previous_otp_token: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email: string;
    turnstile_token?: string | undefined;
    previous_otp_token?: string | undefined;
}, {
    email: string;
    turnstile_token?: string | undefined;
    previous_otp_token?: string | undefined;
}>;
declare const ResetPasswordSchema: z.ZodObject<{
    email: z.ZodString;
    otp_code: z.ZodString;
    otp_token: z.ZodString;
    new_password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
    otp_code: string;
    otp_token: string;
    new_password: string;
}, {
    email: string;
    otp_code: string;
    otp_token: string;
    new_password: string;
}>;
type RequestRegisterOtpInput = z.infer<typeof RequestRegisterOtpSchema>;
type RegisterInput = z.infer<typeof RegisterSchema>;
type LoginInput = z.infer<typeof LoginSchema>;
type RequestPasswordResetOtpInput = z.infer<typeof RequestPasswordResetOtpSchema>;
type ResetPasswordInput = z.infer<typeof ResetPasswordSchema>;
declare const CreateMenfessSchema: z.ZodObject<{
    teks_konten: z.ZodString;
}, "strip", z.ZodTypeAny, {
    teks_konten: string;
}, {
    teks_konten: string;
}>;
declare const CreateMarketplaceSchema: z.ZodObject<{
    judul: z.ZodString;
    deskripsi: z.ZodString;
    harga: z.ZodNumber;
    whatsapp: z.ZodString;
    kondisi: z.ZodDefault<z.ZodEnum<["baru", "bekas"]>>;
    media_url: z.ZodString;
}, "strip", z.ZodTypeAny, {
    judul: string;
    harga: number;
    whatsapp: string;
    kondisi: "baru" | "bekas";
    deskripsi: string;
    media_url: string;
}, {
    judul: string;
    harga: number;
    whatsapp: string;
    deskripsi: string;
    media_url: string;
    kondisi?: "baru" | "bekas" | undefined;
}>;
declare const CreateLostFoundSchema: z.ZodObject<{
    judul: z.ZodString;
    deskripsi: z.ZodString;
    tipe_laporan: z.ZodEnum<["hilang", "ditemukan"]>;
    lokasi: z.ZodString;
    whatsapp: z.ZodOptional<z.ZodString>;
    media_url: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    judul: string;
    tipe_laporan: "hilang" | "ditemukan";
    lokasi: string;
    deskripsi: string;
    whatsapp?: string | undefined;
    media_url?: string | null | undefined;
}, {
    judul: string;
    tipe_laporan: "hilang" | "ditemukan";
    lokasi: string;
    deskripsi: string;
    whatsapp?: string | undefined;
    media_url?: string | null | undefined;
}>;
declare const CreateCommentSchema: z.ZodObject<{
    isi_komentar: z.ZodString;
    parent_id: z.ZodNullable<z.ZodOptional<z.ZodString>>;
}, "strip", z.ZodTypeAny, {
    isi_komentar: string;
    parent_id?: string | null | undefined;
}, {
    isi_komentar: string;
    parent_id?: string | null | undefined;
}>;
declare const REPORT_REASON_CATEGORIES: readonly ["doxxing", "ujaran_kebencian", "penipuan_spam", "konten_tidak_pantas", "lainnya"];
type ReportReasonCategory = (typeof REPORT_REASON_CATEGORIES)[number];
declare const ReportPostSchema: z.ZodObject<{
    alasan_kategori: z.ZodEnum<["doxxing", "ujaran_kebencian", "penipuan_spam", "konten_tidak_pantas", "lainnya"]>;
    detail: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    alasan_kategori: "doxxing" | "ujaran_kebencian" | "penipuan_spam" | "konten_tidak_pantas" | "lainnya";
    detail?: string | undefined;
}, {
    alasan_kategori: "doxxing" | "ujaran_kebencian" | "penipuan_spam" | "konten_tidak_pantas" | "lainnya";
    detail?: string | undefined;
}>;
declare const CheckoutTransactionSchema: z.ZodObject<{
    post_id: z.ZodString;
    feature_type: z.ZodEnum<["superchat", "boost_listing"]>;
    gross_amount: z.ZodNumber;
    duration_days: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    post_id: string;
    feature_type: "superchat" | "boost_listing";
    gross_amount: number;
    duration_days?: number | undefined;
}, {
    post_id: string;
    feature_type: "superchat" | "boost_listing";
    gross_amount: number;
    duration_days?: number | undefined;
}>;
declare const ModeratePostSchema: z.ZodObject<{
    post_id: z.ZodString;
    keputusan: z.ZodEnum<["approve", "reject"]>;
    alasan: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    post_id: string;
    keputusan: "approve" | "reject";
    alasan?: string | undefined;
}, {
    post_id: string;
    keputusan: "approve" | "reject";
    alasan?: string | undefined;
}>;
declare const BanUserSchema: z.ZodObject<{
    user_id: z.ZodString;
    alasan: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    user_id: string;
    alasan?: string | undefined;
}, {
    user_id: string;
    alasan?: string | undefined;
}>;
declare const FlagUserSchema: z.ZodObject<{
    user_id: z.ZodString;
    alasan: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    user_id: string;
    alasan?: string | undefined;
}, {
    user_id: string;
    alasan?: string | undefined;
}>;
declare const UnbanUserSchema: z.ZodObject<{
    user_id: z.ZodString;
}, "strip", z.ZodTypeAny, {
    user_id: string;
}, {
    user_id: string;
}>;
declare const DeletePostSchema: z.ZodObject<{
    alasan: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    alasan?: string | undefined;
}, {
    alasan?: string | undefined;
}>;

declare const SUPERCHAT_PRICE = 5000;
declare const SUPERCHAT_DURATION_DAYS = 1;
declare const MARKETPLACE_BOOST_MIN_DAYS = 1;
declare const MARKETPLACE_BOOST_MAX_DAYS = 15;
declare const MARKETPLACE_BOOST_MIN_PRICE = 1000;
declare const MARKETPLACE_BOOST_MAX_PRICE = 10000;
declare const MINUTE_MS: number;
declare const HOUR_MS: number;
declare const DAY_MS: number;
/**
 * Memastikan durasi hari boost berada pada rentang bulat 1..15 hari.
 */
declare function clampBoostDays(days: unknown, fallback?: number): number;
/**
 * Menghitung tarif Boost Marketplace berdasarkan durasi hari (1 - 15 hari):
 * - 1 hari  = Rp1.000
 * - 7 hari  = Rp5.000
 * - 15 hari = Rp10.000
 * Dibulatkan ke kelipatan Rp500 terdekat secara monotonik.
 */
declare function calculateMarketplaceBoostPrice(days: number): number;
/**
 * Menghitung penghematan dibandingkan harga harian normal (Rp1.000/hari).
 */
declare function calculateMarketplaceBoostDiscount(days: number): number;
/**
 * Menghasilkan ISO timestamp kedaluwarsa boost berdasarkan jumlah hari (N * 24 jam).
 */
declare function computeBoostExpiresAt(durationDays: number, startMs?: number): string;
interface BoostCheckTarget {
    is_boosted?: boolean;
    created_at?: string;
    extra_meta?: Record<string, unknown> | null;
}
/**
 * Mengambil timestamp kedaluwarsa boost (ms epoch).
 * Mendukung field eksplisit `extra_meta.boost_expires_at` maupun fallback `created_at + durasi`
 * untuk postingan lama yang dibuat sebelum kolom kedaluwarsa ditambahkan.
 */
declare function getEffectiveBoostExpiresMs(post: BoostCheckTarget | null | undefined): number | null;
/**
 * Mengecek apakah status Superchat / Boost masih aktif pada waktu `nowMs`.
 * Jika sudah melewati batas waktu (24 jam untuk Superchat, N hari untuk Marketplace),
 * mengembalikan `false` sehingga otomatis diperlakukan sebagai postingan biasa.
 */
declare function isPostBoostActive(post: BoostCheckTarget | null | undefined, nowMs?: number): boolean;
/**
 * Memformat sisa waktu aktif Superchat / Boost dalam Bahasa Indonesia singkat.
 */
declare function formatRemainingBoostTime(post: BoostCheckTarget | null | undefined, nowMs?: number): string;

export { type ApiResponse, BanUserSchema, type BoostCheckTarget, CheckoutTransactionSchema, type Comment, CreateCommentSchema, CreateLostFoundSchema, CreateMarketplaceSchema, CreateMenfessSchema, DAY_MS, DeletePostSchema, FlagUserSchema, HOUR_MS, type LoginInput, LoginSchema, MARKETPLACE_BOOST_MAX_DAYS, MARKETPLACE_BOOST_MAX_PRICE, MARKETPLACE_BOOST_MIN_DAYS, MARKETPLACE_BOOST_MIN_PRICE, MINUTE_MS, ModeratePostSchema, type ModerationLog, type PaginatedResponse, type Post, type PostCategory, type PostExtraMeta, type PostStatus, type PostUserReport, REPORT_REASON_CATEGORIES, type RegisterInput, RegisterSchema, ReportPostSchema, type ReportReasonCategory, type RequestPasswordResetOtpInput, RequestPasswordResetOtpSchema, type RequestRegisterOtpInput, RequestRegisterOtpSchema, type ResetPasswordInput, ResetPasswordSchema, SUPERCHAT_DURATION_DAYS, SUPERCHAT_PRICE, type Transaction, type TransactionStatus, UnbanUserSchema, type User, type UserRole, type UserStatus, calculateMarketplaceBoostDiscount, calculateMarketplaceBoostPrice, clampBoostDays, computeBoostExpiresAt, formatRemainingBoostTime, getEffectiveBoostExpiresMs, isPostBoostActive };
