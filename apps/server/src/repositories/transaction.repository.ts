// =====================================================================
// TRANSACTION REPOSITORY - MENFESSIN AJA (Sprint 4)
// Abstraksi basis data Supabase & In-Memory Fallback untuk Transaksi QRIS
// =====================================================================

import type { PostCategory, Transaction, TransactionStatus } from '@menfessin-aja/shared';
import { isSupabaseConfigured, supabase } from '../config/supabase.js';
import { PostRepository } from './post.repository.js';
import { UserRepository } from './user.repository.js';

// In-memory mock store untuk pengujian dan demo offline
const mockTransactions = new Map<string, Transaction>();

export interface TransactionSummary {
  totalRevenue: number;
  settledCount: number;
  pendingCount: number;
  failedCount: number;
}

function inferFeatureType(orderId: string, postKategori?: string): 'superchat' | 'boost_listing' {
  if (postKategori === 'marketplace' || String(orderId).toUpperCase().includes('BOOST')) {
    return 'boost_listing';
  }
  return 'superchat';
}

function extractBoostDaysFromOrderId(orderId?: string | null): number | null {
  const match = /-D(\d{1,2})-/i.exec(String(orderId || ''));
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 15 ? parsed : null;
}

export class TransactionRepository {
  /**
   * Menyimpan transaksi baru (status: 'pending')
   */
  static async create(
    data: Omit<Transaction, 'id' | 'created_at'>
  ): Promise<Transaction> {
    if (isSupabaseConfigured) {
      const { data: dbData, error } = await supabase
        .from('transactions')
        .insert({
          user_id: data.user_id,
          post_id: data.post_id,
          midtrans_order_id: data.midtrans_order_id,
          gross_amount: data.gross_amount,
          status_pembayaran: data.status_pembayaran,
          payment_type: data.payment_type || 'qris'
        })
        .select()
        .single();

      if (error || !dbData) {
        console.error('[TransactionRepository] Insert Supabase error:', error?.message);
        throw new Error(`Gagal menyimpan transaksi ke database: ${error?.message || 'Unknown error'}`);
      }

      return {
        id: dbData.id,
        user_id: dbData.user_id,
        post_id: dbData.post_id,
        midtrans_order_id: dbData.midtrans_order_id,
        gross_amount: Number(dbData.gross_amount),
        status_pembayaran: dbData.status_pembayaran as TransactionStatus,
        payment_type: dbData.payment_type || 'qris',
        created_at: dbData.created_at
      };
    }

    const id = `txn-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const created_at = new Date().toISOString();

    const transaction: Transaction = {
      id,
      created_at,
      payment_type: data.payment_type || 'qris',
      ...data
    };

    mockTransactions.set(transaction.midtrans_order_id, transaction);
    return transaction;
  }

  /**
   * Mencari transaksi berdasarkan midtrans_order_id.
   * Mengutamakan Supabase agar selalu sinkron lintas serverless instance.
   */
  static async findByOrderId(orderId: string): Promise<Transaction | null> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('midtrans_order_id', orderId)
        .maybeSingle();

      if (error) {
        console.error('[TransactionRepository] Query orderId gagal:', error.message);
        throw new Error(`Gagal mencari transaksi: ${error.message}`);
      }
      if (!data) {
        return null;
      }

      return {
        id: data.id,
        user_id: data.user_id,
        post_id: data.post_id,
        midtrans_order_id: data.midtrans_order_id,
        gross_amount: Number(data.gross_amount),
        status_pembayaran: data.status_pembayaran as TransactionStatus,
        payment_type: data.payment_type || 'qris',
        created_at: data.created_at
      };
    }

    if (mockTransactions.has(orderId)) {
      return mockTransactions.get(orderId)!;
    }

    return null;
  }

  /**
   * Mengambil daftar transaksi berdasarkan post_id
   */
  static async findByPostId(postId: string): Promise<Transaction[]> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('transactions')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('[TransactionRepository] Query findByPostId gagal:', error.message);
        throw new Error(`Gagal mengambil transaksi postingan: ${error.message}`);
      }

      return (data || []).map((row: any) => ({
        id: row.id,
        user_id: row.user_id,
        post_id: row.post_id,
        midtrans_order_id: row.midtrans_order_id,
        gross_amount: Number(row.gross_amount),
        status_pembayaran: row.status_pembayaran as TransactionStatus,
        payment_type: row.payment_type || 'qris',
        created_at: row.created_at
      }));
    }

    const list: Transaction[] = [];
    for (const txn of mockTransactions.values()) {
      if (txn.post_id === postId) {
        list.push(txn);
      }
    }
    return list;
  }

  /**
   * Memperbarui status pembayaran transaksi ('settlement', 'expire', 'cancel')
   */
  static async updateStatus(
    orderId: string,
    status: TransactionStatus,
    paymentType?: string
  ): Promise<Transaction | null> {
    const txn = await this.findByOrderId(orderId);
    if (!txn) return null;

    if (isSupabaseConfigured) {
      const updatePayload: Record<string, unknown> = {
        status_pembayaran: status
      };
      if (paymentType) {
        updatePayload.payment_type = paymentType;
      }
      const { error } = await supabase
        .from('transactions')
        .update(updatePayload)
        .eq('midtrans_order_id', orderId);

      if (error) {
        console.error('[TransactionRepository] Gagal update status di Supabase:', error.message);
        throw new Error(`Gagal memperbarui status transaksi: ${error.message}`);
      }

      return {
        ...txn,
        status_pembayaran: status,
        payment_type: paymentType || txn.payment_type,
      };
    }

    txn.status_pembayaran = status;
    if (paymentType) {
      txn.payment_type = paymentType;
    }
    mockTransactions.set(orderId, txn);
    return txn;
  }

  /**
   * Mengambil semua riwayat transaksi QRIS untuk Dashboard Admin (Supabase + relasi user & post,
   * dengan fallback in-memory untuk pengujian lokal).
   */
  static async getAll(
    limit: number = 50,
    offset: number = 0,
    statusFilter?: string
  ): Promise<{ items: Transaction[]; total: number }> {
    if (isSupabaseConfigured) {
      let query = supabase
        .from('transactions')
        .select('*, users!user_id(email), posts!post_id(kategori, teks_konten, extra_meta)', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (statusFilter && statusFilter !== 'all' && statusFilter !== 'semua') {
        query = query.eq('status_pembayaran', statusFilter);
      }

      const { data, error, count } = await query.range(offset, offset + limit - 1);

      if (!error && Array.isArray(data)) {
        const items: Transaction[] = data.map((row: any) => {
          const postKategori = row.posts?.kategori as PostCategory | undefined;
          const postMeta = row.posts?.extra_meta || {};
          const rawText =
            postKategori === 'marketplace' && postMeta.judul
              ? String(postMeta.judul)
              : row.posts?.teks_konten
              ? String(row.posts.teks_konten)
              : '';

          return {
            id: row.id,
            user_id: row.user_id,
            post_id: row.post_id,
            midtrans_order_id: row.midtrans_order_id,
            gross_amount: Number(row.gross_amount),
            status_pembayaran: row.status_pembayaran as TransactionStatus,
            payment_type: row.payment_type || 'qris',
            created_at: row.created_at,
            user_email: row.users?.email || undefined,
            post_kategori: postKategori,
            post_snippet: rawText ? rawText.slice(0, 90) : undefined,
            feature_type: inferFeatureType(row.midtrans_order_id, postKategori),
            boost_duration_days:
              extractBoostDaysFromOrderId(row.midtrans_order_id) ??
              Number(postMeta.boost_duration_days || 1)
          };
        });

        return {
          items,
          total: typeof count === 'number' ? count : items.length
        };
      }

      // Fallback query tanpa relasi jika skema FK kustom berbeda
      let plainQuery = supabase
        .from('transactions')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false });

      if (statusFilter && statusFilter !== 'all' && statusFilter !== 'semua') {
        plainQuery = plainQuery.eq('status_pembayaran', statusFilter);
      }

      const { data: plainData, error: plainErr, count: plainCount } = await plainQuery.range(
        offset,
        offset + limit - 1
      );

      if (plainErr || !Array.isArray(plainData)) {
        console.error('[TransactionRepository] Gagal mengambil riwayat transaksi dari Supabase:', plainErr?.message || error?.message);
        throw new Error(`Gagal mengambil riwayat transaksi: ${plainErr?.message || error?.message || 'Database error'}`);
      }

      const items: Transaction[] = plainData.map((row: any) => ({
        id: row.id,
        user_id: row.user_id,
        post_id: row.post_id,
        midtrans_order_id: row.midtrans_order_id,
        gross_amount: Number(row.gross_amount),
        status_pembayaran: row.status_pembayaran as TransactionStatus,
        payment_type: row.payment_type || 'qris',
        created_at: row.created_at,
        feature_type: inferFeatureType(row.midtrans_order_id),
        boost_duration_days: extractBoostDaysFromOrderId(row.midtrans_order_id) ?? 1
      }));
      return {
        items,
        total: typeof plainCount === 'number' ? plainCount : items.length
      };
    }

    // In-Memory Fallback (untuk test otomatis & mode pengembangan lokal)
    let all = Array.from(mockTransactions.values());
    if (statusFilter && statusFilter !== 'all' && statusFilter !== 'semua') {
      all = all.filter((t) => t.status_pembayaran === statusFilter);
    }
    all.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    const sliced = all.slice(offset, offset + limit);
    const enriched: Transaction[] = await Promise.all(
      sliced.map(async (txn) => {
        const [user, post] = await Promise.all([
          UserRepository.findById(txn.user_id).catch(() => null),
          PostRepository.findById(txn.post_id).catch(() => null)
        ]);
        const postMeta = post?.extra_meta || {};
        const rawSnippet =
          post?.kategori === 'marketplace' && postMeta.judul
            ? String(postMeta.judul)
            : post?.teks_konten || '';

        return {
          ...txn,
          payment_type: txn.payment_type || 'qris',
          user_email: user?.email || txn.user_email,
          post_kategori: post?.kategori || txn.post_kategori,
          post_snippet: rawSnippet ? rawSnippet.slice(0, 90) : txn.post_snippet,
          feature_type: inferFeatureType(txn.midtrans_order_id, post?.kategori),
          boost_duration_days: Number(postMeta.boost_duration_days || 1)
        };
      })
    );

    return {
      items: enriched,
      total: all.length
    };
  }

  /**
   * Menghitung ringkasan agregat seluruh transaksi QRIS (tanpa terpotong limit halaman)
   */
  static async getSummary(): Promise<TransactionSummary> {
    let rows: Array<{ gross_amount: number | string; status_pembayaran: string }> = [];

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('transactions')
        .select('gross_amount, status_pembayaran');

      if (error) {
        console.error('[TransactionRepository] Gagal mengambil ringkasan transaksi:', error.message);
        throw new Error(`Gagal memuat ringkasan transaksi: ${error.message}`);
      }
      rows = data || [];
    } else {
      rows = Array.from(mockTransactions.values()).map((t) => ({
        gross_amount: t.gross_amount,
        status_pembayaran: t.status_pembayaran,
      }));
    }

    let totalRevenue = 0;
    let settledCount = 0;
    let pendingCount = 0;
    let failedCount = 0;

    for (const row of rows) {
      const amount = Number(row.gross_amount || 0);
      if (row.status_pembayaran === 'settlement') {
        settledCount++;
        totalRevenue += amount;
      } else if (row.status_pembayaran === 'pending') {
        pendingCount++;
      } else {
        failedCount++;
      }
    }

    return { totalRevenue, settledCount, pendingCount, failedCount };
  }

  /**
   * Reset store untuk pengujian otomatis
   */
  static clearMock(): void {
    mockTransactions.clear();
  }
}
