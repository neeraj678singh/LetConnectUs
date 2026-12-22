

-- =========================================
-- USERS
-- =========================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    username VARCHAR(24) NOT NULL,

    username_normalized VARCHAR(24)
        GENERATED ALWAYS AS (LOWER(username)) STORED,

    display_name VARCHAR(50) NOT NULL,

    -- Store an Argon2id encoded password hash.
    password_hash TEXT NOT NULL,

    status VARCHAR(24) NOT NULL DEFAULT 'pending_verification',

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    deletion_requested_at TIMESTAMPTZ,

    scheduled_deletion_at TIMESTAMPTZ,

    CONSTRAINT users_username_format_check
        CHECK (username ~ '^[A-Za-z0-9_]{3,24}$'),

    CONSTRAINT users_status_check
        CHECK (
            status IN (
                'pending_verification',
                'active',
                'suspended',
                'deletion_requested'
            )
        ),

    CONSTRAINT users_deletion_dates_check
        CHECK (
            (
                status = 'deletion_requested'
                AND deletion_requested_at IS NOT NULL
                AND scheduled_deletion_at IS NOT NULL
                AND scheduled_deletion_at >= deletion_requested_at
            )
            OR
            (
                status <> 'deletion_requested'
                AND deletion_requested_at IS NULL
                AND scheduled_deletion_at IS NULL
            )
        ),

    CONSTRAINT users_updated_at_check
        CHECK (updated_at >= created_at)
);

CREATE UNIQUE INDEX users_username_normalized_unique
    ON users (username_normalized);


-- =========================================
-- USER EMAILS
-- =========================================

CREATE TABLE user_emails (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL,

    email VARCHAR(254) NOT NULL,

    email_normalized VARCHAR(254)
        GENERATED ALWAYS AS (LOWER(BTRIM(email))) STORED,

    is_primary BOOLEAN NOT NULL DEFAULT FALSE,

    verified_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT user_emails_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    CONSTRAINT user_emails_not_blank_check
        CHECK (
            email = BTRIM(email)
            AND email <> ''
            AND email !~ '[[:space:]]'
            AND POSITION('@' IN email) > 1
            AND POSITION('@' IN email) < LENGTH(email)
        )
);

CREATE UNIQUE INDEX user_emails_normalized_unique
    ON user_emails (email_normalized);

-- At most one primary email per user.
CREATE UNIQUE INDEX user_emails_one_primary_per_user
    ON user_emails (user_id)
    WHERE is_primary = TRUE;

-- Efficiently retrieve all email addresses belonging to a user.
CREATE INDEX user_emails_user_id_idx
    ON user_emails (user_id);

