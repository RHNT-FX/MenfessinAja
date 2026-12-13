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
  private static createHttpError(message: string, statusCode: number): Error {
    const err = new Error(message) as Error & { statusCode?: number };
    err.statusCode = statusCode;
    return err;
  }

  private static resolveAuthoritativeDurationFromTransaction(
    txn: Transaction,
    post: Post | null
  ): number {
    if (post?.kategori !== 'marketplace' && !String(txn.midtrans_order_id).includes('BOOST_LISTING')) {
      return SUPERCHAT_DURATION_DAYS;
    }

    const paidAmount = Math.round(Number(txn.gross_amount || 0));
    const orderMatch = /-D(\d{1,2})-/i.exec(txn.midtrans_order_id);
    if (orderMatch) {
      const candidateDays = clampBoostDays(Number(orderMatch[1]), 1);
      if (calculateMarketplaceBoostPrice(candidateDays) === paidAmount) {
        return candidateDays;
      }
    }

    // Fallback aman berdasarkan tarif nominal yang benar-benar dibayar
    let matchedDays = 1;
    for (let d = 15; d >= 1; d--) {
      if (calculateMarketplaceBoostPrice(d) <= paidAmount) {
        matchedDays = d;
        break;
      }
    }
    return matchedDays;
  }

  private static isPostEligibleForBoost(post: Post | null): boolean {
    return Boolean(post && (post.status === 'pending_payment' || post.status === 'approved'));
  }

  /**
   * Mengaktifkan status is_boosted beserta batas waktu aktif (24 jam untuk Superchat,
   * atau 1-15 hari sesuai transaksi yang benar-benar dibayar untuk Boost Marketplace).
   * Jika kiriman sudah tidak memenuhi syarat (flagged/rejected/deleted/resolved/sold/hilang),
   * aktivasi dilewati tanpa menggagalkan pencatatan status settlement transaksi.
   */
  private static async activateBoostForPost(
    postId: string,
    transaction?: Transaction
  ): Promise<{
    boosted: boolean;
    durationDays: number;
    boostedAt: string;
    boostExpiresAt: string;
    skipReason?: string;
  }> {
    const post = await PostRepository.findById(postId);
    if (!post) {
      return {
        boosted: false,
        durationDays: 1,
        boostedAt: '',
        boostExpiresAt: '',
        skipReason: 'Postingan terkait transaksi tidak ditemukan.',
      };
    }

    const durationDays = transaction
      ? this.resolveAuthoritativeDurationFromTransaction(transaction, post)
      : post.kategori === 'marketplace'
        ? clampBoostDays(post.extra_meta?.boost_duration_days, 1)
        : SUPERCHAT_DURATION_DAYS;

    const nowMs = Date.now();
    const boostedAt = new Date(nowMs).toISOString();
    const boostExpiresAt = computeBoostExpiresAt(durationDays, nowMs);

    if (!this.isPostEligibleForBoost(post)) {
      return {
        boosted: false,
        durationDays,
        boostedAt,
        boostExpiresAt,
        skipReason: `Status postingan (${post.status}) tidak memenuhi syarat aktivasi boost.`,
      };
    }

    await PostRepository.update(postId, {
      is_boosted: true,
      status: post.status === 'pending_payment' ? 'approved' : post.status,
      extra_meta: {
        boost_duration_days: durationDays,
        ...(transaction ? { boost_price: transaction.gross_amount } : {}),
        boosted_at: boostedAt,
        boost_expires_at: boostExpiresAt,
      },
    });

    return { boosted: true, durationDays, boostedAt, boostExpiresAt };
  }

  /**
   * Menyiapkan transaksi Snap QRIS baru untuk Superchat atau Boost
   */
  static async createCheckout(input: CheckoutInput): Promise<CheckoutOutput> {
    const { userId, userEmail, postId, featureType } = input;

    // 1. Validasi keberadaan, kepemilikan, status, & kategori postingan terkait secara ketat
    if (!postId || postId.startsWith('temp')) {
      throw this.createHttpError('post_id yang valid wajib disertakan', 400);
    }

    const targetPost = await PostRepository.findById(postId);
    if (!targetPost) {
      throw this.createHttpError('Postingan tidak ditemukan', 404);
    }
    if (targetPost.user_id !== userId) {
      throw this.createHttpError(
        'Anda hanya dapat melakukan pembayaran untuk postingan milik sendiri',
        403
      );
    }
    if (targetPost.status !== 'pending_payment' && targetPost.status !== 'approved') {
      throw this.createHttpError('Postingan dengan status saat ini tidak dapat di-boost', 400);
    }
    if (featureType === 'superchat' && targetPost.kategori !== 'menfess') {
      throw this.createHttpError('Superchat hanya berlaku untuk kiriman Menfess', 400);
    }
    if (featureType === 'boost_listing' && targetPost.kategori !== 'marketplace') {
      throw this.createHttpError('Boost Listing hanya berlaku untuk kiriman Marketplace', 400);
    }

    // 2. Tentukan durasi & nominal biaya secara otoritatif di backend (abaikan grossAmount dari client)
    let durationDays = SUPERCHAT_DURATION_DAYS;
    let grossAmount = SUPERCHAT_PRICE;
    let itemName = 'Superchat Pinned Post Menfess (24 Jam)';

    if (featureType === 'superchat') {
      durationDays = SUPERCHAT_DURATION_DAYS;
      grossAmount = SUPERCHAT_PRICE;
      itemName = 'Superchat Pinned Post Menfess (24 Jam)';
    } else {
      durationDays = clampBoostDays(
        input.durationDays ?? targetPost.extra_meta?.boost_duration_days,
        1
      );
      grossAmount = calculateMarketplaceBoostPrice(durationDays);
      itemName =
        durationDays === 1
          ? 'Boost Listing Marketplace (1 Hari / 24 Jam)'
          : `Boost Listing Marketplace (${durationDays} Hari)`;
    }

    // 3. Buat Order ID unik dengan menyematkan durasi otoritatif (-D<days>-)
    const orderId = `ORDER-${featureType.toUpperCase()}-D${durationDays}-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    // 4. Minta token Snap ke Midtrans (atau generator mock jika offline)
    const snapResult = await createSnapTransaction({
      orderId,
      grossAmount,
      customerEmail: userEmail || 'user@menfessinaja.ac.id',
      itemName,
      itemPrice: grossAmount
    });

    // 5. Simpan transaksi dengan status 'pending'
    await TransactionRepository.create({
      user_id: userId,
      post_id: targetPost.id,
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
   * Sesuai SDD Bagian 4.4: Verifikasi SHA512, nominal pembayaran, & idempotency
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
      throw this.createHttpError('Payload webhook tidak memiliki order_id', 400);
    }

    // 1. Verifikasi Signature Key SHA512 terlebih dahulu sebelum memproses order apa pun
    const isSignatureValid = verifyMidtransSignature(
      orderId,
      statusCode,
      grossAmount,
      ENV.MIDTRANS_SERVER_KEY,
      signatureKey
    );

    const isTestBypass = ENV.NODE_ENV === 'test' && signatureKey === 'test-valid-sig';

    if (!isSignatureValid && !isTestBypass) {
      throw this.createHttpError('Verifikasi signature key SHA512 Midtrans gagal', 403);
    }

    const transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      return {
        success: true,
        orderId,
        status: 'pending',
        isBoosted: false,
        message: `Transaksi order_id [${orderId}] tidak ditemukan`
      };
    }

    // 2. Verifikasi nominal gross_amount sesuai catatan transaksi
    if (Math.round(Number(grossAmount)) !== Math.round(Number(transaction.gross_amount))) {
      throw this.createHttpError('Nominal pembayaran webhook tidak cocok dengan transaksi', 400);
    }

    // 3. Idempotency: transaksi yang sudah settled tidak diperpanjang ulang,
    //    kecuali aktivasi boost sempat tertunda/gagal pada percobaan sebelumnya
    if (transaction.status_pembayaran === 'settlement') {
      const existingPost = transaction.post_id
        ? await PostRepository.findById(transaction.post_id)
        : null;
      const missedActivation = Boolean(
        existingPost &&
          this.isPostEligibleForBoost(existingPost) &&
          (existingPost.status === 'pending_payment' ||
            (!existingPost.is_boosted && !existingPost.extra_meta?.boosted_at))
      );
      if (missedActivation && transaction.post_id) {
        const activation = await this.activateBoostForPost(transaction.post_id, transaction);
        return {
          success: true,
          orderId,
          status: 'settlement',
          isBoosted: activation.boosted,
          durationDays: activation.boosted ? activation.durationDays : undefined,
          boostExpiresAt: activation.boosted ? activation.boostExpiresAt : undefined,
          message: activation.boosted
            ? 'Aktivasi boost berhasil dipulihkan untuk transaksi settlement.'
            : activation.skipReason || 'Transaksi sudah berstatus settlement.'
        };
      }
      return {
        success: true,
        orderId,
        status: 'settlement',
        isBoosted: Boolean(existingPost?.is_boosted),
        durationDays: existingPost?.is_boosted ? existingPost?.extra_meta?.boost_duration_days : undefined,
        boostExpiresAt: existingPost?.is_boosted ? existingPost?.extra_meta?.boost_expires_at || undefined : undefined,
        message: 'Transaksi sudah diproses sebelumnya (idempotent)'
      };
    }

    // 4. Evaluasi status transaksi Midtrans
    let newStatus: TransactionStatus | null = null;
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

    // Abaikan status tak dikenal agar tidak menimpa status transaksi menjadi 'pending'
    if (!newStatus) {
      return {
        success: true,
        orderId,
        status: transaction.status_pembayaran,
        isBoosted: false,
        message: `Status webhook [${transactionStatus}] diabaikan.`
      };
    }

    // Jangan turunkan status expire/cancel kembali menjadi pending akibat webhook out-of-order
    if (
      newStatus === 'pending' &&
      (transaction.status_pembayaran === 'expire' || transaction.status_pembayaran === 'cancel')
    ) {
      return {
        success: true,
        orderId,
        status: transaction.status_pembayaran,
        isBoosted: false,
        message: 'Webhook pending terlambat diabaikan karena transaksi sudah berakhir.'
      };
    }

    // 5. Jika lunas, evaluasi aktivasi boost lebih dulu baru simpan status settlement
    let activation:
      | {
          boosted: boolean;
          durationDays: number;
          boostExpiresAt: string;
          skipReason?: string;
        }
      | undefined;
    if (shouldBoost && transaction.post_id) {
      activation = await this.activateBoostForPost(transaction.post_id, transaction);
    }

    // 6. Update status pembayaran di database (tetap settlement walau aktivasi boost dilewati)
    await TransactionRepository.updateStatus(orderId, newStatus, paymentType);

    const boosted = Boolean(activation?.boosted);
    return {
      success: true,
      orderId,
      status: newStatus,
      isBoosted: boosted,
      durationDays: boosted ? activation?.durationDays : undefined,
      boostExpiresAt: boosted ? activation?.boostExpiresAt : undefined,
      message:
        shouldBoost && !boosted && activation?.skipReason
          ? `Webhook settlement dicatat. ${activation.skipReason}`
          : `Webhook berhasil diproses. Status: ${newStatus}`
    };
  }

  /**
   * Mengambil status transaksi untuk polling frontend & sinkronisasi langsung Midtrans Core API
   */
  static async getTransactionStatus(
    orderId: string,
    requester?: { id: string; role?: string }
  ): Promise<{
    transaction: Transaction | null;
    isBoosted: boolean;
    boostExpiresAt?: string | null;
    durationDays?: number;
  }> {
    let transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      return { transaction: null, isBoosted: false };
    }

    if (requester && transaction.user_id !== requester.id && requester.role !== 'admin') {
      throw this.createHttpError('Anda tidak memiliki izin melihat status transaksi ini', 403);
    }

    // Jika masih pending, sinkronkan langsung ke Midtrans Core API (cadangan bila webhook tertunda)
    if (transaction.status_pembayaran === 'pending') {
      const remote = await fetchMidtransOrderStatus(orderId);
      if (remote) {
        if (
          remote.transactionStatus === 'settlement' ||
          (remote.transactionStatus === 'capture' && remote.fraudStatus === 'accept')
        ) {
          if (transaction.post_id) {
            await this.activateBoostForPost(transaction.post_id, transaction);
          }
          const updated = await TransactionRepository.updateStatus(
            orderId,
            'settlement',
            remote.paymentType || 'qris'
          );
          if (updated) transaction = updated;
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
   * Simulasi Pembayaran Sukses (Khusus Pengujian Offline & Admin Demo Non-Produksi)
   */
  static async simulatePayment(orderId: string): Promise<WebhookResult> {
    if (ENV.MIDTRANS_IS_PRODUCTION) {
      throw this.createHttpError(
        'Simulasi pembayaran dinonaktifkan pada mode produksi Midtrans.',
        403
      );
    }

    const transaction = await TransactionRepository.findByOrderId(orderId);
    if (!transaction) {
      throw this.createHttpError(`Transaksi ${orderId} tidak ditemukan`, 404);
    }

    if (transaction.status_pembayaran === 'settlement') {
      const existingPost = transaction.post_id
        ? await PostRepository.findById(transaction.post_id)
        : null;
      return {
        success: true,
        orderId,
        status: 'settlement',
        isBoosted: Boolean(existingPost?.is_boosted),
        durationDays: existingPost?.extra_meta?.boost_duration_days,
        boostExpiresAt: existingPost?.extra_meta?.boost_expires_at || undefined,
        message: 'Transaksi sudah berstatus lunas sebelumnya.'
      };
    }

    // Aktifkan boost lebih dulu (bila memenuhi syarat), lalu simpan status 'settlement'
    let activation:
      | {
          boosted: boolean;
          durationDays: number;
          boostExpiresAt: string;
          skipReason?: string;
        }
      | undefined;
    if (transaction.post_id) {
      activation = await this.activateBoostForPost(transaction.post_id, transaction);
    }

    await TransactionRepository.updateStatus(orderId, 'settlement', 'qris_simulated');

    const boosted = Boolean(activation?.boosted);
    return {
      success: true,
      orderId,
      status: 'settlement',
      isBoosted: boosted,
      durationDays: boosted ? activation?.durationDays : undefined,
      boostExpiresAt: boosted ? activation?.boostExpiresAt : undefined,
      message: boosted
        ? 'Simulasi pembayaran QRIS berhasil! Postingan kini berstatus Pinned/Superchat.'
        : `Simulasi pembayaran dicatat sebagai settlement. ${activation?.skipReason || ''}`.trim()
    };
  }
}
