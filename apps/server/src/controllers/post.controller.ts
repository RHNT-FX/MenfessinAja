// =====================================================================
// POST CONTROLLER - MENFESSIN AJA
// Menangani request HTTP untuk linimasa, kirim menfess, vote, & komentar
// =====================================================================

import { CreateCommentSchema, CreateMenfessSchema, ReportPostSchema } from '@menfessin-aja/shared';
import type { Context } from 'hono';
import { ENV } from '../config/env.js';
import { PostRepository } from '../repositories/post.repository.js';
import { PostService } from '../services/post.service.js';
import { TurnstileService } from '../services/turnstile.service.js';
import {
  serializeOwnPost,
  serializePublicComment,
  serializePublicPost,
} from '../utils/post-serializer.js';

async function verifyPostTurnstile(
  c: Context,
  body: Record<string, any>
): Promise<{ ok: true } | { ok: false; error: string }> {
  const token = typeof body?.turnstile_token === 'string' ? body.turnstile_token.trim() : '';

  if (ENV.NODE_ENV === 'test') {
    if (token === 'invalid-turnstile-token') {
      return { ok: false, error: 'Verifikasi anti-bot Cloudflare gagal atau token kedaluwarsa.' };
    }
    return { ok: true };
  }

  if (!token) {
    return {
      ok: false,
      error: 'Verifikasi anti-bot Cloudflare Turnstile wajib diselesaikan terlebih dahulu.'
    };
  }

  const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for');
  const isHuman = await TurnstileService.verify(token, clientIp);
  if (!isHuman) {
    return {
      ok: false,
      error: 'Verifikasi anti-bot Cloudflare gagal atau kedaluwarsa. Silakan verifikasi ulang.'
    };
  }

  return { ok: true };
}

