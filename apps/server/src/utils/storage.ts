// =====================================================================
// SUPABASE STORAGE HELPER - MENFESSIN AJA
// Mengunggah gambar data URL (base64 WebP/JPEG/PNG) ke bucket Supabase Storage
// agar kolom posts.media_url (VARCHAR(500)) menyimpan URL publik yang ringkas.
// =====================================================================

import crypto from 'node:crypto';
import { ENV } from '../config/env.js';
import { isSupabaseConfigured, supabase } from '../config/supabase.js';

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB sesuai limit bucket posts-media

const MIME_TO_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
};

function badMediaError(message: string): Error {
  const err = new Error(message) as Error & { statusCode?: number };
  err.statusCode = 400;
  return err;
}

function validateExternalMediaUrl(rawUrl: string): string {
  if (rawUrl.length > 500) {
    throw badMediaError('URL media terlalu panjang (maksimal 500 karakter).');
  }

  // Izinkan path relatif lokal yang aman (tanpa protocol-relative '//' atau path traversal '..')
  if (rawUrl.startsWith('/') && !rawUrl.startsWith('//') && !rawUrl.includes('..')) {
    return rawUrl;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw badMediaError('URL media tidak valid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badMediaError('Protokol URL media tidak diizinkan (wajib http/https).');
  }

  return rawUrl;
}

/**
 * Memvalidasi & mengonversi media_url (data:image/...;base64,...) menjadi public URL Supabase Storage.
 * Menolak format XSS (SVG, javascript:, HTML data URL) serta gagal keras bila upload DB bermasalah.
 */
export async function resolveMediaUrlForStorage(
  mediaUrl: string | null | undefined,
  folder: string
): Promise<string | null> {
  if (!mediaUrl || typeof mediaUrl !== 'string') {
    return null;
  }

  const trimmed = mediaUrl.trim();
  if (!trimmed) {
    return null;
  }

  // URL HTTP/path biasa yang bukan data URL
  if (!trimmed.toLowerCase().startsWith('data:')) {
    return validateExternalMediaUrl(trimmed);
  }

  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/s.exec(trimmed);
  if (!match) {
    throw badMediaError('Format gambar data URL tidak valid atau tidak didukung.');
  }

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) {
    throw badMediaError('Format gambar tidak didukung (hanya WebP, JPEG, PNG, atau GIF).');
  }

  const base64Data = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw badMediaError('Ukuran gambar melebihi batas maksimal 2MB atau berkas rusak.');
  }

  // Mode test / in-memory tanpa koneksi Supabase
  if (!isSupabaseConfigured) {
    return trimmed;
  }

  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'misc';
  const objectPath = `${safeFolder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  const bucket = ENV.SUPABASE_STORAGE_BUCKET || 'posts-media';
  const { error } = await supabase.storage.from(bucket).upload(objectPath, buffer, {
    contentType: mimeType,
    upsert: false,
  });

  if (error) {
    console.error('[Storage] Gagal upload media ke Supabase Storage:', error.message);
    throw new Error(`Gagal mengunggah media ke penyimpanan: ${error.message}`);
  }

  const { data: publicData } = supabase.storage.from(bucket).getPublicUrl(objectPath);
  const publicUrl = publicData?.publicUrl || null;
  if (!publicUrl || publicUrl.length > 500) {
    throw new Error('URL publik media hasil unggahan tidak valid');
  }
  return publicUrl;
}
