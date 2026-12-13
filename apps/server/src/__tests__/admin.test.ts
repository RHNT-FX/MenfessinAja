import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { PostRepository } from '../repositories/post.repository.js';
import { adminRouter } from '../routes/admin.routes.js';
import { postsRouter } from '../routes/posts.routes.js';
import { AuthService } from '../services/auth.service.js';

describe('Sprint 5 / Admin Moderation Integration Tests (FR-006, FR-007, SDD 4.5, 4.8, 4.9)', () => {
  let app: Hono;
  let adminToken: string;
  let memberToken: string;
  let flaggedPostId: string;

  beforeAll(async () => {
    app = new Hono();
    app.route('/api/admin', adminRouter);
    app.route('/api/posts', postsRouter);

    // Login sebagai Admin
    const adminLogin = await AuthService.login({
      email: 'admin@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'valid-test-token',
    });
    adminToken = adminLogin.token;

    // Login sebagai Member
    const memberLogin = await AuthService.login({
      email: 'student@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'valid-test-token',
    });
    memberToken = memberLogin.token;

    // Buat post berstatus flagged untuk pengujian
    const testFlaggedPost = await PostRepository.create({
      user_id: memberLogin.user.id,
      kategori: 'menfess',
      teks_konten: 'Postingan toxic yang terdeteksi AI untuk diuji admin',
      media_url: null,
      ai_score: 0.88,
      status: 'flagged',
      is_boosted: false,
      upvotes_count: 0,
      extra_meta: {
        category_pill: 'Curhat',
        moderation_flags: ['profanity'],
      },
    });
    flaggedPostId = testFlaggedPost.id;
  });

  describe('Hak Akses Endpoint Admin', () => {
    it('menolak akses pengguna non-admin / member (403 Forbidden)', async () => {
      const res = await app.request('/api/admin/posts/flagged', {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(res.status).toBe(403);
    });

    it('mengizinkan akses akun ber-role admin (200 OK)', async () => {
      const res = await app.request('/api/admin/posts/flagged', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.data)).toBe(true);
      const found = json.data.find((p: any) => p.id === flaggedPostId);
      expect(found).toBeDefined();
    });
  });

  describe('Aksi Moderasi (Approve / Reject)', () => {
    it('berhasil menyetujui (approve) postingan dan mencatat audit log permanen', async () => {
      const res = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: flaggedPostId,
          keputusan: 'approve',
          alasan: 'Konteks percakapan aman setelah ditinjau manual',
        }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.post.status).toBe('approved');
      expect(json.data.log.keputusan).toBe('approve');

      // Verifikasi di repository bahwa status postingan berubah
      const updated = await PostRepository.findById(flaggedPostId);
      expect(updated?.status).toBe('approved');
    });

    it('memisahkan antrean moderasi menjadi waiting, approved (ACC), dan rejected serta membatasi hapus hanya untuk ACC', async () => {
      const waitingApprovePost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman menunggu untuk di-ACC admin test',
        media_url: null,
        ai_score: 0.78,
        status: 'flagged',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat', moderation_flags: ['innuendo_seksual'] },
      });

      const waitingRejectPost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman menunggu untuk di-Reject admin test',
        media_url: null,
        ai_score: 0.95,
        status: 'flagged',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat', moderation_flags: ['judol'] },
      });

      // 1. Kedua kiriman awalnya berada di waiting & belum boleh dihapus (400)
      const initialQueueRes = await app.request('/api/admin/posts/queue', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(initialQueueRes.status).toBe(200);
      const initialQueue = (await initialQueueRes.json()).data;
      expect(initialQueue.waiting.some((p: any) => p.id === waitingApprovePost.id)).toBe(true);
      expect(initialQueue.waiting.some((p: any) => p.id === waitingRejectPost.id)).toBe(true);

      const deleteWaitingRes = await app.request(`/api/admin/posts/${waitingRejectPost.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ alasan: 'Coba hapus saat masih waiting' }),
      });
      expect(deleteWaitingRes.status).toBe(400);

      // 2. ACC kiriman pertama -> hilang dari waiting, masuk approved
      const accRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: waitingApprovePost.id,
          keputusan: 'approve',
          alasan: 'Aman setelah dicek',
        }),
      });
      expect(accRes.status).toBe(200);

      // 3. Reject kiriman kedua -> hilang dari waiting, masuk rejected
      const rejectRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: waitingRejectPost.id,
          keputusan: 'reject',
          alasan: 'Promosi judol ditolak',
        }),
      });
      expect(rejectRes.status).toBe(200);

      const afterQueueRes = await app.request('/api/admin/posts/queue', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(afterQueueRes.status).toBe(200);
      const afterQueue = (await afterQueueRes.json()).data;

      expect(afterQueue.waiting.some((p: any) => p.id === waitingApprovePost.id)).toBe(false);
      expect(afterQueue.waiting.some((p: any) => p.id === waitingRejectPost.id)).toBe(false);
      expect(afterQueue.approved.some((p: any) => p.id === waitingApprovePost.id)).toBe(true);
      expect(afterQueue.rejected.some((p: any) => p.id === waitingRejectPost.id)).toBe(true);

      // 4. Kiriman rejected TETAP tidak boleh dihapus (400), sedangkan kiriman ACC boleh dihapus (200)
      const deleteRejectedRes = await app.request(`/api/admin/posts/${waitingRejectPost.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ alasan: 'Coba hapus yang sudah rejected' }),
      });
      expect(deleteRejectedRes.status).toBe(400);

      const deleteApprovedRes = await app.request(`/api/admin/posts/${waitingApprovePost.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ alasan: 'Hapus kiriman ACC' }),
      });
      expect(deleteApprovedRes.status).toBe(200);
    });

    it('berhasil mengambil riwayat log audit moderasi', async () => {
      const res = await app.request('/api/admin/logs', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.length).toBeGreaterThan(0);
      expect(json.data[0].admin_email).toBe('admin@menfessinaja.ac.id');
    });
  });

  describe('Pemblokiran Pengguna (User Ban)', () => {
    it('admin dapat memblokir pengguna pelanggar dan menolak login selanjutnya', async () => {
      // Daftarkan akun baru khusus untuk di-ban
      const newUserRes = await AuthService.register({
        email: 'baduser@menfessinaja.ac.id',
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });

      // Eksekusi Ban oleh Admin
      const banRes = await app.request('/api/admin/users/ban', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          user_id: newUserRes.user.id,
          alasan: 'Pelanggaran berulang ujaran kebencian',
        }),
      });

      expect(banRes.status).toBe(200);
      const banJson = await banRes.json();
      expect(banJson.success).toBe(true);
      expect(banJson.data.status).toBe('banned');
      expect(banJson.data.password_hash).toBeUndefined();

      // Akun yang sudah banned tidak boleh bisa diturunkan statusnya via flag (400)
      const downgradeRes = await app.request('/api/admin/users/flag', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          user_id: newUserRes.user.id,
          alasan: 'Coba flag akun yang sudah diban',
        }),
      });
      expect(downgradeRes.status).toBe(400);

      // Verifikasi user yang diblokir tidak bisa login lagi
      await expect(
        AuthService.login({
          email: 'baduser@menfessinaja.ac.id',
          password: 'password123',
          turnstile_token: 'valid-test-token',
        })
      ).rejects.toThrow(/diblokir/);
    });
  });

  describe('Mode Pantau / Soft Restriction untuk Akun Flagged (suspended)', () => {
    it('menahan semua kiriman baru ke antrean Waiting dan menonaktifkan komentar sementara hingga akun dipulihkan', async () => {
      const watchEmail = `watched_${Date.now()}@menfessinaja.ac.id`;
      const regRes = await AuthService.register({
        email: watchEmail,
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });
      const watchedUserId = regRes.user.id;

      // 1. Admin memberi Flag (suspended) ke akun
      const flagRes = await app.request('/api/admin/users/flag', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          user_id: watchedUserId,
          alasan: 'Konten mencurigakan berulang',
        }),
      });
      expect(flagRes.status).toBe(200);
      const flagJson = await flagRes.json();
      expect(flagJson.data.status).toBe('suspended');
      expect(flagJson.data.password_hash).toBeUndefined();

      // 2. Akun dalam Mode Pantau tetap bisa login & membaca linimasa
      const watchedLogin = await AuthService.login({
        email: watchEmail,
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });
      expect(watchedLogin.user.status).toBe('suspended');
      const watchedToken = watchedLogin.token;

      // 3. Menfess, Marketplace, & Lost & Found yang bersih sekalipun otomatis ditahan ('flagged' -> Waiting)
      const menfessRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${watchedToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Selamat pagi teman-teman kampus semangat UTS hari ini!',
          category_pill: 'Curhat',
          is_superchat: true,
        }),
      });
      expect(menfessRes.status).toBe(202);
      const menfessJson = await menfessRes.json();
      expect(menfessJson.flagged).toBe(true);
      expect(menfessJson.suspended_review).toBe(true);
      expect(menfessJson.data.status).toBe('flagged');
      expect(menfessJson.data.extra_meta.moderation_flags).toContain('akun_dalam_pantauan');

      const marketRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${watchedToken}`,
        },
        body: JSON.stringify({
          judul: 'Buku Algoritma Pemrograman',
          deskripsi: 'Kondisi bagus masih rapi banget untuk semester awal',
          harga: 45000,
          whatsapp: '081234567890',
        }),
      });
      expect(marketRes.status).toBe(202);
      const marketJson = await marketRes.json();
      expect(marketJson.flagged).toBe(true);
      expect(marketJson.suspended_review).toBe(true);
      expect(marketJson.data.status).toBe('flagged');

      const lfRes = await app.request('/api/posts/lost_found', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${watchedToken}`,
        },
        body: JSON.stringify({
          judul: 'Botol Minum Biru',
          deskripsi: 'Tertinggal di ruang kelas gedung E lantai 2 tadi pagi',
          tipe_laporan: 'hilang',
          lokasi: 'Gedung E Lt 2',
          whatsapp: '081234567890',
        }),
      });
      expect(lfRes.status).toBe(202);
      const lfJson = await lfRes.json();
      expect(lfJson.flagged).toBe(true);
      expect(lfJson.suspended_review).toBe(true);
      expect(lfJson.data.status).toBe('flagged');

      // Ketiganya muncul di bucket Waiting antrean moderasi admin
      const queueRes = await app.request('/api/admin/posts/queue', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const queueData = (await queueRes.json()).data;
      expect(queueData.waiting.some((p: any) => p.id === menfessJson.data.id)).toBe(true);
      expect(queueData.waiting.some((p: any) => p.id === marketJson.data.id)).toBe(true);
      expect(queueData.waiting.some((p: any) => p.id === lfJson.data.id)).toBe(true);

      // 4. Komentar oleh akun suspended ditolak 403
      const commentRes = await app.request('/api/posts/10000000-0000-0000-0000-000000000001/comments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${watchedToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Halo izin komentar ya',
        }),
      });
      expect(commentRes.status).toBe(403);

      // 5. Setelah Admin memulihkan akun (unban), user bisa langsung tayang menfess & komentar normal
      const restoreRes = await app.request('/api/admin/users/unban', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ user_id: watchedUserId }),
      });
      expect(restoreRes.status).toBe(200);
      const restoreJson = await restoreRes.json();
      expect(restoreJson.data.status).toBe('active');
      expect(restoreJson.data.password_hash).toBeUndefined();

      const restoredPostRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${watchedToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Terima kasih admin, semangat kuliah semuanya!',
          category_pill: 'Curhat',
        }),
      });
      expect(restoredPostRes.status).toBe(201);
      expect((await restoredPostRes.json()).data.status).toBe('approved');

      const restoredCommentRes = await app.request(
        '/api/posts/10000000-0000-0000-0000-000000000001/comments',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${watchedToken}`,
          },
          body: JSON.stringify({
            isi_komentar: 'Sekarang komentar sudah aktif lagi!',
          }),
        }
      );
      expect(restoredCommentRes.status).toBe(201);
    });

    it('mendukung filter status=waiting pada GET /api/admin/posts untuk kiriman flagged dan laporan warga tertunda', async () => {
      const flaggedMenfess = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman flagged waiting filter test',
        media_url: null,
        ai_score: 0.72,
        status: 'flagged',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const reportedMarket = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'marketplace',
        teks_konten: 'Barang marketplace dilaporkan warga waiting filter test',
        media_url: null,
        ai_score: 0.1,
        status: 'approved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: {
          judul: 'Lapak Terlapor',
          harga: 50000,
          pending_report_review: true,
          reports_count: 1,
        },
      });

      const cleanApproved = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman bersih aman tanpa laporan',
        media_url: null,
        ai_score: 0.05,
        status: 'approved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const rejectedPost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman sudah ditolak',
        media_url: null,
        ai_score: 0.9,
        status: 'rejected',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const allWaitingRes = await app.request(
        '/api/admin/posts?kategori=all&status=waiting&limit=100',
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      expect(allWaitingRes.status).toBe(200);
      const allWaitingJson = await allWaitingRes.json();
      expect(allWaitingJson.success).toBe(true);
      const allIds = allWaitingJson.data.posts.map((p: any) => p.id);
      expect(allIds).toContain(flaggedMenfess.id);
      expect(allIds).toContain(reportedMarket.id);
      expect(allIds).not.toContain(cleanApproved.id);
      expect(allIds).not.toContain(rejectedPost.id);

      const marketWaitingRes = await app.request(
        '/api/admin/posts?kategori=marketplace&status=waiting&limit=100',
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      expect(marketWaitingRes.status).toBe(200);
      const marketWaitingJson = await marketWaitingRes.json();
      const marketIds = marketWaitingJson.data.posts.map((p: any) => p.id);
      expect(marketIds).toContain(reportedMarket.id);
      expect(marketIds).not.toContain(flaggedMenfess.id);
    });

    it('mempertahankan status resolved saat laporan di-ACC, membersihkan boost saat reject, melarang moderasi pending_payment, mencegah pemilik hapus laporan tertunda, & mereset baseline laporan', async () => {
      // 1. ACC laporan warga pada post berstatus resolved wajib tetap resolved
      const resolvedPost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'marketplace',
        teks_konten: 'Laptop terjual dengan laporan warga',
        media_url: null,
        ai_score: 0.05,
        status: 'resolved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: {
          judul: 'Laptop Terjual',
          harga: 3000000,
          pending_report_review: true,
          reports_count: 1,
          user_reports: [
            {
              user_id: 'reporter-1',
              reason_category: 'penipuan_spam',
              reason_label: 'Spam / Indikasi Penipuan',
              created_at: new Date().toISOString(),
            },
          ],
        },
      });

      const accResolvedRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: resolvedPost.id,
          keputusan: 'approve',
          alasan: 'Laporan tidak terbukti, barang memang sudah terjual',
        }),
      });
      expect(accResolvedRes.status).toBe(200);
      expect((await accResolvedRes.json()).data.post.status).toBe('resolved');

      // 2. Reject pada post boosted wajib mematikan is_boosted = false
      const boostedFlagged = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Superchat terlapor yang akan ditolak',
        media_url: null,
        ai_score: 0.85,
        status: 'flagged',
        is_boosted: true,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });
      const rejBoostRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: boostedFlagged.id,
          keputusan: 'reject',
          alasan: 'Melanggar ketentuan',
        }),
      });
      expect(rejBoostRes.status).toBe(200);
      const rejBoostJson = await rejBoostRes.json();
      expect(rejBoostJson.data.post.status).toBe('rejected');
      expect(rejBoostJson.data.post.is_boosted).toBe(false);

      // 3. Moderasi draf pending_payment wajib ditolak (400)
      const draftPost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Draf belum bayar QRIS',
        media_url: null,
        ai_score: 0.02,
        status: 'pending_payment',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat', is_superchat: true },
      });
      const modDraftRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: draftPost.id,
          keputusan: 'approve',
          alasan: 'Coba ACC draf belum lunas',
        }),
      });
      expect(modDraftRes.status).toBe(400);

      // 4. Pemilik tidak bisa menghapus kiriman saat masih punya laporan warga tertunda (403)
      //    dan setelah Admin ACC, 1 laporan baru tidak langsung memicu auto-flag
      const targetPost = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Menfess sehat yang dilaporkan secara tidak adil',
        media_url: null,
        ai_score: 0.04,
        status: 'approved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const u1 = await AuthService.register({
        email: `rep1_${Date.now()}@gmail.com`,
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });
      const u2 = await AuthService.register({
        email: `rep2_${Date.now()}@gmail.com`,
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });
      const u3 = await AuthService.register({
        email: `rep3_${Date.now()}@gmail.com`,
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });

      for (const tok of [u1.token, u2.token]) {
        const repRes = await app.request(`/api/posts/${targetPost.id}/report`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${tok}`,
          },
          body: JSON.stringify({ alasan_kategori: 'lainnya', detail: 'Laporan uji' }),
        });
        expect(repRes.status).toBe(201);
      }

      const ownerDelDuringReport = await app.request(`/api/posts/${targetPost.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(ownerDelDuringReport.status).toBe(403);

      const clearReportsRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: targetPost.id,
          keputusan: 'approve',
          alasan: 'Laporan sebelumnya aman',
        }),
      });
      expect(clearReportsRes.status).toBe(200);

      const singleNewReport = await app.request(`/api/posts/${targetPost.id}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${u3.token}`,
        },
        body: JSON.stringify({ alasan_kategori: 'lainnya', detail: 'Laporan baru ke-3 historis' }),
      });
      expect(singleNewReport.status).toBe(201);
      const singleNewJson = await singleNewReport.json();
      expect(singleNewJson.data.autoFlagged).toBe(false);
      expect((await PostRepository.findById(targetPost.id))?.status).toBe('approved');
    });

    it('soft-delete memindahkan kiriman yang dihapus Admin atau Pemilik ke status=deleted (Terhapus) dan mengecualikannya dari Semua & linimasa', async () => {
      const adminTarget = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman ACC yang akan dihapus admin ke kategori Terhapus',
        media_url: null,
        ai_score: 0.05,
        status: 'approved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const delAdminRes = await app.request(`/api/admin/posts/${adminTarget.id}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ alasan: 'Soft delete admin test' }),
      });
      expect(delAdminRes.status).toBe(200);

      // Tidak muncul di status=all maupun feed publik, tetapi muncul di status=deleted
      const allPostsRes = await app.request('/api/admin/posts?kategori=all&status=all&limit=100', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(allPostsRes.status).toBe(200);
      const allPostsIds = (await allPostsRes.json()).data.posts.map((p: any) => p.id);
      expect(allPostsIds).not.toContain(adminTarget.id);

      const publicRes = await app.request('/api/posts?kategori=menfess&limit=100');
      expect(publicRes.status).toBe(200);
      const publicIds = (await publicRes.json()).data.items.map((p: any) => p.id);
      expect(publicIds).not.toContain(adminTarget.id);

      const deletedRes = await app.request('/api/admin/posts?kategori=all&status=deleted&limit=100', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(deletedRes.status).toBe(200);
      const deletedPosts = (await deletedRes.json()).data.posts;
      const adminDeletedEntry = deletedPosts.find((p: any) => p.id === adminTarget.id);
      expect(adminDeletedEntry).toBeDefined();
      expect(adminDeletedEntry.status).toBe('deleted');
      expect(adminDeletedEntry.extra_meta?.deleted_by).toBe('admin');

      // Tidak dapat dihapus ulang maupun dimoderasi ulang
      const reDeleteRes = await app.request(`/api/admin/posts/${adminTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(reDeleteRes.status).toBe(400);

      const reModerateRes = await app.request('/api/admin/posts/moderate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          post_id: adminTarget.id,
          keputusan: 'approve',
          alasan: 'Coba moderasi kiriman terhapus',
        }),
      });
      expect(reModerateRes.status).toBe(400);

      // Soft-delete oleh pemilik kiriman juga masuk ke status=deleted dan hilang dari GET /api/posts/me
      const ownerTarget = await PostRepository.create({
        user_id: '00000000-0000-0000-0000-000000000002',
        kategori: 'menfess',
        teks_konten: 'Kiriman ACC pemilik yang dihapus mandiri',
        media_url: null,
        ai_score: 0.04,
        status: 'approved',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat' },
      });

      const delOwnerRes = await app.request(`/api/posts/${ownerTarget.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(delOwnerRes.status).toBe(200);

      const publicAfterOwnerRes = await app.request('/api/posts?kategori=menfess&limit=100');
      const publicAfterOwnerIds = (await publicAfterOwnerRes.json()).data.items.map((p: any) => p.id);
      expect(publicAfterOwnerIds).not.toContain(ownerTarget.id);

      const myPostsRes = await app.request('/api/posts/me', {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(myPostsRes.status).toBe(200);
      const myPostIds = (await myPostsRes.json()).data.items.map((p: any) => p.id);
      expect(myPostIds).not.toContain(ownerTarget.id);

      const deletedAfterOwnerRes = await app.request(
        '/api/admin/posts?kategori=all&status=deleted&limit=100',
        { headers: { Authorization: `Bearer ${adminToken}` } }
      );
      const deletedAfterOwnerPosts = (await deletedAfterOwnerRes.json()).data.posts;
      const ownerDeletedEntry = deletedAfterOwnerPosts.find((p: any) => p.id === ownerTarget.id);
      expect(ownerDeletedEntry).toBeDefined();
      expect(ownerDeletedEntry.status).toBe('deleted');
      expect(ownerDeletedEntry.extra_meta?.deleted_by).toBe('owner');
    });
  });
});
