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

  if (msg.includes('Kredensial') || msg.includes('kata sandi') || msg.includes('Autentikasi') || msg.includes('Token')) {
    return c.json({
      success: false,
      message: msg
    }, 401);
  }

  if (msg.includes('diblokir') || msg.includes('banned') || msg.includes('Akses ditolak') || msg.includes('Hak akses')) {
    return c.json({
      success: false,
      message: msg
    }, 403);
  }

  if (msg.includes('sudah terdaftar')) {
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

  if (msg.includes('Mohon tunggu')) {
    return c.json({
      success: false,
      message: msg
    }, 429);
  }

  if (
    msg.includes('tidak valid') ||
    msg.includes('wajib') ||
    msg.includes('minimal') ||
    msg.includes('maksimal') ||
    msg.includes('OTP') ||
    msg.includes('Cloudflare') ||
    msg.includes('kedaluwarsa') ||
    msg.includes('kadaluarsa') ||
    msg.includes('tidak sesuai')
  ) {
    return c.json({
      success: false,
      message: msg
    }, 400);
  }

  return c.json({
    success: false,
    message: msg || 'Terjadi kesalahan internal pada peladen'
  }, 500);
}
