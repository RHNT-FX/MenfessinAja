<script setup lang="ts">
// =====================================================================
// KOMPONEN KARTU PREVIEW YOUTUBE ADAPTIF (YouTubePreviewCard.vue)
// - Mendeteksi link YouTube di teks kiriman / komentar dan menampilkan thumbnail
//   yang dapat diklik langsung menuju video YouTube terkait.
// - Adaptif terhadap orientasi video:
//   1) Video Landscape -> kartu rasio 16:9 (aspect-video).
//   2) Video Portrait / Shorts -> layout split horizontal ringkas (thumbnail 9:16
//      di kiri selebar 104-120px + info di kanan) agar card tidak terlalu tinggi.
// =====================================================================
import {
  extractYouTubeLink,
  fetchYouTubeOEmbed,
  getYouTubeThumbnailCandidates,
  type YouTubeOrientation
} from '@/utils/youtube';
import { ExternalLink, Play } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    text?: string | null;
    compact?: boolean;
  }>(),
  {
    text: '',
    compact: false
  }
);

const parsed = computed(() => extractYouTubeLink(props.text));
const orientation = ref<YouTubeOrientation>('landscape');
const videoTitle = ref('');
const authorName = ref('');
const thumbIndex = ref(0);
const allThumbsFailed = ref(false);

const thumbnailCandidates = computed(() =>
  parsed.value ? getYouTubeThumbnailCandidates(parsed.value.videoId, orientation.value) : []
);

const currentThumbUrl = computed(() =>
  !allThumbsFailed.value ? thumbnailCandidates.value[thumbIndex.value] || '' : ''
);

function advanceThumbnail() {
  if (thumbIndex.value + 1 < thumbnailCandidates.value.length) {
    thumbIndex.value += 1;
  } else {
    allThumbsFailed.value = true;
  }
}

function handleImageLoad(event: Event) {
  const img = event.target as HTMLImageElement | null;
  if (!img) return;

  // YouTube mengembalikan gambar placeholder abu-abu berukuran 120x90 jika resolusi tidak tersedia
  if (img.naturalWidth > 0 && img.naturalWidth <= 120) {
    advanceThumbnail();
    return;
  }

  if (img.naturalHeight > img.naturalWidth && orientation.value !== 'portrait') {
    orientation.value = 'portrait';
  }
}

watch(
  () => parsed.value?.videoId,
  async (videoId) => {
    thumbIndex.value = 0;
    allThumbsFailed.value = false;
    videoTitle.value = '';
    authorName.value = '';

    const current = parsed.value;
    if (!videoId || !current) return;

    orientation.value = current.initialOrientation;

    const meta = await fetchYouTubeOEmbed(current);
    // Pastikan videoId belum berubah selama request oEmbed berlangsung
    if (parsed.value?.videoId !== videoId || !meta) return;

    if (meta.title) videoTitle.value = meta.title;
    if (meta.authorName) authorName.value = meta.authorName;

    if (meta.orientation && meta.orientation !== orientation.value) {
      orientation.value = meta.orientation;
      thumbIndex.value = 0;
      allThumbsFailed.value = false;
    }
  },
  { immediate: true }
);
</script>

