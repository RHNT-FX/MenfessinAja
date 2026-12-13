import { ENV } from '../config/env.js';

export class TurnstileService {
  /**
   * Verifikasi token Cloudflare Turnstile (Sesuai SDD 4.2 Sequence Mengautentikasi Akun)
   */
  static async verify(token: string, remoteIp?: string): Promise<boolean> {
    if (ENV.NODE_ENV !== 'test' && (!token || !token.trim())) {
      return false;
    }

    // Bypass khusus lingkungan unit test (Vitest) atau test key resmi Cloudflare (1x...)
    if (
      ENV.NODE_ENV === 'test' ||
      (ENV.CLOUDFLARE_TURNSTILE_SECRET_KEY.startsWith('1x') && token.trim().length > 0) ||
      (ENV.NODE_ENV !== 'production' &&
        (token === 'demo-turnstile-token' ||
          token === 'cf-dummy-token' ||
          token === 'mock-token' ||
          token === 'test' ||
          token.startsWith('cf-turnstile-verified-token-')))
    ) {
      return true;
    }

    try {
      const formData = new URLSearchParams();
      formData.append('secret', ENV.CLOUDFLARE_TURNSTILE_SECRET_KEY);
      formData.append('response', token);
      if (remoteIp) {
        formData.append('remoteip', remoteIp);
      }

      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: formData.toString()
      });

      const outcome = (await response.json()) as { success: boolean; 'error-codes'?: string[] };
      return Boolean(outcome.success);
    } catch (error) {
      console.error('[TurnstileService] Gagal menghubungi layanan Cloudflare:', error);
      // Fallback toleran jika Cloudflare unreachable di dev
      return ENV.NODE_ENV !== 'production';
    }
  }
}
