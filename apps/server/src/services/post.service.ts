// =====================================================================
// POST SERVICE (Menfess, Sanitizer & AI Moderation Pipeline)
// Sesuai SRS FR-001, FR-003, NFR-002, dan SDD 4.3
// =====================================================================

import {
  calculateMarketplaceBoostPrice,
  clampBoostDays,
  SUPERCHAT_DURATION_DAYS,
  type Comment,
  type Post,
  type PostCategory,
  type PostStatus,
  type PostUserReport,
  type ReportReasonCategory,
  type UserStatus,
} from '@menfessin-aja/shared';
import { ModerationRepository, SYSTEM_AI_ADMIN_ID } from '../repositories/moderation.repository.js';
import { PostRepository, type PostWithMeta } from '../repositories/post.repository.js';
import { TransactionRepository } from '../repositories/transaction.repository.js';
import { sanitizeContent } from '../utils/sanitizer.js';
import { AiModerationService, type ModerationResult } from './ai-moderation.service.js';

export interface ClientAiHint {
  aiScore?: number;
  isSafe?: boolean;
  flags?: string[];
  reason?: string;
}

export interface CreateMenfessInput {
  userId: string;
  authorStatus?: UserStatus;
  teksKonten: string;
  mediaUrl?: string | null;
  categoryPill?: string;
  isSuperchat?: boolean;
  clientAiHint?: ClientAiHint;
}

export interface CreateMenfessOutput {
  post: Post;
  wasFlagged: boolean;
  moderation: ModerationResult;
  sanitization: {
    nimMaskedCount: number;
    phoneMaskedCount: number;
  };
}

export class PostService {
  /**
   * Jika akun pengirim sedang berstatus 'suspended' (Mode Pantau Admin),
   * tahan setiap kiriman barunya di antrean moderasi ('flagged' / Waiting).
   */
  private static applySuspendedReviewOverride(
    moderation: ModerationResult,
    authorStatus?: UserStatus
  ): ModerationResult {
    if (authorStatus !== 'suspended') {
      return moderation;
    }

    const flags = Array.from(new Set([...(moderation.flags || []), 'akun_dalam_pantauan']));
    const reason = moderation.isSafe
      ? 'Akun pengirim sedang dalam Mode Pantau (Flag) oleh Admin sehingga kiriman wajib ditinjau manual sebelum tayang.'
      : `${moderation.reason || 'Konten ditahan AI Moderator.'} (Akun juga sedang dalam Mode Pantau Admin)`;

    return {
      ...moderation,
      isSafe: false,
      status: 'flagged',
      flags,
      reason,
    };
  }

  /**
   * Mencatat log audit permanen ketika AI Moderator otomatis menahan konten (flagged)
   */
  private static async recordAiFlagAuditLog(
    post: Post,
    moderation: ModerationResult
  ): Promise<void> {
    try {
      const judul =
        typeof post.extra_meta?.judul === 'string' && post.extra_meta.judul.trim()
          ? `${post.extra_meta.judul.trim()} — `
          : '';
      const postSnippet = `[${post.kategori}] ${judul}${post.teks_konten}`.slice(0, 90);

      await ModerationRepository.createLog({
        adminId: SYSTEM_AI_ADMIN_ID,
        adminEmail: 'AI Moderator (Otomatis)',
        postId: post.id,
        keputusan: 'flagged_ai',
        alasan: `[AI AUTO-FLAG · ${post.kategori}] Skor ${Math.round(moderation.aiScore * 100)}%: ${
          moderation.reason || moderation.flags.join(', ') || 'Konten memerlukan peninjauan admin'
        }`,
        postSnippet,
      });
    } catch (err) {
      console.warn('[PostService] Gagal mencatat audit log AI flag:', err);
    }
  }

