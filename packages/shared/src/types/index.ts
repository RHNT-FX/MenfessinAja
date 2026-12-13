// =====================================================================
// SHARED TYPES - MENFESSIN AJA
// Berdasarkan: SRS & SDD
// =====================================================================

export type UserRole = 'member' | 'admin';
export type UserStatus = 'active' | 'banned' | 'suspended';

export interface User {
  id: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  created_at: string;
}

export type PostCategory = 'menfess' | 'marketplace' | 'lost_found';
export type PostStatus = 'approved' | 'flagged' | 'rejected' | 'resolved' | 'sold' | 'pending_payment' | 'deleted';

export interface PostUserReport {
  user_id: string;
  user_email?: string;
  reason_category: string;
  reason_label: string;
  detail?: string;
  created_at: string;
}

export interface PostExtraMeta {
  // Menfess / Boost & Superchat
  category_pill?: string;
  is_superchat?: boolean;
  boost_duration_days?: number;
  boost_price?: number;
  boosted_at?: string | null;
  boost_expires_at?: string | null;
  // Pelaporan Pengguna & Moderasi
  reports_count?: number;
  reported_by_ids?: string[];
  user_reports?: PostUserReport[];
  pending_report_review?: boolean;
  moderation_flags?: string[];
  // Marketplace
  judul?: string;
  harga?: number;
  whatsapp?: string;
  kondisi?: 'baru' | 'bekas';
  kategori_barang?: string;
  status_barang?: string;
  // Lost & Found
  tipe_laporan?: 'hilang' | 'ditemukan';
  lokasi?: string;
  tanggal_kejadian?: string;
  [key: string]: unknown;
}

export interface Post {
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

export interface Comment {
  id: string;
  post_id: string;
  user_id: string;
  parent_id?: string | null;
  isi_komentar: string;
  created_at: string;
}

export type TransactionStatus = 'pending' | 'settlement' | 'expire' | 'cancel';

export interface Transaction {
  id: string;
  user_id: string;
  post_id: string;
  midtrans_order_id: string;
  gross_amount: number;
  status_pembayaran: TransactionStatus;
  payment_type?: string;
  created_at: string;
  // Enriched metadata untuk Dashboard Admin
  user_email?: string;
  post_kategori?: PostCategory;
  post_snippet?: string;
  feature_type?: 'superchat' | 'boost_listing';
  boost_duration_days?: number;
}

export interface ModerationLog {
  id: string;
  admin_id: string;
  post_id: string | null;
  keputusan: 'approve' | 'reject' | 'flagged_ai';
  alasan?: string;
  created_at: string;
}

// Standard API Response
export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  has_more: boolean;
}
