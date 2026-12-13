<script lang="ts">
import type { Comment } from '@menfessin-aja/shared';

export interface CommentModalPost {
  id: string;
  user_id?: string;
  is_owner?: boolean;
  teks_konten: string;
  media_url?: string | null;
  created_at: string;
  upvotes_count: number;
  comments_count: number;
  topicLabel: string;
  isSuperchat: boolean;
  superchatRemaining?: string;
}

export type ModalCommentItem = Omit<Comment, 'user_id'> & {
  user_id?: string;
  author_key?: string;
  is_op?: boolean;
  is_self?: boolean;
};
</script>

<script setup lang="ts">
// =====================================================================
// KOMPONEN MODAL DISKUSI & KOMENTAR BERUTAS (MenfessCommentsModal.vue)
// - Menampilkan jendela komentar berkapasitas besar (max-w-3xl, h-[88vh])
//   agar konteks menfess lengkap dan diskusi berbalas nyaman dibaca.
// - Mendukung saling balas antar komentar (root comment & reply-to-reply)
//   dengan alias anonim konsisten per kiriman (Anonim (OP), Anonim #1, dst.).
// =====================================================================
import YouTubePreviewCard from '@/components/common/YouTubePreviewCard.vue';
import { stripYouTubeLinkFromText } from '@/utils/youtube';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  CornerDownRight,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  X
} from 'lucide-vue-next';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

interface AuthorMeta {
  label: string;
  isOp: boolean;
  isSelf: boolean;
}

interface FlattenedReply {
  comment: ModalCommentItem;
  depth: number;
  replyToLabel: string;
  replyToSnippet: string;
}

interface CommentThread {
  root: ModalCommentItem;
  replies: FlattenedReply[];
}

interface ReplyTarget {
  commentId: string;
  rootId: string;
  authorLabel: string;
  snippet: string;
}

const props = defineProps<{
  open: boolean;
  post: CommentModalPost | null;
  comments: ModalCommentItem[];
  isLoading: boolean;
  isSubmitting: boolean;
  submitError: string;
  isAuthenticated: boolean;
  isSuspended?: boolean;
  currentUserId?: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'submit', payload: { isi_komentar: string; parent_id: string | null }): void;
  (e: 'login'): void;
}>();

const draftText = ref('');
const replyingTo = ref<ReplyTarget | null>(null);
const collapsedThreads = ref<Set<string>>(new Set());
const composerRef = ref<HTMLTextAreaElement | null>(null);

function truncateSnippet(text: string, maxLen = 70): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen).trimEnd() + '…';
}

function getCommentSnippet(text: string, maxLen = 70): string {
  return truncateSnippet(stripYouTubeLinkFromText(text) || 'Video YouTube', maxLen);
}

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return 'Baru saja';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (isNaN(diff)) return 'Baru saja';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

// Peta alias anonim konsisten per kiriman agar pengguna bisa melacak siapa membalas siapa
function getCommentActorKey(comment: ModalCommentItem): string {
  return comment.author_key || comment.user_id || comment.id;
}

const authorInfoMap = computed<Map<string, AuthorMeta>>(() => {
  const map = new Map<string, AuthorMeta>();
  const postOwnerId = props.post?.user_id || '';
  let nextSeq = 1;

  for (const comment of props.comments) {
    const actorKey = getCommentActorKey(comment);
    if (map.has(actorKey)) continue;
    const isOp =
      typeof comment.is_op === 'boolean'
        ? comment.is_op
        : Boolean(postOwnerId && comment.user_id === postOwnerId);
    const isSelf =
      typeof comment.is_self === 'boolean'
        ? comment.is_self
        : Boolean(props.currentUserId && comment.user_id === props.currentUserId);
    map.set(actorKey, {
      label: isOp ? 'Anonim (OP)' : `Anonim #${nextSeq++}`,
      isOp,
      isSelf
    });
  }
  return map;
});

function getAuthorMeta(comment: ModalCommentItem): AuthorMeta {
  const actorKey = getCommentActorKey(comment);
  return (
    authorInfoMap.value.get(actorKey) || {
      label: comment.is_op ? 'Anonim (OP)' : 'Anonim',
      isOp: Boolean(comment.is_op),
      isSelf:
        typeof comment.is_self === 'boolean'
          ? comment.is_self
          : Boolean(props.currentUserId && comment.user_id === props.currentUserId)
    }
  );
}

// Peta lookup komentar + rootId untuk setiap komentar (mendukung uncollapse otomatis saat balasan masuk)
const commentById = computed<Map<string, ModalCommentItem>>(() => {
  const map = new Map<string, ModalCommentItem>();
  for (const c of props.comments) {
    map.set(c.id, c);
  }
  return map;
});

