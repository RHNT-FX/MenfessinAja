<script setup lang="ts">
// =====================================================================
// KOMPONEN PEMICU TULIS MENFESS (MenfessComposerBar.vue)
// - Komponen isi halaman Linimasa untuk membuka modal kirim menfess baru.
// - Menggunakan Vue 3 defineEmits agar parent (TimelineView) mengontrol pembukaan modal.
// =====================================================================
import { ArrowUpRight } from 'lucide-vue-next';

// Event 'open-create' dikirim ke TimelineView ketika tombol ditekan
const emit = defineEmits<{
  (e: 'open-create'): void;
}>();
</script>

<template>
  <!-- Kotak pemicu tulis menfess: background #FFFEFA (surface), border 1px #CDCAC1, sudut rounded-sm (2px) -->
  <div class="bg-surface border border-border p-4 mb-6 rounded-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
    <span class="text-xs text-ink-muted">Ada yang mau diceritain hari ini?</span>

    <!-- Tombol aksi utama warna Royal Blue (#284DB0) dengan efek skala kecil saat ditekan -->
    <button
      type="button"
      @click="emit('open-create')"
      class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-4 py-2 rounded-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
    >
      <span>Tulis Menfess</span>
      <ArrowUpRight class="w-3.5 h-3.5" />
    </button>
  </div>
</template>
