import { pool } from "../../config/database.js";
import env from "../../config/env.js";
import { MessagingError, notFound } from "../messaging/messaging.errors.js";
import { assertConversationMembership, sendMessage } from "../messaging/messaging.service.js";
import { classifyFile } from "./file-types.js";
import * as storage from "./storage.js";

export async function createAttachmentMessage(userId, conversationId, stream, { name, caption, clientMessageId }) {
    // Check access before accepting any bytes.
    if (!(await assertConversationMembership(userId, conversationId))) throw notFound();

    const stored = await storage.save(stream, env.maxUploadBytes);
    let keepFile = false;
    try {
        const type = classifyFile(name, stored.head);
        if (!type) {
            throw new MessagingError("This file type is not supported, or the file is damaged", 415, "UNSUPPORTED_FILE_TYPE");
        }
        const result = await sendMessage(userId, {
            conversationId,
            clientMessageId,
            content: caption,
            attachment: {
                storageKey: stored.key,
                name,
                mimeType: type.mimeType,
                size: stored.size,
                messageType: type.messageType,
            },
        });
        keepFile = !result.duplicate;
        return result;
    } finally {
        if (!keepFile) await storage.remove(stored.key);
    }
}

// Same visibility rule as message history: active members of a live conversation.
export async function findAttachmentForUser(userId, conversationId, messageId) {
    const result = await pool.query(
        `SELECT a.storage_key, a.original_name, a.mime_type
         FROM message_attachments a
         JOIN messages m ON m.id = a.message_id
         JOIN conversations c ON c.id = m.conversation_id
         JOIN conversation_participants cp
           ON cp.conversation_id = c.id AND cp.user_id = $1 AND cp.left_at IS NULL
         WHERE m.conversation_id = $2
           AND m.id = $3
           AND m.deleted_at IS NULL
           AND c.deleted_at IS NULL`,
        [userId, conversationId, messageId],
    );
    if (!result.rowCount) throw notFound("File not found");
    return result.rows[0];
}