  /**
   * Membuat postingan menfess baru melalui pipeline Sanitasi Regex dan Moderasi AI
   */
  static async createMenfess(input: CreateMenfessInput): Promise<CreateMenfessOutput> {
    const {
      userId,
      authorStatus,
      teksKonten,
      mediaUrl = null,
      categoryPill = 'Curhat',
      isSuperchat = false,
      clientAiHint,
    } = input;

    // 1. Evaluasi Konteks AI NLP pada teks asli beserta kategori pill
    const trimmedCategoryPill = categoryPill.trim() || 'Curhat';
    const moderationInput = `${teksKonten}\n${trimmedCategoryPill}`;
    let moderation = await AiModerationService.evaluateText(moderationInput);
    const hintedScore = typeof clientAiHint?.aiScore === 'number' ? clientAiHint.aiScore : 0;
    const hintedUnsafe = clientAiHint?.isSafe === false || hintedScore >= 0.70;

    if (moderation.isSafe && moderation.engine === 'heuristic' && hintedUnsafe) {
      const enforcedScore = Math.min(1, Math.max(0.75, Math.round(hintedScore * 100) / 100));
      moderation = {
        isSafe: false,
        aiScore: enforcedScore,
        flags:
          Array.isArray(clientAiHint?.flags) && clientAiHint.flags.length > 0
            ? clientAiHint.flags.map(String)
            : ['konten_sensitif'],
        status: 'flagged',
        reason:
          clientAiHint?.reason ||
          'Konten ditahan otomatis berdasarkan hasil evaluasi risiko AI sebelumnya.',
        engine: 'heuristic',
        detectedNims: moderation.detectedNims,
        contextTone: 'negative',
      };
    }

    // 2. Sanitasi Kontekstual (mengikuti hasil AI sebelum override status pantauan akun)
    const aiIsSafe = moderation.isSafe;
    const sanitization = sanitizeContent(teksKonten, {
      mode: aiIsSafe ? 'partial' : 'full',
      extraNims: moderation.detectedNims,
    });
    const sanitizedCategoryPill = sanitizeContent(trimmedCategoryPill, {
      mode: aiIsSafe ? 'partial' : 'full',
      extraNims: moderation.detectedNims,
    }).sanitizedText;
    const sanitizedText = sanitization.sanitizedText;
    const totalNimMasked = sanitization.nimMaskedCount;

    // Terapkan Mode Pantau (Flag) jika akun pengirim berstatus suspended
    moderation = this.applySuspendedReviewOverride(moderation, authorStatus);

    // 3. Simpan ke database: jika kena Mode Pantau atau tidak aman AI -> 'flagged' (tanpa checkout Superchat)
    const effectiveSuperchat = isSuperchat && moderation.isSafe;
    const initialStatus: PostStatus = !moderation.isSafe
      ? 'flagged'
      : effectiveSuperchat
      ? 'pending_payment'
      : 'approved';

    const post = await PostRepository.create({
      user_id: userId,
      kategori: 'menfess',
      teks_konten: sanitizedText,
      media_url: mediaUrl,
      ai_score: moderation.aiScore,
      status: initialStatus,
      is_boosted: false, // Hanya aktif menjadi true setelah lunas diverifikasi
      upvotes_count: 0,
      extra_meta: {
        category_pill: sanitizedCategoryPill,
        is_superchat: effectiveSuperchat,
        ...(effectiveSuperchat ? { boost_duration_days: SUPERCHAT_DURATION_DAYS } : {}),
        moderation_flags: moderation.flags,
        moderation_reason: moderation.reason,
        moderation_engine: moderation.engine,
      },
    });

    if (post.status === 'flagged') {
      await this.recordAiFlagAuditLog(post, moderation);
    }

    return {
      post,
      wasFlagged: !moderation.isSafe,
      moderation,
      sanitization: {
        nimMaskedCount: totalNimMasked,
        phoneMaskedCount: sanitization.phoneMaskedCount,
      },
    };
  }

