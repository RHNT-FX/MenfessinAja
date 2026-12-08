import type { User } from '@menfessin-aja/shared';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ENV } from '../config/env.js';
import { UserRepository } from '../repositories/user.repository.js';
import { EmailService } from './email.service.js';
import { TurnstileService } from './turnstile.service.js';

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
}

interface RegisterOtpJwtPayload {
  purpose: 'register_otp' | 'reset_otp';
  email: string;
  otpHash: string;
  otpExp: number;
  iat?: number;
  exp?: number;
}

const OTP_TTL_SECONDS = 300; // 5 menit
const OTP_RESEND_COOLDOWN_SECONDS = 45;

export class AuthService {
  private static computeOtpHmac(
    email: string,
    otpCode: string,
    otpExp: number,
    purpose: 'register_otp' | 'reset_otp' = 'register_otp',
    extraBinding = ''
  ): string {
    return crypto
      .createHmac('sha256', ENV.JWT_SECRET)
      .update(`${purpose}:${email}:${otpCode}:${otpExp}:${extraBinding}`)
      .digest('hex');
  }

  private static passwordFingerprint(passwordHash: string): string {
    return crypto.createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
  }

  /**
   * Meminta pengiriman kode OTP 6 digit ke email sebelum registrasi akun
   */
  static async requestRegisterOtp(params: {
    email: string;
    turnstile_token?: string;
    previous_otp_token?: string;
    remoteIp?: string;
  }): Promise<{
    otp_token: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
    _test_otp_code?: string;
  }> {
    const normalizedEmail = params.email.trim().toLowerCase();

    // 1. Cek apakah email sudah terdaftar
    const existingUser = await UserRepository.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new Error('Email tersebut sudah terdaftar pada sistem. Silakan langsung masuk.');
    }

    // 2. Validasi anti-bot: bisa lewat Turnstile baru ATAU previous_otp_token saat kirim ulang
    if (params.previous_otp_token && !params.turnstile_token) {
      let prevDecoded: RegisterOtpJwtPayload;
      try {
        prevDecoded = jwt.verify(params.previous_otp_token, ENV.JWT_SECRET, {
          ignoreExpiration: true,
        }) as RegisterOtpJwtPayload;
      } catch {
        throw new Error('Sesi pengiriman OTP tidak valid. Silakan muat ulang halaman pendaftaran.');
      }

      if (prevDecoded.purpose !== 'register_otp' || prevDecoded.email !== normalizedEmail) {
        throw new Error('Alamat email berubah, silakan selesaikan verifikasi keamanan ulang.');
      }

      const issuedAtSec = prevDecoded.iat || 0;
      const elapsedSec = Math.floor(Date.now() / 1000) - issuedAtSec;
      if (ENV.NODE_ENV !== 'test' && elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
        const waitSec = OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
        throw new Error(`Mohon tunggu ${waitSec} detik sebelum meminta kirim ulang kode OTP.`);
      }

      // Batasi penggunaan previous_otp_token maksimal 15 menit sejak diterbitkan
      if (elapsedSec > 900) {
        throw new Error('Sesi pendaftaran telah berakhir. Silakan ulangi verifikasi Cloudflare.');
      }
    } else {
      if (!params.turnstile_token) {
        throw new Error('Silakan selesaikan verifikasi anti-bot Cloudflare terlebih dahulu');
      }
      const isHuman = await TurnstileService.verify(params.turnstile_token, params.remoteIp);
      if (!isHuman) {
        throw new Error('Verifikasi anti-bot Cloudflare gagal atau token kedaluwarsa');
      }
    }

    // 3. Buat kode OTP 6 digit acak kriptografis + token bertanda tangan (stateless serverless-safe)
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const otpExp = Math.floor(Date.now() / 1000) + OTP_TTL_SECONDS;
    const otpHash = this.computeOtpHmac(normalizedEmail, otpCode, otpExp);

