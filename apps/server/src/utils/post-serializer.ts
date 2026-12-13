// =====================================================================
// POST & COMMENT RESPONSE SERIALIZERS
// Mencegah kebocoran identitas/PII (user_id, email penulis, pelapor) di endpoint publik
// =====================================================================

import type { Comment, Post, PostExtraMeta } from '@menfessin-aja/shared';
import crypto from 'node:crypto';
import { ENV } from '../config/env.js';
import type { PostWithMeta } from '../repositories/post.repository.js';

export interface PublicCommentDTO {
  id: string;
  post_id: string;
  parent_id: string | null;
  isi_komentar: string;
  created_at: string;
  author_key: string;
  is_op: boolean;
  is_self: boolean;
}

export function sanitizeExtraMetaForNonAdmin(extraMeta?: PostExtraMeta): PostExtraMeta {
  if (!extraMeta || typeof extraMeta !== 'object') {
    return {};
  }
  const { user_reports: _ur, reported_by_ids: _rb, ...rest } = extraMeta;
  return rest;
}

export function serializePublicPost(
  post: PostWithMeta | Post,
  viewerUserId?: string
): Omit<PostWithMeta, 'user_id' | 'author_email' | 'author_status'> & {
  is_owner: boolean;
  has_reported: boolean;
} {
  const {
    user_id,
    author_email: _authorEmail,
    author_status: _authorStatus,
    users: _users,
    extra_meta,
    ...rest
  } = post as PostWithMeta & { users?: unknown };

  const reportedByIds = Array.isArray(extra_meta?.reported_by_ids)
    ? (extra_meta.reported_by_ids as unknown[]).map(String)
    : [];

  return {
    ...rest,
    comments_count: typeof (post as PostWithMeta).comments_count === 'number' ? (post as PostWithMeta).comments_count : 0,
    extra_meta: sanitizeExtraMetaForNonAdmin(extra_meta),
    is_owner: Boolean(viewerUserId && user_id === viewerUserId),
    has_reported: Boolean(viewerUserId && reportedByIds.includes(String(viewerUserId))),
  };
}

export function serializeOwnPost(
  post: PostWithMeta | Post
): Omit<PostWithMeta, 'author_email' | 'author_status'> & {
  is_owner: boolean;
} {
  const {
    author_email: _authorEmail,
    author_status: _authorStatus,
    users: _users,
    extra_meta,
    ...rest
  } = post as PostWithMeta & { users?: unknown };

  return {
    ...rest,
    comments_count: typeof (post as PostWithMeta).comments_count === 'number' ? (post as PostWithMeta).comments_count : 0,
    extra_meta: sanitizeExtraMetaForNonAdmin(extra_meta),
    is_owner: true,
  };
}

export function serializePublicComment(
  comment: Comment,
  postId: string,
  postOwnerId: string | null | undefined,
  viewerUserId?: string
): PublicCommentDTO {
  const authorKey = crypto
    .createHmac('sha256', ENV.JWT_SECRET || 'menfess-comment-salt')
    .update(`comment_alias:${postId}:${comment.user_id}`)
    .digest('hex')
    .slice(0, 16);

  return {
    id: comment.id,
    post_id: comment.post_id,
    parent_id: comment.parent_id ?? null,
    isi_komentar: comment.isi_komentar,
    created_at: comment.created_at,
    author_key: authorKey,
    is_op: Boolean(postOwnerId && comment.user_id === postOwnerId),
    is_self: Boolean(viewerUserId && comment.user_id === viewerUserId),
  };
}
