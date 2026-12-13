// =====================================================================
// ADMIN ROUTES - MENFESSIN AJA
// Rute khusus Administrator (SDD 1.2 & SRS FR-006, FR-007)
// =====================================================================

import { Hono } from 'hono';
import { AdminController } from '../controllers/admin.controller.js';
import { requireAdmin, requireAuth } from '../middlewares/auth.middleware.js';

export const adminRouter = new Hono();

// Seluruh rute admin wajib otentikasi JWT dan ber-role admin
adminRouter.use('*', requireAuth, requireAdmin);

// 1. Pantau Seluruh Postingan (Menfess, Marketplace, Lost & Found)
adminRouter.get('/posts', AdminController.getAllPosts);

// 2. Hapus Postingan Tertentu oleh Admin
adminRouter.delete('/posts/:id', AdminController.deletePost);

// 3. Antrean konten mencurigakan / flagged (kompatibilitas lama & versi 3 bucket waiting/approved/rejected)
adminRouter.get('/posts/flagged', AdminController.getFlaggedPosts);
adminRouter.get('/posts/queue', AdminController.getModerationQueue);

// 4. Aksi moderasi (Setujui / Tolak) & penulisan audit log
adminRouter.post('/posts/moderate', AdminController.moderatePost);

// 5. Log audit moderasi permanen
adminRouter.get('/logs', AdminController.getAuditLogs);

// 6. Manajemen Pengguna (Daftar, Flag/Suspend, Ban, Unban)
adminRouter.get('/users', AdminController.getAllUsers);
adminRouter.post('/users/flag', AdminController.flagUser);
adminRouter.post('/users/ban', AdminController.banUser);
adminRouter.post('/users/unban', AdminController.unbanUser);

// 7. Ringkasan metrik statistik dasbor
adminRouter.get('/stats', AdminController.getStats);