function resolveRootId(commentId: string): string {
  const visited = new Set<string>();
  let current = commentById.value.get(commentId);
  while (current && current.parent_id && commentById.value.has(current.parent_id) && !visited.has(current.id)) {
    visited.add(current.id);
    current = commentById.value.get(current.parent_id);
  }
  return current?.id || commentId;
}

// Membangun struktur utas komentar (root -> daftar balasan terurut kronologis depth-first)
const threads = computed<CommentThread[]>(() => {
  const childrenMap = new Map<string, ModalCommentItem[]>();
  const roots: ModalCommentItem[] = [];

  const sorted = [...props.comments].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );

  for (const c of sorted) {
    if (!c.parent_id || !commentById.value.has(c.parent_id)) {
      roots.push(c);
    } else {
      const list = childrenMap.get(c.parent_id) || [];
      list.push(c);
      childrenMap.set(c.parent_id, list);
    }
  }

  return roots.map((root) => {
    const replies: FlattenedReply[] = [];
    const visited = new Set<string>([root.id]);

    function walk(parentComment: ModalCommentItem, depth: number) {
      const children = childrenMap.get(parentComment.id) || [];
      const parentLabel = getAuthorMeta(parentComment).label;
      const parentSnippet = getCommentSnippet(parentComment.isi_komentar);

      for (const child of children) {
        if (visited.has(child.id)) continue;
        visited.add(child.id);
        replies.push({
          comment: child,
          depth,
          replyToLabel: parentLabel,
          replyToSnippet: parentSnippet
        });
        walk(child, depth + 1);
      }
    }

    walk(root, 1);
    return { root, replies };
  });
});

function startReply(target: ModalCommentItem) {
  const meta = getAuthorMeta(target);
  const rootId = resolveRootId(target.id);
  replyingTo.value = {
    commentId: target.id,
    rootId,
    authorLabel: meta.label,
    snippet: getCommentSnippet(target.isi_komentar, 90)
  };
  if (collapsedThreads.value.has(rootId)) {
    const next = new Set(collapsedThreads.value);
    next.delete(rootId);
    collapsedThreads.value = next;
  }
  nextTick(() => {
    composerRef.value?.focus();
  });
}

function cancelReply() {
  replyingTo.value = null;
}

function toggleThreadCollapse(rootId: string) {
  const next = new Set(collapsedThreads.value);
  if (next.has(rootId)) {
    next.delete(rootId);
  } else {
    next.add(rootId);
  }
  collapsedThreads.value = next;
}

function handleSubmit() {
  const clean = draftText.value.trim();
  if (!clean || props.isSubmitting) return;
  emit('submit', {
    isi_komentar: clean,
    parent_id: replyingTo.value?.commentId ?? null
  });
}

function handleComposerKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSubmit();
  }
}

function handleWindowKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleWindowKeydown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleWindowKeydown);
});

// Reset form saat modal ditutup atau berganti postingan
watch(
  () => [props.open, props.post?.id],
  ([isOpen]) => {
    if (!isOpen) {
      draftText.value = '';
      replyingTo.value = null;
      collapsedThreads.value = new Set();
    } else {
      draftText.value = '';
      replyingTo.value = null;
    }
  }
);

