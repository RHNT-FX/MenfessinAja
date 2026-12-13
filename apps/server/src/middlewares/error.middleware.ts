import type { Context } from 'hono';
import { ZodError } from 'zod';

export function errorHandler(err: Error, c: Context) {
  console.error('[API Error]:', err.message);

  if (err instanceof ZodError) {
    return c.json({
      success: false,
      message: err.errors[0]?.message || 'Validasi input gagal',
      errors: err.errors.map(e => ({
        field: e.path.join('.'),
        message: e.message
      }))
    }, 400);
  }

  const msg = err.message || '';

  if (msg.includes('diblokir') || msg.includes('banned') || msg.includes('Akses ditolak') || msg.includes('Hak akses')) {
    return c.json({
      success: false,
      message: msg
    }, 403);
  }

  if (msg.includes('sudah terdaftar') || msg.includes('sudah digunakan')) {
    return c.json({
      success: false,
      message: msg
    }, 409);
  }

  if (msg.includes('tidak ditemukan')) {
    return c.json({
      success: false,
      message: msg
    }, 404);
  }

  if (msg.includes('Mohon tunggu') || msg.includes('Terlalu banyak permintaan')) {
    return c.json({
      success: false,
      message: msg
    }, 429);
  }

  if (
    msg.includes('OTP') ||
    msg.includes('Token kirim ulang') ||
    msg.includes('maksimal') ||
    msg.includes('minimal') ||
    msg.includes('wajib') ||
    msg.includes('tidak sesuai') ||
    msg.includes('harus berbeda') ||
    msg.includes('tidak valid') ||
    msg.includes('verifikasi keamanan') ||
    msg.includes('Cloudflare') ||
    msg.includes('kedaluwarsa') ||
    msg.includes('kadaluarsa')
  ) {
    // Tetap kembalikan 401 khusus untuk kegagalan otentikasi JWT/Kredensial
    if (msg.includes('Token otentikasi') || msg.includes('Kredensial')) {
      return c.json({
        success: false,
        message: msg
      }, 401);
    }
    return c.json({
      success: false,
      message: msg
    }, 400);
  }

  if (msg.includes('Kredensial') || msg.includes('kata sandi') || msg.includes('Autentikasi') || msg.includes('Token')) {
    return c.json({
      success: false,
      message: msg
    }, 401);
  }

  return c.json({
    success: false,
    message: msg || 'Terjadi kesalahan internal pada peladen'
  }, 500);
}
