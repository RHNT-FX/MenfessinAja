// =====================================================================
// SPRINT 4: TRANSACTION & MIDTRANS QRIS INTEGRATION TESTS
// Memverifikasi FR-004, FR-005, NFR-003, dan SDD 4.4
// =====================================================================

import {
  calculateMarketplaceBoostPrice,
  DAY_MS
} from '@menfessin-aja/shared';
import { Hono } from 'hono';
import { beforeAll, describe, expect, it } from 'vitest';
import { ENV } from '../config/env.js';
import { PostRepository } from '../repositories/post.repository.js';
import { TransactionRepository } from '../repositories/transaction.repository.js';
import { postsRouter } from '../routes/posts.routes.js';
import { transactionsRouter } from '../routes/transactions.routes.js';
import { AuthService } from '../services/auth.service.js';
import { generateMidtransSignature, verifyMidtransSignature } from '../utils/midtrans.js';

describe('Sprint 4: Midtrans Snap QRIS & Monetization Tests (FR-004, FR-005, SDD 4.4)', () => {
  let app: Hono;
  let memberToken: string;
  let adminToken: string;
  let memberUser: any;
  let testPost: any;

  beforeAll(async () => {
    app = new Hono();
    app.route('/api/transactions', transactionsRouter);

    // Login sebagai member untuk mendapatkan token JWT
    const loginRes = await AuthService.login({
      email: 'student@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'valid-test-token'
    });
    memberToken = loginRes.token;
    memberUser = loginRes.user;

    // Login sebagai admin untuk menguji riwayat transaksi admin
    const adminLoginRes = await AuthService.login({
      email: 'admin@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'valid-test-token'
    });
    adminToken = adminLoginRes.token;

    // Buat satu postingan uji untuk ditautkan dengan transaksi
    testPost = await PostRepository.create({
      user_id: memberUser.id,
      kategori: 'menfess',
      teks_konten: 'Postingan untuk uji coba Superchat Midtrans QRIS',
      status: 'approved',
      ai_score: 0.05,
      is_boosted: false,
      upvotes_count: 0
    });
  });

  describe('1. Algoritma Kriptografi Signature SHA512 Midtrans', () => {
    it('berhasil memverifikasi signature sah dengan rumus SHA512(order_id + status_code + gross_amount + server_key)', () => {
      const orderId = 'ORDER-SUPERCHAT-12345';
      const statusCode = '200';
      const grossAmount = '5000.00';
      const serverKey = 'SB-Mid-server-test-secret';

      const validSignature = generateMidtransSignature(orderId, statusCode, grossAmount, serverKey);
      const isValid = verifyMidtransSignature(orderId, statusCode, grossAmount, serverKey, validSignature);

      expect(isValid).toBe(true);
    });

    it('menolak signature yang salah atau telah diubah (tampered payload)', () => {
      const orderId = 'ORDER-SUPERCHAT-12345';
      const statusCode = '200';
      const grossAmount = '5000.00';
      const serverKey = 'SB-Mid-server-test-secret';

      const fakeSignature = 'a8f87b897987efc8798d798a7sd8f7a9sd8f7';
      const isValid = verifyMidtransSignature(orderId, statusCode, grossAmount, serverKey, fakeSignature);

      expect(isValid).toBe(false);
    });
  });

  describe('2. Endpoint Checkout Transaksi (POST /api/transactions/checkout)', () => {
    it('menolak checkout jika belum login (401 Unauthorized)', async () => {
      const res = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat',
          gross_amount: 5000
        })
      });

      expect(res.status).toBe(401);
    });

    it('berhasil membuat draf transaksi checkout dan menerima Snap Token (201 Created)', async () => {
      const res = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat',
          gross_amount: 5000
        })
      });

      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(json.data.orderId).toContain('ORDER-SUPERCHAT');
      expect(json.data.token).toBeDefined();
      expect(json.data.grossAmount).toBe(5000);

      // Verifikasi tersimpan di repository dengan status pending
      const savedTxn = await TransactionRepository.findByOrderId(json.data.orderId);
      expect(savedTxn).toBeDefined();
      expect(savedTxn?.status_pembayaran).toBe('pending');
      expect(savedTxn?.post_id).toBe(testPost.id);
    });
  });

  describe('3. Webhook Notifikasi Midtrans (POST /api/transactions/webhook)', () => {
    it('menerima notifikasi settlement yang sah dan mengaktifkan is_boosted pada postingan', async () => {
      // 1. Buat postingan dan checkout terlebih dahulu
      const postToBoost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'menfess',
        teks_konten: 'Postingan yang akan di-boost oleh webhook',
        status: 'approved',
        ai_score: 0.05,
        is_boosted: false,
        upvotes_count: 0
      });

      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: postToBoost.id,
          feature_type: 'superchat',
          gross_amount: 5000
        })
      });

      const checkoutJson = await checkoutRes.json();
      const orderId = checkoutJson.data.orderId;

      // 2. Generate signature sah untuk webhook payload
      const statusCode = '200';
      const grossAmount = '5000.00';
      const signatureKey = generateMidtransSignature(
        orderId,
        statusCode,
        grossAmount,
        ENV.MIDTRANS_SERVER_KEY
      );

      // 3. Panggil webhook handler
      const webhookRes = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: orderId,
          status_code: statusCode,
          gross_amount: grossAmount,
          signature_key: signatureKey,
          transaction_status: 'settlement',
          fraud_status: 'accept',
          payment_type: 'qris'
        })
      });

      expect(webhookRes.status).toBe(200);
      const webhookJson = await webhookRes.json();
      expect(webhookJson.success).toBe(true);
      expect(webhookJson.data.status).toBe('settlement');
      expect(webhookJson.data.isBoosted).toBe(true);

      // 4. Pastikan postingan sekarang berstatus is_boosted = true!
      const updatedPost = await PostRepository.findById(postToBoost.id);
      expect(updatedPost?.is_boosted).toBe(true);
    });

    it('memperbarui status transaksi menjadi expire jika pembayaran kedaluwarsa', async () => {
      const postForExpire = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'marketplace',
        teks_konten: 'Barang marketplace yang expired pembayarannya',
        status: 'approved',
        ai_score: 0.02,
        is_boosted: false,
        upvotes_count: 0
      });

      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: postForExpire.id,
          feature_type: 'boost_listing',
          duration_days: 7,
          gross_amount: 5000
        })
      });

      const checkoutJson = await checkoutRes.json();
      const orderId = checkoutJson.data.orderId;

      const signatureKey = generateMidtransSignature(
        orderId,
        '202',
        '5000.00',
        ENV.MIDTRANS_SERVER_KEY
      );

      const webhookRes = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: orderId,
          status_code: '202',
          gross_amount: '5000.00',
          signature_key: signatureKey,
          transaction_status: 'expire'
        })
      });

      expect(webhookRes.status).toBe(200);
      const txn = await TransactionRepository.findByOrderId(orderId);
      expect(txn?.status_pembayaran).toBe('expire');

      // Postingan tetap tidak di-boost
      const post = await PostRepository.findById(postForExpire.id);
      expect(post?.is_boosted).toBe(false);
    });
  });

  describe('4. Polling Status & Simulasi Pembayaran Offline', () => {
    it('mengambil status transaksi melalui endpoint polling GET /api/transactions/:orderId/status', async () => {
      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat',
          gross_amount: 5000
        })
      });

      const checkoutJson = await checkoutRes.json();
      const orderId = checkoutJson.data.orderId;

      const statusRes = await app.request(`/api/transactions/${orderId}/status`, {
        headers: { Authorization: `Bearer ${memberToken}` }
      });

      expect(statusRes.status).toBe(200);
      const statusJson = await statusRes.json();
      expect(statusJson.success).toBe(true);
      expect(statusJson.data.transaction.midtrans_order_id).toBe(orderId);
      expect(statusJson.data.transaction.status_pembayaran).toBe('pending');
    });

    it('berhasil melakukan simulasi pembayaran offline instan POST /api/transactions/:orderId/simulate', async () => {
      const unboostedPost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'menfess',
        teks_konten: 'Postingan untuk simulasi presentasi offline',
        status: 'approved',
        ai_score: 0.05,
        is_boosted: false,
        upvotes_count: 0
      });

      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: unboostedPost.id,
          feature_type: 'superchat',
          gross_amount: 5000
        })
      });

      const checkoutJson = await checkoutRes.json();
      const orderId = checkoutJson.data.orderId;

      const simRes = await app.request(`/api/transactions/${orderId}/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });

      expect(simRes.status).toBe(200);
      const simJson = await simRes.json();
      expect(simJson.success).toBe(true);
      expect(simJson.data.status).toBe('settlement');
      expect(simJson.data.isBoosted).toBe(true);

      // Verifikasi postingan langsung ter-boost beserta batas aktif 24 jam!
      const verifiedPost = await PostRepository.findById(unboostedPost.id);
      expect(verifiedPost?.is_boosted).toBe(true);
      expect(verifiedPost?.extra_meta?.boost_duration_days).toBe(1);
      expect(typeof verifiedPost?.extra_meta?.boost_expires_at).toBe('string');
    });
  });

  describe('5. Durasi Boost Marketplace (1-15 Hari) & Kedaluwarsa Otomatis 24 Jam / N Hari', () => {
    it('menghitung tarif slider Boost Marketplace secara akurat (1 hari = Rp1.000 s/d 15 hari = Rp10.000)', () => {
      expect(calculateMarketplaceBoostPrice(1)).toBe(1000);
      expect(calculateMarketplaceBoostPrice(7)).toBe(5000);
      expect(calculateMarketplaceBoostPrice(15)).toBe(10000);
      expect(calculateMarketplaceBoostPrice(0)).toBe(1000);
      expect(calculateMarketplaceBoostPrice(99)).toBe(10000);

      let prev = 0;
      for (let d = 1; d <= 15; d++) {
        const p = calculateMarketplaceBoostPrice(d);
        expect(p).toBeGreaterThanOrEqual(prev);
        expect(p % 500).toBe(0);
        prev = p;
      }
    });

    it('menentukan harga otoritatif di backend sesuai duration_days (1 hari = 1k, 15 hari = 10k) dan menyetel masa aktif 15 hari', async () => {
      const mktPost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'marketplace',
        teks_konten: 'Laptop bekas mulus siap pakai kuliah',
        status: 'pending_payment',
        ai_score: 0.01,
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: {
          judul: 'Laptop Kuliah',
          harga: 3500000,
          whatsapp: '081234567890'
        }
      });

      // Uji 1 hari -> Rp1.000
      const res1 = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: mktPost.id,
          feature_type: 'boost_listing',
          duration_days: 1,
          gross_amount: 99999 // Harus diabaikan dan dihitung resmi jadi Rp1.000
        })
      });
      expect(res1.status).toBe(201);
      const json1 = await res1.json();
      expect(json1.data.grossAmount).toBe(1000);
      expect(json1.data.durationDays).toBe(1);

      // Uji 15 hari -> Rp10.000 + simulasi lunas
      const res15 = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: mktPost.id,
          feature_type: 'boost_listing',
          duration_days: 15,
          gross_amount: 500 // Harus tetap Rp10.000 dari server
        })
      });
      expect(res15.status).toBe(201);
      const json15 = await res15.json();
      expect(json15.data.grossAmount).toBe(10000);
      expect(json15.data.durationDays).toBe(15);

      const beforeSim = Date.now();
      const simRes = await app.request(`/api/transactions/${json15.data.orderId}/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      expect(simRes.status).toBe(200);

      const boostedMkt = await PostRepository.findById(mktPost.id);
      expect(boostedMkt?.is_boosted).toBe(true);
      expect(boostedMkt?.extra_meta?.judul).toBe('Laptop Kuliah');
      expect(boostedMkt?.extra_meta?.boost_duration_days).toBe(15);
      const expiresMs = Date.parse(String(boostedMkt?.extra_meta?.boost_expires_at));
      expect(expiresMs).toBeGreaterThanOrEqual(beforeSim + 15 * DAY_MS - 5000);
    });

    it('otomatis mengubah Superchat yang lewat 24 jam dan Boost Marketplace yang kedaluwarsa kembali menjadi kiriman biasa', async () => {
      const expiredSuperchat = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'menfess',
        teks_konten: 'Superchat lama yang sudah lewat 25 jam',
        status: 'approved',
        ai_score: 0.02,
        is_boosted: true,
        upvotes_count: 0,
        extra_meta: {
          category_pill: 'Curhat',
          is_superchat: true,
          boost_duration_days: 1,
          boost_expires_at: new Date(Date.now() - 60 * 60 * 1000).toISOString()
        }
      });

      const expiredBoostMarket = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'marketplace',
        teks_konten: 'Iklan boost yang sudah habis masa aktifnya',
        status: 'approved',
        ai_score: 0.01,
        is_boosted: true,
        upvotes_count: 0,
        extra_meta: {
          judul: 'Meja Belajar',
          harga: 150000,
          boost_duration_days: 3,
          boost_expires_at: new Date(Date.now() - 5 * 60 * 1000).toISOString()
        }
      });

      // Saat daftar diambil, keduanya harus otomatis turun menjadi postingan biasa (is_boosted = false)
      const menfessFeed = await PostRepository.findAll({ kategori: 'menfess', limit: 50 });
      const foundMenfess = menfessFeed.posts.find((p) => p.id === expiredSuperchat.id);
      expect(foundMenfess).toBeDefined();
      expect(foundMenfess?.is_boosted).toBe(false);

      const marketFeed = await PostRepository.findAll({ kategori: 'marketplace', limit: 50 });
      const foundMarket = marketFeed.posts.find((p) => p.id === expiredBoostMarket.id);
      expect(foundMarket).toBeDefined();
      expect(foundMarket?.is_boosted).toBe(false);
    });
  });

  describe('6. Riwayat Transaksi QRIS Dashboard Admin (GET /api/transactions)', () => {
    it('menolak akses daftar transaksi oleh akun member biasa (403 Forbidden)', async () => {
      const res = await app.request('/api/transactions', {
        headers: { Authorization: `Bearer ${memberToken}` }
      });
      expect(res.status).toBe(403);
    });

    it('mengembalikan riwayat transaksi QRIS lengkap beserta metadata pembayar & fitur untuk Admin', async () => {
      const res = await app.request('/api/transactions?limit=50', {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.success).toBe(true);
      expect(Array.isArray(json.data.items)).toBe(true);
      expect(json.data.items.length).toBeGreaterThan(0);
      expect(json.data.summary).toBeDefined();
      expect(typeof json.data.summary.totalRevenue).toBe('number');
      expect(typeof json.data.summary.settledCount).toBe('number');
      expect(typeof json.data.summary.pendingCount).toBe('number');
      expect(typeof json.data.summary.failedCount).toBe('number');
      expect(json.data.summary.settledCount).toBeGreaterThan(0);
      expect(json.data.summary.totalRevenue).toBeGreaterThan(0);

      const sample = json.data.items[0];
      expect(sample.midtrans_order_id).toBeDefined();
      expect(typeof sample.gross_amount).toBe('number');
      expect(sample.user_email).toBe('student@menfessinaja.ac.id');
      expect(['superchat', 'boost_listing']).toContain(sample.feature_type);

      // Uji filter status settlement
      const settledRes = await app.request('/api/transactions?status=settlement', {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      expect(settledRes.status).toBe(200);
      const settledJson = await settledRes.json();
      expect(settledJson.data.items.every((t: any) => t.status_pembayaran === 'settlement')).toBe(true);
    });
  });

  describe('7. Security Hardening Pembayaran, IDOR & Webhook Midtrans', () => {
    it('menolak endpoint /simulate jika diakses oleh member biasa (403 Forbidden)', async () => {
      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat',
          gross_amount: 1
        })
      });
      expect(checkoutRes.status).toBe(201);
      const checkoutJson = await checkoutRes.json();
      expect(checkoutJson.data.grossAmount).toBe(5000);

      const memberSimRes = await app.request(`/api/transactions/${checkoutJson.data.orderId}/simulate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` }
      });
      expect(memberSimRes.status).toBe(403);
    });

    it('mencegah IDOR status transaksi serta checkout untuk postingan orang lain / postingan flagged', async () => {
      const otherUser = await AuthService.register({
        email: `other_pay_${Date.now()}@gmail.com`,
        password: 'passwordAman123',
        turnstile_token: 'valid-test-token'
      });

      const checkoutRes = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat'
        })
      });
      const { orderId } = (await checkoutRes.json()).data;

      // Orang lain tidak boleh melihat status transaksi user lain (403)
      const idorStatus = await app.request(`/api/transactions/${orderId}/status`, {
        headers: { Authorization: `Bearer ${otherUser.token}` }
      });
      expect(idorStatus.status).toBe(403);

      // Orang lain tidak boleh checkout postingan milik user lain (403)
      const foreignCheckout = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${otherUser.token}`
        },
        body: JSON.stringify({
          post_id: testPost.id,
          feature_type: 'superchat'
        })
      });
      expect(foreignCheckout.status).toBe(403);

      // Postingan flagged tidak boleh di-checkout (400)
      const flaggedPost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'menfess',
        teks_konten: 'Kiriman flagged tidak boleh diboost',
        status: 'flagged',
        ai_score: 0.9,
        is_boosted: false,
        upvotes_count: 0
      });
      const flaggedCheckout = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${memberToken}`
        },
        body: JSON.stringify({
          post_id: flaggedPost.id,
          feature_type: 'superchat'
        })
      });
      expect(flaggedCheckout.status).toBe(400);
    });

    it('mencegah downgrade-race durasi boost (bayar 1 hari tidak boleh aktif 15 hari) dan memvalidasi signature/nominal/idempotency webhook', async () => {
      const mktPost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'marketplace',
        teks_konten: 'Kamera mirrorless aman',
        status: 'pending_payment',
        ai_score: 0.01,
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { judul: 'Kamera Mirrorless', harga: 2500000, whatsapp: '081234567890' }
      });

      // Buat order 1 hari (Rp1.000) lalu order 15 hari (Rp10.000) pada post sama
      const res1 = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({ post_id: mktPost.id, feature_type: 'boost_listing', duration_days: 1 })
      });
      const order1 = (await res1.json()).data.orderId;

      const res15 = await app.request('/api/transactions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({ post_id: mktPost.id, feature_type: 'boost_listing', duration_days: 15 })
      });
      expect(res15.status).toBe(201);

      // Signature salah wajib ditolak 403
      const badSigWebhook = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: order1,
          status_code: '200',
          gross_amount: '1000.00',
          signature_key: 'invalid-signature',
          transaction_status: 'settlement'
        })
      });
      expect(badSigWebhook.status).toBe(403);

      // Nominal webhook palsu wajib ditolak 400
      const tamperedSig = generateMidtransSignature(order1, '200', '99999.00', ENV.MIDTRANS_SERVER_KEY);
      const tamperedAmountWebhook = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: order1,
          status_code: '200',
          gross_amount: '99999.00',
          signature_key: tamperedSig,
          transaction_status: 'settlement'
        })
      });
      expect(tamperedAmountWebhook.status).toBe(400);

      // Settle order1 (Rp1.000) -> boost harus 1 hari saja, BUKAN 15 hari
      const validSig = generateMidtransSignature(order1, '200', '1000.00', ENV.MIDTRANS_SERVER_KEY);
      const okWebhook = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: order1,
          status_code: '200',
          gross_amount: '1000.00',
          signature_key: validSig,
          transaction_status: 'settlement',
          fraud_status: 'accept'
        })
      });
      expect(okWebhook.status).toBe(200);
      const okJson = await okWebhook.json();
      expect(okJson.data.durationDays).toBe(1);

      const postAfter = await PostRepository.findById(mktPost.id);
      expect(postAfter?.extra_meta?.boost_duration_days).toBe(1);

      // Webhook duplikat bersifat idempotent (tidak memperpanjang boost)
      const dupWebhook = await app.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: order1,
          status_code: '200',
          gross_amount: '1000.00',
          signature_key: validSig,
          transaction_status: 'settlement',
          fraud_status: 'accept'
        })
      });
      expect(dupWebhook.status).toBe(200);
      expect((await dupWebhook.json()).data.message).toContain('idempotent');
    });

    it('mempertahankan transaksi saat draf pending_payment dibatalkan & mencatat settlement dengan aman meski post flagged/rejected/deleted/resolved', async () => {
      const postApp = new Hono();
      postApp.route('/api/posts', postsRouter);
      postApp.route('/api/transactions', transactionsRouter);

      // 1. Draf pending_payment yang sudah punya checkout pending di-soft-delete saat batal, sehingga transaksi selamat untuk webhook susulan
      const draftPost = await PostRepository.create({
        user_id: memberUser.id,
        kategori: 'menfess',
        teks_konten: 'Draf superchat dengan transaksi pending',
        media_url: null,
        ai_score: 0.03,
        status: 'pending_payment',
        is_boosted: false,
        upvotes_count: 0,
        extra_meta: { category_pill: 'Curhat', is_superchat: true },
      });

      const checkoutRes = await postApp.request('/api/transactions/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({ post_id: draftPost.id, feature_type: 'superchat' }),
      });
      expect(checkoutRes.status).toBe(201);
      const pendingOrderId = (await checkoutRes.json()).data.orderId;

      const cancelDelRes = await postApp.request(`/api/posts/${draftPost.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${memberToken}` },
      });
      expect(cancelDelRes.status).toBe(200);
      const afterCancelPost = await PostRepository.findById(draftPost.id);
      expect(afterCancelPost?.status).toBe('deleted');
      expect(await TransactionRepository.findByOrderId(pendingOrderId)).not.toBeNull();

      const lateSig = generateMidtransSignature(pendingOrderId, '200', '5000.00', ENV.MIDTRANS_SERVER_KEY);
      const lateWebhook = await postApp.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: pendingOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          signature_key: lateSig,
          transaction_status: 'settlement',
          fraud_status: 'accept',
        }),
      });
      expect(lateWebhook.status).toBe(200);
      const lateJson = await lateWebhook.json();
      expect(lateJson.data.status).toBe('settlement');
      expect(lateJson.data.isBoosted).toBe(false);
      expect((await TransactionRepository.findByOrderId(pendingOrderId))?.status_pembayaran).toBe('settlement');
      expect((await PostRepository.findById(draftPost.id))?.is_boosted).toBe(false);

      // Webhook duplikat pada post deleted tidak mengklaim aktivasi ulang
      const dupDeleted = await postApp.request('/api/transactions/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: pendingOrderId,
          status_code: '200',
          gross_amount: '5000.00',
          signature_key: lateSig,
          transaction_status: 'settlement',
          fraud_status: 'accept',
        }),
      });
      expect(dupDeleted.status).toBe(200);
      const dupDeletedJson = await dupDeleted.json();
      expect(dupDeletedJson.data.isBoosted).toBe(false);

      // 2. Post menjadi flagged, rejected, atau resolved sebelum settlement tetap mencatat settlement 200 tanpa boost aktif
      for (const targetStatus of ['flagged', 'rejected', 'resolved'] as const) {
        const p = await PostRepository.create({
          user_id: memberUser.id,
          kategori: 'marketplace',
          teks_konten: `Barang ${targetStatus} sebelum settlement`,
          media_url: null,
          ai_score: 0.05,
          status: 'approved',
          is_boosted: false,
          upvotes_count: 0,
          extra_meta: { judul: `Item ${targetStatus}`, harga: 25000 },
        });
        const co = await postApp.request('/api/transactions/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
          body: JSON.stringify({ post_id: p.id, feature_type: 'boost_listing', duration_days: 1 }),
        });
        expect(co.status).toBe(201);
        const oid = (await co.json()).data.orderId;

        await PostRepository.update(p.id, { status: targetStatus, is_boosted: false });

        const sig = generateMidtransSignature(oid, '200', '1000.00', ENV.MIDTRANS_SERVER_KEY);
        const wh = await postApp.request('/api/transactions/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_id: oid,
            status_code: '200',
            gross_amount: '1000.00',
            signature_key: sig,
            transaction_status: 'settlement',
            fraud_status: 'accept',
          }),
        });
        expect(wh.status).toBe(200);
        const whJson = await wh.json();
        expect(whJson.data.status).toBe('settlement');
        expect(whJson.data.isBoosted).toBe(false);
        expect((await TransactionRepository.findByOrderId(oid))?.status_pembayaran).toBe('settlement');
        expect((await PostRepository.findById(p.id))?.is_boosted).toBe(false);
      }
    });
  });
});
