<script setup lang="ts">
// =====================================================================
// KOMPONEN FOOTER UTAMA (AppFooter.vue)
// - Dipisahkan dari App.vue agar struktur komponen lebih modular (header, isi, footer).
// - Menggunakan border-t (1px solid #CDCAC1), background #F5F2EA (canvas),
//   dan tata letak Flexbox responsif (vertikal di mobile, horizontal di sm >= 640px).
// =====================================================================
</script>

<template>
  <!-- Footer responsif dengan garis pembatas atas 1px (border-t border-border) -->
  <footer class="border-t border-border bg-canvas py-8 text-xs text-ink-muted">
    <!-- Container utama: flex-col di mobile, berubah menjadi flex-row di layar >= 640px (sm) -->
    <div class="w-full px-4 sm:px-8 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-4">
      <p class="font-medium">Menfessin Aja. © 2026</p>

      <!-- Navigasi footer menggunakan Vue Router (<router-link>) tanpa reload halaman -->
      <nav aria-label="Navigasi Footer" class="flex items-center gap-4 text-ink-muted">
        <router-link to="/privasi" class="hover:text-ink transition-colors">Privasi</router-link>
        <span aria-hidden="true">/</span>
        <router-link to="/pedoman" class="hover:text-ink transition-colors">Pedoman</router-link>
        <span aria-hidden="true">/</span>
        <router-link to="/bantuan" class="hover:text-ink transition-colors">Bantuan</router-link>
      </nav>
    </div>
  </footer>
</template>
