import { pool } from "../../config/database.js";
import { MessagingError, forbidden, notFound } from "./messaging.errors.js";
import { encryptContent, safeDecrypt } from "./message-crypto.js";
import {
    removeUserFromConversationSockets,
    removeUsersFromConversationSockets,
} from "../../sockets/socket.registry.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertUuid(value, fieldName) {
    if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
        throw new MessagingError(`${fieldName} must be a valid UUID`, 400, "VALIDATION_ERROR");
    }
}

async function withTransaction(work) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        try {
            await client.query("ROLLBACK");
        } catch (rollbackError) {
            console.error("Messaging transaction rollback failed:", rollbackError.message);
        }
        throw error;
    } finally {
        client.release();
    }
}

function mapDatabaseConflict(error) {
    if (error?.code === "23505") {
        if (error.constraint === "participants_active_unique") {
            return new MessagingError("This user is already an active conversation participant", 409, "ALREADY_PARTICIPANT");
        }
        if (error.constraint === "direct_pairs_unique_users") {
            return new MessagingError("A direct conversation already exists", 409, "DIRECT_CONVERSATION_EXISTS");
        }
    }
    if (error?.code === "23503") {
        return new MessagingError("A referenced account or conversation does not exist", 404, "REFERENCE_NOT_FOUND");
    }
    return error;
}

async function getActiveMembership(client, conversationId, userId, { lock = false } = {}) {
    const result = await client.query(
        `SELECT
            c.id,
            c.type,
            c.name,
            c.deleted_at,
            cp.id AS participant_id,
            cp.role,
            cp.joined_at,
            cp.last_read_at
         FROM conversations c
         JOIN conversation_participants cp
           ON cp.conversation_id = c.id
          AND cp.user_id = $2
          AND cp.left_at IS NULL
         WHERE c.id = $1
         ${lock ? "FOR UPDATE OF c, cp" : ""}`,
        [conversationId, userId],
    );

    const membership = result.rows[0];
    if (!membership || membership.deleted_at) throw notFound();
    return membership;
}

async function assertActiveUsers(client, userIds) {
    const uniqueIds = [...new Set(userIds)];
    const result = await client.query(
        `SELECT id
         FROM users
         WHERE id = ANY($1::uuid[])
           AND status = 'active'
         ORDER BY id
         FOR SHARE`,
        [uniqueIds],
    );
    if (result.rowCount !== uniqueIds.length) {
        throw new MessagingError("One or more accounts do not exist or are not active", 400, "INVALID_PARTICIPANTS");
    }
}

