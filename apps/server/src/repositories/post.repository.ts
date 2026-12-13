// =====================================================================
// POST & COMMENT REPOSITORY
// Berdasarkan SDD 5 (Entity Relationship Diagram) & SRS NFR-001
// Mendukung Supabase Query & In-Memory Fallback untuk pengujian cepat
// =====================================================================

import {
  computeBoostExpiresAt,
  isPostBoostActive,
  type Comment,
  type Post,
  type PostCategory,
  type PostStatus,
} from '@menfessin-aja/shared';
import crypto from 'node:crypto';
import { isSupabaseConfigured, supabase } from '../config/supabase.js';
import { resolveMediaUrlForStorage } from '../utils/storage.js';

// In-Memory store untuk development/testing jika Supabase belum aktif
const mockPosts: Map<string, Post> = new Map();
const mockComments: Comment[] = [];
// Map untuk melacak user voting: key = `${postId}_${userId}`, value = 'up' | 'down'
const mockUserVotes: Map<string, 'up' | 'down'> = new Map();

// Seed initial post bersih (tanpa komentar dummy & tanpa vote dummy)
const initialPinnedPost: Post = {
  id: '10000000-0000-0000-0000-000000000001',
  user_id: '00000000-0000-0000-0000-000000000002',
  kategori: 'menfess',
  teks_konten: 'Selamat datang di Menfessin Aja! Forum anonim resmi civitas kampus. Jaga etika dan hindari penyebaran data pribadi ya!',
  media_url: null,
  ai_score: 0.02,
  status: 'approved',
  is_boosted: true,
  upvotes_count: 0,
  extra_meta: {
    category_pill: 'Info kampus',
    is_superchat: true,
    boost_duration_days: 1,
    boost_expires_at: computeBoostExpiresAt(1),
  },
  created_at: new Date().toISOString(),
};

mockPosts.set(initialPinnedPost.id, initialPinnedPost);

// Komentar awal kosong murni untuk pengujian manual mandiri
// mockComments dibiarkan array kosong []

export interface FindPostsOptions {
  kategori?: PostCategory | 'all';
  status?: PostStatus | 'all';
  page?: number;
  limit?: number;
  search?: string;
  userId?: string; // Untuk menentukan user_has_voted
  authorId?: string; // Filter khusus postingan milik pemilik tertentu (Riwayat Saya)
}

export interface PostWithMeta extends Post {
  comments_count: number;
  user_vote?: 'up' | 'down' | null;
  author_email?: string;
  author_status?: string;
}

const REPLY_PREFIX_REGEX = /^\[\[reply:([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\]\]\s*/;

function encodeFallbackReply(isiKomentar: string, parentId?: string | null): string {
  const cleanText = isiKomentar.replace(REPLY_PREFIX_REGEX, '').trim();
  if (!parentId) return cleanText;
  return `[[reply:${parentId}]] ${cleanText}`;
}

function normalizeCommentRow(row: any): Comment {
  const rawContent = String(row?.isi_komentar || '');
  const match = rawContent.match(REPLY_PREFIX_REGEX);
  const decodedParentId = match ? match[1] : null;
  const cleanContent = match ? rawContent.replace(REPLY_PREFIX_REGEX, '') : rawContent;

  return {
    id: String(row.id),
    post_id: String(row.post_id),
    user_id: String(row.user_id),
    parent_id: row.parent_id ?? decodedParentId ?? null,
    isi_komentar: cleanContent,
    created_at: String(row.created_at),
  };
}

function isMissingParentIdColumnError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    (msg.includes('parent_id') && (msg.includes('column') || msg.includes('schema cache')))
  );
}

