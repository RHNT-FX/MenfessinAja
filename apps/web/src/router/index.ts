// =====================================================================
// KONFIGURASI VUE ROUTER (router/index.ts)
// - Menggunakan createWebHistory() agar URL bersih tanpa tanda hash (#).
// - Memetakan > 5 rute halaman (/, /marketplace, /lost-found, /login, /register,
//   /profil, /admin, /bantuan, /pedoman, /privasi + rute redirect alias).
// - Dilengkapi scrollBehavior (otomatis ke atas saat pindah halaman) dan
//   beforeEach guard (judul tab dinamis & proteksi akses login/admin).
// =====================================================================
import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '../stores/auth';

import AdminDashboardView from '../views/AdminDashboardView.vue';
import HelpView from '../views/HelpView.vue';
import LoginView from '../views/LoginView.vue';
import LostFoundView from '../views/LostFoundView.vue';
import MarketplaceView from '../views/MarketplaceView.vue';
import ProfileView from '../views/ProfileView.vue';
import RegisterView from '../views/RegisterView.vue';
import TimelineView from '../views/TimelineView.vue';

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'timeline',
      component: TimelineView,
      meta: { title: 'Linimasa Menfess' }
    },
    {
      path: '/marketplace',
      name: 'marketplace',
      component: MarketplaceView,
      meta: { title: 'Marketplace C2C' }
    },
    {
      path: '/lost-found',
      name: 'lost-found',
      component: LostFoundView,
      meta: { title: 'Lost and Found' }
    },
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { title: 'Masuk Akun', guestOnly: true }
    },
    {
      path: '/register',
      name: 'register',
      component: RegisterView,
      meta: { title: 'Daftar Akun', guestOnly: true }
    },
    {
      path: '/forgot-password',
      redirect: { path: '/login', query: { mode: 'forgot' } }
    },
    {
      path: '/lupa-sandi',
      redirect: { path: '/login', query: { mode: 'forgot' } }
    },
    {
      path: '/admin',
      name: 'admin',
      component: AdminDashboardView,
      meta: { title: 'Dasbor Moderasi Admin', requiresAdmin: true }
    },
    {
      path: '/bantuan',
      name: 'help',
      component: HelpView,
      meta: { title: 'Pusat Bantuan & FAQ' }
    },
    {
      path: '/profil',
      name: 'profile',
      component: ProfileView,
      meta: { title: 'Profil & Pengaturan Akun', requiresAuth: true }
    },
    {
      path: '/profile',
      redirect: '/profil'
    },
    {
      path: '/faq',
      redirect: '/bantuan'
    },
    {
      path: '/pedoman',
      name: 'guidelines',
      component: HelpView,
      meta: { title: 'Pedoman Komunitas' }
    },
    {
      path: '/privasi',
      name: 'privacy',
      component: HelpView,
      meta: { title: 'Kebijakan Privasi' }
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/'
    }
  ],
  // Mengembalikan posisi scroll ke paling atas (top: 0) setiap pindah ke halaman baru
  scrollBehavior(to, from) {
    if (to.path === from.path) {
      return false;
    }
    return { top: 0 };
  }
});

// Navigation Guard global: berjalan sebelum setiap perpindahan rute
router.beforeEach((to, _from, next) => {
  if (to.meta.title) {
    document.title = `${to.meta.title} - Menfessin Aja`;
  }

  const authStore = useAuthStore();

  // Guard halaman khusus Admin
  if (to.meta.requiresAdmin) {
    if (!authStore.isAuthenticated) {
      return next({ path: '/login', query: { redirect: to.fullPath } });
    }
    if (!authStore.isAdmin) {
      return next({ path: '/' });
    }
  }

  // Guard halaman khusus Tamu / Guest (Login / Register)
  if (to.meta.guestOnly && authStore.isAuthenticated) {
    return next({ path: '/' });
  }

  // Guard halaman yang butuh login (Profil / Akun)
  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    return next({ path: '/login', query: { redirect: to.fullPath } });
  }

  next();
});

export default router;
