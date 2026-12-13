import {
  LoginSchema,
  RegisterSchema,
  RequestPasswordResetOtpSchema,
  RequestRegisterOtpSchema,
  ResetPasswordSchema,
} from '@menfessin-aja/shared';
import type { Context } from 'hono';
import { AuthService } from '../services/auth.service.js';

export class AuthController {
  static async requestOtp(c: Context) {
    const body = await c.req.json();
    const validated = RequestRegisterOtpSchema.parse(body);

    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for');
    const result = await AuthService.requestRegisterOtp({
      ...validated,
      remoteIp: clientIp
    });

    return c.json({
      success: true,
      message: 'Kode OTP 6 digit telah dikirimkan ke email Anda',
      data: result
    }, 200);
  }

  static async register(c: Context) {
    const body = await c.req.json();
    const validated = RegisterSchema.parse(body);

    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for');
    const result = await AuthService.register({
      ...validated,
      remoteIp: clientIp
    });

    return c.json({
      success: true,
      message: 'Registrasi berhasil',
      data: result
    }, 201);
  }

  static async login(c: Context) {
    const body = await c.req.json();
    const validated = LoginSchema.parse(body);

    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for');
    const result = await AuthService.login({
      ...validated,
      remoteIp: clientIp
    });

    return c.json({
      success: true,
      message: 'Login berhasil',
      data: result
    }, 200);
  }

  static async me(c: Context) {
    const user = c.get('user');
    return c.json({
      success: true,
      data: { user }
    }, 200);
  }

  static async updateProfile(c: Context) {
    const user = c.get('user');
    const body = await c.req.json();
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return c.json({
        success: false,
        message: 'Format alamat email baru tidak valid'
      }, 400);
    }
    const { UserRepository } = await import('../repositories/user.repository.js');
    const updated = await UserRepository.updateEmail(user.id, rawEmail);
    if (!updated) {
      return c.json({ success: false, message: 'Pengguna tidak ditemukan' }, 404);
    }
    const safeUser = {
      id: updated.id,
      email: updated.email,
      role: updated.role,
      status: updated.status,
      created_at: updated.created_at
    };
    const newToken = AuthService.generateToken(updated);
    return c.json({
      success: true,
      message: 'Profil berhasil diperbarui',
      data: { user: safeUser, token: newToken }
    }, 200);
  }

  static async requestPasswordResetOtp(c: Context) {
    const body = await c.req.json();
    const validated = RequestPasswordResetOtpSchema.parse(body);

    const clientIp = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for');
    const result = await AuthService.requestPasswordResetOtp({
      ...validated,
      remoteIp: clientIp
    });

    return c.json({
      success: true,
      message: 'Kode OTP pemulihan kata sandi telah dikirimkan ke email Anda',
      data: result
    }, 200);
  }

  static async resetPassword(c: Context) {
    const body = await c.req.json();
    const validated = ResetPasswordSchema.parse(body);

    await AuthService.resetPassword(validated);

    return c.json({
      success: true,
      message: 'Kata sandi berhasil diatur ulang. Silakan masuk dengan kata sandi baru Anda.'
    }, 200);
  }

  static async updatePassword(c: Context) {
    const user = c.get('user');
    const body = await c.req.json();
    if (!body.old_password || !body.new_password) {
      return c.json({
        success: false,
        message: 'Kata sandi lama dan baru wajib diisi'
      }, 400);
    }
    const { token } = await AuthService.changePassword({
      userId: user.id,
      oldPassword: String(body.old_password),
      newPassword: String(body.new_password)
    });
    return c.json({
      success: true,
      message: 'Kata sandi berhasil diubah',
      data: { token }
    }, 200);
  }
}
