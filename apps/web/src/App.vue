<script setup lang="ts">
// =====================================================================
// ROOT LAYOUT APLIKASI (App.vue)
// - Membungkus seluruh halaman dengan struktur Flexbox vertikal (min-h-screen flex-col)
//   agar AppFooter selalu menempel di bawah meski konten pendek.
// - overflow-x-hidden mencegah munculnya scrollbar horizontal yang tidak diinginkan.
// - Konten dinamis halaman dirender di dalam <router-view /> sesuai URL Vue Router.
// =====================================================================
import AppFooter from '@/components/layout/AppFooter.vue';
import AppNavbar from '@/components/layout/AppNavbar.vue';
import { useAuthStore } from '@/stores/auth';
import { onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();

function handleUnauthorizedSession() {
  if (authStore.token || authStore.user) {
    authStore.logout();
  }
}

onMounted(() => {
  window.addEventListener('menfess:auth-unauthorized', handleUnauthorizedSession);
});

onUnmounted(() => {
  window.removeEventListener('menfess:auth-unauthorized', handleUnauthorizedSession);
});

watch(
  [() => authStore.isAuthenticated, () => authStore.isAdmin],
  ([isAuth, isAdminUser]) => {
    if (!isAuth && (route.meta.requiresAuth || route.meta.requiresAdmin)) {
      router.replace({ path: '/login', query: { redirect: route.fullPath } });
    } else if (isAuth && !isAdminUser && route.meta.requiresAdmin) {
      router.replace('/');
    }
  }
);
</script>

<template>
  <!-- Wrapper utama: Flexbox vertikal tinggi penuh (100vh) dengan warna dasar #F5F2EA -->
  <div class="min-h-screen flex flex-col bg-canvas text-ink font-sans selection:bg-blue-100 selection:text-blue-900 overflow-x-clip">
    <!-- Komponen Header / Navbar Utama (sticky top) -->
    <AppNavbar />

    <!-- Area Konten Utama Dinamis: flex-1 mengisi sisa tinggi ruang di antara Header & Footer -->
    <main class="flex-1 w-full px-4 sm:px-8 lg:px-12 py-6 sm:py-8">
      <router-view />
    </main>

    <!-- Komponen Footer Terpisah -->
    <AppFooter />
  </div>
</template>