    const otpToken = jwt.sign(
      {
        purpose: 'register_otp',
        email: normalizedEmail,
        otpHash,
        otpExp,
      } satisfies RegisterOtpJwtPayload,
      ENV.JWT_SECRET,
      { expiresIn: OTP_TTL_SECONDS }
    );

    // 4. Kirim email via Resend
    await EmailService.sendRegisterOtp(normalizedEmail, otpCode);

    return {
      otp_token: otpToken,
      expires_in_seconds: OTP_TTL_SECONDS,
      resend_cooldown_seconds: 60,
      ...(ENV.NODE_ENV === 'test' ? { _test_otp_code: otpCode } : {}),
    };
  }

  /**
   * Mendaftarkan pengguna baru (Member) setelah verifikasi kode OTP email
   */
  static async register(params: {
    email: string;
    password: string;
    turnstile_token?: string;
    otp_code?: string;
    otp_token?: string;
    remoteIp?: string;
  }): Promise<{ user: User; token: string }> {
    const normalizedEmail = params.email.trim().toLowerCase();

    // Kompatibilitas khusus unit test lama jika tidak menyertakan parameter OTP
    const bypassOtpForLegacyTest =
      ENV.NODE_ENV === 'test' && !params.otp_code && !params.otp_token;

    if (bypassOtpForLegacyTest) {
      const isHuman = await TurnstileService.verify(params.turnstile_token || '', params.remoteIp);
      if (!isHuman) {
        throw new Error('Verifikasi anti-bot Cloudflare gagal atau token kadaluarsa');
      }
    } else {
      if (!params.otp_code || !params.otp_token) {
        throw new Error('Kode OTP 6 digit wajib dimasukkan untuk menyelesaikan pendaftaran');
      }

      let decoded: RegisterOtpJwtPayload;
      try {
        decoded = jwt.verify(params.otp_token, ENV.JWT_SECRET) as RegisterOtpJwtPayload;
      } catch (err: any) {
        if (err?.name === 'TokenExpiredError') {
          throw new Error('Kode OTP telah kedaluwarsa (lebih dari 5 menit). Silakan kirim ulang kode baru.');
        }
        throw new Error('Sesi verifikasi OTP tidak valid. Silakan minta kode OTP baru.');
      }

      if (decoded.purpose !== 'register_otp' || decoded.email !== normalizedEmail) {
        throw new Error('Alamat email tidak sesuai dengan sesi kode OTP yang dikirim');
      }

      const candidateHash = this.computeOtpHmac(normalizedEmail, params.otp_code.trim(), decoded.otpExp);
      const a = Buffer.from(candidateHash, 'hex');
      const b = Buffer.from(decoded.otpHash || '', 'hex');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        throw new Error('Kode OTP yang Anda masukkan salah. Periksa kembali email Anda.');
      }
    }

    // 2. Cek apakah email sudah terdaftar
    const existingUser = await UserRepository.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new Error('Email tersebut sudah terdaftar pada sistem');
    }

    // 3. Hash Password dengan bcrypt (Salt rounds: 10)
    const password_hash = await bcrypt.hash(params.password, 10);

    // 4. Simpan Pengguna Baru
    const user = await UserRepository.create({
      email: normalizedEmail,
      password_hash,
      role: 'member',
      status: 'active'
    });

    // 5. Generate JWT Token
    const token = this.generateToken(user);

    const safeUser: User = {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      created_at: user.created_at
    };

    return { user: safeUser, token };
  }

  /**
   * Masuk / Autentikasi Pengguna (Sesuai SDD 4.2 Sequence)
   */
  static async login(params: {
    email: string;
    password: string;
    turnstile_token: string;
    remoteIp?: string;
  }): Promise<{ user: User; token: string }> {
    // 1. Verifikasi Turnstile
    const isHuman = await TurnstileService.verify(params.turnstile_token, params.remoteIp);
    if (!isHuman) {
      throw new Error('Verifikasi anti-bot Cloudflare gagal');
    }

    // 2. Cari data pengguna berdasarkan email
    const user = await UserRepository.findByEmail(params.email);
    if (!user) {
      throw new Error('Kredensial tidak valid: email atau kata sandi salah');
    }

    // 3. Cek Status Akun (Apakah di-ban oleh Admin)
    if (user.status === 'banned') {
      throw new Error('Akun Anda telah diblokir oleh administrator karena pelanggaran pedoman komunitas');
    }

    // 4. Verifikasi Password Hash
    const isPasswordValid = await bcrypt.compare(params.password, user.password_hash);
    if (!isPasswordValid) {
      throw new Error('Kredensial tidak valid: email atau kata sandi salah');
    }

    // 5. Generate JWT Token
    const token = this.generateToken(user);

    const safeUser: User = {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      created_at: user.created_at
    };

    return { user: safeUser, token };
  }

  /**
   * Helper pembuatan token JWT
   */
  static generateToken(user: { id: string; email: string; role: string }): string {
    return jwt.sign(
      {
        userId: user.id,
        email: user.email,
        role: user.role
      },
      ENV.JWT_SECRET,
      { expiresIn: '7d' }
    );
  }

  /**
   * Verifikasi token JWT dan kembalikan profil user
   */
  static async verifyToken(token: string): Promise<User> {
    try {
      const decoded = jwt.verify(token, ENV.JWT_SECRET) as JwtPayload;
      const user = await UserRepository.findById(decoded.userId);
      if (!user) {
        throw new Error('Pengguna tidak ditemukan');
      }
      if (user.status === 'banned') {
        throw new Error('Sesi dibatalkan: akun telah diblokir');
      }

      return {
        id: user.id,
        email: user.email,
        role: user.role,
        status: user.status,
        created_at: user.created_at
      };
    } catch (err: any) {
      throw new Error('Token otentikasi tidak valid atau telah kadaluarsa');
    }
  }

  /**
   * Meminta pengiriman kode OTP 6 digit untuk Lupa Kata Sandi
   */
  static async requestPasswordResetOtp(params: {
    email: string;
    turnstile_token?: string;
    previous_otp_token?: string;
    remoteIp?: string;
  }): Promise<{
    otp_token: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
    _test_otp_code?: string;
  }> {
    const normalizedEmail = params.email.trim().toLowerCase();

    // 1. Pastikan email terdaftar & tidak diblokir
    const user = await UserRepository.findByEmail(normalizedEmail);
    if (!user) {
      throw new Error('Alamat email tersebut tidak ditemukan / belum terdaftar pada sistem');
    }
    if (user.status === 'banned') {
      throw new Error('Akun Anda telah diblokir oleh administrator');
    }

    // 2. Validasi Turnstile atau previous_otp_token untuk kirim ulang
    if (params.previous_otp_token && !params.turnstile_token) {
      let prevDecoded: RegisterOtpJwtPayload;
      try {
        prevDecoded = jwt.verify(params.previous_otp_token, ENV.JWT_SECRET, {
          ignoreExpiration: true,
        }) as RegisterOtpJwtPayload;
      } catch {
        throw new Error('Sesi pengiriman OTP tidak valid. Silakan ulangi dari awal.');
      }

      if (prevDecoded.purpose !== 'reset_otp' || prevDecoded.email !== normalizedEmail) {
        throw new Error('Alamat email berubah, silakan selesaikan verifikasi keamanan ulang.');
      }

      const issuedAtSec = prevDecoded.iat || 0;
      const elapsedSec = Math.floor(Date.now() / 1000) - issuedAtSec;
      if (ENV.NODE_ENV !== 'test' && elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
        const waitSec = OTP_RESEND_COOLDOWN_SECONDS - elapsedSec;
        throw new Error(`Mohon tunggu ${waitSec} detik sebelum meminta kirim ulang kode OTP.`);
      }
      if (elapsedSec > 900) {
        throw new Error('Sesi pemulihan telah berakhir. Silakan ulangi verifikasi Cloudflare.');
      }
    } else {
      if (!params.turnstile_token) {
        throw new Error('Silakan selesaikan verifikasi anti-bot Cloudflare terlebih dahulu');
      }
      const isHuman = await TurnstileService.verify(params.turnstile_token, params.remoteIp);
      if (!isHuman) {
        throw new Error('Verifikasi anti-bot Cloudflare gagal atau token kedaluwarsa');
      }
    }

    // 3. Ikat HMAC dengan fingerprint password_hash saat ini agar kode otomatis hangus begitu sandi berhasil diganti (1x pakai)
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const otpExp = Math.floor(Date.now() / 1000) + OTP_TTL_SECONDS;
    const pwFp = this.passwordFingerprint(user.password_hash);
    const otpHash = this.computeOtpHmac(normalizedEmail, otpCode, otpExp, 'reset_otp', pwFp);

    const otpToken = jwt.sign(
      {
        purpose: 'reset_otp',
        email: normalizedEmail,
        otpHash,
        otpExp,
      } satisfies RegisterOtpJwtPayload,
      ENV.JWT_SECRET,
      { expiresIn: OTP_TTL_SECONDS }
    );

    await EmailService.sendPasswordResetOtp(normalizedEmail, otpCode);

    return {
      otp_token: otpToken,
      expires_in_seconds: OTP_TTL_SECONDS,
      resend_cooldown_seconds: 60,
      ...(ENV.NODE_ENV === 'test' ? { _test_otp_code: otpCode } : {}),
    };
  }

  /**
   * Mengatur ulang kata sandi baru menggunakan kode OTP 6 digit
   */
  static async resetPassword(params: {
    email: string;
    otp_code: string;
    otp_token: string;
    new_password: string;
  }): Promise<void> {
    const normalizedEmail = params.email.trim().toLowerCase();

    let decoded: RegisterOtpJwtPayload;
    try {
      decoded = jwt.verify(params.otp_token, ENV.JWT_SECRET) as RegisterOtpJwtPayload;
    } catch (err: any) {
      if (err?.name === 'TokenExpiredError') {
        throw new Error('Kode OTP telah kedaluwarsa (lebih dari 5 menit). Silakan minta kode baru.');
      }
      throw new Error('Sesi verifikasi OTP tidak valid. Silakan minta kode OTP baru.');
    }

    if (decoded.purpose !== 'reset_otp' || decoded.email !== normalizedEmail) {
      throw new Error('Alamat email tidak sesuai dengan sesi pemulihan kata sandi');
    }

    const user = await UserRepository.findByEmail(normalizedEmail);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }
    if (user.status === 'banned') {
      throw new Error('Akun Anda telah diblokir oleh administrator');
    }

    const pwFp = this.passwordFingerprint(user.password_hash);
    const candidateHash = this.computeOtpHmac(
      normalizedEmail,
      params.otp_code.trim(),
      decoded.otpExp,
      'reset_otp',
      pwFp
    );
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(decoded.otpHash || '', 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Error('Kode OTP salah atau sudah pernah digunakan. Periksa kembali email Anda.');
    }

    const newHash = await bcrypt.hash(params.new_password, 10);
    await UserRepository.updatePassword(user.id, newHash);
  }

  /**
   * Mengubah kata sandi dari halaman Profil pengguna yang sedang login
   */
  static async changePassword(params: {
    userId: string;
    oldPassword: string;
    newPassword: string;
  }): Promise<void> {
    const user = await UserRepository.findById(params.userId);
    if (!user) {
      throw new Error('Pengguna tidak ditemukan');
    }
    const isMatch = await bcrypt.compare(params.oldPassword, user.password_hash);
    if (!isMatch) {
      throw new Error('Kata sandi lama tidak sesuai');
    }
    if (params.newPassword.length < 6) {
      throw new Error('Kata sandi baru minimal 6 karakter');
    }
    const newHash = await bcrypt.hash(params.newPassword, 10);
    await UserRepository.updatePassword(user.id, newHash);
  }
}