export class PostRepository {
  /**
   * Membuat postingan baru
   */
  static async create(postData: Omit<Post, 'id' | 'created_at'>): Promise<Post> {
    const persistedMediaUrl = await resolveMediaUrlForStorage(
      postData.media_url,
      postData.kategori
    );

    const newPost: Post = {
      ...postData,
      media_url: persistedMediaUrl,
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
    };

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('posts')
        .insert({
          id: newPost.id,
          user_id: newPost.user_id,
          kategori: newPost.kategori,
          teks_konten: newPost.teks_konten,
          media_url: newPost.media_url,
          ai_score: newPost.ai_score,
          status: newPost.status,
          is_boosted: newPost.is_boosted,
          upvotes_count: newPost.upvotes_count,
          extra_meta: newPost.extra_meta,
          created_at: newPost.created_at,
        })
        .select()
        .single();

      if (error) {
        console.error('[PostRepository] Error creating post in Supabase:', error);
        throw new Error(`Gagal menyimpan kiriman ke database: ${error.message}`);
      }
      if (data) {
        return data as Post;
      }
    }

    mockPosts.set(newPost.id, newPost);
    return newPost;
  }

  /**
   * Menonaktifkan status is_boosted pada Superchat (>24 jam) atau Boost Marketplace (>N hari)
   * yang sudah melewati batas waktu aktif sehingga otomatis kembali menjadi postingan biasa.
   */
  static async expireStaleBoosts(nowMs = Date.now()): Promise<number> {
    let expiredCount = 0;

    for (const [id, post] of mockPosts.entries()) {
      if (post.is_boosted && !isPostBoostActive(post, nowMs)) {
        mockPosts.set(id, { ...post, is_boosted: false });
        expiredCount++;
      }
    }

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase
          .from('posts')
          .select('id, is_boosted, created_at, extra_meta')
          .eq('is_boosted', true);

        if (!error && Array.isArray(data) && data.length > 0) {
          const expiredIds = data
            .filter((row: any) => !isPostBoostActive(row, nowMs))
            .map((row: any) => String(row.id));

          if (expiredIds.length > 0) {
            await supabase
              .from('posts')
              .update({ is_boosted: false })
              .in('id', expiredIds);
            expiredCount += expiredIds.length;
          }
        }
      } catch (err) {
        console.warn('[PostRepository] Gagal mengevaluasi kedaluwarsa boost di Supabase:', err);
      }
    }

    return expiredCount;
  }

  /**
   * Mengambil daftar postingan dengan filter kategori, pagination, & sorting
   * Urutan: is_boosted (Superchat/Pinned yang masih aktif) selalu di atas, lalu created_at DESC
   */
  static async findAll(options: FindPostsOptions = {}): Promise<{ posts: PostWithMeta[]; total: number }> {
    const nowMs = Date.now();
    await this.expireStaleBoosts(nowMs);

    const {
      kategori,
      status,
      page = 1,
      limit = 20,
      search = '',
      userId,
      authorId,
    } = options;

    if (isSupabaseConfigured) {
      let query = supabase
        .from('posts')
        .select('*, comments(count), users(email, status)', { count: 'exact' });

      if (authorId) {
        query = query.eq('user_id', authorId).neq('status', 'pending_payment');
      }
      if (kategori && kategori !== 'all') {
        query = query.eq('kategori', kategori);
      }
      if (status && status !== 'all') {
        query = query.eq('status', status);
      } else if (!status) {
        query = query.eq('status', 'approved');
      }

      if (authorId) {
        query = query.order('created_at', { ascending: false });
      } else {
        query = query
          .order('is_boosted', { ascending: false })
          .order('created_at', { ascending: false });
      }

      if (search) {
        query = query.ilike('teks_konten', `%${search}%`);
      }

      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const { data, error, count } = await query.range(from, to);

      if (!error && data) {
        const posts: PostWithMeta[] = data.map((item: any) => ({
          ...item,
          is_boosted: isPostBoostActive(item, nowMs),
          author_email: item.users?.email,
          author_status: item.users?.status,
          comments_count: item.comments?.[0]?.count || 0,
          user_vote: userId ? mockUserVotes.get(`${item.id}_${userId}`) || null : null,
        }));
        return { posts, total: count || posts.length };
      }
    }

    // In-Memory Fallback
    let allPosts = Array.from(mockPosts.values());

    if (authorId) {
      allPosts = allPosts.filter(
        (p) => p.user_id === authorId && p.status !== 'pending_payment'
      );
    }

    // Filter kategori
    if (kategori && kategori !== 'all') {
      allPosts = allPosts.filter((p) => p.kategori === kategori);
    }

    // Filter status
    if (status && status !== 'all') {
      allPosts = allPosts.filter((p) => p.status === status);
    } else if (!status) {
      allPosts = allPosts.filter((p) => p.status === 'approved');
    }

    // Filter search keyword
    if (search) {
      const q = search.toLowerCase();
      allPosts = allPosts.filter((p) => p.teks_konten.toLowerCase().includes(q));
    }

    // Sorting: Pinned/Superchat (is_boosted) pertama, lalu waktu terbaru
    allPosts.sort((a, b) => {
      if (a.is_boosted && !b.is_boosted) return -1;
      if (!a.is_boosted && b.is_boosted) return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

    const total = allPosts.length;
    const startIndex = (page - 1) * limit;
    const paginatedItems = allPosts.slice(startIndex, startIndex + limit);

    const postsWithMeta: PostWithMeta[] = paginatedItems.map((p) => {
      const commentsCount = mockComments.filter((c) => c.post_id === p.id).length;
      const userVote = userId ? mockUserVotes.get(`${p.id}_${userId}`) || null : null;
      return {
        ...p,
        author_email: 'student@menfessinaja.ac.id',
        author_status: 'active',
        comments_count: commentsCount,
        user_vote: userVote,
      };
    });

    return { posts: postsWithMeta, total };
  }

  /**
   * Menghapus postingan permanen beserta komentarnya
   */
  static async delete(postId: string): Promise<boolean> {
    if (isSupabaseConfigured) {
      await supabase.from('comments').delete().eq('post_id', postId);
      const { error } = await supabase.from('posts').delete().eq('id', postId);
      if (error) {
        console.error('[PostRepository] Error deleting post from Supabase:', error);
        throw new Error(error.message);
      }
      mockPosts.delete(postId);
      return true;
    }

    const existed = mockPosts.has(postId);
    mockPosts.delete(postId);
    for (let i = mockComments.length - 1; i >= 0; i--) {
      if (mockComments[i].post_id === postId) {
        mockComments.splice(i, 1);
      }
    }
    return existed;
  }

  /**
   * Mengambil post berdasarkan ID
   */
  static async findById(id: string): Promise<Post | null> {
    const nowMs = Date.now();

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('posts')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (!error && data) {
        const post = data as Post;
        if (post.is_boosted && !isPostBoostActive(post, nowMs)) {
          await supabase.from('posts').update({ is_boosted: false }).eq('id', id);
          post.is_boosted = false;
        }
        return post;
      }
    }

    const memPost = mockPosts.get(id) || null;
    if (memPost && memPost.is_boosted && !isPostBoostActive(memPost, nowMs)) {
      const normalized = { ...memPost, is_boosted: false };
      mockPosts.set(id, normalized);
      return normalized;
    }
    return memPost;
  }

  /**
   * Memperbarui postingan (misal status atau extra_meta)
   */
  static async update(id: string, updates: Partial<Post>): Promise<Post | null> {
    const post = await this.findById(id);
    if (!post) return null;

    const resolvedMediaUrl =
      updates.media_url !== undefined
        ? await resolveMediaUrlForStorage(updates.media_url, post.kategori)
        : undefined;

    const updatedPost: Post = {
      ...post,
      ...updates,
      ...(resolvedMediaUrl !== undefined ? { media_url: resolvedMediaUrl } : {}),
      extra_meta: {
        ...(post.extra_meta || {}),
        ...(updates.extra_meta || {})
      }
    };

    mockPosts.set(id, updatedPost);

    if (isSupabaseConfigured) {
      const dbUpdates: Partial<Post> = {
        ...updates,
        ...(resolvedMediaUrl !== undefined ? { media_url: resolvedMediaUrl } : {}),
        ...(updates.extra_meta ? { extra_meta: updatedPost.extra_meta } : {})
      };
      const { error } = await supabase
        .from('posts')
        .update(dbUpdates)
        .eq('id', id);
      if (error) {
        console.error('[PostRepository] Error updating post in Supabase:', error);
      }
    }

    return updatedPost;
  }

  /**
   * Melakukan upvote/downvote pada postingan
   */
  static async vote(
    postId: string,
    userId: string,
    type: 'up' | 'down'
  ): Promise<{ upvotes_count: number; user_vote: 'up' | 'down' | null }> {
    const post = await this.findById(postId);
    if (!post) {
      throw new Error('Postingan tidak ditemukan');
    }

    const voteKey = `${postId}_${userId}`;
    const currentVote = mockUserVotes.get(voteKey) || null;

    let delta = 0;
    let nextVote: 'up' | 'down' | null = null;

    if (currentVote === type) {
      // Pembatalan vote yang sama (toggle off)
      delta = type === 'up' ? -1 : 1;
      mockUserVotes.delete(voteKey);
      nextVote = null;
    } else if (currentVote) {
      // Pergantian dari up ke down atau sebaliknya
      delta = type === 'up' ? 2 : -2;
      mockUserVotes.set(voteKey, type);
      nextVote = type;
    } else {
      // Vote baru
      delta = type === 'up' ? 1 : -1;
      mockUserVotes.set(voteKey, type);
      nextVote = type;
    }

    const updatedCount = Math.max(0, (post.upvotes_count || 0) + delta);
    post.upvotes_count = updatedCount;
    mockPosts.set(post.id, post);

    if (isSupabaseConfigured) {
      await supabase
        .from('posts')
        .update({ upvotes_count: updatedCount })
        .eq('id', postId);
    }

    return { upvotes_count: updatedCount, user_vote: nextVote };
  }

  /**
   * Mengambil satu komentar berdasarkan ID & post_id untuk validasi balasan
   */
  static async findCommentById(commentId: string, postId: string): Promise<Comment | null> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('comments')
        .select('*')
        .eq('id', commentId)
        .eq('post_id', postId)
        .maybeSingle();

      if (!error && data) {
        return normalizeCommentRow(data);
      }
      return null;
    }

    const found = mockComments.find((c) => c.id === commentId && c.post_id === postId);
    return found ? normalizeCommentRow(found) : null;
  }

  /**
   * Menambahkan komentar (atau balasan komentar) ke postingan
   */
  static async addComment(
    postId: string,
    userId: string,
    isiKomentar: string,
    parentId?: string | null
  ): Promise<Comment> {
    const comment: Comment = {
      id: crypto.randomUUID(),
      post_id: postId,
      user_id: userId,
      parent_id: parentId || null,
      isi_komentar: isiKomentar,
      created_at: new Date().toISOString(),
    };

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('comments')
        .insert({
          id: comment.id,
          post_id: comment.post_id,
          user_id: comment.user_id,
          parent_id: comment.parent_id,
          isi_komentar: comment.isi_komentar,
          created_at: comment.created_at,
        })
        .select()
        .single();

      if (!error && data) {
        return normalizeCommentRow(data);
      }

      if (isMissingParentIdColumnError(error)) {
        const { data: retryData, error: retryError } = await supabase
          .from('comments')
          .insert({
            id: comment.id,
            post_id: comment.post_id,
            user_id: comment.user_id,
            isi_komentar: encodeFallbackReply(comment.isi_komentar, comment.parent_id),
            created_at: comment.created_at,
          })
          .select()
          .single();

        if (!retryError && retryData) {
          return normalizeCommentRow(retryData);
        }
        throw new Error(retryError?.message || 'Gagal menyimpan komentar');
      }

      throw new Error(error?.message || 'Gagal menyimpan komentar');
    }

    mockComments.push(comment);
    return comment;
  }

  /**
   * Mengambil daftar komentar per postingan
   */
  static async getComments(postId: string): Promise<Comment[]> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('comments')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });

      if (!error && data) {
        return data.map((row) => normalizeCommentRow(row));
      }
    }

    return mockComments
      .filter((c) => c.post_id === postId)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .map((row) => normalizeCommentRow(row));
  }
}