export async function createDirectConversation(currentUserId, otherUserId) {
    assertUuid(currentUserId, "currentUserId");
    assertUuid(otherUserId, "userId");
    if (currentUserId === otherUserId) {
        throw new MessagingError("You cannot start a direct conversation with yourself", 400, "SELF_CONVERSATION");
    }

    const [userOneId, userTwoId] = [currentUserId, otherUserId].sort();

    try {
        return await withTransaction(async (client) => {
            await assertActiveUsers(client, [userOneId, userTwoId]);

            const existing = await client.query(
                `SELECT c.id
                 FROM direct_conversation_pairs dcp
                 JOIN conversations c ON c.id = dcp.conversation_id
                 WHERE dcp.user_one_id = $1 AND dcp.user_two_id = $2`,
                [userOneId, userTwoId],
            );
            if (existing.rowCount) return { id: existing.rows[0].id, existing: true };

            const conversationResult = await client.query(
                `INSERT INTO conversations (type, created_by)
                 VALUES ('direct', $1)
                 RETURNING id, type, name, created_at, updated_at`,
                [currentUserId],
            );
            const conversation = conversationResult.rows[0];

            await client.query(
                `INSERT INTO conversation_participants (conversation_id, user_id, role)
                 VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
                [conversation.id, userOneId, userTwoId],
            );

            await client.query(
                `INSERT INTO direct_conversation_pairs (conversation_id, user_one_id, user_two_id)
                 VALUES ($1, $2, $3)`,
                [conversation.id, userOneId, userTwoId],
            );

            return { ...conversation, existing: false };
        });
    } catch (error) {
        if (error?.code === "23505" && error.constraint === "direct_pairs_unique_users") {
            const existing = await pool.query(
                `SELECT conversation_id AS id
                 FROM direct_conversation_pairs
                 WHERE user_one_id = $1 AND user_two_id = $2`,
                [userOneId, userTwoId],
            );
            if (existing.rowCount) return { id: existing.rows[0].id, existing: true };
        }
        throw mapDatabaseConflict(error);
    }
}

export async function createGroupConversation(currentUserId, { name, memberIds }) {
    assertUuid(currentUserId, "currentUserId");
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100 || !Array.isArray(memberIds)) {
        throw new MessagingError("Invalid group details", 400, "VALIDATION_ERROR");
    }
    for (const id of memberIds) assertUuid(id, "memberId");
    const members = [...new Set(memberIds)].filter((id) => id !== currentUserId);
    if (members.length < 1) {
        throw new MessagingError("A group must include at least one other member", 400, "GROUP_NEEDS_MEMBERS");
    }

    try {
        return await withTransaction(async (client) => {
            await assertActiveUsers(client, [currentUserId, ...members]);

            const result = await client.query(
                `INSERT INTO conversations (type, name, created_by)
                 VALUES ('group', $1, $2)
                 RETURNING id, type, name, created_at, updated_at`,
                [name, currentUserId],
            );
            const conversation = result.rows[0];

            await client.query(
                `INSERT INTO conversation_participants (conversation_id, user_id, role)
                 VALUES ($1, $2, 'owner')`,
                [conversation.id, currentUserId],
            );

            for (const memberId of members) {
                await client.query(
                    `INSERT INTO conversation_participants (conversation_id, user_id, role)
                     VALUES ($1, $2, 'member')`,
                    [conversation.id, memberId],
                );
            }

            return conversation;
        });
    } catch (error) {
        throw mapDatabaseConflict(error);
    }
}

export async function listConversations(userId) {
    const result = await pool.query(
        `SELECT
            c.id,
            c.type,
            c.name,
            c.created_at,
            c.updated_at,
            mine.role AS my_role,
            mine.joined_at AS my_joined_at,
            COALESCE(p.participants, '[]'::jsonb) AS participants,
            lm.id AS last_message_id,
            lm.sender_id AS last_message_sender_id,
            lm.sender_username AS last_message_sender_username,
            lm.content AS last_message_content,
            lm.message_type AS last_message_type,
            lm.created_at AS last_message_created_at,
            lm.deleted_at AS last_message_deleted_at,
            COALESCE(unread.unread_count, 0)::integer AS unread_count
         FROM conversation_participants mine
         JOIN conversations c ON c.id = mine.conversation_id
         LEFT JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object(
                'userId', cp.user_id,
                'username', u.username,
                'displayName', u.display_name,
                'role', cp.role,
                'joinedAt', cp.joined_at
            ) ORDER BY cp.joined_at, cp.user_id) AS participants
            FROM conversation_participants cp
            JOIN users u ON u.id = cp.user_id
            WHERE cp.conversation_id = c.id AND cp.left_at IS NULL
         ) p ON TRUE
         LEFT JOIN LATERAL (
            SELECT m.id, m.sender_id, u.username AS sender_username,
                   CASE WHEN m.deleted_at IS NULL THEN m.content ELSE NULL END AS content,
                   m.created_at, m.deleted_at, m.message_type
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            WHERE m.conversation_id = c.id
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 1
         ) lm ON TRUE
         LEFT JOIN LATERAL (
            SELECT COUNT(*) AS unread_count
            FROM message_receipts mr
            JOIN messages m ON m.id = mr.message_id
            WHERE mr.user_id = $1
              AND m.conversation_id = c.id
              AND mr.read_at IS NULL
              AND m.sender_id <> $1
              AND m.created_at >= mine.joined_at
              AND m.deleted_at IS NULL
         ) unread ON TRUE
         WHERE mine.user_id = $1
           AND mine.left_at IS NULL
           AND c.deleted_at IS NULL
         ORDER BY c.updated_at DESC, c.id DESC`,
        [userId],
    );
    return result.rows.map((row) => ({
        ...row,
        last_message_content: row.last_message_content === null
            ? null
            : safeDecrypt(row.last_message_content, row.id, row.last_message_sender_id),
    }));
}

export async function getConversationMessages(userId, conversationId, { limit = 50, beforeId } = {}) {
    const membership = await pool.query(
        `SELECT 1
         FROM conversation_participants cp
         JOIN conversations c ON c.id = cp.conversation_id
         WHERE cp.conversation_id = $1
           AND cp.user_id = $2
           AND cp.left_at IS NULL
           AND c.deleted_at IS NULL`,
        [conversationId, userId],
    );
    if (!membership.rowCount) throw notFound();

    const result = await pool.query(
        `SELECT
            m.id,
            m.conversation_id,
            m.sender_id,
            u.username AS sender_username,
            u.display_name AS sender_display_name,
            m.client_message_id,
            m.message_type,
            CASE WHEN m.deleted_at IS NULL THEN m.content ELSE NULL END AS content,
            m.created_at,
            m.edited_at,
            m.deleted_at,
            COALESCE(r.receipts, '[]'::jsonb) AS receipts,
            own.delivered_at AS my_delivered_at,
            own.read_at AS my_read_at,
            CASE WHEN a.message_id IS NULL OR m.deleted_at IS NOT NULL THEN NULL
                 ELSE jsonb_build_object('name', a.original_name, 'mimeType', a.mime_type, 'size', a.size_bytes)
            END AS attachment
         FROM messages m
         LEFT JOIN message_attachments a ON a.message_id = m.id
         JOIN users u ON u.id = m.sender_id
         LEFT JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object(
                'userId', mr.user_id,
                'deliveredAt', mr.delivered_at,
                'readAt', mr.read_at
            ) ORDER BY mr.user_id) AS receipts
            FROM message_receipts mr
            WHERE mr.message_id = m.id
         ) r ON TRUE
         LEFT JOIN message_receipts own
           ON own.message_id = m.id AND own.user_id = $2
         WHERE m.conversation_id = $1
           AND ($3::uuid IS NULL OR (m.created_at, m.id) < (
                 SELECT b.created_at, b.id FROM messages b
                 WHERE b.id = $3 AND b.conversation_id = $1
           ))
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT $4`,
        // The cursor is looked up in SQL: a JS Date would drop microseconds.
        [conversationId, userId, beforeId ?? null, limit],
    );

    return result.rows.reverse().map((row) => ({
        ...row,
        content: row.content === null ? null : safeDecrypt(row.content, row.conversation_id, row.sender_id),
    }));
}

export async function sendMessage(userId, input) {
    assertUuid(userId, "userId");
    assertUuid(input?.conversationId, "conversationId");
    assertUuid(input?.clientMessageId, "clientMessageId");
    const attachment = input?.attachment ?? null;
    // Only server code can pass messageType (e.g. "call"); sockets and REST never do.
    const messageType = attachment?.messageType ?? input?.messageType ?? "text";
    if (typeof input?.content !== "string" || (!attachment && !input.content.trim()) || input.content.trim().length > 10000) {
        throw new MessagingError("Message content must contain 1 to 10000 characters", 400, "VALIDATION_ERROR");
    }
    input = { ...input, content: input.content.trim() };
    try {
        return await withTransaction(async (client) => {
            await getActiveMembership(client, input.conversationId, userId, { lock: true });

            const inserted = await client.query(
                `INSERT INTO messages (
                    conversation_id, sender_id, client_message_id, message_type, content
                 ) VALUES ($1, $2, $3, $5, $4)
                 ON CONFLICT (conversation_id, sender_id, client_message_id) DO NOTHING
                 RETURNING id, conversation_id, sender_id, client_message_id,
                           message_type, content, created_at, edited_at, deleted_at`,
                [
                    input.conversationId, userId, input.clientMessageId,
                    encryptContent(input.content, input.conversationId, userId), messageType,
                ],
            );

            let message = inserted.rows[0];
            let duplicate = false;

            if (!message) {
                const existing = await client.query(
                    `SELECT id, conversation_id, sender_id, client_message_id,
                            message_type, content, created_at, edited_at, deleted_at
                     FROM messages
                     WHERE conversation_id = $1 AND sender_id = $2 AND client_message_id = $3`,
                    [input.conversationId, userId, input.clientMessageId],
                );
                message = existing.rows[0];
                const previous = message && safeDecrypt(message.content, message.conversation_id, message.sender_id);
                if (!message || previous !== input.content) {
                    throw new MessagingError("clientMessageId was already used for different message content", 409, "IDEMPOTENCY_CONFLICT");
                }
                duplicate = true;
            } else {
                if (attachment) {
                    await client.query(
                        `INSERT INTO message_attachments (message_id, storage_key, original_name, mime_type, size_bytes)
                         VALUES ($1, $2, $3, $4, $5)`,
                        [message.id, attachment.storageKey, attachment.name, attachment.mimeType, attachment.size],
                    );
                }
                await client.query(
                    `INSERT INTO message_receipts (message_id, user_id)
                     SELECT $1, cp.user_id
                     FROM conversation_participants cp
                     WHERE cp.conversation_id = $2
                       AND cp.left_at IS NULL
                       AND cp.user_id <> $3
                     ON CONFLICT (message_id, user_id) DO NOTHING`,
                    [message.id, input.conversationId, userId],
                );
            }

            const sender = await client.query(
                `SELECT username, display_name FROM users WHERE id = $1`,
                [userId],
            );

            const stored = await client.query(
                `SELECT original_name AS name, mime_type AS "mimeType", size_bytes::integer AS size
                 FROM message_attachments WHERE message_id = $1`,
                [message.id],
            );

            const receipts = await client.query(
                `SELECT user_id AS "userId", delivered_at AS "deliveredAt", read_at AS "readAt"
                 FROM message_receipts WHERE message_id = $1`,
                [message.id],
            );

            return {
                duplicate,
                message: {
                    ...message,
                    content: input.content,
                    sender_username: sender.rows[0].username,
                    sender_display_name: sender.rows[0].display_name,
                    attachment: stored.rows[0] ?? null,
                    receipts: receipts.rows,
                },
            };
        });
    } catch (error) {
        throw mapDatabaseConflict(error);
    }
}

export async function markMessageDelivered(userId, conversationId, messageId) {
    assertUuid(userId, "userId");
    assertUuid(conversationId, "conversationId");
    assertUuid(messageId, "messageId");
    return withTransaction(async (client) => {
        await getActiveMembership(client, conversationId, userId, { lock: true });
        const result = await client.query(
            `UPDATE message_receipts mr
             SET delivered_at = COALESCE(mr.delivered_at, GREATEST(NOW(), m.created_at))
             FROM messages m
             WHERE mr.message_id = m.id
               AND mr.message_id = $1
               AND mr.user_id = $2
               AND m.conversation_id = $3
             RETURNING mr.message_id, mr.user_id, mr.delivered_at, mr.read_at, m.sender_id`,
            [messageId, userId, conversationId],
        );
        if (!result.rowCount) throw notFound("Message receipt not found");
        return result.rows[0];
    });
}

export async function markConversationRead(userId, conversationId, messageId) {
    assertUuid(userId, "userId");
    assertUuid(conversationId, "conversationId");
    assertUuid(messageId, "messageId");
    return withTransaction(async (client) => {
        const membership = await getActiveMembership(client, conversationId, userId, { lock: true });
        const targetResult = await client.query(
            `SELECT id, created_at
             FROM messages
             WHERE conversation_id = $1 AND id = $2`,
            [conversationId, messageId],
        );
        const target = targetResult.rows[0];
        if (!target) throw notFound("Message not found in this conversation");

        // Compare (created_at, id) entirely in PostgreSQL. Passing the target
        // timestamp through node-pg/JS Date drops microseconds, which made the
        // latest incoming receipt fail `(created_at, id) <= watermark` and left
        // unread_count permanently one too high.
        const updated = await client.query(
            `UPDATE message_receipts mr
             SET delivered_at = COALESCE(mr.delivered_at, GREATEST(NOW(), m.created_at)),
                 read_at = COALESCE(
                    mr.read_at,
                    GREATEST(
                        NOW(),
                        COALESCE(mr.delivered_at, GREATEST(NOW(), m.created_at)),
                        m.created_at
                    )
                 )
             FROM messages m
             JOIN messages watermark
               ON watermark.id = $3
              AND watermark.conversation_id = $1
             WHERE mr.message_id = m.id
               AND mr.user_id = $2
               AND m.conversation_id = $1
               AND m.sender_id <> $2
               AND (m.created_at, m.id) <= (watermark.created_at, watermark.id)
               AND mr.read_at IS NULL
             RETURNING mr.message_id, mr.delivered_at, mr.read_at`,
            [conversationId, userId, target.id],
        );

        await client.query(
            `UPDATE conversation_participants cp
             SET last_read_at = GREATEST(
                    COALESCE(cp.last_read_at, cp.joined_at),
                    cp.joined_at,
                    watermark.created_at
                 )
             FROM messages watermark
             WHERE watermark.id = $3
               AND watermark.conversation_id = $1
               AND cp.conversation_id = $1
               AND cp.user_id = $2
               AND cp.left_at IS NULL`,
            [conversationId, userId, target.id],
        );

        return {
            conversationId,
            userId,
            throughMessageId: target.id,
            readAt: new Date().toISOString(),
            messageIds: updated.rows.map((row) => row.message_id),
            updatedReceiptCount: updated.rowCount,
            membershipRole: membership.role,
        };
    });
}

async function getGroupForUpdate(client, conversationId, actorId) {
    const membership = await getActiveMembership(client, conversationId, actorId, { lock: true });
    if (membership.type !== "group") throw new MessagingError("This action is only available for group conversations", 400, "NOT_A_GROUP");
    return membership;
}

function requireOwnerOrAdmin(membership) {
    if (membership.role !== "owner" && membership.role !== "admin") throw forbidden();
}

export async function renameGroup(actorId, conversationId, name) {
    return withTransaction(async (client) => {
        const membership = await getGroupForUpdate(client, conversationId, actorId);
        requireOwnerOrAdmin(membership);
        const result = await client.query(
            `UPDATE conversations SET name = $2, updated_at = GREATEST(updated_at, NOW())
             WHERE id = $1 RETURNING id, name, updated_at`,
            [conversationId, name],
        );
        return result.rows[0];
    });
}

export async function addGroupMember(actorId, conversationId, targetUserId) {
    return withTransaction(async (client) => {
        const membership = await getGroupForUpdate(client, conversationId, actorId);
        requireOwnerOrAdmin(membership);
        await assertActiveUsers(client, [targetUserId]);

        const existing = await client.query(
            `SELECT id FROM conversation_participants
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
            [conversationId, targetUserId],
        );
        if (existing.rowCount) throw new MessagingError("This user is already an active group member", 409, "ALREADY_PARTICIPANT");

        await client.query(
            `INSERT INTO conversation_participants (conversation_id, user_id, role)
             VALUES ($1, $2, 'member')`,
            [conversationId, targetUserId],
        );
        await client.query(
            `UPDATE conversations SET updated_at = GREATEST(updated_at, NOW()) WHERE id = $1`,
            [conversationId],
        );
        return { conversationId, userId: targetUserId, role: "member" };
    });
}

