// =====================================================================
// POSTS ROUTES - MENFESSIN AJA
// =====================================================================

import { Hono } from 'hono';
import { PostController } from '../controllers/post.controller.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';

export const postsRouter = new Hono();

// Feed linimasa publik (optional auth untuk status vote)
postsRouter.get('/', optionalAuth, PostController.getPosts);

// Riwayat kiriman milik pengguna yang sedang login (semua kategori & status)
postsRouter.get('/me', requireAuth, PostController.getMyPosts);

// Evaluasi teks instan untuk pratinjau AI & Sanitasi Privasi (wajib login)
postsRouter.post('/preview-moderation', requireAuth, PostController.previewModeration);

// Kirim menfess (wajib login)
postsRouter.post('/menfess', requireAuth, PostController.createMenfess);

// Marketplace (wajib login)
postsRouter.post('/marketplace', requireAuth, PostController.createMarketplace);

// Lost and Found (wajib login)
postsRouter.post('/lost_found', requireAuth, PostController.createLostFound);

// Publikasikan sebagai reguler gratis jika membatalkan boost/superchat
postsRouter.post('/:id/publish-regular', requireAuth, PostController.publishRegular);

// Tandai selesai / terjual (resolve)
postsRouter.put('/:id/resolve', requireAuth, PostController.resolvePost);

// Hapus postingan (oleh pemilik atau admin)
postsRouter.delete('/:id', requireAuth, PostController.deletePost);

// Vote postingan (wajib login)
postsRouter.post('/:id/vote', requireAuth, PostController.votePost);

// Laporkan postingan melanggar aturan (wajib login)
postsRouter.post('/:id/report', requireAuth, PostController.reportPost);

// Komentar (optional auth untuk menandai is_self pada komentar pengguna sendiri)
postsRouter.get('/:id/comments', optionalAuth, PostController.getComments);
postsRouter.post('/:id/comments', requireAuth, PostController.createComment);
