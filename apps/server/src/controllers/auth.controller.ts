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

  static async requestEmailChangeOtp(c: Context) {
    const user = c.get('user');
    const body = await c.req.json();
    const newEmail = typeof body.email === 'string' ? body.email : '';
    const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';

    const result = await AuthService.requestEmailChangeOtp({
      userId: user.id,
      newEmail,
      currentPassword,
    });

    return c.json({
      success: true,
      message: 'Kode OTP verifikasi telah dikirim ke alamat email baru Anda',
      data: result,
    }, 200);
  }

  static async updateProfile(c: Context) {
    const user = c.get('user');
    const body = await c.req.json();
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    const otpCode = typeof body.otp_code === 'string' ? body.otp_code : '';
    const otpToken = typeof body.otp_token === 'string' ? body.otp_token : '';

    const result = await AuthService.confirmEmailChange({
      userId: user.id,
      newEmail: rawEmail,
      otpCode,
      otpToken,
    });

    return c.json({
      success: true,
      message: 'Alamat email berhasil diverifikasi dan diperbarui',
      data: result,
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
