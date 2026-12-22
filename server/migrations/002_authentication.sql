


-- =========================================
-- EMAIL VERIFICATION TOKENS
-- =========================================

CREATE TABLE email_verification_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_email_id UUID NOT NULL,

    -- SHA-256 digest of a cryptographically random token.
    token_hash BYTEA NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    consumed_at TIMESTAMPTZ,

    CONSTRAINT email_verification_email_fk
        FOREIGN KEY (user_email_id)
        REFERENCES user_emails(id)
        ON DELETE CASCADE,

    CONSTRAINT email_verification_hash_length_check
        CHECK (OCTET_LENGTH(token_hash) = 32),

    CONSTRAINT email_verification_expiry_check
        CHECK (expires_at > created_at),

    CONSTRAINT email_verification_consumed_check
        CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

CREATE INDEX email_verification_tokens_email_idx
    ON email_verification_tokens (user_email_id);


-- =========================================
-- PASSWORD RESET TOKENS
-- =========================================

CREATE TABLE password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL,

    token_hash BYTEA NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    consumed_at TIMESTAMPTZ,

    CONSTRAINT password_reset_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT password_reset_hash_length_check
        CHECK (OCTET_LENGTH(token_hash) = 32),

    CONSTRAINT password_reset_expiry_check
        CHECK (expires_at > created_at),

    CONSTRAINT password_reset_consumed_check
        CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

CREATE INDEX password_reset_tokens_user_idx
    ON password_reset_tokens (user_id);


-- =========================================
-- DEVICES
-- =========================================

CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL,

    device_name VARCHAR(100),

    platform VARCHAR(20) NOT NULL DEFAULT 'web',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    revoked_at TIMESTAMPTZ,

    CONSTRAINT devices_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    -- Required for the composite session foreign key.
    CONSTRAINT devices_id_user_unique
        UNIQUE (id, user_id),

    CONSTRAINT devices_platform_check
        CHECK (
            platform IN ('web', 'android', 'ios', 'desktop', 'other')
        ),

    CONSTRAINT devices_revoked_at_check
        CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE INDEX devices_user_id_idx
    ON devices (user_id);


-- =========================================
-- SESSIONS
-- =========================================

CREATE TABLE sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL,

    device_id UUID NOT NULL,

    -- SHA-256 digest of a cryptographically random session token.
    token_hash BYTEA NOT NULL UNIQUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    revoked_at TIMESTAMPTZ,

    CONSTRAINT sessions_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    -- Ensures that this device actually belongs to this user.
    CONSTRAINT sessions_device_user_fk
        FOREIGN KEY (device_id, user_id)
        REFERENCES devices(id, user_id)
        ON DELETE CASCADE,

    CONSTRAINT sessions_token_hash_length_check
        CHECK (OCTET_LENGTH(token_hash) = 32),

    CONSTRAINT sessions_expiry_check
        CHECK (expires_at > created_at),

    CONSTRAINT sessions_last_seen_check
        CHECK (last_seen_at >= created_at),

    CONSTRAINT sessions_revoked_at_check
        CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

-- Useful for listing a user's active sessions.
CREATE INDEX sessions_active_user_idx
    ON sessions (user_id)
    WHERE revoked_at IS NULL;

-- Useful for finding sessions belonging to a device.
CREATE INDEX sessions_device_id_idx
    ON sessions (device_id);

