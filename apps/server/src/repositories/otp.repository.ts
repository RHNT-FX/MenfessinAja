// =====================================================================
// OTP CHALLENGE REPOSITORY
// Pelacakan OTP single-use, batas percobaan (5x), dan anti-replay kirim ulang
// Mendukung Supabase PostgreSQL + zero-downtime in-memory fallback
// =====================================================================

import { isSupabaseConfigured, supabase } from '../config/supabase.js';

export type OtpPurpose = 'register_otp' | 'reset_otp';

interface OtpChallengeRecord {
  jti: string;
  email: string;
  purpose: OtpPurpose;
  attempts: number;
  max_attempts: number;
  consumed: boolean;
  expires_at: string;
  created_at: string;
}

export type VerifyAttemptResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'not_found' | 'consumed' | 'max_attempts' | 'wrong_code';
      remainingAttempts?: number;
    };

const mockOtpChallenges: Map<string, OtpChallengeRecord> = new Map();
let warnedMissingOtpTable = false;

function isMissingOtpTableError(error: any): boolean {
  if (!error) return false;
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('otp_challenges') &&
      (msg.includes('does not exist') ||
        msg.includes('schema cache') ||
        msg.includes('could not find')))
  );
}

function logMissingOtpTableOnce(): void {
  if (!warnedMissingOtpTable) {
    warnedMissingOtpTable = true;
    console.warn(
      '[OtpRepository] Tabel otp_challenges belum ada di Supabase; menggunakan fallback memori sementara sampai migrasi 003 dijalankan.'
    );
  }
}

export class OtpRepository {
  /**
   * Menyimpan challenge OTP baru sebelum email dikirim
   */
  static async createChallenge(params: {
    jti: string;
    email: string;
    purpose: OtpPurpose;
    expiresAt: string;
    maxAttempts?: number;
  }): Promise<void> {
    const record: OtpChallengeRecord = {
      jti: params.jti,
      email: params.email.trim().toLowerCase(),
      purpose: params.purpose,
      attempts: 0,
      max_attempts: params.maxAttempts ?? 5,
      consumed: false,
      expires_at: params.expiresAt,
      created_at: new Date().toISOString(),
    };

    if (isSupabaseConfigured) {
      const { error } = await supabase.from('otp_challenges').insert({
        jti: record.jti,
        email: record.email,
        purpose: record.purpose,
        attempts: record.attempts,
        max_attempts: record.max_attempts,
        consumed: record.consumed,
        expires_at: record.expires_at,
        created_at: record.created_at,
      });

      if (!error) {
        return;
      }

      if (isMissingOtpTableError(error)) {
        logMissingOtpTableOnce();
        mockOtpChallenges.set(record.jti, record);
        return;
      }

      throw new Error(`Gagal menyimpan sesi OTP: ${error.message}`);
    }

    mockOtpChallenges.set(record.jti, record);
  }

  /**
   * Menghitung jumlah permintaan OTP terbaru per email + purpose dalam jendela waktu (detik)
   */
  static async countRecentRequests(
    email: string,
    purpose: OtpPurpose,
    windowSeconds = 900
  ): Promise<number> {
    const normalizedEmail = email.trim().toLowerCase();
    const cutoffMs = Date.now() - windowSeconds * 1000;
    const cutoffIso = new Date(cutoffMs).toISOString();

    if (isSupabaseConfigured) {
      const { count, error } = await supabase
        .from('otp_challenges')
        .select('jti', { count: 'exact', head: true })
        .eq('email', normalizedEmail)
        .eq('purpose', purpose)
        .gte('created_at', cutoffIso);

      if (!error) {
        return count || 0;
      }

      if (!isMissingOtpTableError(error)) {
        throw new Error(`Gagal memeriksa batas permintaan OTP: ${error.message}`);
      }
      logMissingOtpTableOnce();
    }

    let recentCount = 0;
    for (const rec of mockOtpChallenges.values()) {
      if (
        rec.email === normalizedEmail &&
        rec.purpose === purpose &&
        new Date(rec.created_at).getTime() >= cutoffMs
      ) {
        recentCount++;
      }
    }
    return recentCount;
  }

