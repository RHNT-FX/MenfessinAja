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
};

/**
 * Mengonversi media_url (data:image/...;base64,...) menjadi public URL Supabase Storage.
 * Mengembalikan null bila upload gagal atau format tidak valid agar INSERT ke tabel posts
 * tidak gagal karena batas VARCHAR(500).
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

  // URL HTTP/path biasa yang sudah ringkas
  if (!trimmed.startsWith('data:image/')) {
    return trimmed.length <= 500 ? trimmed : null;
  }

  // Mode test / in-memory tanpa koneksi Supabase
  if (!isSupabaseConfigured) {
    return trimmed;
  }

  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(trimmed);
  if (!match) {
    console.warn('[Storage] Format data URL media tidak valid, melewati lampiran media.');
    return null;
  }

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = MIME_TO_EXT[mimeType] || 'webp';
  const base64Data = match[2].replace(/\s+/g, '');

  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    console.warn(`[Storage] Ukuran media (${buffer.length} bytes) di luar batas 2MB, melewati lampiran.`);
    return null;
  }

  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'misc';
  const objectPath = `${safeFolder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  try {
    const bucket = ENV.SUPABASE_STORAGE_BUCKET || 'posts-media';
    const { error } = await supabase.storage.from(bucket).upload(objectPath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

    if (error) {
      console.warn('[Storage] Gagal upload media ke Supabase Storage:', error.message);
      return null;
    }

    const { data: publicData } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    const publicUrl = publicData?.publicUrl || null;
    if (publicUrl && publicUrl.length <= 500) {
      return publicUrl;
    }
    return null;
  } catch (err) {
    console.warn('[Storage] Exception saat upload media ke Supabase Storage:', err);
    return null;
  }
}
