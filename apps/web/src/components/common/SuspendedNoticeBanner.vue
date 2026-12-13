<script setup lang="ts">
// =====================================================================
// KOMPONEN BANNER MODE PANTAU AKUN FLAGGED (SuspendedNoticeBanner.vue)
// - Ditampilkan di Profil & form kiriman apabila akun user berstatus 'suspended'.
// - Menjelaskan pembatasan lunak (soft restriction): tetap bisa baca feed,
//   namun setiap kiriman baru wajib ditinjau Admin & komentar dinonaktifkan sementara.
// =====================================================================
import { AlertTriangle } from 'lucide-vue-next';

withDefaults(
  defineProps<{
    compact?: boolean;
  }>(),
  {
    compact: false
  }
);
</script>

<template>
  <div
    class="bg-amber-50 border border-amber-300 text-amber-950 rounded-sm flex items-start gap-2.5 text-xs"
    :class="compact ? 'p-3' : 'p-3.5 sm:p-4'"
  >
    <AlertTriangle class="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
    <div class="space-y-0.5 leading-relaxed min-w-0">
      <div class="font-bold text-amber-900">
        Akun dalam Mode Pantau (Flag) oleh Admin
      </div>
      <p class="text-amber-900/90 text-[11px] sm:text-xs">
        <template v-if="compact">
          Setiap kiriman baru otomatis masuk antrean tinjauan Admin (<strong>Waiting</strong>) sebelum tayang. Fitur komentar &amp; promosi berbayar dinonaktifkan sementara hingga akun dipulihkan.
        </template>
        <template v-else>
          Kamu tetap bisa membaca seluruh kiriman di platform, namun setiap postingan baru (Menfess, Marketplace, Lost &amp; Found) otomatis masuk antrean moderasi Admin terlebih dahulu, fitur komentar dan promosi berbayar (Superchat/Boost) dinonaktifkan sementara sampai Admin memulihkan akunmu.
        </template>
      </p>
    </div>
  </div>
</template>