export class PostController {
  /**
   * GET /api/posts
   * Mengambil daftar postingan publik (disanitasi tanpa user_id, email, atau data pelapor)
   */
  static async getPosts(c: Context) {
    try {
      const kategori = (c.req.query('kategori') as any) || 'menfess';
      const page = Math.max(1, Number(c.req.query('page')) || 1);
      const limit = Math.min(50, Math.max(1, Number(c.req.query('limit')) || 20));
      const search = c.req.query('search') || '';

      const user = c.get('user');
      const userId = user?.id;

      const result = await PostService.getPosts({
        kategori,
        page,
        limit,
        search,
        userId,
      });

      return c.json({
        success: true,
        data: {
          items: result.posts.map((p) => serializePublicPost(p, userId)),
          total: result.total,
          page,
          limit,
          has_more: page * limit < result.total,
        },
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memuat postingan' }, 500);
    }
  }

  /**
   * GET /api/posts/me
   * Mengambil daftar riwayat postingan milik akun yang sedang login saja
   */
  static async getMyPosts(c: Context) {
    try {
      const user = c.get('user');
      if (!user?.id) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const result = await PostService.getMyPosts(user.id);
      return c.json({
        success: true,
        data: {
          items: result.posts.map((p) => serializeOwnPost(p)),
          total: result.total,
        },
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memuat riwayat aktivitas' }, 500);
    }
  }

  /**
   * POST /api/posts/preview-moderation
   * Mengevaluasi teks secara instan untuk pratinjau sanitasi privasi & skor AI
   */
  static async previewModeration(c: Context) {
    try {
      const body = await c.req.json();
      const text = typeof body.teks_konten === 'string' ? body.teks_konten : '';

      const { sanitizeContent } = await import('../utils/sanitizer.js');
      const { AiModerationService } = await import('../services/ai-moderation.service.js');

      // Evaluasi konteks positif vs negatif pada teks asli terlebih dahulu
      const moderation = await AiModerationService.evaluateText(text);
      const maskMode = moderation.isSafe ? 'partial' : 'full';
      const sanitization = sanitizeContent(text, {
        mode: maskMode,
        extraNims: moderation.detectedNims,
      });

      return c.json({
        success: true,
        data: {
          originalText: text,
          sanitizedText: sanitization.sanitizedText,
          nimMaskedCount: sanitization.nimMaskedCount,
          phoneMaskedCount: sanitization.phoneMaskedCount,
          maskMode,
          aiScore: moderation.aiScore,
          isSafe: moderation.isSafe,
          status: moderation.status,
          flags: moderation.flags,
          reason: moderation.reason,
          engine: moderation.engine,
          model: moderation.model,
        },
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal mengevaluasi teks' }, 500);
    }
  }

  /**
   * POST /api/posts/menfess
   * Mengirim menfess anonim baru
   */
  static async createMenfess(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const body = await c.req.json();
      const turnstileCheck = await verifyPostTurnstile(c, body);
      if (!turnstileCheck.ok) {
        return c.json({ success: false, error: turnstileCheck.error }, 400);
      }

      const parseResult = CreateMenfessSchema.safeParse(body);
      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Input menfess tidak valid',
        }, 400);
      }

      const { teks_konten } = parseResult.data;
      const categoryPill = typeof body.category_pill === 'string' ? body.category_pill : 'Curhat';
      const isSuperchat = Boolean(body.is_superchat);
      const mediaUrl = typeof body.media_url === 'string' ? body.media_url : null;
      const clientAiHint =
        body.client_ai_hint && typeof body.client_ai_hint === 'object'
          ? body.client_ai_hint
          : undefined;

      const result = await PostService.createMenfess({
        userId: user.id,
        authorStatus: user.status,
        teksKonten: teks_konten,
        mediaUrl,
        categoryPill,
        isSuperchat,
        clientAiHint,
      });

      const moderationMeta = {
        aiScore: result.moderation.aiScore,
        isSafe: result.moderation.isSafe,
        status: result.moderation.status,
        flags: result.moderation.flags,
        reason: result.moderation.reason,
        engine: result.moderation.engine,
      };

      if (result.wasFlagged) {
        const isSuspendedReview = user.status === 'suspended';
        return c.json({
          success: true,
          flagged: true,
          suspended_review: isSuspendedReview,
          message: isSuspendedReview
            ? 'Akun Anda sedang dalam Mode Pantau (Flag) oleh Admin. Kiriman berhasil disimpan dan masuk antrean moderasi (Waiting) untuk ditinjau terlebih dahulu.'
            : 'Menfess Anda terdeteksi memerlukan moderasi dan sedang ditinjau oleh admin.',
          data: serializeOwnPost(result.post),
          sanitization: result.sanitization,
          moderation: moderationMeta,
        }, 202);
      }

      return c.json({
        success: true,
        flagged: false,
        message: 'Menfess berhasil dikirim dan ditayangkan!',
        data: serializeOwnPost(result.post),
        sanitization: result.sanitization,
        moderation: moderationMeta,
      }, 201);
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal mengirim menfess' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * POST /api/posts/marketplace
   * Pasang listing barang baru di Marketplace
   */
  static async createMarketplace(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const body = await c.req.json();
      const turnstileCheck = await verifyPostTurnstile(c, body);
      if (!turnstileCheck.ok) {
        return c.json({ success: false, error: turnstileCheck.error }, 400);
      }

      const judul = typeof body.judul === 'string' ? body.judul.trim() : '';
      const deskripsi = typeof body.deskripsi === 'string' ? body.deskripsi.trim() : '';
      const harga = Number(body.harga);
      const rawWa = typeof body.whatsapp === 'string' ? body.whatsapp.replace(/[^\d]/g, '') : '';

      if (judul.length < 3) {
        return c.json({ success: false, error: 'Judul barang minimal 3 karakter' }, 400);
      }
      if (deskripsi.length < 5) {
        return c.json({ success: false, error: 'Deskripsi barang minimal 5 karakter' }, 400);
      }
      if (!Number.isFinite(harga) || harga <= 0) {
        return c.json({ success: false, error: 'Harga barang harus berupa angka lebih dari 0' }, 400);
      }
      if (!/^(?:08|628)\d{8,12}$/.test(rawWa)) {
        return c.json(
          { success: false, error: 'Nomor WhatsApp wajib diisi (diawali 08 atau 628, 10–14 digit)' },
          400
        );
      }

      const post = await PostService.createMarketplace({
        userId: user.id,
        authorStatus: user.status,
        judul,
        deskripsi,
        harga,
        whatsapp: rawWa,
        kondisi: body.kondisi === 'baru' ? 'baru' : 'bekas',
        kategoriBarang: body.kategori_barang ? String(body.kategori_barang).trim() : 'Umum',
        lokasi: typeof body.lokasi === 'string' && body.lokasi.trim() ? body.lokasi.trim() : 'Sekitar kampus',
        mediaUrl: body.media_url,
        isBoosted: Boolean(body.is_boosted),
        boostDays: body.boost_days !== undefined ? Number(body.boost_days) : undefined,
      });

      if (post.status === 'flagged') {
        const isSuspendedReview = user.status === 'suspended';
        return c.json({
          success: true,
          flagged: true,
          suspended_review: isSuspendedReview,
          message: isSuspendedReview
            ? 'Akun Anda sedang dalam Mode Pantau (Flag) oleh Admin. Kiriman berhasil disimpan dan masuk antrean moderasi (Waiting) untuk ditinjau terlebih dahulu.'
            : 'Iklan barang Anda terdeteksi memerlukan peninjauan moderator sebelum ditayangkan.',
          data: serializeOwnPost(post)
        }, 202);
      }

      return c.json({
        success: true,
        flagged: false,
        message: 'Barang berhasil dipasang di marketplace!',
        data: serializeOwnPost(post)
      }, 201);
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal memasang barang' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * POST /api/posts/lost_found
   * Buat laporan barang hilang / ditemukan
   */
  static async createLostFound(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const body = await c.req.json();
      const turnstileCheck = await verifyPostTurnstile(c, body);
      if (!turnstileCheck.ok) {
        return c.json({ success: false, error: turnstileCheck.error }, 400);
      }

      if (!body.judul || !body.deskripsi || !body.lokasi) {
        return c.json({ success: false, error: 'Nama barang, lokasi, dan deskripsi wajib diisi' }, 400);
      }

      const cleanWa = String(body.whatsapp || '').replace(/\D/g, '');
      if (!cleanWa || (!/^08\d{8,12}$/.test(cleanWa) && !/^628\d{8,12}$/.test(cleanWa))) {
        return c.json(
          { success: false, error: 'Nomor WhatsApp aktif wajib diisi (diawali 08/628, 10-14 digit)' },
          400
        );
      }

      const post = await PostService.createLostFound({
        userId: user.id,
        authorStatus: user.status,
        judul: String(body.judul),
        deskripsi: String(body.deskripsi),
        tipeLaporan: body.tipe_laporan === 'hilang' ? 'hilang' : 'ditemukan',
        lokasi: String(body.lokasi),
        whatsapp: cleanWa,
        mediaUrl: body.media_url
      });

      if (post.status === 'flagged') {
        const isSuspendedReview = user.status === 'suspended';
        return c.json({
          success: true,
          flagged: true,
          suspended_review: isSuspendedReview,
          message: isSuspendedReview
            ? 'Akun Anda sedang dalam Mode Pantau (Flag) oleh Admin. Kiriman berhasil disimpan dan masuk antrean moderasi (Waiting) untuk ditinjau terlebih dahulu.'
            : 'Laporan Anda memerlukan peninjauan moderator sebelum ditayangkan.',
          data: serializeOwnPost(post)
        }, 202);
      }

      return c.json({
        success: true,
        flagged: false,
        message: 'Laporan berhasil dibuat!',
        data: serializeOwnPost(post)
      }, 201);
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal membuat laporan' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * POST /api/posts/:id/publish-regular
   * Mempublikasikan draf pending_payment menjadi postingan biasa tanpa biaya
   */
  static async publishRegular(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }
      const id = c.req.param('id') || '';
      const post = await PostService.publishRegular(id, String(user.id), user.status);
      return c.json({
        success: true,
        message: 'Postingan berhasil diterbitkan sebagai postingan reguler.',
        data: serializeOwnPost(post)
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal menerbitkan postingan' },
        err?.statusCode || 400
      );
    }
  }

  /**
   * PUT /api/posts/:id/resolve
   * Tandai barang terjual atau laporan selesai
   */
  static async resolvePost(c: Context) {
    try {
      const user = c.get('user');
      if (!user?.id) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const postId = c.req.param('id') || '';
      const updated = await PostService.resolvePost(postId, String(user.id), user.role);
      if (!updated) {
        return c.json({ success: false, error: 'Postingan tidak ditemukan' }, 404);
      }

      return c.json({
        success: true,
        message: 'Status postingan berhasil diperbarui menjadi selesai',
        data: serializeOwnPost(updated)
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal memperbarui status' },
        err?.statusCode || 500
      );
    }
  }

  /**
   * POST /api/posts/:id/vote
   * Memberikan upvote / downvote
   */
  static async votePost(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const postId = c.req.param('id') || '';
      const body = await c.req.json();
      const voteType = body.type === 'down' ? 'down' : 'up';

      const result = await PostService.votePost(postId, user.id, voteType);

      return c.json({
        success: true,
        message: 'Vote berhasil diperbarui',
        data: result,
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memproses vote' }, 400);
    }
  }

  /**
   * GET /api/posts/:id/comments
   * Mengambil komentar pada postingan
   */
  static async getComments(c: Context) {
    try {
      const postId = c.req.param('id') || '';
      const user = c.get('user');
      const post = await PostRepository.findById(postId);
      const isDeleted = post?.status === 'deleted';
      const isPublicStatus = post && ['approved', 'resolved', 'sold'].includes(post.status);
      const canView = Boolean(
        post &&
          (user?.role === 'admin' ||
            (!isDeleted && (isPublicStatus || (user?.id && post.user_id === user.id))))
      );
      if (!post || !canView) {
        return c.json({ success: false, error: 'Postingan tidak ditemukan' }, 404);
      }

      const comments = await PostService.getComments(postId);

      return c.json({
        success: true,
        data: comments.map((cm) => serializePublicComment(cm, postId, post.user_id, user?.id)),
      });
    } catch (err: any) {
      return c.json({ success: false, error: err.message || 'Gagal memuat komentar' }, 500);
    }
  }

  /**
   * POST /api/posts/:id/comments
   * Menambahkan komentar baru ke postingan
   */
  static async createComment(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }

      const postId = c.req.param('id') || '';
      const body = await c.req.json();
      const parseResult = CreateCommentSchema.safeParse(body);
      if (!parseResult.success) {
        return c.json({
          success: false,
          error: parseResult.error.errors[0]?.message || 'Isi komentar tidak valid',
        }, 400);
      }

      const comment = await PostService.addComment(
        postId,
        user.id,
        parseResult.data.isi_komentar,
        parseResult.data.parent_id ?? null,
        user.status
      );
      const post = await PostRepository.findById(postId);

      return c.json({
        success: true,
        message: 'Komentar berhasil ditambahkan',
        data: serializePublicComment(comment, postId, post?.user_id || null, user.id),
      }, 201);
    } catch (err: any) {
      const status = err.statusCode || (err.message?.includes('ditolak oleh AI') ? 422 : 500);
      return c.json({ success: false, error: err.message || 'Gagal menambahkan komentar' }, status);
    }
  }

  /**
   * DELETE /api/posts/:id
   * Menghapus postingan oleh pembuatnya atau admin
   */
  static async deletePost(c: Context) {
    try {
      const user = c.get('user');
      const postId = c.req.param('id');
      if (!user) {
        return c.json({ success: false, error: 'Otentikasi diperlukan' }, 401);
      }
      if (!postId) {
        return c.json({ success: false, error: 'ID postingan wajib disertakan' }, 400);
      }
      await PostService.deletePost(postId, user.id, user.role, user.email);
      return c.json({
        success: true,
        message: 'Postingan berhasil dihapus'
      });
    } catch (err: any) {
      return c.json(
        { success: false, error: err.message || 'Gagal menghapus postingan' },
        err?.statusCode || 400
      );
    }
  }

  /**
   * POST /api/posts/:id/report
   * Melaporkan kiriman menfess, marketplace, atau lost & found ke antrean moderator
   */
  static async reportPost(c: Context) {
    try {
      const user = c.get('user');
      if (!user) {
        return c.json({ success: false, error: 'Silakan login terlebih dahulu untuk melaporkan kiriman' }, 401);
      }

      const postId = c.req.param('id') || '';
      if (!postId) {
        return c.json({ success: false, error: 'ID postingan wajib disertakan' }, 400);
      }

      const body = await c.req.json().catch(() => ({}));
      const parseResult = ReportPostSchema.safeParse(body);
      if (!parseResult.success) {
        return c.json(
          {
            success: false,
            error: parseResult.error.errors[0]?.message || 'Data laporan tidak valid'
          },
          400
        );
      }

      const result = await PostService.reportPost({
        postId,
        reporterId: String(user.id),
        reporterEmail: user.email,
        alasanKategori: parseResult.data.alasan_kategori,
        detail: parseResult.data.detail
      });

      return c.json(
        {
          success: true,
          message: result.autoFlagged
            ? 'Laporan diterima! Kiriman otomatis ditahan sementara untuk ditinjau admin.'
            : 'Laporan berhasil dikirim! Tim moderator akan segera meninjau kiriman ini.',
          data: {
            post: serializePublicPost(result.post, String(user.id)),
            reportsCount: result.reportsCount,
            autoFlagged: result.autoFlagged,
          }
        },
        201
      );
    } catch (err: any) {
      const status = err.message?.includes('tidak ditemukan') ? 404 : 400;
      return c.json({ success: false, error: err.message || 'Gagal mengirim laporan' }, status);
    }
  }
}
