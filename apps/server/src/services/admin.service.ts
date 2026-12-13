// =====================================================================
// ADMIN MODERATION SERVICE (SRS FR-006, FR-007, SDD 4.5, 4.8, 4.9)
// =====================================================================

import type { Post, PostStatus, User, UserStatus } from '@menfessin-aja/shared';
import { ModerationRepository, type ModerationLogEntity } from '../repositories/moderation.repository.js';
import { PostRepository, type FindPostsOptions, type PostWithMeta } from '../repositories/post.repository.js';
import { UserRepository, type UserEntity } from '../repositories/user.repository.js';

export interface AdminFindPostsOptions extends Omit<FindPostsOptions, 'status'> {
  status?: PostStatus | 'all' | 'waiting';
}

export interface ModeratePostInput {
  adminId: string;
  adminEmail?: string;
  postId: string;
  keputusan: 'approve' | 'reject';
  alasan?: string;
}

export class AdminService {
  private static hasPendingCitizenReport(post: PostWithMeta): boolean {
    const meta = post.extra_meta || {};
    return (
      meta.pending_report_review === true ||
      (meta.pending_report_review !== false && Number(meta.reports_count || 0) > 0)
    );
  }

  private static toSafeUser(user: UserEntity | null): User | null {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      created_at: user.created_at,
    };
  }
  /**
   * Mengambil antrean postingan berstatus flagged ATAU yang memiliki laporan pengguna aktif
   */
  static async getFlaggedQueue(): Promise<Post[]> {
    const [flaggedResult, publicResult] = await Promise.all([
      PostRepository.findAll({ status: 'flagged', limit: 100 }),
      PostRepository.findAll({ statuses: ['approved', 'resolved', 'sold'], limit: 100 }),
    ]);

    const queueMap = new Map<string, PostWithMeta>();

    for (const p of flaggedResult.posts) {
      queueMap.set(p.id, p);
    }

    for (const p of publicResult.posts) {
      if (this.hasPendingCitizenReport(p) && !queueMap.has(p.id)) {
        queueMap.set(p.id, p);
      }
    }

    return Array.from(queueMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }

  /**
   * Mengambil daftar antrean moderasi yang dipisahkan menjadi 3 kategori:
   * - waiting: kiriman ditahan ('flagged') atau kiriman aktif dengan laporan warga tertunda
   * - approved: kiriman yang sudah di-ACC Admin (termasuk yang dimoderasi dari antrean / log approve)
   * - rejected: kiriman yang ditolak ('rejected') oleh Admin
   */
  static async getModerationBuckets(): Promise<{
    waiting: PostWithMeta[];
    approved: PostWithMeta[];
    rejected: PostWithMeta[];
  }> {
    const [flaggedResult, approvedResult, rejectedResult, logs] = await Promise.all([
      PostRepository.findAll({ status: 'flagged', limit: 100 }),
      PostRepository.findAll({ statuses: ['approved', 'resolved', 'sold'], limit: 100 }),
      PostRepository.findAll({ status: 'rejected', limit: 100 }),
      ModerationRepository.getLogs(100),
    ]);

    const approvedLogPostIds = new Set(
      logs
        .filter((log) => log.keputusan === 'approve' && log.post_id)
        .map((log) => String(log.post_id))
    );

    const waitingMap = new Map<string, PostWithMeta>();

    for (const p of flaggedResult.posts) {
      waitingMap.set(p.id, p);
    }

    for (const p of approvedResult.posts) {
      if (this.hasPendingCitizenReport(p) && !waitingMap.has(p.id)) {
        waitingMap.set(p.id, p);
      }
    }

    const waiting = Array.from(waitingMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const getModerationTimestamp = (post: PostWithMeta) => {
      const modAt = post.extra_meta?.moderated_at;
      return new Date(typeof modAt === 'string' && modAt ? modAt : post.created_at).getTime();
    };

    const approved = approvedResult.posts
      .filter((p) => {
        if (waitingMap.has(p.id)) return false;
        const meta = p.extra_meta || {};
        return (
          meta.moderation_decision === 'approve' ||
          Boolean(meta.moderated_at) ||
          approvedLogPostIds.has(p.id)
        );
      })
      .sort((a, b) => getModerationTimestamp(b) - getModerationTimestamp(a));

    const rejected = [...rejectedResult.posts].sort(
      (a, b) => getModerationTimestamp(b) - getModerationTimestamp(a)
    );

    return { waiting, approved, rejected };
  }

  /**
   * Memantau seluruh postingan biasa (menfess, marketplace, lost & found)
   */
  static async getAllPosts(options: AdminFindPostsOptions = {}): Promise<{ posts: PostWithMeta[]; total: number }> {
    if (options.status === 'waiting') {
      const [flaggedResult, publicResult] = await Promise.all([
        PostRepository.findAll({
          kategori: options.kategori,
          status: 'flagged',
          search: options.search,
          page: 1,
          limit: 100,
        }),
        PostRepository.findAll({
          kategori: options.kategori,
          statuses: ['approved', 'resolved', 'sold'],
          search: options.search,
          page: 1,
          limit: 100,
        }),
      ]);

      const waitingMap = new Map<string, PostWithMeta>();
      for (const p of flaggedResult.posts) {
        waitingMap.set(p.id, p);
      }
      for (const p of publicResult.posts) {
        if (this.hasPendingCitizenReport(p) && !waitingMap.has(p.id)) {
          waitingMap.set(p.id, p);
        }
      }

      const merged = Array.from(waitingMap.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      const page = Math.max(1, options.page || 1);
      const limit = Math.min(100, Math.max(1, options.limit || 20));
      const start = (page - 1) * limit;
      return {
        posts: merged.slice(start, start + limit),
        total: merged.length,
      };
    }

    if (options.status === 'deleted') {
      const res = await PostRepository.findAll({
        ...options,
        status: 'deleted',
      });
      return {
        ...res,
        posts: [...res.posts].sort((a, b) => {
          const aTime = new Date(String(a.extra_meta?.deleted_at || a.created_at)).getTime();
          const bTime = new Date(String(b.extra_meta?.deleted_at || b.created_at)).getTime();
          return bTime - aTime;
        }),
      };
    }

    return PostRepository.findAll(options as FindPostsOptions);
  }

  /**
   * Menghapus postingan tertentu oleh Admin (soft-delete ke kategori Terhapus)
   */
  static async deletePost(input: {
    adminId: string;
    adminEmail?: string;
    postId: string;
    alasan?: string;
  }): Promise<{ success: boolean; postId: string }> {
    const { adminId, adminEmail, postId, alasan } = input;

    const post = await PostRepository.findById(postId);
    if (!post) {
      const err = new Error('Postingan tidak ditemukan') as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }

    if (!['approved', 'resolved', 'sold'].includes(post.status)) {
      const err = new Error(
        'Hanya kiriman yang sudah di-ACC/tayang yang dapat dihapus. Kiriman berstatus menunggu (flagged), ditolak (rejected), atau sudah dihapus tidak dapat dihapus.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    const reasonText = alasan || 'Pelanggaran ketentuan komunitas';
    await PostRepository.update(postId, {
      status: 'deleted',
      is_boosted: false,
      extra_meta: {
        deleted_at: new Date().toISOString(),
        deleted_by: 'admin',
        deleted_by_id: adminId,
        deleted_by_email: adminEmail || 'admin@menfessinaja.ac.id',
        deleted_reason: reasonText,
        deleted_from_status: post.status,
        pending_report_review: false,
      },
    });

    // Tulis ke audit log permanen
    await ModerationRepository.createLog({
      adminId,
      adminEmail,
      postId: post.id,
      keputusan: 'reject',
      alasan: `[POST DELETED] Postingan kategori [${post.kategori}] dihapus oleh admin. Alasan: ${reasonText}`,
      postSnippet: post.teks_konten.slice(0, 80),
    });

    return { success: true, postId };
  }

  /**
   * Memberi flag / menandai (menangguhkan) akun pengguna
   */
  static async flagUser(input: {
    adminId: string;
    adminEmail?: string;
    userId: string;
    alasan?: string;
  }) {
    const { adminId, adminEmail, userId, alasan } = input;

    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }

    if (user.id === adminId) {
      throw new Error('Tidak dapat memberi flag pada akun Anda sendiri');
    }

    if (user.role === 'admin') {
      throw new Error('Tidak dapat memberi flag pada akun Administrator');
    }

    if (user.status === 'banned') {
      throw new Error(
        'Akun sudah diblokir permanen (banned). Gunakan Buka Blokir terlebih dahulu jika ingin mengubah status.'
      );
    }

    const updatedUser = await UserRepository.updateStatus(userId, 'suspended');

    await ModerationRepository.createLog({
      adminId,
      adminEmail,
      postId: null,
      keputusan: 'reject',
      alasan: `[USER FLAGGED] Akun ${user.email} ditandai (suspended). Alasan: ${alasan || 'Peringatan moderasi / konten mencurigakan'}`,
      postSnippet: `Flag akun pengguna: ${user.email}`,
    });

    return this.toSafeUser(updatedUser);
  }

  /**
   * Memulihkan status akun pengguna menjadi aktif (Unban / Unsuspend)
   */
  static async unbanUser(input: {
    adminId: string;
    adminEmail?: string;
    userId: string;
  }) {
    const { adminId, adminEmail, userId } = input;

    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }

    const updatedUser = await UserRepository.updateStatus(userId, 'active');

    await ModerationRepository.createLog({
      adminId,
      adminEmail,
      postId: null,
      keputusan: 'approve',
      alasan: `[USER UNBANNED] Status akun ${user.email} dipulihkan menjadi aktif kembali.`,
      postSnippet: `Pemulihan akun pengguna: ${user.email}`,
    });

    return this.toSafeUser(updatedUser);
  }

  /**
   * Mengambil daftar seluruh pengguna terdaftar
   */
  static async getAllUsers(options?: {
    status?: UserStatus | 'all';
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = options?.page || 1;
    const limit = options?.limit || 50;
    const offset = (page - 1) * limit;

    return UserRepository.findAll({
      status: options?.status,
      search: options?.search,
      limit,
      offset,
    });
  }

  /**
   * Eksekusi keputusan moderasi (Approve / Reject) dan catat log audit permanen
   */
  static async moderatePost(input: ModeratePostInput): Promise<{ post: Post; log: ModerationLogEntity }> {
    const { adminId, adminEmail, postId, keputusan, alasan } = input;

    const post = await PostRepository.findById(postId);
    if (!post) {
      const err = new Error('Postingan tidak ditemukan') as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }

    if (post.status === 'deleted') {
      const err = new Error('Postingan yang sudah dihapus tidak dapat dimoderasi ulang.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }

    if (post.status === 'pending_payment') {
      const err = new Error('Draf yang masih menunggu pembayaran QRIS tidak dapat dimoderasi.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }

    // Pertahankan status 'resolved'/'sold' saat admin menyetujui laporan warga, dan matikan boost bila ditolak
    const newStatus =
      keputusan === 'approve'
        ? post.status === 'resolved' || post.status === 'sold'
          ? post.status
          : 'approved'
        : 'rejected';
    const existingReportsCount = Array.isArray(post.extra_meta?.user_reports)
      ? post.extra_meta.user_reports.length
      : Number(post.extra_meta?.reports_count || 0);

    const updatedPost = await PostRepository.update(postId, {
      status: newStatus,
      ...(keputusan === 'reject' ? { is_boosted: false } : {}),
      extra_meta: {
        ...(post.extra_meta || {}),
        pending_report_review: false,
        ...(keputusan === 'approve' ? { reports_cleared_count: existingReportsCount } : {}),
        moderated_by: adminId,
        moderated_at: new Date().toISOString(),
        moderation_decision: keputusan,
        moderation_reason: alasan,
      },
    });

    if (!updatedPost) {
      throw new Error('Gagal memperbarui status postingan');
    }

    const judulPrefix =
      typeof post.extra_meta?.judul === 'string' && post.extra_meta.judul.trim()
        ? `${post.extra_meta.judul.trim()} — `
        : '';

    // Tulis ke audit log permanen (SRS 2.5)
    const log = await ModerationRepository.createLog({
      adminId,
      adminEmail,
      postId,
      keputusan,
      alasan,
      postSnippet: `[${post.kategori}] ${judulPrefix}${post.teks_konten}`.slice(0, 90),
    });

    return { post: updatedPost, log };
  }

  /**
   * Mengambil riwayat log audit moderasi
   */
  static async getAuditLogs(): Promise<ModerationLogEntity[]> {
    return ModerationRepository.getLogs(100);
  }

  /**
   * Memblokir akun pengguna pelanggar (User Ban)
   */
  static async banUser(input: { adminId: string; adminEmail?: string; userId: string; alasan?: string }) {
    const { adminId, adminEmail, userId, alasan } = input;

    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }

    if (user.id === adminId) {
      throw new Error('Tidak dapat memblokir akun Anda sendiri');
    }

    if (user.role === 'admin') {
      throw new Error('Tidak dapat memblokir sesama akun Administrator');
    }

    const updatedUser = await UserRepository.updateStatus(userId, 'banned');

    // Catat log tindakan ban
    await ModerationRepository.createLog({
      adminId,
      adminEmail,
      postId: null,
      keputusan: 'reject',
      alasan: `[USER BAN] Akun ${user.email} diblokir. Alasan: ${alasan}`,
      postSnippet: `Pemblokiran akun pengguna: ${user.email}`,
    });

    return this.toSafeUser(updatedUser);
  }

  /**
   * Mengambil statistik ringkas dasbor admin
   */
  static async getDashboardStats() {
    const { total: flaggedCount } = await PostRepository.findAll({ status: 'flagged', limit: 1 });
    const { total: approvedCount } = await PostRepository.findAll({ status: 'approved', limit: 1 });
    const logs = await ModerationRepository.getLogs(100);

    return {
      flagged_count: flaggedCount,
      approved_count: approvedCount,
      total_audits: logs.length,
      system_status: 'Operasional normal',
    };
  }
}
