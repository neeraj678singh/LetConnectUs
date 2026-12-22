-- =========================================
-- 005 CALL LOG MESSAGES AND ENCRYPTED CONTENT
-- =========================================

ALTER TABLE messages DROP CONSTRAINT messages_type_check;
ALTER TABLE messages ADD CONSTRAINT messages_type_check
    CHECK (message_type IN ('text', 'image', 'video', 'audio', 'file', 'call'));

-- Message text is now stored encrypted (base64 text), which is longer than the
-- original. The application still limits what users can type to 10000 characters.
ALTER TABLE messages DROP CONSTRAINT messages_content_check;
ALTER TABLE messages ADD CONSTRAINT messages_content_check
    CHECK (
        (message_type <> 'text' OR LENGTH(BTRIM(content)) > 0)
        AND CHAR_LENGTH(content) <= 60000
    );

-- Used by the 15-day message cleanup.
CREATE INDEX IF NOT EXISTS messages_created_at_idx ON messages (created_at);
