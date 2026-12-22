
-- =========================================
-- 003 MESSAGING
-- =========================================

-- =========================================
-- CONVERSATIONS
-- =========================================

CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    type VARCHAR(20) NOT NULL,

    name VARCHAR(100),

    created_by UUID NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    deleted_at TIMESTAMPTZ,

    CONSTRAINT conversations_type_check
        CHECK (type IN ('direct', 'group')),

    CONSTRAINT conversations_name_check
        CHECK (
            (type = 'direct' AND name IS NULL)
            OR type = 'group'
        ),

    CONSTRAINT conversations_creator_fk
        FOREIGN KEY (created_by)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT conversations_dates_check
        CHECK (
            updated_at >= created_at
            AND (deleted_at IS NULL OR deleted_at >= created_at)
        )
);

CREATE INDEX conversations_updated_at_idx
    ON conversations (updated_at DESC);


-- =========================================
-- CONVERSATION IDENTITY AND LIFECYCLE GUARD
CREATE OR REPLACE FUNCTION protect_conversation_identity()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.type IS DISTINCT FROM OLD.type
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Conversation identity fields cannot be changed';
    END IF;
    IF OLD.deleted_at IS NOT NULL
       AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        RAISE EXCEPTION 'A deleted conversation cannot be restored or re-deleted';
    END IF;
    IF NEW.updated_at < OLD.updated_at THEN
        RAISE EXCEPTION 'Conversation updated_at cannot move backwards';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER conversations_identity_guard_trigger
BEFORE UPDATE ON conversations
FOR EACH ROW EXECUTE FUNCTION protect_conversation_identity();

-- CONVERSATION PARTICIPANTS
-- =========================================

CREATE TABLE conversation_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    conversation_id UUID NOT NULL,

    user_id UUID NOT NULL,

    role VARCHAR(20) NOT NULL DEFAULT 'member',

    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    left_at TIMESTAMPTZ,

    last_read_at TIMESTAMPTZ,

    CONSTRAINT participants_conversation_fk
        FOREIGN KEY (conversation_id)
        REFERENCES conversations(id)
        ON DELETE RESTRICT,

    CONSTRAINT participants_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT participants_role_check
        CHECK (role IN ('owner', 'admin', 'member')),

    CONSTRAINT participants_membership_dates_check
        CHECK (left_at IS NULL OR left_at >= joined_at),

    CONSTRAINT participants_read_date_check
        CHECK (last_read_at IS NULL OR last_read_at >= joined_at)
);

CREATE UNIQUE INDEX participants_active_unique
    ON conversation_participants (conversation_id, user_id)
    WHERE left_at IS NULL;

CREATE UNIQUE INDEX participants_one_active_owner_idx
    ON conversation_participants (conversation_id)
    WHERE role = 'owner' AND left_at IS NULL;

CREATE INDEX participants_user_active_idx
    ON conversation_participants (user_id, conversation_id)
    WHERE left_at IS NULL;

CREATE INDEX participants_conversation_active_idx
    ON conversation_participants (conversation_id)
    WHERE left_at IS NULL;


-- =========================================
-- PARTICIPANT IDENTITY AND HISTORY GUARD
CREATE OR REPLACE FUNCTION protect_participant_history()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
        RAISE EXCEPTION 'Participant identity and membership start cannot be changed';
    END IF;
    IF OLD.left_at IS NOT NULL
       AND NEW.left_at IS DISTINCT FROM OLD.left_at THEN
        RAISE EXCEPTION 'A closed membership period cannot be reopened or changed';
    END IF;
    IF OLD.last_read_at IS NOT NULL
       AND (NEW.last_read_at IS NULL OR NEW.last_read_at < OLD.last_read_at) THEN
        RAISE EXCEPTION 'Participant read position cannot be cleared or moved backwards';
    END IF;
    IF OLD.left_at IS NOT NULL
       AND NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'The role of a former participant cannot be changed';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER participants_history_guard_trigger
BEFORE UPDATE ON conversation_participants
FOR EACH ROW EXECUTE FUNCTION protect_participant_history();

-- DIRECT CONVERSATION PAIRS
-- =========================================

