-- ============================================================================
-- NightOS Licensing, HWID Binding & Self-Reset Database Schema (PostgreSQL 15+)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Licenses (1 key = 1 HWID)
CREATE TABLE IF NOT EXISTS licenses (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    license_key       VARCHAR(24) NOT NULL UNIQUE,           -- Format: XXXX-XXXX-XXXX-XXXX
    reset_pin_hash    TEXT,                                  -- Optional customer Reset PIN / Order ID hash
    status            VARCHAR(16) NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'banned', 'expired')),
    tier              VARCHAR(32) NOT NULL DEFAULT 'Pro',
    hwid_hash         CHAR(64),                              -- SHA-256(salt + mobo + cpu + disk + bios); NULL = unbound
    hwid_bound_at     TIMESTAMPTZ,
    expires_at        TIMESTAMPTZ,                           -- NULL = Lifetime
    reset_count       INT NOT NULL DEFAULT 0,
    max_resets        INT NOT NULL DEFAULT 3,
    cooldown_hours    INT NOT NULL DEFAULT 168,              -- Default 7 days (168h)
    last_reset_at     TIMESTAMPTZ,
    discord_id        VARCHAR(32),                           -- Linked Discord Snowflake ID
    discord_username  VARCHAR(64),                           -- Linked Discord username
    discord_avatar    TEXT,                                  -- Discord avatar URL
    discord_linked_at TIMESTAMPTZ,
    notes             TEXT DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_licenses_key ON licenses (license_key);
CREATE INDEX IF NOT EXISTS idx_licenses_status ON licenses (status);
CREATE INDEX IF NOT EXISTS idx_licenses_hwid ON licenses (hwid_hash);
CREATE INDEX IF NOT EXISTS idx_licenses_discord ON licenses (discord_id);

-- 2. Active Sessions (revoked immediately upon HWID reset or ban)
CREATE TABLE IF NOT EXISTS active_sessions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    license_id        UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
    token_jti         CHAR(36) NOT NULL UNIQUE,              -- Matches Ed25519 JWT/session jti
    hwid_hash         CHAR(64) NOT NULL,
    ip_address        INET NOT NULL,
    user_agent        TEXT DEFAULT '',
    revoked           BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_reason    VARCHAR(64),
    expires_at        TIMESTAMPTZ NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_license ON active_sessions (license_id) WHERE revoked = FALSE;
CREATE INDEX IF NOT EXISTS idx_sessions_jti ON active_sessions (token_jti);

-- 3. HWID Reset Audit Logs (per-key history)
CREATE TABLE IF NOT EXISTS hwid_reset_logs (
    id                BIGSERIAL PRIMARY KEY,
    license_id        UUID NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
    old_hwid_hash     CHAR(64),
    actor_type        VARCHAR(16) NOT NULL CHECK (actor_type IN ('customer', 'admin')),
    actor_id          VARCHAR(64) NOT NULL,                  -- 'self' or admin username
    ip_address        INET NOT NULL,
    user_agent        TEXT DEFAULT '',
    bypassed_cooldown BOOLEAN NOT NULL DEFAULT FALSE,
    reason            TEXT DEFAULT '',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reset_logs_license ON hwid_reset_logs (license_id, created_at DESC);

-- 4. Admin Users (Argon2id/scrypt password + TOTP 2FA)
CREATE TABLE IF NOT EXISTS admin_users (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username          VARCHAR(64) NOT NULL UNIQUE,
    password_hash     TEXT NOT NULL,                         -- scrypt / argon2id encoded hash
    totp_secret       VARCHAR(64),                           -- Base32 RFC 6238 secret
    totp_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    role              VARCHAR(24) NOT NULL DEFAULT 'superadmin',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at     TIMESTAMPTZ
);

-- 5. Anti-Replay Nonce Cache (for multi-instance deployments; Redis recommended in prod)
CREATE TABLE IF NOT EXISTS used_nonces (
    nonce             CHAR(32) PRIMARY KEY,
    expires_at        TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nonces_exp ON used_nonces (expires_at);