  /**
   * Menghapus postingan oleh pemiliknya atau admin
   */
  static async deletePost(
    postId: string,
    userId: string,
    role?: string,
    userEmail?: string
  ): Promise<boolean> {
    const post = await PostRepository.findById(postId);
    if (!post) {
      const err = new Error('Postingan tidak ditemukan') as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    const isOwner = post.user_id === userId;
    if (!isOwner && role !== 'admin') {
      const err = new Error('Anda tidak memiliki izin untuk menghapus postingan ini') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }
    if (post.status === 'flagged' || post.status === 'rejected') {
      const err = new Error(
        'Kiriman yang sedang ditinjau atau ditolak oleh moderator tidak dapat dihapus untuk menjaga jejak audit.'
      ) as Error & { statusCode?: number };
      err.statusCode = role === 'admin' ? 400 : 403;
      throw err;
    }
    if (post.status === 'deleted') {
      const err = new Error('Postingan ini sudah dihapus sebelumnya.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }

    const meta = post.extra_meta || {};
    const hasPendingReport =
      meta.pending_report_review === true ||
      (meta.pending_report_review !== false && Number(meta.reports_count || 0) > 0);
    if (role !== 'admin' && hasPendingReport) {
      const err = new Error(
        'Kiriman yang sedang memiliki laporan warga tertunda tidak dapat dihapus sebelum ditinjau moderator.'
      ) as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }

    if (!isOwner && role === 'admin' && !['approved', 'resolved', 'sold'].includes(post.status)) {
      const err = new Error(
        'Hanya kiriman publik yang sudah ditayangkan yang dapat dihapus oleh admin.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    // Draf pembayaran QRIS yang dibatalkan: hapus keras jika belum ada transaksi; jika ada transaksi pending,
    // soft-delete agar FK ON DELETE CASCADE tidak menghapus catatan transaksi Midtrans
    if (post.status === 'pending_payment') {
      const existingTxns = await TransactionRepository.findByPostId(postId);
      if (existingTxns.length === 0) {
        return PostRepository.delete(postId);
      }
      if (existingTxns.some((t) => t.status_pembayaran === 'settlement')) {
        const err = new Error(
          'Kiriman ini sudah memiliki pembayaran QRIS yang lunas dan tidak dapat dibatalkan sebagai draf.'
        ) as Error & { statusCode?: number };
        err.statusCode = 400;
        throw err;
      }

      await PostRepository.update(postId, {
        status: 'deleted',
        is_boosted: false,
        extra_meta: {
          deleted_at: new Date().toISOString(),
          deleted_by: isOwner ? 'owner' : 'admin',
          deleted_by_id: userId,
          ...(userEmail ? { deleted_by_email: userEmail } : {}),
          deleted_reason: 'Draf pembayaran QRIS dibatalkan',
          deleted_from_status: 'pending_payment',
          pending_report_review: false,
        },
      });
      return true;
    }

    await PostRepository.update(postId, {
      status: 'deleted',
      is_boosted: false,
      extra_meta: {
        deleted_at: new Date().toISOString(),
        deleted_by: isOwner ? 'owner' : 'admin',
        deleted_by_id: userId,
        ...(userEmail ? { deleted_by_email: userEmail } : {}),
        deleted_reason: isOwner
          ? 'Dihapus oleh pemilik kiriman'
          : 'Dihapus oleh Administrator',
        deleted_from_status: post.status,
        pending_report_review: false,
      },
    });
    return true;
  }

  /**
   * Mengambil linimasa publik:
   * - Menfess: hanya status 'approved'
   * - Marketplace & Lost Found: 'approved' serta 'resolved'/'sold' agar item terjual/selesai tetap tampil
   */
  static async getPosts(options: {
    kategori?: PostCategory;
    page?: number;
    limit?: number;
    search?: string;
    userId?: string;
  }): Promise<{ posts: PostWithMeta[]; total: number }> {
    if (options.kategori === 'marketplace' || options.kategori === 'lost_found') {
      return PostRepository.findAll({
        ...options,
        statuses: ['approved', 'resolved', 'sold'],
      });
    }

    return PostRepository.findAll({
      ...options,
      status: 'approved',
    });
  }

  /**
   * Mengambil seluruh riwayat postingan milik pengguna yang sedang login (semua kategori & status)
   */
  static async getMyPosts(userId: string): Promise<{ posts: PostWithMeta[]; total: number }> {
    return PostRepository.findAll({
      kategori: 'all',
      status: 'all',
      authorId: userId,
      userId,
      limit: 100,
    });
  }

  /**
   * Membuat listing marketplace C2C baru
   */
  static async createMarketplace(input: {
    userId: string;
    authorStatus?: UserStatus;
    judul: string;
    deskripsi: string;
    harga: number;
    whatsapp: string;
    kondisi?: 'baru' | 'bekas';
    kategoriBarang?: string;
    lokasi?: string;
    mediaUrl?: string;
    isBoosted?: boolean;
    boostDays?: number;
  }): Promise<Post> {
    const {
      userId,
      authorStatus,
      judul,
      deskripsi,
      harga,
      whatsapp,
      kondisi = 'bekas',
      kategoriBarang = 'Umum',
      lokasi = 'Sekitar kampus',
      mediaUrl,
      isBoosted = false,
      boostDays,
    } = input;
    const durationDays = clampBoostDays(boostDays, 1);

    // Evaluasi judul, deskripsi, kategori barang, & lokasi asli melalui AI Moderator terlebih dahulu
    const aiModeration = await AiModerationService.evaluateText(
      `${judul}\n${deskripsi}\n${kategoriBarang}\n${lokasi}`
    );
    const maskMode = aiModeration.isSafe ? 'partial' : 'full';
    const sanitizedTitle = sanitizeContent(judul, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;
    const sanitizedDesc = sanitizeContent(deskripsi, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;
    const sanitizedKategoriBarang = sanitizeContent(kategoriBarang, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;
    const sanitizedLokasi = sanitizeContent(lokasi, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;

    const effectiveModeration = this.applySuspendedReviewOverride(aiModeration, authorStatus);
    const effectiveBoosted = isBoosted && effectiveModeration.isSafe;
    const initialStatus: PostStatus = !effectiveModeration.isSafe
      ? 'flagged'
      : effectiveBoosted
      ? 'pending_payment'
      : 'approved';

    const post = await PostRepository.create({
      user_id: userId,
      kategori: 'marketplace',
      teks_konten: sanitizedDesc,
      media_url: mediaUrl || null,
      ai_score: effectiveModeration.aiScore,
      status: initialStatus,
      is_boosted: false, // Hanya aktif setelah pembayaran settlement
      upvotes_count: 0,
      extra_meta: {
        judul: sanitizedTitle,
        harga,
        whatsapp,
        kondisi,
        kategori_barang: sanitizedKategoriBarang,
        lokasi: sanitizedLokasi,
        status_barang: 'Tersedia',
        moderation_flags: effectiveModeration.flags,
        moderation_reason: effectiveModeration.reason,
        moderation_engine: effectiveModeration.engine,
        ...(effectiveBoosted
          ? {
              boost_duration_days: durationDays,
              boost_price: calculateMarketplaceBoostPrice(durationDays),
            }
          : {}),
      }
    });

    if (post.status === 'flagged') {
      await this.recordAiFlagAuditLog(post, effectiveModeration);
    }

    return post;
  }

  /**
   * Mengubah status postingan berbayar pending_payment menjadi postingan reguler gratis
   */
  static async publishRegular(postId: string, userId: string, authorStatus?: UserStatus): Promise<Post> {
    const post = await PostRepository.findById(postId);
    if (!post) {
      const err = new Error('Postingan tidak ditemukan') as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    if (post.user_id !== userId) {
      const err = new Error('Anda tidak memiliki akses untuk mengubah postingan ini') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }
    if (post.status !== 'pending_payment') {
      const err = new Error(
        'Hanya kiriman berstatus menunggu pembayaran (pending_payment) yang dapat diterbitkan sebagai kiriman reguler.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    const updated = await PostRepository.update(postId, {
      status: authorStatus === 'suspended' ? 'flagged' : 'approved',
      is_boosted: false,
      extra_meta: {
        is_superchat: false,
        boosted_at: null,
        boost_expires_at: null,
        ...(authorStatus === 'suspended'
          ? {
              moderation_flags: ['akun_dalam_pantauan'],
              moderation_reason: 'Akun dalam Mode Pantau Admin; kiriman masuk antrean moderasi.',
            }
          : {}),
      },
    });
    if (!updated) {
      throw new Error('Gagal memperbarui status postingan');
    }
    return updated;
  }

  /**
   * Membuat laporan barang hilang / ditemukan (Lost and Found)
   */
  static async createLostFound(input: {
    userId: string;
    authorStatus?: UserStatus;
    judul: string;
    deskripsi: string;
    tipeLaporan: 'hilang' | 'ditemukan';
    lokasi: string;
    whatsapp: string;
    mediaUrl?: string;
  }): Promise<Post> {
    const { userId, authorStatus, judul, deskripsi, tipeLaporan, lokasi, whatsapp, mediaUrl } = input;
    const aiModeration = await AiModerationService.evaluateText(
      `${judul}\n${deskripsi}\n${lokasi}`
    );
    const maskMode = aiModeration.isSafe ? 'partial' : 'full';
    const sanitizedTitle = sanitizeContent(judul, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;
    const sanitizedDesc = sanitizeContent(deskripsi, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;
    const sanitizedLokasi = sanitizeContent(lokasi, {
      mode: maskMode,
      extraNims: aiModeration.detectedNims,
    }).sanitizedText;

    const effectiveModeration = this.applySuspendedReviewOverride(aiModeration, authorStatus);

    const post = await PostRepository.create({
      user_id: userId,
      kategori: 'lost_found',
      teks_konten: sanitizedDesc,
      media_url: mediaUrl || null,
      ai_score: effectiveModeration.aiScore,
      status: effectiveModeration.isSafe ? 'approved' : 'flagged',
      is_boosted: false,
      upvotes_count: 0,
      extra_meta: {
        judul: sanitizedTitle,
        tipe_laporan: tipeLaporan,
        lokasi: sanitizedLokasi,
        whatsapp,
        is_resolved: false,
        moderation_flags: effectiveModeration.flags,
        moderation_reason: effectiveModeration.reason,
        moderation_engine: effectiveModeration.engine,
      }
    });

    if (post.status === 'flagged') {
      await this.recordAiFlagAuditLog(post, effectiveModeration);
    }

    return post;
  }

  /**
   * Menandai postingan selesai / terjual (resolve) — hanya pemilik atau admin
   */
  static async resolvePost(postId: string, userId: string, role?: string): Promise<Post | null> {
    const post = await PostRepository.findById(postId);
    if (!post) {
      return null;
    }

    if (post.user_id !== userId && role !== 'admin') {
      const err = new Error(
        'Hanya pemilik kiriman yang dapat menandai barang ini sudah terjual/selesai'
      ) as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }
    if (post.kategori !== 'marketplace' && post.kategori !== 'lost_found') {
      const err = new Error(
        'Hanya kiriman Marketplace atau Lost & Found yang dapat ditandai selesai.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    if (post.status !== 'approved') {
      const err = new Error(
        'Hanya kiriman yang sudah tayang (approved) yang dapat ditandai selesai/terjual.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    return PostRepository.update(postId, {
      status: 'resolved',
      is_boosted: false,
      extra_meta: {
        is_resolved: true,
        status_barang: post.kategori === 'marketplace' ? 'Terjual' : 'Selesai'
      }
    });
  }

  /**
   * Vote postingan (up/down)
   */
  static async votePost(
    postId: string,
    userId: string,
    type: 'up' | 'down'
  ): Promise<{ upvotes_count: number; user_vote: 'up' | 'down' | null }> {
    return PostRepository.vote(postId, userId, type);
  }

  /**
   * Menambahkan komentar (atau balasan) dengan sanitasi privasi & moderasi AI kontekstual
   */
  static async addComment(
    postId: string,
    userId: string,
    rawContent: string,
    parentId?: string | null,
    authorStatus?: UserStatus
  ): Promise<Comment> {
    if (authorStatus === 'suspended') {
      const err = new Error(
        'Akun Anda sedang dalam Mode Pantau (Flag) oleh Admin sehingga fitur komentar dinonaktifkan sementara hingga status akun dipulihkan.'
      ) as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }

    const post = await PostRepository.findById(postId);
    if (!post) {
      const err = new Error('Postingan tidak ditemukan') as Error & { statusCode?: number };
      err.statusCode = 404;
      throw err;
    }
    if (post.status !== 'approved') {
      const err = new Error(
        'Komentar hanya dapat dikirim pada kiriman yang sedang tayang.'
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    const cleanedContent = rawContent.replace(/^\[\[reply:[^\]]*\]\]\s*/i, '').trim();
    if (!cleanedContent) {
      const err = new Error('Komentar tidak boleh kosong') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }

    if (parentId) {
      const parentComment = await PostRepository.findCommentById(parentId, postId);
      if (!parentComment) {
        const err = new Error('Komentar yang dibalas tidak ditemukan pada postingan ini') as Error & {
          statusCode?: number;
        };
        err.statusCode = 404;
        throw err;
      }
    }

    const { sanitizedText } = sanitizeContent(cleanedContent);
    const moderation = await AiModerationService.evaluateText(sanitizedText);
    if (!moderation.isSafe) {
      throw new Error(
        `Komentar ditolak oleh AI Moderator: ${moderation.reason || 'Mengandung bahasa tidak pantas atau melanggar pedoman komunitas.'}`
      );
    }
    return PostRepository.addComment(postId, userId, sanitizedText, parentId || null);
  }

  /**
   * Mengambil daftar komentar
   */
  static async getComments(postId: string): Promise<Comment[]> {
    return PostRepository.getComments(postId);
  }

  /**
   * Melaporkan postingan oleh pengguna ke antrean moderasi admin
   */
  static async reportPost(input: {
    postId: string;
    reporterId: string;
    reporterEmail?: string;
    alasanKategori: ReportReasonCategory;
    detail?: string;
  }): Promise<{ post: Post; reportsCount: number; autoFlagged: boolean }> {
    const { postId, reporterId, reporterEmail, alasanKategori, detail } = input;

    const post = await PostRepository.findById(postId);
    if (!post) {
      throw new Error('Postingan tidak ditemukan');
    }
    if (!['approved', 'resolved', 'sold'].includes(post.status)) {
      throw new Error('Hanya kiriman publik yang sedang tayang yang dapat dilaporkan');
    }

    const reasonLabels: Record<ReportReasonCategory, string> = {
      doxxing: 'Doxxing / Data Pribadi',
      ujaran_kebencian: 'Ujaran Kebencian / Kasar',
      penipuan_spam: 'Spam / Indikasi Penipuan',
      konten_tidak_pantas: 'Konten Tidak Pantas',
      lainnya: 'Pelanggaran Pedoman Lainnya',
    };

    const meta = post.extra_meta || {};
    const reportedByIds = Array.isArray(meta.reported_by_ids)
      ? meta.reported_by_ids.map(String)
      : [];

    if (reportedByIds.includes(reporterId)) {
      throw new Error('Anda sudah melaporkan kiriman ini sebelumnya.');
    }

    const reasonLabel = reasonLabels[alasanKategori] || 'Pelanggaran Pedoman';
    const sanitizedDetail = detail?.trim() ? sanitizeContent(detail.trim()).sanitizedText : undefined;

    const newReport: PostUserReport = {
      user_id: reporterId,
      user_email: reporterEmail,
      reason_category: alasanKategori,
      reason_label: reasonLabel,
      ...(sanitizedDetail ? { detail: sanitizedDetail } : {}),
      created_at: new Date().toISOString(),
    };

    const existingReports = Array.isArray(meta.user_reports) ? meta.user_reports : [];
    const nextReports = [...existingReports, newReport];
    const nextReportedByIds = [...reportedByIds, reporterId];
    const nextCount = nextReports.length;
    const clearedCount = Math.max(0, Number(meta.reports_cleared_count || 0));
    const activeReportsCount = Math.max(0, nextCount - clearedCount);

    const existingFlags = Array.isArray(meta.moderation_flags)
      ? meta.moderation_flags.map(String)
      : [];
    const reportFlag = `Laporan Warga: ${reasonLabel}`;
    const nextFlags = existingFlags.includes(reportFlag)
      ? existingFlags
      : [...existingFlags, reportFlag];

    // Jika dilaporkan oleh >= 3 pengguna berbeda setelah tinjauan terakhir, otomatis tahan ('flagged')
    const autoFlagged = activeReportsCount >= 3 && ['approved', 'resolved', 'sold'].includes(post.status);
    const nextStatus: PostStatus = autoFlagged ? 'flagged' : post.status;

    const updatedPost = await PostRepository.update(postId, {
      status: nextStatus,
      extra_meta: {
        ...meta,
        reports_count: nextCount,
        reported_by_ids: nextReportedByIds,
        user_reports: nextReports,
        pending_report_review: true,
        moderation_flags: nextFlags,
      },
    });

    if (!updatedPost) {
      throw new Error('Gagal menyimpan laporan');
    }

    return {
      post: updatedPost,
      reportsCount: nextCount,
      autoFlagged,
    };
  }
}
