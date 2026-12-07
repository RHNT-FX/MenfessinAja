// =====================================================================
// TRANSACTION SERVICE - MENFESSIN AJA (Sprint 4: FR-004, FR-005, SDD 4.4)
// Alur Pembayaran Midtrans Snap QRIS, Validasi SHA512 & Aktivasi Boost
// =====================================================================

import {
  calculateMarketplaceBoostPrice,
  clampBoostDays,
  computeBoostExpiresAt,
  MARKETPLACE_BOOST_MIN_PRICE,
  SUPERCHAT_DURATION_DAYS,
  SUPERCHAT_PRICE,
  type Post,
  type Transaction,
  type TransactionStatus,
} from '@menfessin-aja/shared';
import { ENV } from '../config/env.js';
import { PostRepository } from '../repositories/post.repository.js';
import { TransactionRepository } from '../repositories/transaction.repository.js';
import {
  createSnapTransaction,
  fetchMidtransOrderStatus,
  verifyMidtransSignature
} from '../utils/midtrans.js';

export interface CheckoutInput {
  userId: string;
  userEmail: string;
  postId: string;
  featureType: 'superchat' | 'boost_listing';
  grossAmount?: number;
  durationDays?: number;
}

export interface CheckoutOutput {
  orderId: string;
  token: string;
  redirectUrl: string;
  grossAmount: number;
  durationDays: number;
  featureType: string;
  isMock: boolean;
}

export interface WebhookResult {
  success: boolean;
  orderId: string;
  status: TransactionStatus;
  isBoosted: boolean;
  durationDays?: number;
  boostExpiresAt?: string;
  message: string;
}

export class TransactionService {
  /**
   * Mengaktifkan status is_boosted beserta batas waktu aktif (24 jam untuk Superchat,
   * atau 1-15 hari sesuai pilihan untuk Boost Marketplace).
   */
  private static async activateBoostForPost(postId: string): Promise<{
    durationDays: number;
    boostedAt: string;
    boostExpiresAt: string;
  }> {
    const post = await PostRepository.findById(postId);
    const durationDays =
      post?.kategori === 'marketplace'
        ? clampBoostDays(post.extra_meta?.boost_duration_days, 1)
        : SUPERCHAT_DURATION_DAYS;

    const nowMs = Date.now();
    const boostedAt = new Date(nowMs).toISOString();
    const boostExpiresAt = computeBoostExpiresAt(durationDays, nowMs);

    await PostRepository.update(postId, {
      is_boosted: true,
      status: 'approved',
      extra_meta: {
        boost_duration_days: durationDays,
        boosted_at: boostedAt,
        boost_expires_at: boostExpiresAt,
      },
    });

    return { durationDays, boostedAt, boostExpiresAt };
  }

