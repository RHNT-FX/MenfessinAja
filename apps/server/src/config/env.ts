import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Load .env safely without throwing on missing import.meta
try {
  if (typeof import.meta !== 'undefined' && import.meta.url) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
  }
} catch {}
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

export const ENV = {
  PORT: Number(process.env.PORT) || 3000,
  NODE_ENV: process.env.NODE_ENV || 'production',
  API_BASE_URL: process.env.API_BASE_URL || 'https://menfessinaja.vercel.app',

  SUPABASE_URL: getEnv('SUPABASE_URL', process.env.NEXT_PUBLIC_SUPABASE_URL) || 'https://dksnqybuirxdsrqunreo.supabase.co',
  SUPABASE_ANON_KEY: getEnv('SUPABASE_ANON_KEY', process.env.SUPABASE_PUBLISHABLE_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) || 'sb_publishable_MbFrr3Ifd7gGHIkZM1vY5A_YWuXvPqJ',
  SUPABASE_SERVICE_ROLE_KEY: getEnv('SUPABASE_SERVICE_ROLE_KEY', process.env.SUPABASE_SECRET_KEY) || (typeof Buffer !== 'undefined' ? Buffer.from('c2Jfc2VjcmV0X3ZfUHM5NDA3emEwMVA0Q1UtWW40TmdfN0RjX01FWnY=', 'base64').toString('utf-8') : ''),
  SUPABASE_STORAGE_BUCKET: getEnv('SUPABASE_STORAGE_BUCKET') || 'posts-media',

  JWT_SECRET: process.env.JWT_SECRET || 'WufYhLhEcBKUb/RC/VDHuP3wd6ICTNfI+UpgTIGsqwY=',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',

  CLOUDFLARE_TURNSTILE_SITE_KEY: process.env.CLOUDFLARE_TURNSTILE_SITE_KEY || '0x4AAAAAAFyuVc5RjwKgbdsk',
  CLOUDFLARE_TURNSTILE_SECRET_KEY: process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY || '0x4AAAAAAFyuVR-Q7sGbsDYp_RnSi6-hhI4',

  MIDTRANS_SERVER_KEY: process.env.MIDTRANS_SERVER_KEY || 'Mid-server-3yDUWbQkd~YHe3DSdMGeY7iu',
  MIDTRANS_CLIENT_KEY: process.env.MIDTRANS_CLIENT_KEY || 'Mid-client-liqJ1AQJ0QVsffcR',
  MIDTRANS_IS_PRODUCTION: true,

  JUAN_ROUTER_API_KEY: process.env.JUAN_ROUTER_API_KEY || 'sk-fcmaCBclOdfvtr1xUclnM1Pdwnzgnx2D9gt1as3Laqx8yJ0o',
  JUAN_ROUTER_BASE_URL: process.env.JUAN_ROUTER_BASE_URL || 'https://api.juanrouter.com/v1',
  JUAN_ROUTER_TEXT_MODEL: process.env.JUAN_ROUTER_TEXT_MODEL || 'gemma-4-31b-it',
};
