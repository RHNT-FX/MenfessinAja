<script setup lang="ts">
// =====================================================================
// KOMPONEN KARTU LAPORAN LOST & FOUND (LostFoundCard.vue)
// - Menampilkan satu kartu laporan barang hilang/ditemukan beserta foto, status,
//   tombol kontak langsung WhatsApp, tombol tutup laporan pemilik, & tombol lapor.
// - Layout responsif: flex-col di mobile, berubah menjadi flex-row di sm (>= 640px).
// =====================================================================
import { Flag, ImageOff } from 'lucide-vue-next';

export interface LostFoundCardItem {
  id: string;
  tipe: 'Ditemukan' | 'Hilang' | 'Selesai';
  title: string;
  location: string;
  time: string;
  description: string;
  image: string;
  actionText: string;
  isResolved: boolean;
}

defineProps<{
  item: LostFoundCardItem;
  whatsappLink: string;
  isOwner: boolean;
  isReported: boolean;
}>();

const emit = defineEmits<{
  (e: 'resolve'): void;
  (e: 'report'): void;
  (e: 'image-error'): void;
}>();
</script>

<template>
  <!-- Kartu laporan: border 1px #CDCAC1, sudut rounded-sm (2px), hover menggelapkan border -->
  <article class="bg-surface border border-border p-4 rounded-sm flex flex-col sm:flex-row gap-4 hover:border-ink/40 transition-colors">
    <!-- Thumbnail Gambar Kotak (lebar penuh di mobile, 144px / w-36 h-36 di layar >= 640px) -->
    <div class="w-full sm:w-36 h-36 shrink-0 bg-surface-muted border border-border/60 rounded-xs overflow-hidden">
      <img
        v-if="item.image"
        :src="item.image"
        :alt="item.title"
        @error="emit('image-error')"
        class="w-full h-full object-cover"
      />
      <!-- Placeholder jika pelapor tidak melampirkan foto -->
      <div
        v-else
        class="w-full h-full flex flex-col items-center justify-center bg-[#E8E6DF] text-ink-muted select-none"
      >
        <ImageOff class="w-6 h-6 opacity-55 mb-1" />
        <span class="text-[10px] font-bold tracking-widest uppercase opacity-75">NO IMAGE</span>
        <span class="text-[9px] opacity-60">Tidak ada foto</span>
      </div>
    </div>

    <!-- Konten Detail Laporan -->
    <div class="flex-1 flex flex-col justify-between">
      <div>
        <!-- Badge Status: Ditemukan (hijau), Hilang (kuning amber), Selesai (abu-abu) -->
        <div class="mb-1">
          <span
            class="px-2 py-0.5 rounded-xs font-bold text-[10px] uppercase"
            :class="[
              item.tipe === 'Ditemukan' ? 'bg-emerald-100 text-emerald-800' : '',
              item.tipe === 'Hilang' ? 'bg-amber-100 text-amber-900' : '',
              item.tipe === 'Selesai' ? 'bg-surface-muted text-ink-muted' : ''
            ]"
          >
            {{ item.tipe }}
          </span>
        </div>

        <h3 class="font-serif text-lg text-ink font-normal leading-snug mb-1">
          {{ item.title }}
        </h3>

        <div class="text-xs font-semibold text-ink mb-1">
          {{ item.location }}
        </div>

        <div class="text-[11px] text-ink-muted mb-2">
          {{ item.time }}
        </div>

        <p class="text-xs text-ink leading-relaxed line-clamp-2">
          {{ item.description }}
        </p>
      </div>

      <!-- Baris Aksi: Link WhatsApp Pelapor, Tombol Selesai Pemilik, dan Laporkan -->
      <div class="flex flex-wrap items-center justify-between gap-2 pt-3 mt-2 border-t border-border/40 text-xs">
        <span
          v-if="item.isResolved"
          class="text-[11px] font-semibold text-ink-muted"
        >
          {{ item.actionText }}
        </span>

        <div v-else class="flex flex-wrap items-center gap-3">
          <!-- Tautan langsung ke WhatsApp pelapor dengan pesan otomatis -->
          <a
            v-if="whatsappLink"
            :href="whatsappLink"
            target="_blank"
            rel="noopener noreferrer"
            class="font-semibold text-primary hover:underline text-xs cursor-pointer"
          >
            {{ item.actionText }}
          </a>
          <span v-else class="text-[11px] text-ink-muted">
            Kontak WA tidak tersedia
          </span>

          <!-- Tombol Tandai selesai hanya muncul untuk pemilik laporan -->
          <button
            v-if="isOwner"
            type="button"
            @click="emit('resolve')"
            class="text-[11px] text-ink-muted hover:text-ink underline cursor-pointer"
          >
            Tandai selesai
          </button>
        </div>

        <!-- Tombol Laporkan Konten ke Moderator -->
        <button
          type="button"
          @click="emit('report')"
          class="text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
          :class="
            isReported
              ? 'text-emerald-700 font-semibold'
              : 'text-ink-muted hover:text-red-700'
          "
        >
          <Flag class="w-3 h-3" />
          <span>{{ isReported ? 'Dilaporkan' : 'Laporkan' }}</span>
        </button>
      </div>
    </div>
  </article>
</template>
