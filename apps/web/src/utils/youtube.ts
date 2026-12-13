// =====================================================================
// UTILITAS DETEKSI LINK & METADATA YOUTUBE (youtube.ts)
// - Mendeteksi URL YouTube (watch, youtu.be, shorts, live, embed, music).
// - Menyediakan daftar kandidat thumbnail adaptif (landscape 16:9 & portrait/Shorts 9:16).
// - Mengambil judul, nama channel, dan orientasi video via YouTube oEmbed + cache memori.
// =====================================================================

export type YouTubeOrientation = 'landscape' | 'portrait';

export interface ParsedYouTubeLink {
  videoId: string;
  rawMatch: string;
  openUrl: string;
  canonicalUrl: string;
  isShortUrl: boolean;
  initialOrientation: YouTubeOrientation;
}

export interface YouTubeOEmbedMeta {
  title?: string;
  authorName?: string;
  orientation?: YouTubeOrientation;
}

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be'
]);

const YOUTUBE_TOKEN_REGEX =
  /(?:^|[\s(['"])((?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s<>'"`]+)/gi;

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const oEmbedCache = new Map<string, YouTubeOEmbedMeta | null>();
const oEmbedInFlight = new Map<string, Promise<YouTubeOEmbedMeta | null>>();

/**
 * Mengekstrak link YouTube valid pertama dari teks bebas (menfess / komentar).
 */
export function extractYouTubeLink(text?: string | null): ParsedYouTubeLink | null {
  if (!text) return null;

  YOUTUBE_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = YOUTUBE_TOKEN_REGEX.exec(text)) !== null) {
    const rawToken = (match[1] || '').replace(/[.,!?;:)\]}'"]+$/, '');
    const withProtocol = /^https?:\/\//i.test(rawToken) ? rawToken : `https://${rawToken}`;

    let url: URL;
    try {
      url = new URL(withProtocol);
    } catch {
      continue;
    }

    const host = url.hostname.toLowerCase();
    if (!ALLOWED_YOUTUBE_HOSTS.has(host)) continue;

    const segments = url.pathname.split('/').filter(Boolean);
    let videoId: string | null = null;
    let isShortUrl = false;

    if (host.endsWith('youtu.be')) {
      videoId = segments[0] || null;
    } else if (segments[0] === 'watch') {
      videoId = url.searchParams.get('v');
    } else if (segments[0] === 'shorts' && segments[1]) {
      videoId = segments[1];
      isShortUrl = true;
    } else if ((segments[0] === 'live' || segments[0] === 'embed') && segments[1]) {
      videoId = segments[1];
    }

    if (!videoId || !VIDEO_ID_REGEX.test(videoId)) continue;

    return {
      videoId,
      rawMatch: rawToken,
      openUrl: url.toString(),
      canonicalUrl: isShortUrl
        ? `https://www.youtube.com/shorts/${videoId}`
        : `https://www.youtube.com/watch?v=${videoId}`,
      isShortUrl,
      initialOrientation: isShortUrl ? 'portrait' : 'landscape'
    };
  }

  return null;
}

/**
 * Menghapus URL YouTube mentah dari teks tampilan agar kartu menfess terlihat bersih
 * saat kartu preview thumbnail YouTube ditampilkan.
 */
export function stripYouTubeLinkFromText(text?: string | null): string {
  if (!text) return '';
  const parsed = extractYouTubeLink(text);
  if (!parsed) return text;

  const idx = text.indexOf(parsed.rawMatch);
  if (idx === -1) return text;

  const combined = text.slice(0, idx) + text.slice(idx + parsed.rawMatch.length);
  return combined
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([.,!?;:])/g, '$1')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Daftar fallback URL thumbnail YouTube sesuai orientasi video.
 */
export function getYouTubeThumbnailCandidates(
  videoId: string,
  orientation: YouTubeOrientation
): string[] {
  const files =
    orientation === 'portrait'
      ? ['oar2.jpg', 'maxresdefault.jpg', 'hqdefault.jpg', 'mqdefault.jpg']
      : ['maxresdefault.jpg', 'sddefault.jpg', 'hqdefault.jpg', 'mqdefault.jpg'];

  return files.map((file) => `https://i.ytimg.com/vi/${videoId}/${file}`);
}

/**
 * Mengambil metadata judul, channel, dan rasio video melalui YouTube oEmbed (dengan cache in-memory).
 */
export async function fetchYouTubeOEmbed(
  parsed: ParsedYouTubeLink
): Promise<YouTubeOEmbedMeta | null> {
  const cacheKey = `${parsed.videoId}:${parsed.isShortUrl ? 'shorts' : 'watch'}`;

  if (oEmbedCache.has(cacheKey)) {
    return oEmbedCache.get(cacheKey) ?? null;
  }

  const existing = oEmbedInFlight.get(cacheKey);
  if (existing) return existing;

  const requestPromise = (async (): Promise<YouTubeOEmbedMeta | null> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    try {
      const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`;
      const res = await fetch(endpoint, { signal: controller.signal });
      if (!res.ok) {
        if (res.status === 404 || res.status === 401 || res.status === 403) {
          oEmbedCache.set(cacheKey, null);
        }
        return null;
      }

      const data = await res.json();
      const width = Number(data?.width || data?.thumbnail_width || 0);
      const height = Number(data?.height || data?.thumbnail_height || 0);

      let orientation: YouTubeOrientation | undefined;
      if (parsed.isShortUrl) {
        orientation = 'portrait';
      } else if (height > 0 && width > 0) {
        orientation = height > width ? 'portrait' : 'landscape';
      }

      const meta: YouTubeOEmbedMeta = {
        title: typeof data?.title === 'string' ? data.title : undefined,
        authorName: typeof data?.author_name === 'string' ? data.author_name : undefined,
        orientation
      };
      oEmbedCache.set(cacheKey, meta);
      return meta;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
      oEmbedInFlight.delete(cacheKey);
    }
  })();

  oEmbedInFlight.set(cacheKey, requestPromise);
  return requestPromise;
}
