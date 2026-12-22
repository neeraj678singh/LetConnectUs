import { pool } from "../../config/database.js";
import { emitToUser } from "../../sockets/socket.registry.js";

export async function getParticipantIds(conversationId) {
    const result = await pool.query(
        `SELECT user_id FROM conversation_participants
         WHERE conversation_id = $1 AND left_at IS NULL`,
        [conversationId],
    );
    return result.rows.map((row) => row.user_id);
}

// Delivered to every member, whether or not they have this conversation open.
export async function broadcastMessage(message) {
    for (const userId of await getParticipantIds(message.conversation_id)) {
        emitToUser(userId, "new_message", message);
    }
}

export async function notifyConversationUpdated(conversationId, extraUserIds = []) {
    const userIds = new Set([...(await getParticipantIds(conversationId)), ...extraUserIds]);
    for (const userId of userIds) {
        emitToUser(userId, "conversation_updated", { conversationId });
    }
}

// Lets senders turn their ticks blue without reloading.
export async function broadcastRead({ conversationId, userId, messageIds, readAt }) {
    if (messageIds.length === 0) return;
    for (const participantId of await getParticipantIds(conversationId)) {
        emitToUser(participantId, "conversation_read", { conversationId, userId, messageIds, readAt });
    }
}
