import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { errorHandler } from '../middlewares/error.middleware.js';
import { authRouter } from '../routes/auth.routes.js';
import { AuthService } from '../services/auth.service.js';
import { requireAuth, requireAdmin } from '../middlewares/auth.middleware.js';
import { UserRepository } from '../repositories/user.repository.js';

describe('Sprint 1: Authentication & Authorization Tests', () => {
  it('berhasil login dengan akun demo member dan menerima token JWT', async () => {
    const result = await AuthService.login({
      email: 'student@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'demo-turnstile-token'
    });

    expect(result).toHaveProperty('token');
    expect(result.user.email).toBe('student@menfessinaja.ac.id');
    expect(result.user.role).toBe('member');
    expect(result.user.status).toBe('active');
  });

  it('gagal login bila password salah', async () => {
    await expect(
      AuthService.login({
        email: 'student@menfessinaja.ac.id',
        password: 'salah-password',
        turnstile_token: 'demo-turnstile-token'
      })
    ).rejects.toThrow('Kredensial tidak valid');
  });

  it('berhasil mendaftarkan akun baru (Register) dan menghasilkan JWT', async () => {
    const newEmail = `mhs_${Date.now()}@menfessinaja.ac.id`;
    const result = await AuthService.register({
      email: newEmail,
      password: 'secretPassword123',
      turnstile_token: 'demo-turnstile-token'
    });

    expect(result.user.email).toBe(newEmail);
    expect(result.user.role).toBe('member');
    expect(result.token).toBeDefined();

    // Verifikasi dapat login kembali
    const loginResult = await AuthService.login({
      email: newEmail,
      password: 'secretPassword123',
      turnstile_token: 'demo-turnstile-token'
    });
    expect(loginResult.user.id).toBe(result.user.id);
  });

  it('menolak registrasi jika email sudah terdaftar', async () => {
    await expect(
      AuthService.register({
        email: 'student@menfessinaja.ac.id',
        password: 'passwordBaru',
        turnstile_token: 'demo-turnstile-token'
      })
    ).rejects.toThrow('sudah terdaftar');
  });

  it('menolak login jika akun dalam status banned (SRS FR-007 & SDD 4.9)', async () => {
    const bannedEmail = `banned_${Date.now()}@menfessinaja.ac.id`;
    const bannedUser = await UserRepository.create({
      email: bannedEmail,
      password_hash: 'dummyhash',
      role: 'member',
      status: 'banned'
    });

    await expect(
      AuthService.login({
        email: bannedEmail,
        password: 'password123',
        turnstile_token: 'demo-turnstile-token'
      })
    ).rejects.toThrow('telah diblokir');
  });

  it('menguji middleware requireAuth dan requireAdmin pada aplikasi Hono', async () => {
    const app = new Hono();

    app.get('/protected', requireAuth, (c) => c.json({ ok: true }));
    app.get('/admin-only', requireAuth, requireAdmin, (c) => c.json({ admin: true }));

    // 1. Request tanpa header auth -> 401
    const resNoAuth = await app.request('/protected');
    expect(resNoAuth.status).toBe(401);

    // 2. Request dengan token member -> 200 di protected, 403 di admin-only
    const memberLogin = await AuthService.login({
      email: 'student@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'demo-turnstile-token'
    });

    const resMemberProtected = await app.request('/protected', {
      headers: { Authorization: `Bearer ${memberLogin.token}` }
    });
    expect(resMemberProtected.status).toBe(200);

    const resMemberAdmin = await app.request('/admin-only', {
      headers: { Authorization: `Bearer ${memberLogin.token}` }
    });
    expect(resMemberAdmin.status).toBe(403);

    // 3. Request dengan token admin -> 200 di admin-only
    const adminLogin = await AuthService.login({
      email: 'admin@menfessinaja.ac.id',
      password: 'password123',
      turnstile_token: 'demo-turnstile-token'
    });

    const resAdminAdmin = await app.request('/admin-only', {
      headers: { Authorization: `Bearer ${adminLogin.token}` }
    });
    expect(resAdminAdmin.status).toBe(200);
  });

  it('berhasil memverifikasi alur OTP Email 6 digit penuh (requestRegisterOtp -> register)', async () => {
    const otpEmail = `otp_user_${Date.now()}@gmail.com`;
    const otpReq = await AuthService.requestRegisterOtp({
      email: otpEmail,
      turnstile_token: 'demo-turnstile-token'
    });

    expect(otpReq.otp_token).toBeDefined();
    expect(otpReq._test_otp_code).toMatch(/^\d{6}$/);

    // Harus gagal jika kode OTP salah
    await expect(
      AuthService.register({
        email: otpEmail,
        password: 'passwordAman123',
        otp_code: otpReq._test_otp_code === '000000' ? '111111' : '000000',
        otp_token: otpReq.otp_token
      })
    ).rejects.toThrow('Kode OTP yang Anda masukkan salah');

    // Harus gagal jika email diubah setelah OTP dikirim
    await expect(
      AuthService.register({
        email: `beda_${otpEmail}`,
        password: 'passwordAman123',
        otp_code: otpReq._test_otp_code,
        otp_token: otpReq.otp_token
      })
    ).rejects.toThrow('Alamat email tidak sesuai');

    // Harus berhasil jika kode OTP 6 digit cocok
    const regResult = await AuthService.register({
      email: otpEmail,
      password: 'passwordAman123',
      otp_code: otpReq._test_otp_code,
      otp_token: otpReq.otp_token
    });

    expect(regResult.user.email).toBe(otpEmail);
    expect(regResult.user.status).toBe('active');
    expect(regResult.token).toBeDefined();
  });

  it('berhasil mereset kata sandi via OTP Email (Lupa Kata Sandi) dan kode otomatis hangus setelah 1x pakai', async () => {
    const resetEmail = `reset_${Date.now()}@gmail.com`;
    await AuthService.register({
      email: resetEmail,
      password: 'PasswordLama123',
      turnstile_token: 'demo-turnstile-token'
    });

    const resetOtp = await AuthService.requestPasswordResetOtp({
      email: resetEmail,
      turnstile_token: 'demo-turnstile-token'
    });
    expect(resetOtp._test_otp_code).toMatch(/^\d{6}$/);

    // Kode OTP salah harus ditolak
    await expect(
      AuthService.resetPassword({
        email: resetEmail,
        otp_code: resetOtp._test_otp_code === '999999' ? '123456' : '999999',
        otp_token: resetOtp.otp_token,
        new_password: 'PasswordBaru999'
      })
    ).rejects.toThrow('Kode OTP salah');

    // Kode OTP benar berhasil mengganti password
    await AuthService.resetPassword({
      email: resetEmail,
      otp_code: resetOtp._test_otp_code!,
      otp_token: resetOtp.otp_token,
      new_password: 'PasswordBaru999'
    });

    // Login dengan password lama gagal, password baru berhasil
    await expect(
      AuthService.login({
        email: resetEmail,
        password: 'PasswordLama123',
        turnstile_token: 'demo-turnstile-token'
      })
    ).rejects.toThrow('Kredensial tidak valid');

    const newLogin = await AuthService.login({
      email: resetEmail,
      password: 'PasswordBaru999',
      turnstile_token: 'demo-turnstile-token'
    });
    expect(newLogin.user.email).toBe(resetEmail);

    // Anti-replay: memakai ulang kode OTP yang sama setelah sandi berubah wajib gagal
    await expect(
      AuthService.resetPassword({
        email: resetEmail,
        otp_code: resetOtp._test_otp_code!,
        otp_token: resetOtp.otp_token,
        new_password: 'PasswordKetiga000'
      })
    ).rejects.toThrow('Kode OTP salah atau sudah pernah digunakan');
  });

  it('mengunci OTP setelah 5x percobaan salah (anti brute-force)', async () => {
    const email = `bf_${Date.now()}@gmail.com`;
    const otpReq = await AuthService.requestRegisterOtp({
      email,
      turnstile_token: 'demo-turnstile-token'
    });
    const wrongOtp = otpReq._test_otp_code === '000000' ? '111111' : '000000';

    for (let i = 1; i <= 4; i++) {
      await expect(
        AuthService.register({
          email,
          password: 'passwordAman123',
          otp_code: wrongOtp,
          otp_token: otpReq.otp_token
        })
      ).rejects.toThrow('sisa');
    }

    // Percobaan salah ke-5 mengunci sesi OTP
    await expect(
      AuthService.register({
        email,
        password: 'passwordAman123',
        otp_code: wrongOtp,
        otp_token: otpReq.otp_token
      })
    ).rejects.toThrow('maksimal 5x');

    // Percobaan ke-6 dengan OTP asli pun wajib tetap ditolak
    await expect(
      AuthService.register({
        email,
        password: 'passwordAman123',
        otp_code: otpReq._test_otp_code,
        otp_token: otpReq.otp_token
      })
    ).rejects.toThrow('sudah pernah digunakan atau tidak berlaku');
  });

  it('mencegah replay previous_otp_token lebih dari 1x dan membatasi rate limit permintaan OTP', async () => {
    const email = `replay_${Date.now()}@gmail.com`;
    const firstOtp = await AuthService.requestRegisterOtp({
      email,
      turnstile_token: 'demo-turnstile-token'
    });

    // Kirim ulang pertama dengan previous_otp_token berhasil
    const secondOtp = await AuthService.requestRegisterOtp({
      email,
      previous_otp_token: firstOtp.otp_token
    });
    expect(secondOtp.otp_token).toBeDefined();
    expect(secondOtp.otp_token).not.toBe(firstOtp.otp_token);

    // Replay previous_otp_token yang sama kedua kali wajib ditolak
    await expect(
      AuthService.requestRegisterOtp({
        email,
        previous_otp_token: firstOtp.otp_token
      })
    ).rejects.toThrow('sudah pernah digunakan');

    // Tambah 3 permintaan lagi hingga total 5x dalam 15 menit (berhasil)
    let latestToken = secondOtp.otp_token;
    for (let i = 0; i < 3; i++) {
      const nextOtp = await AuthService.requestRegisterOtp({
        email,
        previous_otp_token: latestToken
      });
      latestToken = nextOtp.otp_token;
    }

    // Permintaan ke-6 dalam jendela 15 menit wajib ditolak oleh rate limit
    await expect(
      AuthService.requestRegisterOtp({
        email,
        previous_otp_token: latestToken
      })
    ).rejects.toThrow('Terlalu banyak permintaan kode OTP');
  });

  it('membatalkan token JWT lama segera setelah kata sandi diubah atau direset', async () => {
    const email = `jwt_inv_${Date.now()}@gmail.com`;
    const reg = await AuthService.register({
      email,
      password: 'PasswordAwal123',
      turnstile_token: 'demo-turnstile-token'
    });

    // Token lama valid sebelum ganti sandi
    const beforeUser = await AuthService.verifyToken(reg.token);
    expect(beforeUser.email).toBe(email);

    // Ganti sandi -> menghasilkan token baru dan menghanguskan token lama
    const { token: newToken } = await AuthService.changePassword({
      userId: reg.user.id,
      oldPassword: 'PasswordAwal123',
      newPassword: 'PasswordBaru456'
    });

    await expect(AuthService.verifyToken(reg.token)).rejects.toThrow('kata sandi telah diubah');
    const afterChangeUser = await AuthService.verifyToken(newToken);
    expect(afterChangeUser.email).toBe(email);

    // Reset password via OTP juga harus menghanguskan newToken sebelumnya
    const resetOtp = await AuthService.requestPasswordResetOtp({
      email,
      turnstile_token: 'demo-turnstile-token'
    });
    await AuthService.resetPassword({
      email,
      otp_code: resetOtp._test_otp_code!,
      otp_token: resetOtp.otp_token,
      new_password: 'PasswordReset789'
    });

    await expect(AuthService.verifyToken(newToken)).rejects.toThrow('kata sandi telah diubah');
  });

  it('mewajibkan kata sandi saat ini dan OTP 6 digit untuk mengganti email melalui PUT /api/auth/profile', async () => {
    const authApp = new Hono();
    authApp.onError(errorHandler);
    authApp.route('/api/auth', authRouter);

    const oldEmail = `old_mail_${Date.now()}@gmail.com`;
    const newEmail = `new_mail_${Date.now()}@gmail.com`;
    const reg = await AuthService.register({
      email: oldEmail,
      password: 'PasswordKuat123',
      turnstile_token: 'demo-turnstile-token'
    });

    // 1. PUT /api/auth/profile langsung tanpa OTP wajib ditolak (400)
    const directRes = await authApp.request('/api/auth/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({ email: newEmail })
    });
    expect(directRes.status).toBe(400);

    // 2. Request OTP ganti email dengan kata sandi salah ditolak (400)
    const wrongPassRes = await authApp.request('/api/auth/profile/request-email-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({ email: newEmail, current_password: 'SalahPassword' })
    });
    expect(wrongPassRes.status).toBe(400);

    // 3. Request OTP ke email milik user lain ditolak (409)
    const takenRes = await authApp.request('/api/auth/profile/request-email-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({ email: 'student@menfessinaja.ac.id', current_password: 'PasswordKuat123' })
    });
    expect(takenRes.status).toBe(409);

    // 4. Request OTP valid -> kirim OTP ke email baru -> verifikasi via PUT /api/auth/profile berhasil
    const otpReqRes = await authApp.request('/api/auth/profile/request-email-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({ email: newEmail, current_password: 'PasswordKuat123' })
    });
    expect(otpReqRes.status).toBe(200);
    const otpData = (await otpReqRes.json()).data;
    expect(otpData.otp_token).toBeDefined();
    expect(otpData._test_otp_code).toMatch(/^\d{6}$/);

    const confirmRes = await authApp.request('/api/auth/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${reg.token}`
      },
      body: JSON.stringify({
        email: newEmail,
        otp_code: otpData._test_otp_code,
        otp_token: otpData.otp_token
      })
    });
    expect(confirmRes.status).toBe(200);
    const confirmJson = await confirmRes.json();
    expect(confirmJson.data.user.email).toBe(newEmail);
    expect(confirmJson.data.token).toBeDefined();

    // 5. Anti-replay: token OTP yang sudah terpakai gagal jika dipakai lagi
    const replayRes = await authApp.request('/api/auth/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${confirmJson.data.token}`
      },
      body: JSON.stringify({
        email: newEmail,
        otp_code: otpData._test_otp_code,
        otp_token: otpData.otp_token
      })
    });
    expect(replayRes.status).toBe(400);
  });

  it('mempertahankan pesan banned di verifyToken, mencegah enumerasi email OTP tanpa Turnstile, dan memetakan resend email berubah ke 400', async () => {
    const authApp = new Hono();
    authApp.onError(errorHandler);
    authApp.route('/api/auth', authRouter);

    // 1. AuthService.verifyToken wajib mempertahankan error 'akun telah diblokir'
    const bannedEmail = `banned_tok_${Date.now()}@gmail.com`;
    const reg = await AuthService.register({
      email: bannedEmail,
      password: 'Password123',
      turnstile_token: 'demo-turnstile-token'
    });
    await UserRepository.updateStatus(reg.user.id, 'banned');
    await expect(AuthService.verifyToken(reg.token)).rejects.toThrow('akun telah diblokir');

    // 2. Permintaan OTP tanpa Turnstile harus gagal 400 Cloudflare SEBELUM membocorkan status terdaftar/banned email
    const noTurnstileRegExisting = await authApp.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@menfessinaja.ac.id' })
    });
    const noTurnstileRegUnknown = await authApp.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `unregistered_${Date.now()}@gmail.com` })
    });
    expect(noTurnstileRegExisting.status).toBe(400);
    expect(noTurnstileRegUnknown.status).toBe(400);
    expect((await noTurnstileRegExisting.json()).message).toContain('Cloudflare');

    const noTurnstileResetBanned = await authApp.request('/api/auth/forgot-password/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: bannedEmail })
    });
    const noTurnstileResetUnknown = await authApp.request('/api/auth/forgot-password/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `unregistered2_${Date.now()}@gmail.com` })
    });
    expect(noTurnstileResetBanned.status).toBe(400);
    expect(noTurnstileResetUnknown.status).toBe(400);

    // 3. Resend OTP dengan alamat email berbeda wajib mengembalikan HTTP 400 (bukan 500)
    const firstOtp = await AuthService.requestRegisterOtp({
      email: `mismatch_${Date.now()}@gmail.com`,
      turnstile_token: 'demo-turnstile-token'
    });
    const mismatchRes = await authApp.request('/api/auth/request-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `other_${Date.now()}@gmail.com`,
        previous_otp_token: firstOtp.otp_token
      })
    });
    expect(mismatchRes.status).toBe(400);
    expect((await mismatchRes.json()).message).toContain('Alamat email berubah');
  });
});