  /**
   * Menandai previous_otp_token sebagai sudah terpakai saat kirim ulang OTP (single-use)
   */
  static async consumeForResend(
    jti: string
  ): Promise<'consumed' | 'already_consumed' | 'not_found'> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('otp_challenges')
        .update({ consumed: true })
        .eq('jti', jti)
        .eq('consumed', false)
        .select('jti')
        .maybeSingle();

      if (!error) {
        if (data) return 'consumed';

        const { data: existing, error: checkError } = await supabase
          .from('otp_challenges')
          .select('consumed')
          .eq('jti', jti)
          .maybeSingle();

        if (checkError) {
          throw new Error(`Gagal memverifikasi sesi kirim ulang OTP: ${checkError.message}`);
        }
        return existing ? 'already_consumed' : 'not_found';
      }

      if (!isMissingOtpTableError(error)) {
        throw new Error(`Gagal memverifikasi sesi kirim ulang OTP: ${error.message}`);
      }
      logMissingOtpTableOnce();
    }

    const rec = mockOtpChallenges.get(jti);
    if (!rec) return 'not_found';
    if (rec.consumed) return 'already_consumed';
    rec.consumed = true;
    return 'consumed';
  }

  /**
   * Memverifikasi percobaan OTP dan menandai challenge sebagai consumed saat cocok
   * atau mengunci setelah mencapai max_attempts (5x).
   */
  static async verifyAttemptAndConsume(params: {
    jti: string;
    isCodeCorrect: boolean;
  }): Promise<VerifyAttemptResult> {
    if (isSupabaseConfigured) {
      const { data: row, error } = await supabase
        .from('otp_challenges')
        .select('*')
        .eq('jti', params.jti)
        .maybeSingle();

      if (!error) {
        if (!row) {
          return { ok: false, reason: 'not_found' };
        }
        if (row.consumed) {
          return { ok: false, reason: 'consumed' };
        }
        if (row.attempts >= row.max_attempts) {
          return { ok: false, reason: 'max_attempts', remainingAttempts: 0 };
        }

        if (!params.isCodeCorrect) {
          const nextAttempts = Number(row.attempts) + 1;
          const locked = nextAttempts >= Number(row.max_attempts);
          const updateFields: Record<string, unknown> = { attempts: nextAttempts };
          if (locked) {
            updateFields.consumed = true;
          }
          const { data: updatedRow, error: updateErr } = await supabase
            .from('otp_challenges')
            .update(updateFields)
            .eq('jti', params.jti)
            .eq('consumed', false)
            .eq('attempts', row.attempts)
            .select('jti')
            .maybeSingle();

          if (updateErr) {
            throw new Error(`Gagal mencatat percobaan OTP: ${updateErr.message}`);
          }
          if (!updatedRow) {
            return { ok: false, reason: 'consumed' };
          }

          return {
            ok: false,
            reason: locked ? 'max_attempts' : 'wrong_code',
            remainingAttempts: Math.max(0, Number(row.max_attempts) - nextAttempts),
          };
        }

        const { data: consumedRow, error: consumeErr } = await supabase
          .from('otp_challenges')
          .update({ consumed: true })
          .eq('jti', params.jti)
          .eq('consumed', false)
          .select('jti')
          .maybeSingle();

        if (consumeErr) {
          throw new Error(`Gagal menyelesaikan verifikasi OTP: ${consumeErr.message}`);
        }
        if (!consumedRow) {
          return { ok: false, reason: 'consumed' };
        }
        return { ok: true };
      }

      if (!isMissingOtpTableError(error)) {
        throw new Error(`Gagal memverifikasi sesi OTP: ${error.message}`);
      }
      logMissingOtpTableOnce();
    }

    const rec = mockOtpChallenges.get(params.jti);
    if (!rec) {
      return { ok: false, reason: 'not_found' };
    }
    if (rec.consumed) {
      return { ok: false, reason: 'consumed' };
    }
    if (rec.attempts >= rec.max_attempts) {
      return { ok: false, reason: 'max_attempts', remainingAttempts: 0 };
    }

    if (!params.isCodeCorrect) {
      rec.attempts += 1;
      const locked = rec.attempts >= rec.max_attempts;
      if (locked) {
        rec.consumed = true;
      }
      return {
        ok: false,
        reason: locked ? 'max_attempts' : 'wrong_code',
        remainingAttempts: Math.max(0, rec.max_attempts - rec.attempts),
      };
    }

    rec.consumed = true;
    return { ok: true };
  }
}
