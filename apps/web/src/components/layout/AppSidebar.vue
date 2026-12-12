<script setup lang="ts">
// =====================================================================
// KOMPONEN SIDEBAR KIRI DESKTOP (AppSidebar.vue)
// - Tampil khusus di desktop (>= 1024px / hidden lg:flex) selebar 240px (w-60 shrink-0).
// - Berisi navigasi halaman utama, tombol '+ Tulis Menfess', filter topik dinamis
//   melalui query URL (/?topic=...), dan tautan bantuan/pedoman.
// =====================================================================
import { useAuthStore } from '@/stores/auth';
import { MENFESS_TOPICS, findTopicByAny, type MenfessTopic } from '@/utils/topics';
import { HelpCircle, MessageSquare, ShieldCheck, ShoppingBag, User } from 'lucide-vue-next';
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

const props = defineProps<{
  activeTopic?: string;
  topicCounts?: Record<string, number>;
}>();

const emit = defineEmits<{
  (e: 'open-create'): void;
  (e: 'filter-topic', topic: string): void;
}>();

const currentTopicSlug = computed<string | null>(() => {
  if (props.activeTopic !== undefined) {
    return findTopicByAny(props.activeTopic).slug;
  }
  if (route.path === '/') {
    const q = Array.isArray(route.query.topic) ? route.query.topic[0] : route.query.topic;
    return findTopicByAny(q).slug;
  }
  return null;
});

function handleSelectTopic(topic: MenfessTopic) {
  emit('filter-topic', topic.sidebarLabel);
  const nextQuery: Record<string, any> = route.path === '/' ? { ...route.query } : {};
  if (topic.slug) {
    nextQuery.topic = topic.slug;
  } else {
    delete nextQuery.topic;
  }
  router.push({ path: '/', query: nextQuery });
}

function handleWriteMenfess() {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  if (route.path === '/') {
    emit('open-create');
  } else {
    router.push({ path: '/', query: { compose: '1' } });
  }
}
</script>

<template>
  <!-- Aside kiri selebar 240px (w-60), disembunyikan di mobile/tablet dan muncul di desktop (hidden lg:flex) -->
  <aside class="w-60 shrink-0 hidden lg:flex flex-col gap-6 text-xs text-ink select-none pr-4">
    <!-- SEKITAR KAMU (Sesuai Figma) -->
    <div class="space-y-2.5">
      <div class="text-[11px] font-bold tracking-wider text-ink-muted uppercase">
        SEKITAR KAMU
      </div>
      <div class="space-y-1">
        <router-link
          to="/"
          class="flex items-center gap-3 px-3 py-2 rounded-sm transition-colors"
          :class="route.path === '/' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted font-medium'"
        >
          <MessageSquare class="w-4 h-4" />
          <span>Menfess</span>
        </router-link>

        <router-link
          to="/marketplace"
          class="flex items-center gap-3 px-3 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/marketplace') ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted font-medium'"
        >
          <ShoppingBag class="w-4 h-4" />
          <span>Marketplace</span>
        </router-link>

        <router-link
          to="/lost-found"
          class="flex items-center gap-3 px-3 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/lost-found') ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted font-medium'"
        >
          <HelpCircle class="w-4 h-4" />
          <span>Lost & Found</span>
        </router-link>

        <router-link
          v-if="authStore.isAuthenticated"
          to="/profil"
          class="flex items-center gap-3 px-3 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/profil') ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted font-medium'"
        >
          <User class="w-4 h-4" />
          <span>Profil Saya</span>
        </router-link>

        <!-- Halaman tambahan khusus role Admin agar tetap sejajar dengan menu tampilan pengguna biasa -->
        <router-link
          v-if="authStore.isAdmin"
          to="/admin"
          class="flex items-center gap-3 px-3 py-2 rounded-sm transition-colors"
          :class="route.path.startsWith('/admin') ? 'bg-ink text-canvas font-bold' : 'text-ink hover:bg-surface-muted font-medium'"
        >
          <ShieldCheck class="w-4 h-4" />
          <span>Dasbor Admin</span>
        </router-link>
      </div>
    </div>

    <!-- Tombol Aksi Tulis Menfess (Sesuai Figma) -->
    <div>
      <button
        type="button"
        @click="handleWriteMenfess"
        class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-semibold py-2.5 px-4 rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-sm text-xs cursor-pointer"
      >
        <span>+ Tulis Menfess</span>
      </button>
    </div>

    <div class="border-t border-border"></div>

    <!-- JELAJAHI TOPIK (Sesuai Figma) -->
    <div class="space-y-2.5">
      <div class="text-[11px] font-bold tracking-wider text-ink-muted uppercase">
        JELAJAHI TOPIK
      </div>
      <div class="space-y-1 text-xs">
        <button
          v-for="t in MENFESS_TOPICS"
          :key="t.sidebarLabel"
          type="button"
          @click="handleSelectTopic(t)"
          class="flex items-center justify-between w-full text-left px-3 py-1.5 rounded-sm transition-colors cursor-pointer"
          :class="
            currentTopicSlug === t.slug
              ? 'bg-primary-soft text-primary font-bold'
              : 'text-ink-muted hover:text-ink hover:bg-surface-muted font-medium'
          "
        >
          <span>{{ t.sidebarLabel }}</span>
          <span
            v-if="props.topicCounts && props.topicCounts[t.slug] !== undefined"
            class="text-[10px] px-1.5 py-0.5 rounded-xs"
            :class="currentTopicSlug === t.slug ? 'bg-primary/15 text-primary font-bold' : 'text-ink-muted/70'"
          >
            {{ props.topicCounts[t.slug] }}
          </span>
        </button>
      </div>
    </div>

    <div class="border-t border-border"></div>

    <!-- Links Bantuan & Info (Sesuai Figma) -->
    <div class="space-y-2 text-xs text-ink-muted">
      <router-link to="/pedoman" class="block font-semibold text-ink hover:underline">
        Pedoman komunitas ↗
      </router-link>
      <router-link to="/bantuan" class="block hover:text-ink transition-colors">
        Bantuan & FAQ
      </router-link>
      <router-link to="/privasi" class="block hover:text-ink transition-colors">
        Kebijakan privasi
      </router-link>
    </div>

    <!-- Info Privasi (Sesuai Figma) -->
    <div class="text-[11px] text-ink-muted leading-relaxed mt-auto pt-6 border-t border-border">
      <template v-if="authStore.isAuthenticated">
        Kamu masuk. Identitas akun tidak tampil di Menfess.
      </template>
      <template v-else>
        Boleh baca tanpa akun. Masuk untuk menulis, vote, dan membalas.
      </template>
    </div>
  </aside>
</template>
