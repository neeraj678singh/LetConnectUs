// Deletes messages (with their files, receipts and call entries) once they are
// older than MESSAGE_RETENTION_DAYS. Accounts, contacts and groups are kept.
import env from "../../config/env.js";
import { pool } from "../../config/database.js";
import { emitToUser } from "../../sockets/socket.registry.js";
import * as storage from "../media/storage.js";

const LOCK_ID = 74012027; // only one server instance cleans at a time
const BATCH = 500;
const EVERY_MS = 60 * 60 * 1000;

async function deleteBatch(client, days) {
    await client.query("BEGIN");
    try {
        const expired = await client.query(
            `SELECT id, conversation_id FROM messages
             WHERE created_at < NOW() - ($1 * INTERVAL '1 day')
             ORDER BY created_at LIMIT $2`,
            [days, BATCH],
        );
        if (!expired.rowCount) {
            await client.query("COMMIT");
            return null;
        }
        const ids = expired.rows.map((row) => row.id);
        const files = await client.query(
            "SELECT storage_key FROM message_attachments WHERE message_id = ANY($1::uuid[])",
            [ids],
        );
        // Children first: these foreign keys are ON DELETE RESTRICT.
        await client.query("DELETE FROM message_receipts WHERE message_id = ANY($1::uuid[])", [ids]);
        await client.query("DELETE FROM message_attachments WHERE message_id = ANY($1::uuid[])", [ids]);
        await client.query("DELETE FROM messages WHERE id = ANY($1::uuid[])", [ids]);
        await client.query("COMMIT");
        return {
            count: ids.length,
            conversationIds: [...new Set(expired.rows.map((row) => row.conversation_id))],
            storageKeys: files.rows.map((row) => row.storage_key),
        };
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    }
}

export async function purgeExpiredMessages(days = env.messageRetentionDays) {
    const total = { messages: 0, files: 0 };
    if (!(days > 0)) return total;
    const client = await pool.connect();
    try {
        const lock = await client.query("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_ID]);
        if (!lock.rows[0].ok) return total;
        try {
            const touched = new Set();
            for (let batch = await deleteBatch(client, days); batch; batch = await deleteBatch(client, days)) {
                total.messages += batch.count;
                batch.conversationIds.forEach((id) => touched.add(id));
                // Outside the transaction: the database is already clean.
                for (const key of batch.storageKeys) {
                    try {
                        await storage.remove(key);
                        total.files += 1;
                    } catch (error) {
                        console.error("Could not delete stored file:", key, error.message);
                    }
                }
            }
            // Tell members so their chat list drops the deleted "last message".
            if (touched.size) {
                const members = await client.query(
                    `SELECT DISTINCT user_id, conversation_id FROM conversation_participants
                     WHERE conversation_id = ANY($1::uuid[]) AND left_at IS NULL`,
                    [[...touched]],
                );
                for (const row of members.rows) {
                    emitToUser(row.user_id, "conversation_updated", { conversationId: row.conversation_id });
                }
            }
            // Housekeeping for tokens and sessions that can no longer be used.
            await client.query("DELETE FROM sessions WHERE expires_at < NOW() - INTERVAL '7 days' OR revoked_at < NOW() - INTERVAL '7 days'");
            await client.query("DELETE FROM email_verification_tokens WHERE expires_at < NOW() - INTERVAL '7 days'");
            await client.query("DELETE FROM password_reset_tokens WHERE expires_at < NOW() - INTERVAL '7 days'");
        } finally {
            await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]);
        }
    } finally {
        client.release();
    }
    if (total.messages) console.log(`Retention: deleted ${total.messages} message(s) and ${total.files} file(s) older than ${days} days`);
    return total;
}

export function startRetentionJob() {
    if (!(env.messageRetentionDays > 0)) {
        console.log("Retention: MESSAGE_RETENTION_DAYS is 0, messages are kept forever");
        return;
    }
    const run = () => purgeExpiredMessages().catch((error) => console.error("Retention failed:", error.message));
    run();
    setInterval(run, EVERY_MS).unref();
}