export async function removeGroupMember(actorId, conversationId, targetUserId) {
    const result = await withTransaction(async (client) => {
        const actor = await getGroupForUpdate(client, conversationId, actorId);
        requireOwnerOrAdmin(actor);
        const targetResult = await client.query(
            `SELECT id, role FROM conversation_participants
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
             FOR UPDATE`,
            [conversationId, targetUserId],
        );
        const target = targetResult.rows[0];
        if (!target) throw notFound("Active group member not found");
        if (target.role === "owner") throw forbidden("The owner must transfer ownership before leaving the group");
        if (actor.role === "admin" && target.role !== "member") throw forbidden("Admins can remove regular members only");
        if (targetUserId === actorId) throw new MessagingError("Use the leave-group action to remove yourself", 400, "USE_LEAVE_ACTION");

        await client.query(
            `UPDATE conversation_participants SET left_at = NOW() WHERE id = $1`,
            [target.id],
        );
        await client.query(
            `UPDATE conversations SET updated_at = GREATEST(updated_at, NOW()) WHERE id = $1`,
            [conversationId],
        );
        return { conversationId, userId: targetUserId, removed: true };
    });
    removeUserFromConversationSockets(targetUserId, conversationId);
    return result;
}

export async function setGroupMemberRole(actorId, conversationId, targetUserId, role) {
    return withTransaction(async (client) => {
        const actor = await getGroupForUpdate(client, conversationId, actorId);
        if (actor.role !== "owner") throw forbidden("Only the owner can change administrator roles");
        if (targetUserId === actorId) throw new MessagingError("The owner's role cannot be changed here", 400, "OWNER_ROLE_PROTECTED");

        const target = await client.query(
            `SELECT id, role FROM conversation_participants
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
             FOR UPDATE`,
            [conversationId, targetUserId],
        );
        if (!target.rowCount) throw notFound("Active group member not found");
        if (target.rows[0].role === "owner") throw forbidden("Transfer ownership to change the owner");

        await client.query(
            `UPDATE conversation_participants SET role = $3 WHERE id = $1 AND conversation_id = $2`,
            [target.rows[0].id, conversationId, role],
        );
        return { conversationId, userId: targetUserId, role };
    });
}