<template>
  <a
    v-if="parsed"
    :href="parsed.openUrl"
    target="_blank"
    rel="noopener noreferrer"
    @click.stop
    class="group block rounded-sm border border-border bg-surface hover:border-ink/40 overflow-hidden transition-all shadow-2xs no-underline"
    :class="
      orientation === 'portrait'
        ? compact
          ? 'max-w-[340px] w-full'
          : 'max-w-[400px] w-full'
        : compact
        ? 'max-w-[340px] w-full'
        : 'max-w-[440px] w-full'
    "
  >
    <!-- CABANG A: VIDEO PORTRAIT / SHORTS (Split Horizontal Ringkas agar tinggi card terkontrol) -->
    <div v-if="orientation === 'portrait'" class="flex flex-row items-stretch">
      <!-- Thumbnail Vertikal 9:16 di Sisi Kiri (lebar dibatasi agar tetap ringkas) -->
      <div
        class="aspect-[9/16] shrink-0 bg-ink relative overflow-hidden"
        :class="compact ? 'w-[84px] sm:w-[96px]' : 'w-[104px] sm:w-[120px]'"
      >
        <img
          v-if="currentThumbUrl"
          :src="currentThumbUrl"
          :alt="videoTitle || 'Thumbnail YouTube Shorts'"
          loading="lazy"
          @load="handleImageLoad"
          @error="advanceThumbnail"
          class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <div
          v-else
          class="w-full h-full flex items-center justify-center bg-ink text-white/70 text-[10px] font-semibold px-2 text-center"
        >
          YouTube Shorts
        </div>

        <div class="absolute inset-0 bg-black/15 group-hover:bg-black/25 transition-colors flex items-center justify-center">
          <span
            class="bg-red-600/95 text-white rounded-full shadow-md flex items-center justify-center group-hover:scale-110 transition-transform"
            :class="compact ? 'w-8 h-8' : 'w-9 h-9 sm:w-10 sm:h-10'"
          >
            <Play class="w-4 h-4 fill-white ml-0.5" />
          </span>
        </div>

        <span class="absolute top-1.5 left-1.5 bg-black/75 text-white text-[8px] font-bold px-1.5 py-0.5 rounded-xs uppercase tracking-wider">
          SHORTS
        </span>
      </div>

      <!-- Panel Info Video di Sisi Kanan -->
      <div class="flex-1 min-w-0 p-3 sm:p-3.5 bg-canvas/80 border-l border-border flex flex-col justify-between gap-2">
        <div class="space-y-1.5 min-w-0">
          <span class="inline-block text-[10px] font-bold uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded-xs w-fit">
            YouTube Shorts
          </span>
          <div class="font-semibold text-xs sm:text-sm text-ink line-clamp-3 leading-snug break-words">
            {{ videoTitle || 'Tonton Video YouTube Shorts' }}
          </div>
          <div class="text-[11px] text-ink-muted truncate">
            {{ authorName || 'youtube.com' }}
          </div>
        </div>

        <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-primary group-hover:underline">
          <span>Tonton di YouTube</span>
          <ExternalLink class="w-3 h-3 shrink-0" />
        </span>
      </div>
    </div>

    <!-- CABANG B: VIDEO LANDSCAPE (Kartu Widescreen 16:9) -->
    <div v-else class="flex flex-col">
      <div class="w-full aspect-video bg-ink relative overflow-hidden">
        <img
          v-if="currentThumbUrl"
          :src="currentThumbUrl"
          :alt="videoTitle || 'Thumbnail YouTube'"
          loading="lazy"
          @load="handleImageLoad"
          @error="advanceThumbnail"
          class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <div
          v-else
          class="w-full h-full flex items-center justify-center bg-ink text-white/75 text-xs font-semibold"
        >
          Preview YouTube
        </div>

        <div class="absolute inset-0 bg-black/15 group-hover:bg-black/25 transition-colors flex items-center justify-center">
          <span
            class="bg-red-600/95 text-white rounded-full shadow-md flex items-center justify-center group-hover:scale-110 transition-transform"
            :class="compact ? 'w-9 h-9' : 'w-10 h-10 sm:w-12 sm:h-12'"
          >
            <Play class="w-4 h-4 sm:w-5 sm:h-5 fill-white ml-0.5" />
          </span>
        </div>

        <span class="absolute bottom-2 right-2 bg-black/75 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-xs tracking-wider">
          YouTube
        </span>
      </div>

      <div class="px-3 py-2.5 bg-canvas/80 border-t border-border flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="font-semibold text-xs text-ink line-clamp-2 leading-snug break-words">
            {{ videoTitle || 'Tonton Video di YouTube' }}
          </div>
          <div class="text-[10px] text-ink-muted truncate mt-0.5">
            {{ authorName ? `${authorName} · youtube.com` : 'youtube.com' }}
          </div>
        </div>
        <ExternalLink class="w-3.5 h-3.5 text-ink-muted group-hover:text-primary shrink-0 transition-colors" />
      </div>
    </div>
  </a>
</template>
