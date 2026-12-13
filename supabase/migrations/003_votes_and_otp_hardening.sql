-- =====================================================================
-- MIGRATION 003: PERSISTENT POST VOTES, OTP CHALLENGES & NULLABLE AI ADMIN LOGS
-- Jalankan script ini di Supabase SQL Editor
-- =====================================================================

-- 1. Tabel persistensi vote per user per postingan (anti-infinite-vote & lintas cold-start)
CREATE TABLE IF NOT EXISTS post_votes (
    post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vote_type VARCHAR(10) NOT NULL CHECK (vote_type IN ('up', 'down')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_post_votes_user_id ON post_votes(user_id);

-- 2. Tabel pelacak OTP single-use, batas percobaan (5x), dan anti-replay kirim ulang
CREATE TABLE IF NOT EXISTS otp_challenges (
    jti UUID PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    purpose VARCHAR(32) NOT NULL CHECK (purpose IN ('register_otp', 'reset_otp')),
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    consumed BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_email_purpose_created
    ON otp_challenges(email, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_expires_at
    ON otp_challenges(expires_at);

-- 3. Izinkan moderation_logs.admin_id bernilai NULL untuk log AI otomatis
ALTER TABLE moderation_logs
    ALTER COLUMN admin_id DROP NOT NULL;

-- Segarkan schema cache PostgREST Supabase
NOTIFY pgrst, 'reload schema';