export async function transferGroupOwnership(actorId, conversationId, targetUserId) {
    return withTransaction(async (client) => {
        const actor = await getGroupForUpdate(client, conversationId, actorId);
        if (actor.role !== "owner") throw forbidden("Only the owner can transfer ownership");
        if (targetUserId === actorId) throw new MessagingError("You already own this group", 400, "ALREADY_OWNER");

        const target = await client.query(
            `SELECT id, role FROM conversation_participants
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL
             FOR UPDATE`,
            [conversationId, targetUserId],
        );
        if (!target.rowCount) throw notFound("The new owner must already be an active group member");

        await client.query(
            `UPDATE conversation_participants SET role = 'admin'
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
            [conversationId, actorId],
        );
        await client.query(
            `UPDATE conversation_participants SET role = 'owner' WHERE id = $1`,
            [target.rows[0].id],
        );
        await client.query(
            `UPDATE conversations SET updated_at = GREATEST(updated_at, NOW()) WHERE id = $1`,
            [conversationId],
        );
        return { conversationId, previousOwnerId: actorId, ownerId: targetUserId };
    });
}

export async function leaveGroup(userId, conversationId) {
    const result = await withTransaction(async (client) => {
        const membership = await getGroupForUpdate(client, conversationId, userId);
        if (membership.role === "owner") {
            throw new MessagingError("Transfer ownership before leaving the group", 409, "OWNER_MUST_TRANSFER");
        }
        await client.query(
            `UPDATE conversation_participants SET left_at = NOW()
             WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
            [conversationId, userId],
        );
        await client.query(
            `UPDATE conversations SET updated_at = GREATEST(updated_at, NOW()) WHERE id = $1`,
            [conversationId],
        );
        return { conversationId, left: true };
    });
    removeUserFromConversationSockets(userId, conversationId);
    return result;
}

