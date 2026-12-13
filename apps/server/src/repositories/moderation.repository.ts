// =====================================================================
// MODERATION LOG REPOSITORY (SRS 2.5: Log Audit Moderasi Permanen)
// Mendukung Supabase DDL & In-Memory Fallback
// =====================================================================

import type { ModerationLog } from '@menfessin-aja/shared';
import crypto from 'node:crypto';
import { isSupabaseConfigured, supabase } from '../config/supabase.js';

export const SYSTEM_AI_ADMIN_ID = '00000000-0000-0000-0000-000000000001';

export interface ModerationLogEntity extends ModerationLog {
  admin_email?: string;
  post_snippet?: string;
}

const mockModerationLogs: ModerationLogEntity[] = [];

export class ModerationRepository {
  /**
   * Menyimpan log keputusan moderasi secara permanen
   */
  static async createLog(payload: {
    adminId: string;
    postId: string | null;
    keputusan: 'approve' | 'reject' | 'flagged_ai';
    alasan?: string;
    adminEmail?: string;
    postSnippet?: string;
  }): Promise<ModerationLogEntity> {
    const normalizedPostId =
      !payload.postId || payload.postId === '00000000-0000-0000-0000-000000000000'
        ? null
        : payload.postId;

    const defaultReason =
      payload.keputusan === 'approve'
        ? 'Konten memenuhi pedoman'
        : payload.keputusan === 'flagged_ai'
        ? 'Ditahan otomatis oleh AI Moderator untuk peninjauan admin'
        : 'Konten melanggar pedoman komunitas';

    const log: ModerationLogEntity = {
      id: crypto.randomUUID(),
      admin_id: payload.adminId,
      post_id: normalizedPostId,
      keputusan: payload.keputusan,
      alasan: payload.alasan || defaultReason,
      created_at: new Date().toISOString(),
      admin_email:
        payload.adminEmail ||
        (payload.keputusan === 'flagged_ai'
          ? 'AI Moderator (Otomatis)'
          : 'admin@menfessinaja.ac.id'),
      post_snippet: payload.postSnippet
    };

    if (isSupabaseConfigured) {
      let { data, error } = await supabase
        .from('moderation_logs')
        .insert({
          id: log.id,
          admin_id: log.admin_id,
          post_id: log.post_id,
          keputusan: log.keputusan,
          alasan: log.alasan,
          created_at: log.created_at
        })
        .select()
        .single();

      if (error?.code === '23503' && payload.keputusan === 'flagged_ai') {
        const retryRes = await supabase
          .from('moderation_logs')
          .insert({
            id: log.id,
            admin_id: null,
            post_id: log.post_id,
            keputusan: log.keputusan,
            alasan: log.alasan,
            created_at: log.created_at
          })
          .select()
          .single();
        data = retryRes.data;
        error = retryRes.error;
      }

      if (error || !data) {
        console.error('[ModerationRepository] Error saving moderation log in Supabase:', error);
        throw new Error(`Gagal menyimpan log moderasi: ${error?.message || 'Database error'}`);
      }

      return {
        ...data,
        admin_id: data.admin_id || log.admin_id,
        admin_email: log.admin_email,
        post_snippet: log.post_snippet
      } as ModerationLogEntity;
    }

    mockModerationLogs.unshift(log);
    return log;
  }

  /**
   * Mengambil riwayat log audit moderasi
   */
  static async getLogs(limit: number = 20): Promise<ModerationLogEntity[]> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('moderation_logs')
        .select('*, users!admin_id(email), posts!post_id(kategori, teks_konten, extra_meta)')
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('[ModerationRepository] Error fetching moderation logs in Supabase:', error);
        throw new Error(`Gagal mengambil log audit moderasi: ${error.message}`);
      }

      return (data || []).map((item: any) => {
        let postSnippet: string | undefined;
        if (item.posts) {
          const judul =
            typeof item.posts.extra_meta?.judul === 'string' && item.posts.extra_meta.judul.trim()
              ? `${item.posts.extra_meta.judul.trim()} — `
              : '';
          const kategoriPrefix = item.posts.kategori ? `[${item.posts.kategori}] ` : '';
          postSnippet = `${kategoriPrefix}${judul}${item.posts.teks_konten || ''}`
            .trim()
            .slice(0, 90);
        }

        return {
          id: item.id,
          admin_id: item.admin_id || SYSTEM_AI_ADMIN_ID,
          post_id: item.post_id,
          keputusan: item.keputusan,
          alasan: item.alasan,
          created_at: item.created_at,
          admin_email:
            !item.admin_id || item.keputusan === 'flagged_ai'
              ? 'AI Moderator (Otomatis)'
              : item.users?.email || 'admin@menfessinaja.ac.id',
          post_snippet: postSnippet
        };
      });
    }

    return mockModerationLogs.slice(0, limit);
  }
}
