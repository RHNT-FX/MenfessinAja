import dotenv from 'dotenv';

dotenv.config();

const getEnv = (key: string, ...fallbacks: (string | undefined)[]): string | undefined => {
  const all = [process.env[key], ...fallbacks];
  for (const val of all) {
    if (val && typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return undefined;
};

const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

export const ENV = {
  PORT: Number(process.env.PORT) || 3000,
  NODE_ENV: process.env.NODE_ENV || 'production',
  API_BASE_URL: process.env.API_BASE_URL || 'https://www.menfessinaja.cloud',

  SUPABASE_URL: getEnv('SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL) || '',
  SUPABASE_ANON_KEY: getEnv('SUPABASE_ANON_KEY', process.env.SUPABASE_PUBLISHABLE_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) || '',
  SUPABASE_SERVICE_ROLE_KEY: getEnv('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SECRET_KEY) || '',
  SUPABASE_STORAGE_BUCKET: getEnv('SUPABASE_STORAGE_BUCKET') || 'posts-media',

  JWT_SECRET: getEnv('JWT_SECRET', process.env.SUPABASE_JWT_SECRET) || (isTestEnv ? 'test-only-jwt-secret-menfessinaja' : ''),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',

  CLOUDFLARE_TURNSTILE_SITE_KEY: process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '0x4AAAAAAGjuIe_0G4eSLjdp',
  CLOUDFLARE_TURNSTILE_SECRET_KEY: getEnv('CLOUDFLARE_TURNSTILE_SECRET_KEY') || (isTestEnv ? '1x0000000000000000000000000000000AA' : ''),

  MIDTRANS_SERVER_KEY: getEnv('MIDTRANS_SERVER_KEY') || (isTestEnv ? 'SB-Mid-server-demo' : ''),
  MIDTRANS_CLIENT_KEY: getEnv('MIDTRANS_CLIENT_KEY') || 'Mid-client-uj3A_c06c_KlIv-g',
  MIDTRANS_IS_PRODUCTION: process.env.MIDTRANS_IS_PRODUCTION === 'true',

  JUAN_ROUTER_API_KEY: getEnv('JUAN_ROUTER_API_KEY') || '',
  JUAN_ROUTER_BASE_URL: process.env.JUAN_ROUTER_BASE_URL || 'https://api.juanrouter.com/v1',
  JUAN_ROUTER_TEXT_MODEL: process.env.JUAN_ROUTER_TEXT_MODEL || 'deepseek-v4.1-flash',

  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || 'Menfessin Aja <noreply@menfessinaja.cloud>',
};
