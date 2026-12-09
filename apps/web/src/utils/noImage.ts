const LEGACY_PLACEHOLDER_PATTERNS = [
  'photo-1526170375885-4d8ecf77b99f',
  'photo-1582139329536-e7284fece509'
];

export const NO_IMAGE_PLACEHOLDER_URL = '/no-image.svg';

/**
 * Mengembalikan URL gambar asli jika valid, atau string kosong '' jika kosong / masih URL kamera placeholder lama
 */
export function normalizePostImage(url?: string | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (LEGACY_PLACEHOLDER_PATTERNS.some((p) => trimmed.includes(p))) {
    return '';
  }
  return trimmed;
}
