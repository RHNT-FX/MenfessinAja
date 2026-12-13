import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { PostRepository } from '../repositories/post.repository.js';
import { postsRouter } from '../routes/posts.routes.js';
import { AdminService } from '../services/admin.service.js';
import { AuthService } from '../services/auth.service.js';

describe('Sprint 2: Post & Menfess Feed Integration Tests (FR-001, FR-003, NFR-002)', () => {
  let app: Hono;
  let memberToken: string;

  beforeAll(async () => {
    app = new Hono();
    app.route('/api/posts', postsRouter);

    // Dapatkan token member
    const loginRes = await AuthService.login({
      email: 'student@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'valid-test-token',
    });
    memberToken = loginRes.token;
  });

  describe('GET /api/posts', () => {
    it('berhasil memuat feed menfess publik dan menampilkan postingan pinned di urutan teratas', async () => {
      const res = await app.request('/api/posts?kategori=menfess');
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.data.items)).toBe(true);
      expect(json.data.items.length).toBeGreaterThan(0);

      // Postingan pertama harus yang berstatus is_boosted (pinned/superchat)
      const firstPost = json.data.items[0];
      expect(firstPost.is_boosted).toBe(true);
    });
  });

  describe('POST /api/posts/menfess', () => {
    it('menolak pengiriman menfess jika belum login (401 Unauthorized)', async () => {
      const res = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teks_konten: 'Halo ini tes tanpa token' }),
      });

      expect(res.status).toBe(401);
    });

    it('berhasil mengirim menfess aman dan langsung berstatus approved (201 Created)', async () => {
      const res = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Semangat kawan-kawan yang besok presentasi tugas akhir di lab!',
          category_pill: 'Akademik',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.flagged).toBe(false);
      expect(json.data.status).toBe('approved');
      expect(json.data.ai_score).toBeLessThan(0.70);
    });

    it('otomatis menyamarkan NIM dan nomor HP dalam konten menfess (NFR-002)', async () => {
      const res = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Saya NIM 11241059 menemukan flashdisk, silakan hubungi 081234567890.',
          category_pill: 'Info kampus',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.teks_konten).toContain('11****59');
      expect(json.data.teks_konten).toContain('0812****90');
      expect(json.data.teks_konten).not.toContain('11241059');
      expect(json.data.teks_konten).not.toContain('081234567890');
    });

    it('menyensor penuh NIM singkatan ITK (1159) & nomor HP sekaligus menahan kiriman (flagged 202) jika konteksnya negatif/iseng', async () => {
      const res = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Si 1159 itu beban kelompok banget, spam aja nomornya 081234567890!',
          category_pill: 'Curhat',
        }),
      });

      expect(res.status).toBe(202);
      const json = await res.json();
      expect(json.flagged).toBe(true);
      expect(json.data.teks_konten).not.toContain('1159');
      expect(json.data.teks_konten).not.toContain('081234567890');
      expect(json.data.teks_konten).toContain('****');
      expect(json.data.teks_konten).toContain('************');
    });

    it('menahan menfess toxic/ancaman ke antrean moderasi dengan status flagged (202 Accepted)', async () => {
      const res = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Dasar bajingan bangsat lu dekan!',
          category_pill: 'Curhat',
        }),
      });

      expect(res.status).toBe(202);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.flagged).toBe(true);
      expect(json.data.status).toBe('flagged');
      expect(json.data.ai_score).toBeGreaterThanOrEqual(0.70);
    });
  });

  describe('POST /api/posts/:id/vote', () => {
    it('berhasil melakukan upvote pada postingan menfess', async () => {
      const initialPostId = '10000000-0000-0000-0000-000000000001';

      const res = await app.request(`/api/posts/${initialPostId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ type: 'up' }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.user_vote).toBe('up');
      expect(typeof json.data.upvotes_count).toBe('number');
    });
  });

  describe('Komentar Berutas (Comments)', () => {
    const postId = '10000000-0000-0000-0000-000000000001';
    let rootCommentId = '';
    let childReplyId = '';

    it('berhasil menambahkan komentar yang disanitasi', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Keren kak, kontak saya di 0852-1234-5678 ya!',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.isi_komentar).toContain('0852****78');
      expect(json.data.parent_id ?? null).toBeNull();
      rootCommentId = json.data.id;
    });

    it('berhasil membalas komentar utama (threaded reply)', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Setuju banget kak!',
          parent_id: rootCommentId,
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.parent_id).toBe(rootCommentId);
      childReplyId = json.data.id;
    });

    it('berhasil membalas balasan komentar lain (saling balas bertingkat)', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Iya sama-sama, semangat kuliahnya!',
          parent_id: childReplyId,
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.parent_id).toBe(childReplyId);
    });

    it('menolak balasan ke parent_id UUID yang tidak ada pada postingan (404)', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Balasan ke komentar fiktif',
          parent_id: '99999999-9999-4999-8999-999999999999',
        }),
      });

      expect(res.status).toBe(404);
    });

    it('menolak parent_id yang bukan format UUID valid (400)', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Balasan invalid',
          parent_id: 'bukan-uuid',
        }),
      });

      expect(res.status).toBe(400);
    });

    it('berhasil mengambil daftar komentar beserta relasi parent_id pada postingan', async () => {
      const res = await app.request(`/api/posts/${postId}/comments`);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.data)).toBe(true);
      expect(json.data.length).toBeGreaterThanOrEqual(3);
      expect(json.data.some((c: any) => c.id === childReplyId && c.parent_id === rootCommentId)).toBe(true);
    });

    it('menolak komentar yang mengandung link situs porno atau judi online (422)', async () => {
      const pornCommentRes = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Cek video lengkapnya di https://pornhub.com/watch?v=123',
        }),
      });
      expect(pornCommentRes.status).toBe(422);

      const judolCommentRes = await app.request(`/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          isi_komentar: 'Gabung situs slot gacor https://hokislot88.vip anti rungkad',
        }),
      });
      expect(judolCommentRes.status).toBe(422);
    });
  });

  describe('POST /api/posts/menfess Anti-Porn & Anti-Judol', () => {
    it('menahan kiriman menfess berisi link situs judol/porno menjadi flagged (202 Accepted)', async () => {
      const judolPostRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Promo maxwin slot88 daftar di https://hokislot88.vip sekarang!',
          category_pill: 'Curhat',
        }),
      });

      expect(judolPostRes.status).toBe(202);
      const judolJson = await judolPostRes.json();
      expect(judolJson.flagged).toBe(true);
      expect(judolJson.data.status).toBe('flagged');

      const pornPostRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Ada yang mau nonton bareng xnxx[.]com malam ini?',
          category_pill: 'Tanya',
        }),
      });

      expect(pornPostRes.status).toBe(202);
      const pornJson = await pornPostRes.json();
      expect(pornJson.flagged).toBe(true);
      expect(pornJson.data.status).toBe('flagged');
    });
  });

  describe('POST /api/posts/:id/report (Laporkan Kiriman)', () => {
    const targetPostId = '10000000-0000-0000-0000-000000000001';

    it('menolak pelaporan jika belum login (401 Unauthorized)', async () => {
      const res = await app.request(`/api/posts/${targetPostId}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alasan_kategori: 'doxxing' }),
      });
      expect(res.status).toBe(401);
    });

    it('berhasil melaporkan menfess dan memasukkannya ke antrean moderasi admin', async () => {
      const res = await app.request(`/api/posts/${targetPostId}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          alasan_kategori: 'doxxing',
          detail: 'Menyebarkan nomor 081234567890 tanpa izin',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.reportsCount).toBe(1);

      // Pastikan muncul di antrean moderasi Admin
      const queue = await AdminService.getFlaggedQueue();
      const inQueue = queue.find((p) => p.id === targetPostId);
      expect(inQueue).toBeDefined();
      expect(inQueue?.extra_meta?.reports_count).toBe(1);
      expect(inQueue?.extra_meta?.user_reports?.[0]?.detail).toContain('0812****90');
    });

    it('mencegah pengguna yang sama melaporkan kiriman yang sama berulang kali (400)', async () => {
      const dupRes = await app.request(`/api/posts/${targetPostId}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ alasan_kategori: 'penipuan_spam' }),
      });

      expect(dupRes.status).toBe(400);
      const json = await dupRes.json();
      expect(json.success).toBe(false);
    });

    it('GET /api/posts/me hanya mengembalikan riwayat kiriman milik akun yang sedang login (terisolasi antar akun)', async () => {
      const otherUserReg = await AuthService.register({
        email: `isolated_${Date.now()}@gmail.com`,
        password: 'passwordBaru123',
        turnstile_token: 'demo-turnstile-token',
      });

      // Akun baru yang belum pernah posting wajib memiliki riwayat kosong (tidak tercampur akun lain)
      const emptyRes = await app.request('/api/posts/me', {
        headers: { Authorization: `Bearer ${otherUserReg.token}` },
      });
      expect(emptyRes.status).toBe(200);
      const emptyJson = await emptyRes.json();
      expect(emptyJson.data.items).toHaveLength(0);

      // Saat akun baru membuat 1 menfess, hanya 1 menfess miliknya sendiri yang muncul
      await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${otherUserReg.token}`,
        },
        body: JSON.stringify({
          teks_konten: 'Ini menfess perdana dari akun baru yang terisolasi.',
          category_pill: 'Curhat',
        }),
      });

      const afterRes = await app.request('/api/posts/me', {
        headers: { Authorization: `Bearer ${otherUserReg.token}` },
      });
      const afterJson = await afterRes.json();
      expect(afterJson.data.items).toHaveLength(1);
      expect(afterJson.data.items[0].user_id).toBe(otherUserReg.user.id);
    });
  });

  describe('POST /api/posts/marketplace (Moderasi AI, Antrean Admin & Log Audit)', () => {
    it('menahan listing marketplace negatif/rancu ke Antrean Moderasi & Log Audit AI lalu bisa di-ACC Admin', async () => {
      const sampleWebpDataUrl = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

      const createRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Jual buku bekas bajingan',
          deskripsi: 'Kondisi bagus tapi jangan beli kalau bangsat',
          harga: 25000,
          kondisi: 'bekas',
          kategori_barang: 'Buku',
          whatsapp: '081234567890',
          lokasi: 'Perpustakaan ITK',
          media_url: sampleWebpDataUrl,
        }),
      });

      expect(createRes.status).toBe(202);
      const createJson = await createRes.json();
      expect(createJson.success).toBe(true);
      expect(createJson.flagged).toBe(true);
      expect(createJson.data.kategori).toBe('marketplace');
      expect(createJson.data.status).toBe('flagged');

      const flaggedPostId = createJson.data.id;

      // 1. Wajib muncul di Antrean Moderasi Admin dengan kategori marketplace
      const queue = await AdminService.getFlaggedQueue();
      const queuedItem = queue.find((p) => p.id === flaggedPostId);
      expect(queuedItem).toBeDefined();
      expect(queuedItem?.kategori).toBe('marketplace');

      // 2. Wajib tercatat otomatis di Log Audit (flagged_ai)
      const logsBefore = await AdminService.getAuditLogs();
      const aiLog = logsBefore.find(
        (l) => l.post_id === flaggedPostId && l.keputusan === 'flagged_ai'
      );
      expect(aiLog).toBeDefined();
      expect(aiLog?.admin_email).toBe('AI Moderator (Otomatis)');

      // 3. Admin melakukan ACC (approve) sehingga keluar dari antrean & tayang di Marketplace
      const modResult = await AdminService.moderatePost({
        adminId: '00000000-0000-0000-0000-000000000001',
        adminEmail: 'admin@menfessinaja.ac.id',
        postId: flaggedPostId,
        keputusan: 'approve',
        alasan: 'Lolos tinjauan admin marketplace',
      });
      expect(modResult.post.status).toBe('approved');

      const queueAfter = await AdminService.getFlaggedQueue();
      expect(queueAfter.find((p) => p.id === flaggedPostId)).toBeUndefined();

      const mktFeedRes = await app.request('/api/posts?kategori=marketplace');
      expect(mktFeedRes.status).toBe(200);
      const mktFeedJson = await mktFeedRes.json();
      expect(mktFeedJson.data.items.find((p: any) => p.id === flaggedPostId)).toBeDefined();
    });

    it('PUT /api/posts/:id/resolve hanya mengizinkan pemilik postingan menandai barang sudah terjual (403 untuk user lain)', async () => {
      // Buat listing marketplace bersih sebagai pemilik (memberToken)
      const createRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Kipas angin meja kos mulus',
          deskripsi: 'Dipakai 3 bulan saja, angin masih kencang dan tidak berisik.',
          harga: 85000,
          kondisi: 'bekas',
          kategori_barang: 'Barang Bekas',
          whatsapp: '081234567890',
          lokasi: 'Asrama ITK',
        }),
      });
      expect(createRes.status).toBe(201);
      const created = await createRes.json();
      const postId = created.data.id;

      // User lain mendaftar & mencoba menandai terjual -> wajib ditolak 403
      const intruder = await AuthService.register({
        email: `intruder_${Date.now()}@gmail.com`,
        password: 'passwordBaru123',
        turnstile_token: 'valid-test-token',
      });

      const forbiddenRes = await app.request(`/api/posts/${postId}/resolve`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${intruder.token}` },
      });
      expect(forbiddenRes.status).toBe(403);

      // Pemilik asli menandai sudah terjual -> 200 OK
      const ownerRes = await app.request(`/api/posts/${postId}/resolve`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(ownerRes.status).toBe(200);
      const ownerJson = await ownerRes.json();
      expect(ownerJson.success).toBe(true);
      expect(ownerJson.data.status).toBe('resolved');
      expect(ownerJson.data.extra_meta?.status_barang).toBe('Terjual');
    });
  });

  describe('POST /api/posts/lost_found (Nomor WA Wajib & Kontak Langsung)', () => {
    it('menolak laporan Lost & Found tanpa nomor WhatsApp yang valid (400 Bad Request)', async () => {
      const res = await app.request('/api/posts/lost_found', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Dompet cokelat tertinggal',
          lokasi: 'Kantin Gedung A',
          tipe_laporan: 'ditemukan',
          deskripsi: 'Ada stiker kampus di bagian dalam dompet',
        }),
      });

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.success).toBe(false);
    });

    it('berhasil membuat laporan Lost & Found dengan nomor WhatsApp valid (201 Created)', async () => {
      const res = await app.request('/api/posts/lost_found', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Flashdisk 32GB hitam',
          lokasi: 'Lab Komputer 2',
          tipe_laporan: 'hilang',
          deskripsi: 'Terakhir dipakai saat praktikum pagi, ada gantungan biru',
          whatsapp: '081234567890',
        }),
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.kategori).toBe('lost_found');
      expect(json.data.extra_meta?.whatsapp).toBe('081234567890');
    });
  });

  describe('Hardening Vote Persistence & Status Guards', () => {
    it('tidak menambah skor menjadi +1 saat membatalkan downvote pada kiriman berskor 0', async () => {
      const createRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Hari ini cuaca kampus cerah dan sejuk untuk belajar bersama.',
          category_pill: 'Curhat',
        }),
      });
      expect(createRes.status).toBe(201);
      const createdJson = await createRes.json();
      const postId = createdJson.data.id;
      expect(createdJson.data.upvotes_count).toBe(0);

      // 1. Downvote kiriman berskor 0 -> tetap 0
      const downRes = await app.request(`/api/posts/${postId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ type: 'down' }),
      });
      expect(downRes.status).toBe(200);
      const downJson = await downRes.json();
      expect(downJson.data.user_vote).toBe('down');
      expect(downJson.data.upvotes_count).toBe(0);

      // 2. Undo downvote -> skor wajib tetap 0, bukan 1
      const undoRes = await app.request(`/api/posts/${postId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ type: 'down' }),
      });
      expect(undoRes.status).toBe(200);
      const undoJson = await undoRes.json();
      expect(undoJson.data.user_vote).toBeNull();
      expect(undoJson.data.upvotes_count).toBe(0);
    });

    it('menolak vote pada postingan yang masih berstatus flagged (400 Bad Request)', async () => {
      const flagRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Dasar bajingan bangsat menyebalkan sekali!',
          category_pill: 'Curhat',
        }),
      });
      expect(flagRes.status).toBe(202);
      const flagJson = await flagRes.json();
      const flaggedId = flagJson.data.id;

      const voteRes = await app.request(`/api/posts/${flaggedId}/vote`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ type: 'up' }),
      });
      expect(voteRes.status).toBe(400);
    });
  });

  describe('Security & Anonymity Hardening (Batch 1)', () => {
    it('menyembunyikan user_id, email penulis, dan metadata pelapor pada endpoint publik GET /api/posts & komentar', async () => {
      const feedRes = await app.request('/api/posts?kategori=menfess', {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(feedRes.status).toBe(200);
      const feedJson = await feedRes.json();
      expect(feedJson.data.items.length).toBeGreaterThan(0);

      for (const item of feedJson.data.items) {
        expect(item.user_id).toBeUndefined();
        expect(item.author_email).toBeUndefined();
        expect(item.users).toBeUndefined();
        expect(item.extra_meta?.user_reports).toBeUndefined();
        expect(item.extra_meta?.reported_by_ids).toBeUndefined();
        expect(typeof item.is_owner).toBe('boolean');
      }

      const commentsRes = await app.request('/api/posts/10000000-0000-0000-0000-000000000001/comments', {
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(commentsRes.status).toBe(200);
      const commentsJson = await commentsRes.json();
      if (commentsJson.data.length > 0) {
        const cm = commentsJson.data[0];
        expect(cm.user_id).toBeUndefined();
        expect(typeof cm.author_key).toBe('string');
        expect(typeof cm.is_op).toBe('boolean');
        expect(typeof cm.is_self).toBe('boolean');
      }
    });

    it('mewajibkan login pada POST /api/posts/preview-moderation (401)', async () => {
      const res = await app.request('/api/posts/preview-moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teks_konten: 'Tes evaluasi AI tanpa login' }),
      });
      expect(res.status).toBe(401);
    });

    it('mencegah bypass moderasi lewat publish-regular, deletePost, dan resolve pada kiriman flagged', async () => {
      const flagRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Dasar bajingan bangsat lu!',
          category_pill: 'Curhat',
        }),
      });
      expect(flagRes.status).toBe(202);
      const flaggedPostId = (await flagRes.json()).data.id;

      // Tidak bisa di-approve sendiri lewat publish-regular (400)
      const publishRes = await app.request(`/api/posts/${flaggedPostId}/publish-regular`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(publishRes.status).toBe(400);

      // Penulis tidak bisa menghapus jejak kiriman yang sedang flagged (403)
      const delRes = await app.request(`/api/posts/${flaggedPostId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(delRes.status).toBe(403);

      // Marketplace yang flagged tidak bisa di-resolve (400)
      const flagMkt = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Laptop bajingan murahan',
          deskripsi: 'Deskripsi mengandung makian bangsat',
          harga: 1000000,
          whatsapp: '081234567890',
        }),
      });
      expect(flagMkt.status).toBe(202);
      const flaggedMktId = (await flagMkt.json()).data.id;

      const resolveRes = await app.request(`/api/posts/${flaggedMktId}/resolve`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(resolveRes.status).toBe(400);
    });

    it('menolak media SVG data URL dan javascript: URL untuk mencegah Stored XSS (400)', async () => {
      const svgPayload = `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`;
      const svgRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Postingan uji lampiran SVG berbahaya',
          media_url: svgPayload,
        }),
      });
      expect(svgRes.status).toBe(400);

      const jsUrlRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Postingan uji URL javascript berbahaya',
          media_url: 'javascript:alert(document.cookie)',
        }),
      });
      expect(jsUrlRes.status).toBe(400);
    });
  });

  describe('Feed Resolved Visibility Regressions (Batch 2)', () => {
    it('tetap menampilkan kiriman Marketplace (Terjual) & Lost Found (Selesai) di feed publik setelah di-resolve', async () => {
      const mktCreate = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Sepeda Lipat Terjual Test',
          deskripsi: 'Kondisi bagus terawat siap pakai',
          harga: 750000,
          whatsapp: '081234567890',
        }),
      });
      expect(mktCreate.status).toBe(201);
      const mktId = (await mktCreate.json()).data.id;

      const mktResolve = await app.request(`/api/posts/${mktId}/resolve`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(mktResolve.status).toBe(200);

      const mktFeed = await app.request('/api/posts?kategori=marketplace&limit=50');
      expect(mktFeed.status).toBe(200);
      const mktItems = (await mktFeed.json()).data.items;
      const resolvedMkt = mktItems.find((p: any) => p.id === mktId);
      expect(resolvedMkt).toBeDefined();
      expect(resolvedMkt.status).toBe('resolved');

      const lfCreate = await app.request('/api/posts/lost_found', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Tumbler Biru Ditemukan',
          lokasi: 'Gedung B',
          tipe_laporan: 'ditemukan',
          deskripsi: 'Sudah dikembalikan ke pemiliknya',
          whatsapp: '081234567890',
        }),
      });
      expect(lfCreate.status).toBe(201);
      const lfId = (await lfCreate.json()).data.id;

      const lfResolve = await app.request(`/api/posts/${lfId}/resolve`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(lfResolve.status).toBe(200);

      const lfFeed = await app.request('/api/posts?kategori=lost_found&limit=50');
      expect(lfFeed.status).toBe(200);
      const lfItems = (await lfFeed.json()).data.items;
      const resolvedLf = lfItems.find((p: any) => p.id === lfId);
      expect(resolvedLf).toBeDefined();
      expect(resolvedLf.status).toBe('resolved');
    });
  });

  describe('Security & Moderation Regression Hardening (Batch 4)', () => {
    it('POST /api/posts/:id/report menyembunyikan user_id penulis dan email pelapor serta menutup komentar pada kiriman flagged', async () => {
      const targetCreate = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Kiriman menfess bersih untuk uji laporan warga tanpa bocor PII.',
          category_pill: 'Curhat',
        }),
      });
      expect(targetCreate.status).toBe(201);
      const targetId = (await targetCreate.json()).data.id;

      const reportRes = await app.request(`/api/posts/${targetId}/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          alasan_kategori: 'ujaran_kebencian',
          detail: 'Laporan uji privasi',
        }),
      });
      expect(reportRes.status).toBe(201);
      const reportJson = await reportRes.json();
      expect(reportJson.data.post.user_id).toBeUndefined();
      expect(reportJson.data.post.author_email).toBeUndefined();
      expect(reportJson.data.post.extra_meta?.user_reports).toBeUndefined();
      expect(reportJson.data.post.extra_meta?.reported_by_ids).toBeUndefined();
      expect(reportJson.data.post.has_reported).toBe(true);

      // Buat kiriman flagged -> komentar GET (tamu/lain) dan POST wajib ditolak
      const flaggedRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          teks_konten: 'Dasar bajingan bangsat menyebalkan sekali!',
          category_pill: 'Curhat',
        }),
      });
      expect(flaggedRes.status).toBe(202);
      const flaggedId = (await flaggedRes.json()).data.id;

      const guestGetComments = await app.request(`/api/posts/${flaggedId}/comments`);
      expect(guestGetComments.status).toBe(404);

      const postCommentFlagged = await app.request(`/api/posts/${flaggedId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({ isi_komentar: 'Komentar di postingan flagged' }),
      });
      expect(postCommentFlagged.status).toBe(400);
    });

    it('Admin dapat menghapus draf pending_payment miliknya sendiri saat batal Superchat', async () => {
      const adminLogin = await AuthService.login({
        email: 'admin@menfessinaja.ac.id',
        password: 'password123',
        turnstile_token: 'valid-test-token',
      });

      const draftRes = await app.request('/api/posts/menfess', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminLogin.token}`,
        },
        body: JSON.stringify({
          teks_konten: 'Draf superchat milik admin yang akan dibatalkan.',
          category_pill: 'Info kampus',
          is_superchat: true,
        }),
      });
      expect(draftRes.status).toBe(201);
      const draftPost = (await draftRes.json()).data;
      expect(draftPost.status).toBe('pending_payment');

      const delDraftRes = await app.request(`/api/posts/${draftPost.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminLogin.token}` },
      });
      expect(delDraftRes.status).toBe(200);
      expect(await PostRepository.findById(draftPost.id)).toBeNull();
    });

    it('menolak harga negatif/NaN & WA tidak valid di Marketplace (400), serta menahan kata negatif/judol di metadata lokasi (202)', async () => {
      const negativePriceRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Keyboard Mekanikal Murah',
          deskripsi: 'Kondisi bagus masih mulus lengkap dengan kabel',
          harga: -50000,
          whatsapp: '081234567890',
        }),
      });
      expect(negativePriceRes.status).toBe(400);

      const nanPriceRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Keyboard Mekanikal Murah',
          deskripsi: 'Kondisi bagus masih mulus lengkap dengan kabel',
          harga: 'abc',
          whatsapp: '081234567890',
        }),
      });
      expect(nanPriceRes.status).toBe(400);

      const badWaRes = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Keyboard Mekanikal Murah',
          deskripsi: 'Kondisi bagus masih mulus lengkap dengan kabel',
          harga: 120000,
          whatsapp: 'not-a-phone',
        }),
      });
      expect(badWaRes.status).toBe(400);

      const toxicLokasiMkt = await app.request('/api/posts/marketplace', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Jual buku kuliah semester 3',
          deskripsi: 'Kondisi mulus bersih tanpa coretan pensil',
          harga: 40000,
          whatsapp: '081234567890',
          lokasi: 'Depan slot88.vip gacor bangsat',
        }),
      });
      expect(toxicLokasiMkt.status).toBe(202);
      expect((await toxicLokasiMkt.json()).flagged).toBe(true);

      const toxicLokasiLf = await app.request('/api/posts/lost_found', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`,
        },
        body: JSON.stringify({
          judul: 'Dompet hitam terjatuh',
          deskripsi: 'Ada kartu identitas di dalamnya, mohon hubungi segera',
          tipe_laporan: 'hilang',
          lokasi: 'Kantin situs slot88.vip gacor',
          whatsapp: '081234567890',
        }),
      });
      expect(toxicLokasiLf.status).toBe(202);
      expect((await toxicLokasiLf.json()).flagged).toBe(true);
    });
  });
});