export async function deleteGroup(userId, conversationId) {
    const result = await withTransaction(async (client) => {
        const membership = await getGroupForUpdate(client, conversationId, userId);
        if (membership.role !== "owner") throw forbidden("Only the owner can delete a group");
        const participants = await client.query(
            `SELECT user_id FROM conversation_participants
             WHERE conversation_id = $1 AND left_at IS NULL`,
            [conversationId],
        );
        await client.query(
            `UPDATE conversations
             SET deleted_at = NOW(), updated_at = GREATEST(updated_at, NOW())
             WHERE id = $1 AND deleted_at IS NULL`,
            [conversationId],
        );
        return { conversationId, deleted: true, participantIds: participants.rows.map((row) => row.user_id) };
    });
    removeUsersFromConversationSockets(result.participantIds, conversationId);
    const { participantIds, ...publicResult } = result;
    return publicResult;
}

export async function assertConversationMembership(userId, conversationId) {
    if (!UUID_PATTERN.test(userId ?? "") || !UUID_PATTERN.test(conversationId ?? "")) return false;
    const result = await pool.query(
        `SELECT 1
         FROM conversation_participants cp
         JOIN conversations c ON c.id = cp.conversation_id
         JOIN users u ON u.id = cp.user_id
         WHERE cp.conversation_id = $1
           AND cp.user_id = $2
           AND cp.left_at IS NULL
           AND c.deleted_at IS NULL
           AND u.status = 'active'`,
        [conversationId, userId],
    );
    return result.rowCount === 1;
}
