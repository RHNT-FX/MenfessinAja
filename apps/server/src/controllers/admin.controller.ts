// =====================================================================
// ADMIN CONTROLLER - MENFESSIN AJA
// Menangani aksi moderasi konten, audit log, dan pemblokiran pengguna
// =====================================================================

import { BanUserSchema, FlagUserSchema, ModeratePostSchema, UnbanUserSchema } from '@menfessin-aja/shared';
import type { Context } from 'hono';
import { AdminService } from '../services/admin.service.js';

export class AdminController {
  /**
   * GET /api/admin/posts
   * Mengambil semua postingan biasa (menfess, marketplace, lost & found) dengan filter
   */
  static async getAllPosts(c: Context) {
    try {
      const kategori = c.req.query('kategori') as any;
      const status = c.req.query('status') as any;
      const page = Math.max(1, Number(c.req.query('page')) || 1);
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 20));
      const search = c.req.query('search') || '';

      const result = await AdminService.getAllPosts({
        kategori,
        status,
        page,
        limit,
        search,
      });

      return c.json({
        success: true,
        data: result,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memuat kiriman komunitas' }, 500);
    }
  }

  /**
   * DELETE /api/admin/posts/:id
   * Menghapus postingan permanen oleh Admin
   */
  static async deletePost(c: Context) {
    try {
      const admin = c.get('user');
      const postId = c.req.param('id');
      const body = await c.req.json().catch(() => ({}));
      const alasan = body?.alasan || 'Dihapus oleh Administrator';

      if (!postId) {
        return c.json({ success: false, error: 'ID Postingan wajib disertakan' }, 400);
      }

      const result = await AdminService.deletePost({
        adminId: admin.id,
        adminEmail: admin.email,
        postId,
        alasan,
      });

      return c.json({
        success: true,
        message: 'Postingan berhasil dihapus secara permanen',
        data: result,
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal menghapus postingan' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * GET /api/admin/users
   * Mengambil daftar pengguna terdaftar untuk dipantau admin
   */
  static async getAllUsers(c: Context) {
    try {
      const status = c.req.query('status') as any;
      const search = c.req.query('search') || '';
      const page = Math.max(1, Number(c.req.query('page')) || 1);
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit')) || 50));

      const result = await AdminService.getAllUsers({
        status,
        search,
        page,
        limit,
      });

      return c.json({
        success: true,
        data: result,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal mengambil daftar pengguna' }, 500);
    }
  }

  /**
   * POST /api/admin/users/flag
   * Memberi flag / tanda peringatan (suspend) ke akun pengguna
   */
  static async flagUser(c: Context) {
    try {
      const admin = c.get('user');
      const body = await c.req.json();
      const parseResult = FlagUserSchema.safeParse(body);

      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Input flag pengguna tidak valid',
        }, 400);
      }

      const { user_id, alasan } = parseResult.data;

      const flaggedUser = await AdminService.flagUser({
        adminId: admin.id,
        adminEmail: admin.email,
        userId: user_id,
        alasan,
      });

      return c.json({
        success: true,
        message: `Akun pengguna ${flaggedUser?.email} berhasil ditandai (suspended)`,
        data: flaggedUser,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memberi flag pada pengguna' }, 400);
    }
  }

  /**
   * POST /api/admin/users/unban
   * Memulihkan status akun pengguna (Unban / Unsuspend)
   */
  static async unbanUser(c: Context) {
    try {
      const admin = c.get('user');
      const body = await c.req.json();
      const parseResult = UnbanUserSchema.safeParse(body);

      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Input pemulihan akun tidak valid',
        }, 400);
      }

      const { user_id } = parseResult.data;

      const restoredUser = await AdminService.unbanUser({
        adminId: admin.id,
        adminEmail: admin.email,
        userId: user_id,
      });

      return c.json({
        success: true,
        message: `Status akun pengguna ${restoredUser?.email} berhasil dipulihkan menjadi aktif`,
        data: restoredUser,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memulihkan status akun pengguna' }, 400);
    }
  }

  /**
   * GET /api/admin/posts/flagged
   */
  static async getFlaggedPosts(c: Context) {
    try {
      const posts = await AdminService.getFlaggedQueue();
      return c.json({
        success: true,
        data: posts,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal mengambil antrean moderasi' }, 500);
    }
  }

  /**
   * GET /api/admin/posts/queue
   * Mengambil daftar antrean moderasi lengkap per kategori (waiting, approved, rejected)
   */
  static async getModerationQueue(c: Context) {
    try {
      const buckets = await AdminService.getModerationBuckets();
      return c.json({
        success: true,
        data: buckets,
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal mengambil antrean moderasi terstruktur' },
        500
      );
    }
  }

  /**
   * POST /api/admin/posts/moderate
   */
  static async moderatePost(c: Context) {
    try {
      const admin = c.get('user');
      const body = await c.req.json();
      const parseResult = ModeratePostSchema.safeParse(body);

      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Input keputusan moderasi tidak valid',
        }, 400);
      }

      const { post_id, keputusan, alasan } = parseResult.data;

      const result = await AdminService.moderatePost({
        adminId: admin.id,
        adminEmail: admin.email,
        postId: post_id,
        keputusan,
        alasan,
      });

      return c.json({
        success: true,
        message: `Postingan berhasil di-${keputusan === 'approve' ? 'setujui dan ditayangkan' : 'tolak'}`,
        data: result,
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal memproses moderasi' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * GET /api/admin/logs
   */
  static async getAuditLogs(c: Context) {
    try {
      const logs = await AdminService.getAuditLogs();
      return c.json({
        success: true,
        data: logs,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal mengambil log audit' }, 500);
    }
  }

  /**
   * POST /api/admin/users/ban
   */
  static async banUser(c: Context) {
    try {
      const admin = c.get('user');
      const body = await c.req.json();
      const parseResult = BanUserSchema.safeParse(body);

      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Input pemblokiran akun tidak valid',
        }, 400);
      }

      const { user_id, alasan } = parseResult.data;

      const bannedUser = await AdminService.banUser({
        adminId: admin.id,
        adminEmail: admin.email,
        userId: user_id,
        alasan: alasan || 'Pelanggaran pedoman komunitas',
      });

      return c.json({
        success: true,
        message: `Akun pengguna ${bannedUser?.email} berhasil diblokir`,
        data: bannedUser,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memblokir pengguna' }, 400);
    }
  }

  /**
   * GET /api/admin/stats
   */
  static async getStats(c: Context) {
    try {
      const stats = await AdminService.getDashboardStats();
      return c.json({
        success: true,
        data: stats,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal mengambil statistik' }, 500);
    }
  }
}
