import type { User, UserRole, UserStatus } from '@menfessin-aja/shared';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { isSupabaseConfigured, supabase } from '../config/supabase.js';

export interface UserEntity extends User {
  password_hash: string;
}

// In-Memory store untuk development/testing jika Supabase belum terkoneksi
const mockUsers: Map<string, UserEntity> = new Map();
let mockUsersSeeded = false;

function ensureMockUsersSeeded(): void {
  if (mockUsersSeeded || isSupabaseConfigured) return;
  mockUsersSeeded = true;

  // Seed initial users secara lazy hanya saat mode in-memory agar tidak membebani cold start serverless
  const defaultPasswordHash = bcrypt.hashSync('password123', 10);

  mockUsers.set('admin@menfessinaja.ac.id', {
    id: '00000000-0000-0000-0000-000000000001',
    email: 'admin@menfessinaja.ac.id',
    password_hash: defaultPasswordHash,
    role: 'admin',
    status: 'active',
    created_at: new Date('2026-10-18T00:00:00Z').toISOString()
  });

  mockUsers.set('student@menfessinaja.ac.id', {
    id: '00000000-0000-0000-0000-000000000002',
    email: 'student@menfessinaja.ac.id',
    password_hash: defaultPasswordHash,
    role: 'member',
    status: 'active',
    created_at: new Date('2026-10-18T00:00:00Z').toISOString()
  });
}

export class UserRepository {
  static async findByEmail(email: string): Promise<UserEntity | null> {
    const normalizedEmail = email.toLowerCase().trim();

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('email', normalizedEmail)
        .maybeSingle();

      if (error) {
        console.error('[UserRepository] Error querying Supabase:', error);
        throw new Error(`Database error: ${error.message}`);
      }
      return (data as UserEntity) || null;
    }

    ensureMockUsersSeeded();
    return mockUsers.get(normalizedEmail) || null;
  }

  static async findById(id: string): Promise<UserEntity | null> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('id', id)
        .maybeSingle();

      if (error) {
        console.error('[UserRepository] Error querying Supabase by ID:', error);
        throw new Error(`Database error: ${error.message}`);
      }
      return (data as UserEntity) || null;
    }

    ensureMockUsersSeeded();
    for (const user of mockUsers.values()) {
      if (user.id === id) return user;
    }
    return null;
  }

  static async create(payload: {
    email: string;
    password_hash: string;
    role?: UserRole;
    status?: UserStatus;
  }): Promise<UserEntity> {
    const newUser: UserEntity = {
      id: crypto.randomUUID(),
      email: payload.email.toLowerCase().trim(),
      password_hash: payload.password_hash,
      role: payload.role || 'member',
      status: payload.status || 'active',
      created_at: new Date().toISOString()
    };

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .insert({
          id: newUser.id,
          email: newUser.email,
          password_hash: newUser.password_hash,
          role: newUser.role,
          status: newUser.status,
          created_at: newUser.created_at
        })
        .select()
        .single();

      if (error) {
        throw new Error(`Gagal menyimpan user ke Supabase: ${error.message}`);
      }
      return data as UserEntity;
    }

    ensureMockUsersSeeded();
    mockUsers.set(newUser.email, newUser);
    return newUser;
  }

  static async updateStatus(id: string, status: UserStatus): Promise<UserEntity | null> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .update({ status })
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw new Error(error.message);
      return (data as UserEntity) || null;
    }

    ensureMockUsersSeeded();
    const user = await this.findById(id);
    if (user) {
      user.status = status;
      mockUsers.set(user.email, user);
      return user;
    }
    return null;
  }

  static async updatePassword(id: string, password_hash: string): Promise<UserEntity | null> {
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .update({ password_hash })
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw new Error(`Gagal memperbarui kata sandi: ${error.message}`);
      return (data as UserEntity) || null;
    }

    ensureMockUsersSeeded();
    const user = await this.findById(id);
    if (user) {
      user.password_hash = password_hash;
      mockUsers.set(user.email, user);
      return user;
    }
    return null;
  }

  static async updateEmail(id: string, newEmail: string): Promise<UserEntity | null> {
    const normalized = newEmail.toLowerCase().trim();
    const existing = await this.findByEmail(normalized);
    if (existing && existing.id !== id) {
      throw new Error('Alamat email tersebut sudah digunakan oleh akun lain');
    }

    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from('users')
        .update({ email: normalized })
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw new Error(`Gagal memperbarui email: ${error.message}`);
      return (data as UserEntity) || null;
    }

    ensureMockUsersSeeded();
    const user = await this.findById(id);
    if (user) {
      mockUsers.delete(user.email);
      user.email = normalized;
      mockUsers.set(normalized, user);
      return user;
    }
    return null;
  }

  static async findAll(options?: {
    status?: UserStatus | 'all';
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ users: Omit<UserEntity, 'password_hash'>[]; total: number }> {
    const limit = options?.limit || 50;
    const offset = options?.offset || 0;
    const status = options?.status;
    const search = options?.search;

    if (isSupabaseConfigured) {
      let query = supabase
        .from('users')
        .select('id, email, role, status, created_at', { count: 'exact' });

      if (status && status !== 'all') {
        query = query.eq('status', status);
      }
      if (search) {
        query = query.ilike('email', `%${search}%`);
      }

      query = query
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      const { data, error, count } = await query;
      if (error) {
        console.error('[UserRepository] Error fetching users from Supabase:', error);
        throw new Error(error.message);
      }

      return {
        users: (data as Omit<UserEntity, 'password_hash'>[]) || [],
        total: count || (data?.length || 0)
      };
    }

    ensureMockUsersSeeded();
    let all = Array.from(mockUsers.values()).map(({ password_hash, ...u }) => u);
    if (status && status !== 'all') {
      all = all.filter((u) => u.status === status);
    }
    if (search) {
      const q = search.toLowerCase();
      all = all.filter((u) => u.email.toLowerCase().includes(q));
    }

    return {
      users: all.slice(offset, offset + limit),
      total: all.length
    };
  }
}
