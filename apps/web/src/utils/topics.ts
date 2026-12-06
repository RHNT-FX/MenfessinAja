export interface MenfessTopic {
  slug: string;
  sidebarLabel: string;
  categoryValue: string;
  tagLabel: string;
}

export const MENFESS_TOPICS: MenfessTopic[] = [
  { slug: '', sidebarLabel: 'Semua cerita', categoryValue: '', tagLabel: 'Semua cerita' },
  { slug: 'curhat', sidebarLabel: '# curhat', categoryValue: 'Curhat', tagLabel: '#curhat' },
  { slug: 'akademik', sidebarLabel: '# akademik', categoryValue: 'Akademik', tagLabel: '#akademik' },
  { slug: 'tanya', sidebarLabel: '# tanya', categoryValue: 'Tanya', tagLabel: '#tanya' },
  { slug: 'apresiasi', sidebarLabel: '# apresiasi', categoryValue: 'Apresiasi', tagLabel: '#apresiasi' },
  { slug: 'info-kampus', sidebarLabel: '# info kampus', categoryValue: 'Info kampus', tagLabel: '#infokampus' }
];

export function normalizeTopicKey(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[-_\s]+/g, '')
    .trim();
  if (cleaned === 'semuacerita' || cleaned === 'all' || cleaned === 'semua') {
    return '';
  }
  return cleaned;
}

export function getPostTopicKey(categoryPill?: string | null): string {
  const key = normalizeTopicKey(categoryPill);
  return key || 'curhat';
}

export function findTopicByAny(raw?: string | null): MenfessTopic {
  const key = normalizeTopicKey(raw);
  if (!key) return MENFESS_TOPICS[0];
  return (
    MENFESS_TOPICS.find(
      (t) => normalizeTopicKey(t.slug) === key || normalizeTopicKey(t.categoryValue) === key
    ) || MENFESS_TOPICS[0]
  );
}
