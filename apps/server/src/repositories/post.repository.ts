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
// Baseline upvotes_count awal untuk kalkulasi akurat di mode in-memory
const mockPostVoteBaselines: Map<string, number> = new Map();
let warnedMissingPostVotesTable = false;

function isMissingPostVotesTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('post_votes') &&
      (msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        msg.includes('could not find')))
  );
}

function applyInMemoryVote(
  post: Post,
  userId: string,
  type: 'up' | 'down'
): { updatedCount: number; nextVote: 'up' | 'down' | null } {
  if (!mockPostVoteBaselines.has(post.id)) {
    mockPostVoteBaselines.set(post.id, post.upvotes_count || 0);
  }

  const voteKey = `${post.id}_${userId}`;
  const currentVote = mockUserVotes.get(voteKey) || null;
  let nextVote: 'up' | 'down' | null = null;

  if (currentVote === type) {
    mockUserVotes.delete(voteKey);
    nextVote = null;
  } else {
    mockUserVotes.set(voteKey, type);
    nextVote = type;
  }

  let netDelta = 0;
  const keyPrefix = `${post.id}_`;
  for (const [key, vote] of mockUserVotes.entries()) {
    if (key.startsWith(keyPrefix)) {
      netDelta += vote === 'up' ? 1 : -1;
    }
  }

  const updatedCount = Math.max(0, (mockPostVoteBaselines.get(post.id) || 0) + netDelta);
  return { updatedCount, nextVote };
}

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
  statuses?: PostStatus[];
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
      statuses,
      page = 1,
      limit = 20,
      search = '',
      userId,
      authorId,
    } = options;

    if (isSupabaseConfigured) {
      const buildBaseQuery = (embedUsers: boolean) => {
        const selectStr = embedUsers
          ? '*, comments(count), users!user_id(email, status)'
          : '*, comments(count)';
        let query = supabase
          .from('posts')
          .select(selectStr, { count: 'exact' });

        if (authorId) {
          query = query
            .eq('user_id', authorId)
            .neq('status', 'pending_payment')
            .neq('status', 'deleted');
        }
        if (kategori && kategori !== 'all') {
          query = query.eq('kategori', kategori);
        }
        if (statuses && statuses.length > 0) {
          query = query.in('status', statuses);
        } else if (status === 'all') {
          query = query.neq('status', 'deleted');
        } else if (status) {
          query = query.eq('status', status);
        } else {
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
        return query.range(from, to);
      };

      let { data, error, count } = await buildBaseQuery(true);
      const authorMetaMap = new Map<string, { email?: string; status?: string }>();

      if (
        error &&
        (String(error.code || '') === 'PGRST201' ||
          String(error.message || '').toLowerCase().includes('more than one relationship'))
      ) {
        const retry = await buildBaseQuery(false);
        data = retry.data;
        error = retry.error;
        count = retry.count;

        if (!error && Array.isArray(data) && data.length > 0) {
          const uniqueUserIds = Array.from(
            new Set(data.map((row: any) => String(row.user_id || '')).filter(Boolean))
          );
          if (uniqueUserIds.length > 0) {
            const { data: usersData } = await supabase
              .from('users')
              .select('id, email, status')
              .in('id', uniqueUserIds);
            if (Array.isArray(usersData)) {
              for (const u of usersData) {
                authorMetaMap.set(String(u.id), { email: u.email, status: u.status });
              }
            }
          }
        }
      }

      if (error) {
        console.error('[PostRepository] Error fetching posts from Supabase:', error);
        throw new Error(`Gagal memuat postingan: ${error.message}`);
      }

      const rows = (data || []) as any[];
      const postIds = rows.map((item: any) => String(item.id));
      const voteMap = new Map<string, 'up' | 'down'>();

      if (userId && postIds.length > 0) {
        const { data: votesData, error: votesErr } = await supabase
          .from('post_votes')
          .select('post_id, vote_type')
          .eq('user_id', userId)
          .in('post_id', postIds);

        if (!votesErr && Array.isArray(votesData)) {
          for (const v of votesData) {
            voteMap.set(String(v.post_id), v.vote_type === 'down' ? 'down' : 'up');
          }
        } else if (isMissingPostVotesTableError(votesErr)) {
          if (!warnedMissingPostVotesTable) {
            warnedMissingPostVotesTable = true;
            console.warn(
              '[PostRepository] Tabel post_votes belum ada di Supabase; menggunakan fallback memori sementara sampai migrasi 003 dijalankan.'
            );
          }
          for (const pid of postIds) {
            const mv = mockUserVotes.get(`${pid}_${userId}`);
            if (mv) voteMap.set(pid, mv);
          }
        } else if (votesErr) {
          console.warn('[PostRepository] Gagal memuat status vote pengguna:', votesErr.message);
        }
      }

      const posts: PostWithMeta[] = rows.map((item: any) => {
        const fallbackAuthor = authorMetaMap.get(String(item.user_id || ''));
        return {
          ...item,
          is_boosted: isPostBoostActive(item, nowMs),
          author_email: item.users?.email || fallbackAuthor?.email,
          author_status: item.users?.status || fallbackAuthor?.status,
          comments_count: item.comments?.[0]?.count || 0,
          user_vote: userId ? voteMap.get(String(item.id)) || null : null,
        };
      });
      return { posts, total: count || posts.length };
    }

    // In-Memory Fallback
    let allPosts = Array.from(mockPosts.values());

    if (authorId) {
      allPosts = allPosts.filter(
        (p) =>
          p.user_id === authorId &&
          p.status !== 'pending_payment' &&
          p.status !== 'deleted'
      );
    }

    // Filter kategori
    if (kategori && kategori !== 'all') {
      allPosts = allPosts.filter((p) => p.kategori === kategori);
    }

    // Filter status
    if (statuses && statuses.length > 0) {
      allPosts = allPosts.filter((p) => statuses.includes(p.status));
    } else if (status === 'all') {
      allPosts = allPosts.filter((p) => p.status !== 'deleted');
    } else if (status) {
      allPosts = allPosts.filter((p) => p.status === status);
    } else {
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
      await supabase.from('post_votes').delete().eq('post_id', postId).then(() => {}, () => {});
      await supabase.from('comments').delete().eq('post_id', postId);
      const { error } = await supabase.from('posts').delete().eq('id', postId);
      if (error) {
        console.error('[PostRepository] Error deleting post from Supabase:', error);
        throw new Error(error.message);
      }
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

      if (error) {
        console.error('[PostRepository] Error finding post by ID:', error);
        throw new Error(`Gagal mengambil postingan: ${error.message}`);
      }
      if (!data) {
        return null;
      }

      const post = data as Post;
      if (post.is_boosted && !isPostBoostActive(post, nowMs)) {
        await supabase.from('posts').update({ is_boosted: false }).eq('id', id);
        post.is_boosted = false;
      }
      return post;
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

    const cleanedMetaUpdates = updates.extra_meta
      ? Object.fromEntries(
          Object.entries(updates.extra_meta).filter(([, value]) => value !== undefined)
        )
      : undefined;

    const updatedPost: Post = {
      ...post,
      ...updates,
      ...(resolvedMediaUrl !== undefined ? { media_url: resolvedMediaUrl } : {}),
      extra_meta: {
        ...(post.extra_meta || {}),
        ...(cleanedMetaUpdates || {})
      }
    };

    if (isSupabaseConfigured) {
      const dbUpdates: Partial<Post> = {
        ...updates,
        ...(resolvedMediaUrl !== undefined ? { media_url: resolvedMediaUrl } : {}),
        ...(cleanedMetaUpdates ? { extra_meta: updatedPost.extra_meta } : {})
      };
      const { error } = await supabase
        .from('posts')
        .update(dbUpdates)
        .eq('id', id);
      if (error) {
        console.error('[PostRepository] Error updating post in Supabase:', error);
        throw new Error(`Gagal memperbarui postingan: ${error.message}`);
      }
      return updatedPost;
    }

    mockPosts.set(id, updatedPost);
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
    if (post.status !== 'approved') {
      throw new Error('Hanya postingan yang sudah tayang yang dapat diberi vote');
    }

    if (isSupabaseConfigured) {
      const { data: existingVote, error: existingErr } = await supabase
        .from('post_votes')
        .select('vote_type')
        .eq('post_id', postId)
        .eq('user_id', userId)
        .maybeSingle();

      if (isMissingPostVotesTableError(existingErr)) {
        if (!warnedMissingPostVotesTable) {
          warnedMissingPostVotesTable = true;
          console.warn(
            '[PostRepository] Tabel post_votes belum ada di Supabase; menggunakan fallback memori sementara sampai migrasi 003 dijalankan.'
          );
        }
        const { updatedCount, nextVote } = applyInMemoryVote(post, userId, type);
        const { error: updateErr } = await supabase
          .from('posts')
          .update({ upvotes_count: updatedCount })
          .eq('id', postId);
        if (updateErr) {
          throw new Error(`Gagal memperbarui jumlah vote: ${updateErr.message}`);
        }
        return { upvotes_count: updatedCount, user_vote: nextVote };
      }

      if (existingErr) {
        throw new Error(`Gagal membaca data vote: ${existingErr.message}`);
      }

      const currentVote = existingVote?.vote_type === 'down'
        ? 'down'
        : existingVote?.vote_type === 'up'
          ? 'up'
          : null;
      let nextVote: 'up' | 'down' | null = null;

      if (currentVote === type) {
        const { error: deleteErr } = await supabase
          .from('post_votes')
          .delete()
          .eq('post_id', postId)
          .eq('user_id', userId);
        if (deleteErr) {
          throw new Error(`Gagal membatalkan vote: ${deleteErr.message}`);
        }
        nextVote = null;
      } else {
        const { error: upsertErr } = await supabase
          .from('post_votes')
          .upsert(
            { post_id: postId, user_id: userId, vote_type: type },
            { onConflict: 'post_id,user_id' }
          );
        if (upsertErr) {
          throw new Error(`Gagal menyimpan vote: ${upsertErr.message}`);
        }
        nextVote = type;
      }

      const { data: allVotes, error: countErr } = await supabase
        .from('post_votes')
        .select('vote_type')
        .eq('post_id', postId);
      if (countErr) {
        throw new Error(`Gagal menghitung ulang vote: ${countErr.message}`);
      }

      let netScore = 0;
      for (const row of allVotes || []) {
        netScore += row.vote_type === 'up' ? 1 : -1;
      }
      const updatedCount = Math.max(0, netScore);

      const { error: updatePostErr } = await supabase
        .from('posts')
        .update({ upvotes_count: updatedCount })
        .eq('id', postId);
      if (updatePostErr) {
        throw new Error(`Gagal memperbarui jumlah vote: ${updatePostErr.message}`);
      }

      return { upvotes_count: updatedCount, user_vote: nextVote };
    }

    const { updatedCount, nextVote } = applyInMemoryVote(post, userId, type);
    post.upvotes_count = updatedCount;
    mockPosts.set(post.id, post);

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

      if (error) {
        console.error('[PostRepository] Error fetching comments from Supabase:', error);
        throw new Error(`Gagal memuat komentar: ${error.message}`);
      }
      return (data || []).map((row) => normalizeCommentRow(row));
    }

    return mockComments
      .filter((c) => c.post_id === postId)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
      .map((row) => normalizeCommentRow(row));
  }
}
