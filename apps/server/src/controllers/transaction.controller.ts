// =====================================================================
// TRANSACTION CONTROLLER - MENFESSIN AJA (Sprint 4: FR-004, FR-005)
// =====================================================================

import type { Context } from 'hono';
import { TransactionRepository } from '../repositories/transaction.repository.js';
import { TransactionService } from '../services/transaction.service.js';

export class TransactionController {
  /**
   * POST /api/transactions/checkout
   * Menerbitkan token Snap QRIS untuk Superchat / Boost Listing
   */
  static async checkout(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const body = await c.req.json();
      const postId = body.post_id;
      const featureType = body.feature_type === 'boost_listing' ? 'boost_listing' : 'superchat';
      const grossAmount = body.gross_amount !== undefined ? Number(body.gross_amount) : undefined;
      const durationDays = body.duration_days !== undefined ? Number(body.duration_days) : undefined;

      if (!postId) {
        return c.json({ success: false, error: 'post_id wajib disertakan' }, 400);
      }

      const result = await TransactionService.createCheckout({
        userId: user.id,
        userEmail: user.email,
        postId,
        featureType,
        grossAmount,
        durationDays
      });

      return c.json(
        {
          success: true,
          message: 'Draf transaksi berhasil dibuat. Silakan selesaikan pembayaran.',
          data: result
        },
        201
      );
    } catch (err: any) {
      return c.json(
        {
          success: false,
          error: err.message || 'Gagal memproses checkout transaksi'
        },
        err?.statusCode || 500
      );
    }
  }

  /**
   * GET /api/transactions/webhook
   * Probe test endpoint untuk verifikasi "Test notification URL" dari Midtrans Dashboard
   */
  static async webhookProbe(c: Context) {
    return c.json({
      status: 'ok',
      success: true,
      message: 'Midtrans Webhook notification endpoint is active and ready',
      timestamp: new Date().toISOString()
    }, 200);
  }

  /**
   * POST /api/transactions/webhook
   * Callback notifikasi publik dari Midtrans
   */
  static async webhook(c: Context) {
    try {
      const body = await c.req.json().catch(() => ({}));

      // Midtrans dashboard "Test notification URL" probe check
      if (!body || Object.keys(body).length === 0 || !body.order_id || String(body.order_id).startsWith('payment_notif_test_')) {
        return c.json({
          status: 'ok',
          success: true,
          message: 'Midtrans webhook test probe acknowledged'
        }, 200);
      }

      const result = await TransactionService.handleWebhook(body);

      return c.json({
        status: 'ok',
        success: true,
        message: result.message,
        data: result
      }, 200);
    } catch (err: any) {
      console.warn('[Webhook Rejected]', err?.message);
      return c.json(
        {
          success: false,
          error: err?.message || 'Webhook tidak valid'
        },
        err?.statusCode || 500
      );
    }
  }

  /**
   * GET /api/transactions/:orderId/status
   * Polling status pembayaran untuk client frontend
   */
  static async getStatus(c: Context) {
    try {
      const orderId = c.req.param('orderId') || '';
      const user = c.get('user');
      const result = await TransactionService.getTransactionStatus(
        orderId,
        user ? { id: String(user.id), role: user.role } : undefined
      );

      if (!result.transaction) {
        return c.json({ success: false, error: 'Transaksi tidak ditemukan' }, 404);
      }

      return c.json({
        success: true,
        data: result
      });
    } catch (err: any) {
      return c.json(
        {
          success: false,
          error: err.message || 'Gagal mengambil status transaksi'
        },
        err?.statusCode || 500
      );
    }
  }

  /**
   * POST /api/transactions/:orderId/simulate
   * Simulasi pembayaran lunas (Development, Offline, & Live Demo)
   */
  static async simulatePayment(c: Context) {
    try {
      const orderId = c.req.param('orderId') || '';
      const result = await TransactionService.simulatePayment(orderId);

      return c.json({
        success: true,
        message: result.message,
        data: result
      });
    } catch (err: any) {
      return c.json(
        {
          success: false,
          error: err.message || 'Gagal melakukan simulasi pembayaran'
        },
        err?.statusCode || 400
      );
    }
  }

  /**
   * GET /api/transactions
   * Log seluruh riwayat transaksi untuk Dashboard Admin
   */
  static async getAll(c: Context) {
    try {
      const page = Math.max(1, Number(c.req.query('page')) || 1);
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 50));
      const status = c.req.query('status') || undefined;
      const offset = (page - 1) * limit;

      const [result, summary] = await Promise.all([
        TransactionRepository.getAll(limit, offset, status),
        TransactionRepository.getSummary(),
      ]);

      return c.json({
        success: true,
        data: {
          items: result.items,
          total: result.total,
          page,
          limit,
          has_more: offset + limit < result.total,
          summary,
        }
      });
    } catch (err: any) {
      return c.json(
        {
          success: false,
          error: err.message || 'Gagal memuat log transaksi'
        },
        500
      );
    }
  }
}
