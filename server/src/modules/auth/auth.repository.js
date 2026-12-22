
import { pool } from "../../config/database.js";

export async function createPendingUser({
    username,
    displayName,
    passwordHash,
    email,
    verificationTokenHash,
    tokenExpiresAt,
}) {
    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query("BEGIN");
        transactionStarted = true;

        // 1. Create the user account.
        const userResult = await client.query(
            `INSERT INTO users (
        username,
        display_name,
        password_hash,
        status
      )
      VALUES ($1, $2, $3, 'pending_verification')
      RETURNING id, username, display_name, status, created_at`,
            [username, displayName, passwordHash]
        );

        const user = userResult.rows[0];

        // 2. Create the primary email address.
        const emailResult = await client.query(
            `INSERT INTO user_emails (
        user_id,
        email,
        is_primary
      )
      VALUES ($1, $2, TRUE)
      RETURNING id, email, is_primary`,
            [user.id, email]
        );

        const userEmail = emailResult.rows[0];

        // 3. Store the verification token hash.
        await client.query(
            `INSERT INTO email_verification_tokens (
        user_email_id,
        token_hash,
        expires_at
      )
      VALUES ($1, $2, $3)`,
            [
                userEmail.id,
                verificationTokenHash,
                tokenExpiresAt,
            ]
        );

        // 4. Commit all three operations together.
        await client.query("COMMIT");
        transactionStarted = false;

        return {
            user,
            userEmail,
        };
    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query("ROLLBACK");
            } catch (rollbackError) {
                console.error("Transaction rollback failed:", rollbackError.message);
            }
        }

        throw error;
    } finally {
        client.release();
    }
}