CREATE TABLE direct_conversation_pairs (
    conversation_id UUID PRIMARY KEY,

    user_one_id UUID NOT NULL,

    user_two_id UUID NOT NULL,

    CONSTRAINT direct_pairs_conversation_fk
        FOREIGN KEY (conversation_id)
        REFERENCES conversations(id)
        ON DELETE RESTRICT,

    CONSTRAINT direct_pairs_user_one_fk
        FOREIGN KEY (user_one_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT direct_pairs_user_two_fk
        FOREIGN KEY (user_two_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT direct_pairs_distinct_users_check
        CHECK (user_one_id < user_two_id),

    CONSTRAINT direct_pairs_unique_users
        UNIQUE (user_one_id, user_two_id)
);

CREATE OR REPLACE FUNCTION prevent_direct_pair_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
    OR NEW.user_one_id IS DISTINCT FROM OLD.user_one_id
    OR NEW.user_two_id IS DISTINCT FROM OLD.user_two_id THEN
        RAISE EXCEPTION
            'Direct conversation pair records cannot be changed';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER direct_pair_immutable_trigger
BEFORE UPDATE ON direct_conversation_pairs
FOR EACH ROW
EXECUTE FUNCTION prevent_direct_pair_change();

-- =========================================
-- MESSAGES
-- =========================================

CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    conversation_id UUID NOT NULL,

    sender_id UUID NOT NULL,

    client_message_id UUID NOT NULL,

    message_type VARCHAR(20) NOT NULL DEFAULT 'text',

    content TEXT NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    edited_at TIMESTAMPTZ,

    deleted_at TIMESTAMPTZ,

    CONSTRAINT messages_conversation_fk
        FOREIGN KEY (conversation_id)
        REFERENCES conversations(id)
        ON DELETE RESTRICT,

    CONSTRAINT messages_sender_fk
        FOREIGN KEY (sender_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT messages_type_check
        CHECK (message_type IN ('text')),

    CONSTRAINT messages_content_check
        CHECK (
            LENGTH(BTRIM(content)) > 0
            AND CHAR_LENGTH(content) <= 10000
        ),

    CONSTRAINT messages_edited_date_check
        CHECK (edited_at IS NULL OR edited_at >= created_at),

    CONSTRAINT messages_deleted_date_check
        CHECK (deleted_at IS NULL OR deleted_at >= created_at),

    CONSTRAINT messages_client_id_unique
        UNIQUE (conversation_id, sender_id, client_message_id)
);

CREATE INDEX messages_conversation_history_idx
    ON messages (conversation_id, created_at DESC, id DESC);

CREATE INDEX messages_sender_idx
    ON messages (sender_id);


-- =========================================
-- MESSAGE IDENTITY AND LIFECYCLE GUARD
CREATE OR REPLACE FUNCTION protect_message_identity()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
       OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id
       OR NEW.message_type IS DISTINCT FROM OLD.message_type
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Message identity fields cannot be changed';
    END IF;
    IF OLD.edited_at IS NOT NULL
       AND (NEW.edited_at IS NULL OR NEW.edited_at < OLD.edited_at) THEN
        RAISE EXCEPTION 'Message edit timestamp cannot be cleared or moved backwards';
    END IF;
    IF OLD.deleted_at IS NOT NULL
       AND NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        RAISE EXCEPTION 'A deleted message cannot be restored or re-deleted';
    END IF;
    IF OLD.deleted_at IS NOT NULL
       AND NEW.content IS DISTINCT FROM OLD.content THEN
        RAISE EXCEPTION 'A deleted message cannot be edited';
    END IF;
    IF NEW.content IS DISTINCT FROM OLD.content
       AND (
           NEW.deleted_at IS NOT NULL
           OR NEW.edited_at IS NULL
           OR NEW.edited_at <= OLD.created_at
           OR (OLD.edited_at IS NOT NULL AND NEW.edited_at <= OLD.edited_at)
       ) THEN
        RAISE EXCEPTION
            'Editing message content requires a newer edited_at timestamp and an active message';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER messages_identity_guard_trigger
BEFORE UPDATE ON messages
FOR EACH ROW EXECUTE FUNCTION protect_message_identity();

-- MESSAGE RECEIPTS
-- =========================================

CREATE TABLE message_receipts (
    message_id UUID NOT NULL,

    user_id UUID NOT NULL,

    delivered_at TIMESTAMPTZ,

    read_at TIMESTAMPTZ,

    CONSTRAINT message_receipts_pk
        PRIMARY KEY (message_id, user_id),

    CONSTRAINT message_receipts_message_fk
        FOREIGN KEY (message_id)
        REFERENCES messages(id)
        ON DELETE RESTRICT,

    CONSTRAINT message_receipts_user_fk
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT,

    CONSTRAINT message_receipts_read_requires_delivery
        CHECK (
            read_at IS NULL
            OR (
                delivered_at IS NOT NULL
                AND read_at >= delivered_at
            )
        )
);

CREATE INDEX message_receipts_user_idx
    ON message_receipts (user_id, message_id);


-- =========================================
-- MESSAGE SENDER VALIDATION
-- =========================================

CREATE OR REPLACE FUNCTION validate_message_sender()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM conversation_participants cp
        JOIN users u ON u.id = cp.user_id
        JOIN conversations c ON c.id = cp.conversation_id
        WHERE cp.conversation_id = NEW.conversation_id
          AND cp.user_id = NEW.sender_id
          AND cp.left_at IS NULL
          AND u.status = 'active'
          AND c.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION
            'Message sender is not an active participant';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER messages_sender_validation_trigger
BEFORE INSERT ON messages
FOR EACH ROW
EXECUTE FUNCTION validate_message_sender();


-- =========================================
-- UPDATE CONVERSATION ACTIVITY
-- =========================================

CREATE OR REPLACE FUNCTION update_conversation_activity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE conversations
    SET updated_at = GREATEST(updated_at, NEW.created_at)
    WHERE id = NEW.conversation_id;

    RETURN NEW;
END;
$$;

CREATE TRIGGER messages_update_conversation_trigger
AFTER INSERT ON messages
FOR EACH ROW
EXECUTE FUNCTION update_conversation_activity();


-- =========================================
-- MESSAGE RECEIPT VALIDATION
-- =========================================

CREATE OR REPLACE FUNCTION validate_message_receipt()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_conversation_id UUID;
    v_sender_id UUID;
    v_message_created_at TIMESTAMPTZ;
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.message_id IS DISTINCT FROM OLD.message_id
           OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Message receipt identity fields cannot be changed';
        END IF;
        IF OLD.delivered_at IS NOT NULL
           AND (NEW.delivered_at IS NULL OR NEW.delivered_at < OLD.delivered_at) THEN
            RAISE EXCEPTION 'Delivery timestamp cannot be cleared or moved backwards';
        END IF;
        IF OLD.read_at IS NOT NULL
           AND (NEW.read_at IS NULL OR NEW.read_at < OLD.read_at) THEN
            RAISE EXCEPTION 'Read timestamp cannot be cleared or moved backwards';
        END IF;
    END IF;

    SELECT conversation_id, sender_id, created_at
    INTO v_conversation_id, v_sender_id, v_message_created_at
    FROM messages
    WHERE id = NEW.message_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Message does not exist';
    END IF;

    IF NEW.user_id = v_sender_id THEN
        RAISE EXCEPTION 'Sender cannot receive their own receipt';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM conversation_participants cp
        WHERE cp.conversation_id = v_conversation_id
          AND cp.user_id = NEW.user_id
          AND cp.joined_at <= v_message_created_at
          AND (
              cp.left_at IS NULL
              OR cp.left_at >= v_message_created_at
          )
    ) THEN
        RAISE EXCEPTION
            'Receipt user was not a participant when the message was sent';
    END IF;

    IF NEW.delivered_at IS NOT NULL
       AND NEW.delivered_at < v_message_created_at THEN
        RAISE EXCEPTION
            'Delivery timestamp cannot precede message creation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER message_receipt_validation_trigger
BEFORE INSERT OR UPDATE ON message_receipts
FOR EACH ROW
EXECUTE FUNCTION validate_message_receipt();


-- =========================================
-- CONVERSATION INTEGRITY VALIDATION
-- =========================================


CREATE OR REPLACE FUNCTION validate_conversation_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_conversation_id UUID;
    v_type VARCHAR(20);
    v_pair direct_conversation_pairs%ROWTYPE;
    v_active_count INTEGER;
    v_owner_count INTEGER;
BEGIN
    -- Identify the conversation correctly for each table.
    IF TG_TABLE_NAME = 'conversations' THEN
        v_conversation_id := CASE
            WHEN TG_OP = 'DELETE' THEN OLD.id
            ELSE NEW.id
        END;

    ELSIF TG_TABLE_NAME = 'conversation_participants' THEN
        v_conversation_id := CASE
            WHEN TG_OP = 'DELETE' THEN OLD.conversation_id
            ELSE NEW.conversation_id
        END;

    ELSIF TG_TABLE_NAME = 'direct_conversation_pairs' THEN
        v_conversation_id := CASE
            WHEN TG_OP = 'DELETE' THEN OLD.conversation_id
            ELSE NEW.conversation_id
        END;
    ELSE
        RAISE EXCEPTION 'Unexpected trigger table: %', TG_TABLE_NAME;
    END IF;

    SELECT type
    INTO v_type
    FROM conversations
    WHERE id = v_conversation_id;

    -- The conversation itself may have been deleted.
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    SELECT
        COUNT(*)::INTEGER,
        COUNT(*) FILTER (
            WHERE role = 'owner'
        )::INTEGER
    INTO v_active_count, v_owner_count
    FROM conversation_participants
    WHERE conversation_id = v_conversation_id
      AND left_at IS NULL;

    IF v_type = 'direct' THEN

        IF v_active_count <> 2 THEN
            RAISE EXCEPTION
                'Direct conversations must have exactly two active participants';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM conversation_participants
            WHERE conversation_id = v_conversation_id
            AND left_at IS NULL
            AND role <> 'member'
        ) THEN
            RAISE EXCEPTION
                'Direct conversation participants must have the member role';
        END IF;

        SELECT *
        INTO v_pair
        FROM direct_conversation_pairs
        WHERE conversation_id = v_conversation_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Direct conversation requires a participant pair record';
        END IF;

        -- Both pair members must match the two active participants.
        IF NOT EXISTS (
            SELECT 1
            FROM conversation_participants
            WHERE conversation_id = v_conversation_id
              AND user_id = v_pair.user_one_id
              AND left_at IS NULL
        ) OR NOT EXISTS (
            SELECT 1
            FROM conversation_participants
            WHERE conversation_id = v_conversation_id
              AND user_id = v_pair.user_two_id
              AND left_at IS NULL
        ) THEN
            RAISE EXCEPTION
                'Direct conversation pair must match its active participants';
        END IF;

    ELSIF v_type = 'group' THEN

        IF v_active_count < 1 THEN
            RAISE EXCEPTION
                'Group conversation must have an active participant';
        END IF;

        IF v_owner_count <> 1 THEN
            RAISE EXCEPTION
                'Group conversation must have exactly one active owner';
        END IF;

        IF EXISTS (
            SELECT 1
            FROM direct_conversation_pairs
            WHERE conversation_id = v_conversation_id
        ) THEN
            RAISE EXCEPTION
                'Group conversations cannot have direct pair records';
        END IF;

    END IF;

    RETURN NULL;
END;
$$;

-- Deferred checks allow all conversation records to be
-- created or updated within one transaction.

CREATE CONSTRAINT TRIGGER conversations_integrity_trigger
AFTER INSERT OR UPDATE ON conversations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION validate_conversation_integrity();

CREATE CONSTRAINT TRIGGER participants_integrity_trigger
AFTER INSERT OR UPDATE OR DELETE ON conversation_participants
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION validate_conversation_integrity();

CREATE CONSTRAINT TRIGGER direct_pairs_integrity_trigger
AFTER INSERT OR UPDATE OR DELETE ON direct_conversation_pairs
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION validate_conversation_integrity();
