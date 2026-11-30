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
type PostStatus = 'approved' | 'flagged' | 'rejected' | 'resolved' | 'sold' | 'pending_payment';
interface PostExtraMeta {
    harga?: number;
    whatsapp?: string;
    kondisi?: 'baru' | 'bekas';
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
}
interface ModerationLog {
    id: string;
    admin_id: string;
    post_id: string;
    keputusan: 'approve' | 'reject';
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

declare const RegisterSchema: z.ZodObject<{
    email: z.ZodString;
    password: z.ZodString;
    turnstile_token: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
    password: string;
    turnstile_token: string;
}, {
    email: string;
    password: string;
    turnstile_token: string;
}>;
declare const LoginSchema: z.ZodObject<{
    email: z.ZodString;
    password: z.ZodString;
    turnstile_token: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email: string;
    password: string;
    turnstile_token: string;
}, {
    email: string;
    password: string;
    turnstile_token: string;
}>;
type RegisterInput = z.infer<typeof RegisterSchema>;
type LoginInput = z.infer<typeof LoginSchema>;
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
    harga: number;
    whatsapp: string;
    kondisi: "baru" | "bekas";
    judul: string;
    deskripsi: string;
    media_url: string;
}, {
    harga: number;
    whatsapp: string;
    judul: string;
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
    tipe_laporan: "hilang" | "ditemukan";
    lokasi: string;
    judul: string;
    deskripsi: string;
    whatsapp?: string | undefined;
    media_url?: string | null | undefined;
}, {
    tipe_laporan: "hilang" | "ditemukan";
    lokasi: string;
    judul: string;
    deskripsi: string;
    whatsapp?: string | undefined;
    media_url?: string | null | undefined;
}>;
declare const CreateCommentSchema: z.ZodObject<{
    isi_komentar: z.ZodString;
}, "strip", z.ZodTypeAny, {
    isi_komentar: string;
}, {
    isi_komentar: string;
}>;
declare const CheckoutTransactionSchema: z.ZodObject<{
    post_id: z.ZodString;
    feature_type: z.ZodEnum<["superchat", "boost_listing"]>;
    gross_amount: z.ZodNumber;
}, "strip", z.ZodTypeAny, {
    post_id: string;
    feature_type: "superchat" | "boost_listing";
    gross_amount: number;
}, {
    post_id: string;
    feature_type: "superchat" | "boost_listing";
    gross_amount: number;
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

export { type ApiResponse, BanUserSchema, CheckoutTransactionSchema, type Comment, CreateCommentSchema, CreateLostFoundSchema, CreateMarketplaceSchema, CreateMenfessSchema, DeletePostSchema, FlagUserSchema, type LoginInput, LoginSchema, ModeratePostSchema, type ModerationLog, type PaginatedResponse, type Post, type PostCategory, type PostExtraMeta, type PostStatus, type RegisterInput, RegisterSchema, type Transaction, type TransactionStatus, UnbanUserSchema, type User, type UserRole, type UserStatus };