// Bersihkan input dan gulir otomatis hanya setelah submit komentar baru sukses terkirim
watch(
  () => props.isSubmitting,
  async (submitting, prevSubmitting) => {
    if (!props.open || !prevSubmitting || submitting || props.submitError) return;
    draftText.value = '';
    replyingTo.value = null;
    const newest = props.comments[props.comments.length - 1];
    if (newest) {
      const rootId = resolveRootId(newest.id);
      if (collapsedThreads.value.has(rootId)) {
        const next = new Set(collapsedThreads.value);
        next.delete(rootId);
        collapsedThreads.value = next;
      }
      await nextTick();
      const el = document.getElementById(`comment-${newest.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }
);
</script>

<template>
  <!-- Overlay Modal Diskusi Besar (responsif full-height di mobile & lebar max-w-3xl di desktop) -->
  <div
    v-if="open && post"
    class="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-5"
    @click.self="emit('close')"
  >
    <div
      class="bg-canvas border border-border w-full sm:max-w-3xl h-[92vh] sm:h-[88vh] rounded-t-md sm:rounded-sm shadow-2xl flex flex-col overflow-hidden"
    >
      <!-- Sticky Header Modal -->
      <header class="px-4 sm:px-7 py-4 border-b border-border bg-surface flex items-center justify-between gap-3 shrink-0">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[11px] font-bold text-primary uppercase tracking-wider">
              DISKUSI &amp; KOMENTAR
            </span>
            <span class="px-1.5 py-0.5 bg-primary-soft text-primary text-[10px] font-bold rounded-xs">
              #{{ post.topicLabel }}
            </span>
            <span class="px-2 py-0.5 bg-surface-muted border border-border text-ink-muted text-[10px] font-semibold rounded-xs">
              {{ comments.length }} komentar
            </span>
          </div>
        </div>

        <button
          type="button"
          @click="emit('close')"
          class="text-ink-muted hover:text-ink p-1.5 rounded-sm hover:bg-surface-muted transition-colors cursor-pointer shrink-0"
          title="Tutup diskusi (Esc)"
        >
          <X class="w-5 h-5" />
        </button>
      </header>

      <!-- Body Diskusi Scrollable: Konteks Menfess Lengkap + Utas Komentar Berbalas -->
      <div class="flex-1 overflow-y-auto px-4 sm:px-7 py-5 space-y-5">
        <!-- Kartu Konteks Postingan Menfess Lengkap -->
        <section
          class="rounded-sm border p-4 sm:p-5 space-y-3"
          :class="
            post.isSuperchat
              ? 'bg-primary-soft border-primary/25 border-t-2 border-t-primary'
              : 'bg-surface border-border'
          "
        >
          <div
            v-if="post.isSuperchat"
            class="flex items-center justify-between gap-2 pb-2 border-b border-primary/15"
          >
            <span class="text-[10px] font-bold tracking-wider text-primary flex items-center gap-1.5 uppercase">
              <Sparkles class="w-3.5 h-3.5" />
              <span>SUPERCHAT / PINNED POST (24 JAM)</span>
            </span>
            <span
              v-if="post.superchatRemaining"
              class="text-[10px] font-semibold text-primary/80 flex items-center gap-1 shrink-0"
            >
              <Clock class="w-3 h-3" />
              <span>{{ post.superchatRemaining }}</span>
            </span>
          </div>

          <div class="flex items-center justify-between text-xs">
            <span class="font-bold text-primary">#{{ post.topicLabel }}</span>
            <span class="text-ink-muted">Anonim · {{ formatRelativeTime(post.created_at) }}</span>
          </div>

          <p
            v-if="stripYouTubeLinkFromText(post.teks_konten)"
            class="font-serif text-base sm:text-lg text-ink leading-relaxed whitespace-pre-line break-words"
          >
            {{ stripYouTubeLinkFromText(post.teks_konten) }}
          </p>

          <YouTubePreviewCard :text="post.teks_konten" />

          <div
            v-if="post.media_url"
            class="w-full max-w-[260px] sm:max-w-[300px] aspect-square bg-surface-muted rounded-sm overflow-hidden border border-border"
          >
            <img :src="post.media_url" alt="Media menfess" class="w-full h-full object-cover" />
          </div>

          <div class="flex items-center gap-4 pt-2 border-t border-border/50 text-[11px] text-ink-muted font-medium">
            <span>↑ {{ post.upvotes_count }} dukungan</span>
            <span class="inline-flex items-center gap-1">
              <MessageSquare class="w-3.5 h-3.5" />
              <span>{{ comments.length }} komentar</span>
            </span>
          </div>
        </section>

        <!-- Daftar Utas Komentar -->
        <section class="space-y-4">
          <div class="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-ink-muted">
            <span>Utas Diskusi ({{ threads.length }} topik)</span>
            <span v-if="comments.length > 0" class="font-medium normal-case">
              Klik "Balas" pada komentar mana saja untuk saling membalas
            </span>
          </div>

          <!-- Loading State -->
          <div
            v-if="isLoading"
            class="py-12 text-center text-xs text-ink-muted flex flex-col items-center gap-2 bg-surface border border-border rounded-sm"
          >
            <Loader2 class="w-5 h-5 animate-spin text-primary" />
            <span>Memuat percakapan...</span>
          </div>

          <!-- Empty State -->
          <div
            v-else-if="threads.length === 0"
            class="py-12 px-4 text-center text-xs text-ink-muted bg-surface border border-dashed border-border rounded-sm space-y-1.5"
          >
            <p class="font-semibold text-ink">Belum ada komentar di menfess ini.</p>
            <p>Mulai diskusi pertamamu di kolom bawah!</p>
          </div>

          <!-- Item Utas Komentar -->
          <div v-else class="space-y-4">
            <div v-for="thread in threads" :key="thread.root.id">
              <!-- Komentar Utama (Root) -->
              <article
                :id="'comment-' + thread.root.id"
                class="p-4 bg-surface border border-border rounded-sm space-y-2 transition-colors"
                :class="
                  replyingTo?.commentId === thread.root.id
                    ? 'border-primary ring-1 ring-primary/40'
                    : 'hover:border-ink/30'
                "
              >
                <div class="flex items-center justify-between gap-2 text-[11px]">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-bold text-ink">
                      {{ getAuthorMeta(thread.root).label }}
                    </span>
                    <span
                      v-if="getAuthorMeta(thread.root).isOp"
                      class="px-1.5 py-0.2 bg-primary-soft text-primary text-[9px] font-bold uppercase rounded-xs"
                    >
                      OP
                    </span>
                    <span
                      v-if="getAuthorMeta(thread.root).isSelf"
                      class="px-1.5 py-0.2 bg-surface-muted text-ink-muted text-[9px] font-semibold rounded-xs border border-border"
                    >
                      Kamu
                    </span>
                  </div>
                  <span class="text-ink-muted shrink-0">{{ formatRelativeTime(thread.root.created_at) }}</span>
                </div>

                <p
                  v-if="stripYouTubeLinkFromText(thread.root.isi_komentar)"
                  class="text-xs sm:text-sm text-ink leading-relaxed whitespace-pre-line break-words"
                >
                  {{ stripYouTubeLinkFromText(thread.root.isi_komentar) }}
                </p>

                <YouTubePreviewCard :text="thread.root.isi_komentar" compact class="pt-1" />

                <div class="flex flex-wrap items-center gap-4 pt-1.5 text-[11px]">
                  <button
                    v-if="isAuthenticated && !isSuspended"
                    type="button"
                    @click="startReply(thread.root)"
                    class="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                  >
                    <CornerDownRight class="w-3.5 h-3.5" />
                    <span>Balas</span>
                  </button>

                  <button
                    v-if="thread.replies.length > 0"
                    type="button"
                    @click="toggleThreadCollapse(thread.root.id)"
                    class="inline-flex items-center gap-1 text-ink-muted hover:text-ink font-medium cursor-pointer"
                  >
                    <ChevronDown v-if="collapsedThreads.has(thread.root.id)" class="w-3.5 h-3.5" />
                    <ChevronUp v-else class="w-3.5 h-3.5" />
                    <span>
                      {{
                        collapsedThreads.has(thread.root.id)
                          ? `Lihat ${thread.replies.length} balasan`
                          : `Sembunyikan ${thread.replies.length} balasan`
                      }}
                    </span>
                  </button>
                </div>
              </article>

              <!-- Daftar Balasan Bertingkat (maksimal 2 level indentasi agar tetap nyaman di layar 360px) -->
              <div
                v-if="thread.replies.length > 0 && !collapsedThreads.has(thread.root.id)"
                class="border-l-2 border-border pl-3 sm:pl-5 ml-3 sm:ml-5 mt-2.5 space-y-2.5"
              >
                <article
                  v-for="reply in thread.replies"
                  :key="reply.comment.id"
                  :id="'comment-' + reply.comment.id"
                  class="p-3 sm:p-3.5 bg-surface border border-border rounded-sm space-y-2 transition-colors"
                  :class="[
                    reply.depth >= 2 ? 'ml-2 sm:ml-4' : '',
                    replyingTo?.commentId === reply.comment.id
                      ? 'border-primary ring-1 ring-primary/40'
                      : 'hover:border-ink/30'
                  ]"
                >
                  <!-- Penanda Konteks Komentar yang Dibalas -->
                  <div class="flex items-center gap-1.5 text-[10px] text-ink-muted bg-canvas px-2 py-1 rounded-xs border border-border/60 min-w-0">
                    <CornerDownRight class="w-3 h-3 text-primary shrink-0" />
                    <span class="shrink-0">
                      Membalas <strong class="text-ink">{{ reply.replyToLabel }}</strong>:
                    </span>
                    <span class="italic truncate">“{{ reply.replyToSnippet }}”</span>
                  </div>

                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="font-bold text-ink">
                        {{ getAuthorMeta(reply.comment).label }}
                      </span>
                      <span
                        v-if="getAuthorMeta(reply.comment).isOp"
                        class="px-1.5 py-0.2 bg-primary-soft text-primary text-[9px] font-bold uppercase rounded-xs"
                      >
                        OP
                      </span>
                      <span
                        v-if="getAuthorMeta(reply.comment).isSelf"
                        class="px-1.5 py-0.2 bg-surface-muted text-ink-muted text-[9px] font-semibold rounded-xs border border-border"
                      >
                        Kamu
                      </span>
                    </div>
                    <span class="text-ink-muted shrink-0">
                      {{ formatRelativeTime(reply.comment.created_at) }}
                    </span>
                  </div>

                  <p
                    v-if="stripYouTubeLinkFromText(reply.comment.isi_komentar)"
                    class="text-xs sm:text-sm text-ink leading-relaxed whitespace-pre-line break-words"
                  >
                    {{ stripYouTubeLinkFromText(reply.comment.isi_komentar) }}
                  </p>

                  <YouTubePreviewCard :text="reply.comment.isi_komentar" compact class="pt-1" />

                  <div v-if="isAuthenticated && !isSuspended" class="pt-1 text-[11px]">
                    <button
                      type="button"
                      @click="startReply(reply.comment)"
                      class="inline-flex items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
                    >
                      <CornerDownRight class="w-3.5 h-3.5" />
                      <span>Balas</span>
                    </button>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- Sticky Footer Composer (Bawah Modal) -->
      <footer class="border-t border-border bg-surface px-4 sm:px-7 py-3.5 shrink-0 space-y-2.5">
        <!-- Banner Target Balasan Aktif -->
        <div
          v-if="replyingTo"
          class="bg-primary-soft border border-primary/25 rounded-sm px-3 py-2 flex items-start justify-between gap-2 text-xs"
        >
          <div class="min-w-0 flex items-start gap-2">
            <CornerDownRight class="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
            <div class="min-w-0">
              <div class="text-ink">
                Membalas <strong>{{ replyingTo.authorLabel }}</strong>
              </div>
              <div class="text-[11px] text-ink-muted truncate italic">
                “{{ replyingTo.snippet }}”
              </div>
            </div>
          </div>
          <button
            type="button"
            @click="cancelReply"
            class="text-ink-muted hover:text-ink p-0.5 transition-colors cursor-pointer shrink-0"
            title="Batalkan balasan"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Pesan Error Validasi / Moderasi AI Inline -->
        <div
          v-if="submitError"
          class="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-sm text-xs flex items-start gap-2"
        >
          <AlertTriangle class="w-4 h-4 shrink-0 mt-0.5" />
          <span>{{ submitError }}</span>
        </div>

        <!-- Form Komentar untuk Pengguna Terautentikasi -->
        <template v-if="isAuthenticated">
          <div
            v-if="isSuspended"
            class="bg-amber-50 border border-amber-300 text-amber-950 px-3.5 py-2.5 rounded-sm text-xs flex items-start gap-2"
          >
            <AlertTriangle class="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Fitur komentar dinonaktifkan sementara karena akunmu sedang dalam <strong>Mode Pantau (Flag)</strong> oleh Admin.
            </span>
          </div>
          <div v-else class="space-y-2">
            <textarea
              ref="composerRef"
              v-model="draftText"
              rows="2"
              maxlength="1000"
              @keydown="handleComposerKeydown"
              :placeholder="
                replyingTo
                  ? `Tulis balasan untuk ${replyingTo.authorLabel}...`
                  : 'Tulis komentar anonim...'
              "
              class="w-full p-2.5 sm:p-3 bg-canvas border border-border text-xs sm:text-sm rounded-sm focus:outline-none focus:border-ink resize-none leading-relaxed"
              :disabled="isSubmitting"
            ></textarea>

            <div class="flex items-center justify-between gap-3">
              <span class="text-[10px] sm:text-[11px] text-ink-muted">
                <span class="hidden sm:inline">Enter untuk kirim · Shift+Enter baris baru · </span>
                <span>{{ draftText.length }} / 1000</span>
              </span>

              <button
                type="button"
                @click="handleSubmit"
                :disabled="!draftText.trim() || isSubmitting"
                class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-4 py-2 rounded-sm transition-all disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
                <Send v-else class="w-3.5 h-3.5" />
                <span>{{ replyingTo ? 'Kirim Balasan' : 'Kirim Komentar' }}</span>
              </button>
            </div>
          </div>
        </template>

        <!-- Prompt Login untuk Tamu -->
        <template v-else>
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <span class="text-ink-muted">
              Masuk untuk ikut berkomentar dan saling membalas diskusi.
            </span>
            <button
              type="button"
              @click="emit('login')"
              class="px-4 py-2 bg-primary hover:bg-primary-hover text-white font-semibold rounded-sm transition-colors text-xs cursor-pointer self-start sm:self-auto shrink-0"
            >
              Masuk ↗
            </button>
          </div>
        </template>
      </footer>
    </div>
  </div>
</template>
