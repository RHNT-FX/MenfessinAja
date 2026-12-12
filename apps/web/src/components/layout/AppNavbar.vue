<script setup lang="ts">
// =====================================================================
// KOMPONEN HEADER / NAVBAR UTAMA (AppNavbar.vue)
// - Menempel di atas layar (sticky top-0 z-40) dengan border bawah 1px (#CDCAC1).
// - Navigasi utama tampil di desktop (lg >= 1024px) di tengah bar, serta
//   tampil sebagai bar scrollable (overflow-x-auto) di mobile & tablet (< 1024px / lg:hidden).
// - Menyesuaikan tombol secara dinamis sesuai status login (Pinia authStore).
// =====================================================================
import { useAuthStore } from '@/stores/auth';
import { LogOut, ShieldCheck, User } from 'lucide-vue-next';
import { useRoute, useRouter } from 'vue-router';

const authStore = useAuthStore();
const router = useRouter();
const route = useRoute();

// Menghapus sesi login dan mengarahkan kembali ke halaman utama
function handleLogout() {
  authStore.logout();
  router.push('/');
}
</script>

<template>
  <!-- Header sticky: selalu terlihat saat halaman di-scroll, garis batas bawah 1px (border-b) -->
  <header class="w-full bg-canvas border-b border-border sticky top-0 z-40">
    <!-- Baris atas Navbar (tinggi 80px / h-20), layout Flex horizontal -->
    <div class="w-full px-4 sm:px-8 lg:px-12 h-20 flex items-center justify-between gap-6">
      <!-- Logo & Brand Header (kembali ke '/' saat diklik) -->
      <div class="flex items-center gap-4">
        <router-link to="/" class="flex flex-col text-left group">
          <span class="font-black text-2xl sm:text-3xl tracking-tighter text-ink select-none group-hover:text-primary transition-colors">
            Menfessin Aja.
          </span>
          <span class="text-[11px] text-ink-muted leading-tight hidden sm:block">
            Papan cerita & kabar kampus
          </span>
        </router-link>
      </div>

      <!-- Navigasi Utama Desktop (tampil di layar >= 1024px / lg:flex) -->
      <nav aria-label="Navigasi Utama" class="hidden lg:flex items-center gap-1.5 text-xs font-semibold">
        <router-link
          to="/"
          class="px-3.5 py-2 rounded-sm transition-colors"
          :class="route.path === '/' || route.path.startsWith('/menfess') ? 'bg-primary-soft text-primary font-bold' : 'text-ink-muted hover:text-ink hover:bg-surface-muted'"
        >
          Menfess
        </router-link>
        <router-link
          to="/marketplace"
          class="px-3.5 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/marketplace') ? 'bg-primary-soft text-primary font-bold' : 'text-ink-muted hover:text-ink hover:bg-surface-muted'"
        >
          Marketplace
        </router-link>
        <router-link
          to="/lost-found"
          class="px-3.5 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/lost-found') ? 'bg-primary-soft text-primary font-bold' : 'text-ink-muted hover:text-ink hover:bg-surface-muted'"
        >
          Lost &amp; Found
        </router-link>
        <router-link
          v-if="authStore.isAdmin"
          to="/admin"
          class="px-3.5 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/admin') ? 'bg-primary-soft text-primary font-bold' : 'text-ink-muted hover:text-ink hover:bg-surface-muted'"
        >
          Dasbor Admin
        </router-link>
      </nav>

      <!-- Aksi Sisi Kanan Navbar (Bantuan, Admin/Profil, Masuk/Keluar) -->
      <div class="flex items-center gap-3 sm:gap-5 text-xs font-medium">
        <router-link 
          to="/bantuan" 
          class="text-ink hover:underline hidden sm:inline-flex items-center gap-0.5"
        >
          <span>Bantuan</span>
          <span class="text-[10px]">↗</span>
        </router-link>

        <!-- Tampilan jika user sudah login -->
        <template v-if="authStore.isAuthenticated">
          <!-- Badge Admin (pill rounded-full), ringkas di mobile agar navbar tidak penuh -->
          <router-link
            v-if="authStore.isAdmin"
            to="/admin"
            class="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-ink text-canvas rounded-full text-xs font-semibold hover:bg-ink/90 transition-colors shrink-0"
          >
            <ShieldCheck class="w-3.5 h-3.5 text-blue-300" />
            <span>ADMIN</span><span class="hidden sm:inline"> • Sesi aman</span>
          </router-link>

          <!-- Tombol menuju halaman Profil Saya (ring-2 aktif saat berada di /profil) -->
          <router-link
            to="/profil"
            class="flex items-center gap-1.5 px-3 py-1.5 bg-primary-soft text-primary font-semibold rounded-full text-xs hover:bg-blue-100 transition-colors"
            :class="route.path === '/profil' ? 'ring-2 ring-primary font-bold' : ''"
            title="Buka Profil & Pengaturan Akun"
          >
            <User class="w-3.5 h-3.5 text-primary" />
            <span class="hidden sm:inline">Profil Saya</span>
          </router-link>

          <!-- Tombol Logout -->
          <button
            @click="handleLogout"
            title="Keluar"
            class="p-1.5 rounded text-ink-muted hover:text-red-700 transition-colors cursor-pointer"
          >
            <LogOut class="w-4 h-4" />
          </button>
        </template>

        <!-- Tampilan jika user belum login (Guest): border 1px, background surface -->
        <template v-else>
          <router-link
            to="/login"
            class="px-4 py-2 border border-border bg-surface text-ink font-semibold rounded-sm hover:bg-surface-muted transition-colors flex items-center gap-1"
          >
            <span>Masuk</span>
            <span class="text-[10px]">↗</span>
          </router-link>
        </template>
      </div>
    </div>

    <!-- Bar Navigasi Mobile & Tablet (< 1024px / lg:hidden) dengan scroll horizontal (overflow-x-auto) -->
    <!-- Penanda aktif memakai border bawah 2px solid #20211F (border-b-2 border-ink) -->
    <nav aria-label="Navigasi Mobile & Tablet" class="lg:hidden border-t border-border bg-canvas px-4 sm:px-8 flex items-center justify-start gap-6 overflow-x-auto text-xs font-semibold">
      <router-link
        to="/"
        class="py-2.5 transition-colors whitespace-nowrap"
        :class="route.path === '/' || route.path.startsWith('/menfess') ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
      >
        Menfess
      </router-link>
      <router-link
        to="/marketplace"
        class="py-2.5 transition-colors whitespace-nowrap"
        :class="route.path.startsWith('/marketplace') ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
      >
        Marketplace
      </router-link>
      <router-link
        to="/lost-found"
        class="py-2.5 transition-colors whitespace-nowrap"
        :class="route.path.startsWith('/lost-found') ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
      >
        Lost & Found
      </router-link>
      <router-link
        to="/bantuan"
        class="py-2.5 transition-colors whitespace-nowrap sm:hidden"
        :class="route.path.startsWith('/bantuan') || route.path.startsWith('/pedoman') || route.path.startsWith('/privasi') ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
      >
        Bantuan
      </router-link>
      <router-link
        v-if="authStore.isAuthenticated"
        to="/profil"
        class="py-2.5 transition-colors whitespace-nowrap"
        :class="route.path.startsWith('/profil') ? 'text-ink border-b-2 border-ink font-bold' : 'text-ink-muted hover:text-ink'"
      >
        Profil
      </router-link>
      <router-link
        v-if="authStore.isAdmin"
        to="/admin"
        class="py-2.5 transition-colors whitespace-nowrap"
        :class="route.path.startsWith('/admin') ? 'text-primary border-b-2 border-primary font-bold' : 'text-ink-muted hover:text-ink'"
      >
        Admin
      </router-link>
    </nav>
  </header>
</template>
