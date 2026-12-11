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
  <!-- Kartu laporan: tetap horizontal kompak di mobile & desktop (flex-row) dengan thumbnail kotak 1:1 -->
  <article class="bg-surface border border-border p-3.5 sm:p-4 rounded-sm flex flex-row gap-3 sm:gap-4 hover:border-ink/40 transition-colors">
    <!-- Thumbnail Gambar Kotak 1:1 (96px di mobile, 144px di sm >= 640px) agar tidak membesar di HP -->
    <div class="w-24 h-24 sm:w-36 sm:h-36 aspect-square shrink-0 bg-surface-muted border border-border/60 rounded-xs overflow-hidden">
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
        class="w-full h-full flex flex-col items-center justify-center bg-[#E8E6DF] text-ink-muted select-none p-1 text-center"
      >
        <ImageOff class="w-5 h-5 sm:w-6 sm:h-6 opacity-55 mb-1" />
        <span class="text-[9px] sm:text-[10px] font-bold tracking-widest uppercase opacity-75">NO IMAGE</span>
        <span class="hidden sm:inline text-[9px] opacity-60">Tidak ada foto</span>
      </div>
    </div>

    <!-- Konten Detail Laporan (min-w-0 mencegah overflow di layar sempit 360px) -->
    <div class="flex-1 min-w-0 flex flex-col justify-between">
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

        <h3 class="font-serif text-base sm:text-lg text-ink font-normal leading-snug mb-0.5 sm:mb-1 break-words">
          {{ item.title }}
        </h3>

        <div class="text-[11px] sm:text-xs font-semibold text-ink mb-0.5 truncate">
          {{ item.location }}
        </div>

        <div class="text-[10px] sm:text-[11px] text-ink-muted mb-1.5 sm:mb-2">
          {{ item.time }}
        </div>

        <p class="text-[11px] sm:text-xs text-ink leading-relaxed line-clamp-2 break-words">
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