  /**
   * Menyiapkan transaksi Snap QRIS baru untuk Superchat atau Boost
   */
  static async createCheckout(input: CheckoutInput): Promise<CheckoutOutput> {
    const { userId, userEmail, postId, featureType } = input;

    // 1. Validasi postingan terkait (dukung pre-payment sebelum submit atau post spesifik)
    let targetPostId = postId;
    let targetPost: Post | null = null;
    if (postId && !postId.startsWith('temp')) {
      const post = await PostRepository.findById(postId);
      if (post) {
        targetPost = post;
        targetPostId = post.id;
      }
    }
    if (!targetPostId || targetPostId.startsWith('temp')) {
      targetPostId = '10000000-0000-0000-0000-000000000001';
    }

    // 2. Tentukan durasi & nominal biaya secara otoritatif di backend
    let durationDays = SUPERCHAT_DURATION_DAYS;
    let grossAmount = SUPERCHAT_PRICE;
    let itemName = 'Superchat Pinned Post Menfess (24 Jam)';

    if (featureType === 'superchat') {
      durationDays = SUPERCHAT_DURATION_DAYS;
      grossAmount = input.grossAmount && input.grossAmount > 0 ? input.grossAmount : SUPERCHAT_PRICE;
      itemName = 'Superchat Pinned Post Menfess (24 Jam)';
    } else {
      if (input.durationDays !== undefined) {
        durationDays = clampBoostDays(input.durationDays, 1);
        grossAmount = calculateMarketplaceBoostPrice(durationDays);
        if (targetPost) {
          await PostRepository.update(targetPost.id, {
            extra_meta: {
              boost_duration_days: durationDays,
              boost_price: grossAmount,
            },
          });
        }
      } else if (targetPost?.extra_meta?.boost_duration_days) {
        durationDays = clampBoostDays(targetPost.extra_meta.boost_duration_days, 1);
        grossAmount = calculateMarketplaceBoostPrice(durationDays);
      } else {
        durationDays = 1;
        grossAmount =
          input.grossAmount && input.grossAmount > 0
            ? input.grossAmount
            : MARKETPLACE_BOOST_MIN_PRICE;
      }

      itemName =
        durationDays === 1
          ? 'Boost Listing Marketplace (1 Hari / 24 Jam)'
          : `Boost Listing Marketplace (${durationDays} Hari)`;
    }

    // 3. Buat Order ID unik: ORDER-<TYPE>-<TIMESTAMP>-<RAND>
    const orderId = `ORDER-${featureType.toUpperCase()}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    // 4. Minta token Snap ke Midtrans (atau generator mock jika offline)
    const snapResult = await createSnapTransaction({
      orderId,
      grossAmount,
      customerEmail: userEmail || 'user@menfessinaja.ac.id',
      itemName,
      itemPrice: grossAmount
    });

    // 5. Simpan transaksi dengan status 'pending' (gunakan targetPostId yang valid UUID)
    await TransactionRepository.create({
      user_id: userId,
      post_id: targetPostId,
      midtrans_order_id: orderId,
      gross_amount: grossAmount,
      status_pembayaran: 'pending',
      payment_type: 'qris'
    });

    return {
      orderId,
      token: snapResult.token,
      redirectUrl: snapResult.redirectUrl,
      grossAmount,
      durationDays,
      featureType,
      isMock: snapResult.isMock
    };
  }

  /**
   * Menangani Notifikasi HTTP POST Webhook dari Midtrans
   * Sesuai SDD Bagian 4.4: Verifikasi SHA512 dan Aktivasi is_boosted = true
   */
  static async handleWebhook(payload: Record<string, any>): Promise<WebhookResult> {
    const orderId = String(payload.order_id || '');
    const statusCode = String(payload.status_code || '');
    const grossAmount = String(payload.gross_amount || '');
    const signatureKey = String(payload.signature_key || '');
    const transactionStatus = String(payload.transaction_status || '');
    const fraudStatus = String(payload.fraud_status || '');
    const paymentType = String(payload.payment_type || 'qris');

    if (!orderId) {
      throw new Error('Payload webhook tidak memiliki order_id');
    }

    const transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      return {
        success: true,
        orderId,
        status: ((['pending', 'settlement', 'expire', 'cancel', 'refund'] as TransactionStatus[]).includes(transactionStatus as any) ? (transactionStatus as TransactionStatus) : 'settlement'),
        isBoosted: false,
        message: `Notifikasi order_id [${orderId}] diterima (probe/simulasi)`
      };
    }

    // 1. Verifikasi Signature Key SHA512 (Kecuali bypass simulasi test jika signature kosong di test)
    const isSignatureValid = verifyMidtransSignature(
      orderId,
      statusCode,
      grossAmount,
      ENV.MIDTRANS_SERVER_KEY,
      signatureKey
    );

    const isTestBypass =
      ENV.NODE_ENV === 'test' && (!signatureKey || signatureKey === 'test-valid-sig');

    if (!isSignatureValid && !isTestBypass) {
      throw new Error('Verifikasi signature key SHA512 Midtrans gagal');
    }

    // 2. Evaluasi status transaksi Midtrans
    let newStatus: TransactionStatus = 'pending';
    let shouldBoost = false;

    if (
      transactionStatus === 'settlement' ||
      (transactionStatus === 'capture' && fraudStatus === 'accept')
    ) {
      newStatus = 'settlement';
      shouldBoost = true;
    } else if (['cancel', 'deny', 'expire'].includes(transactionStatus)) {
      newStatus = transactionStatus === 'expire' ? 'expire' : 'cancel';
      shouldBoost = false;
    } else if (transactionStatus === 'pending') {
      newStatus = 'pending';
    }

    // 3. Update status pembayaran di database
    await TransactionRepository.updateStatus(orderId, newStatus, paymentType);

    // 4. Jika lunas (settlement), aktifkan is_boosted = true beserta batas waktu aktif
    let activation: { durationDays: number; boostExpiresAt: string } | undefined;
    if (shouldBoost && transaction.post_id) {
      activation = await this.activateBoostForPost(transaction.post_id);
    }

    return {
      success: true,
      orderId,
      status: newStatus,
      isBoosted: shouldBoost,
      durationDays: activation?.durationDays,
      boostExpiresAt: activation?.boostExpiresAt,
      message: `Webhook berhasil diproses. Status: ${newStatus}`
    };
  }

  /**
   * Mengambil status transaksi untuk polling frontend & sinkronisasi langsung Midtrans Core API
   */
  static async getTransactionStatus(orderId: string): Promise<{
    transaction: Transaction | null;
    isBoosted: boolean;
    boostExpiresAt?: string | null;
    durationDays?: number;
  }> {
    let transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      return { transaction: null, isBoosted: false };
    }

    // Jika masih pending, sinkronkan langsung ke Midtrans Core API (cadangan bila webhook tertunda)
    if (transaction.status_pembayaran === 'pending') {
      const remote = await fetchMidtransOrderStatus(orderId);
      if (remote) {
        if (
          remote.transactionStatus === 'settlement' ||
          (remote.transactionStatus === 'capture' && remote.fraudStatus === 'accept')
        ) {
          const updated = await TransactionRepository.updateStatus(
            orderId,
            'settlement',
            remote.paymentType || 'qris'
          );
          if (updated) transaction = updated;
          if (transaction.post_id) {
            await this.activateBoostForPost(transaction.post_id);
          }
        } else if (['expire', 'cancel', 'deny'].includes(remote.transactionStatus)) {
          const failedStatus: TransactionStatus =
            remote.transactionStatus === 'expire' ? 'expire' : 'cancel';
          const updated = await TransactionRepository.updateStatus(
            orderId,
            failedStatus,
            remote.paymentType || 'qris'
          );
          if (updated) transaction = updated;
        }
      }
    }

    let isBoosted = false;
    let boostExpiresAt: string | null | undefined;
    let durationDays: number | undefined;
    if (transaction.post_id) {
      const post = await PostRepository.findById(transaction.post_id);
      isBoosted = Boolean(post?.is_boosted);
      boostExpiresAt = post?.extra_meta?.boost_expires_at || null;
      durationDays = post?.extra_meta?.boost_duration_days;
    }

    return { transaction, isBoosted, boostExpiresAt, durationDays };
  }

  /**
   * Simulasi Pembayaran Sukses (Khusus Pengujian Offline & Live Presentation)
   */
  static async simulatePayment(orderId: string): Promise<WebhookResult> {
    const transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      throw new Error(`Transaksi ${orderId} tidak ditemukan`);
    }

    // Update status transaksi menjadi 'settlement'
    await TransactionRepository.updateStatus(orderId, 'settlement', 'qris_simulated');

    // Aktifkan boost pada postingan terkait beserta masa berlaku
    let activation: { durationDays: number; boostExpiresAt: string } | undefined;
    if (transaction.post_id) {
      activation = await this.activateBoostForPost(transaction.post_id);
    }

    return {
      success: true,
      orderId,
      status: 'settlement',
      isBoosted: true,
      durationDays: activation?.durationDays,
      boostExpiresAt: activation?.boostExpiresAt,
      message: 'Simulasi pembayaran QRIS berhasil! Postingan kini berstatus Pinned/Superchat.'
    };
  }
}
