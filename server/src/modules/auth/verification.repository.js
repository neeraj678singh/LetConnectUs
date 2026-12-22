
import { pool } from "../../config/database.js";

export async function verifyEmailToken(tokenHash) {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
        await client.query("BEGIN");
        transactionStarted = true;

        // 1. Find and lock the token and associated records.
        const tokenResult = await client.query(
            `SELECT
                evt.id AS token_id,
                evt.expires_at,
                evt.consumed_at,
                evt.expires_at > NOW() AS is_unexpired,
                ue.id AS email_id,
                ue.user_id,
                ue.is_primary,
                u.status AS user_status
             FROM email_verification_tokens evt
             JOIN user_emails ue
                ON ue.id = evt.user_email_id
             JOIN users u
                ON u.id = ue.user_id
             WHERE evt.token_hash = $1
             FOR UPDATE OF evt, ue, u`,
            [tokenHash]
        );

        const record = tokenResult.rows[0];

        // 2. Validate token and account state.
        if (
            !record ||
            record.consumed_at ||
            !record.is_unexpired ||
            !record.is_primary ||
            record.user_status !== "pending_verification"
        ) {
            throw new Error("INVALID_VERIFICATION_TOKEN");
        }

        // 3. Verify the email.
        const emailResult = await client.query(
            `UPDATE user_emails
             SET verified_at = NOW()
             WHERE id = $1
               AND verified_at IS NULL`,
            [record.email_id]
        );

        if (emailResult.rowCount !== 1) {
            throw new Error("INVALID_VERIFICATION_TOKEN");
        }

        // 4. Activate the account.
        const userResult = await client.query(
            `UPDATE users
             SET status = 'active',
                 updated_at = NOW()
             WHERE id = $1
               AND status = 'pending_verification'
             RETURNING id`,
            [record.user_id]
        );

        if (userResult.rowCount !== 1) {
            throw new Error("INVALID_VERIFICATION_TOKEN");
        }

        // 5. Consume the token.
        const consumedResult = await client.query(
            `UPDATE email_verification_tokens
             SET consumed_at = NOW()
             WHERE id = $1
               AND consumed_at IS NULL`,
            [record.token_id]
        );

        if (consumedResult.rowCount !== 1) {
            throw new Error("INVALID_VERIFICATION_TOKEN");
        }

        // 6. Commit all changes together.
        await client.query("COMMIT");
        transactionStarted = false;

        return {
            userId: record.user_id,
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query("ROLLBACK");
            } catch (rollbackError) {
                console.error(
                    "Verification rollback failed:",
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}
