-- =========================================
-- 004 MEDIA ATTACHMENTS
-- =========================================

ALTER TABLE messages DROP CONSTRAINT messages_type_check;
ALTER TABLE messages ADD CONSTRAINT messages_type_check
    CHECK (message_type IN ('text', 'image', 'video', 'audio', 'file'));

-- Text messages still need content. Attachment captions may be empty.
ALTER TABLE messages DROP CONSTRAINT messages_content_check;
ALTER TABLE messages ADD CONSTRAINT messages_content_check
    CHECK (
        (message_type <> 'text' OR LENGTH(BTRIM(content)) > 0)
        AND CHAR_LENGTH(content) <= 10000
    );

CREATE TABLE message_attachments (
    message_id UUID PRIMARY KEY,
    storage_key VARCHAR(100) NOT NULL UNIQUE,
    original_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(127) NOT NULL,
    size_bytes BIGINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT message_attachments_message_fk
        FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE RESTRICT,

    CONSTRAINT message_attachments_size_check CHECK (size_bytes > 0)
);
