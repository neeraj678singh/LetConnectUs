// "Resend verification email" and "forgot password".
import { z } from "zod";

import { pool } from "../../config/database.js";
import { disconnectUserSockets } from "../../sockets/socket.registry.js";
import { AuthError } from "./auth.errors.js";
import { registerSchema, verifyEmailSchema } from "./auth.validation.js";
import { hashPassword } from "./password.service.js";
import { generateVerificationToken, hashToken } from "./token.service.js";
import { sendPasswordResetEmail, sendVerificationEmail } from "./email.service.js";

const LIFETIME = "30 minutes";

const emailSchema = z.object({ email: registerSchema.shape.email });
const resetSchema = z.object({
    token: verifyEmailSchema.shape.token,
    password: registerSchema.shape.password,
});

function parse(schema, input) {
    const result = schema.safeParse(input);
    if (!result.success) {
        throw new AuthError(result.error.issues[0].message, 400, "VALIDATION_ERROR");
    }
    return result.data;
}

async function withTransaction(work) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const result = await work(client);
        await client.query("COMMIT");
        return result;
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

async function findAccount(email, status) {
    const result = await pool.query(
        `SELECT u.id AS user_id, ue.id AS email_id, ue.email
         FROM user_emails ue
         JOIN users u ON u.id = ue.user_id
         WHERE ue.email_normalized = LOWER(BTRIM($1))
           AND ue.is_primary AND u.status = $2`,
        [email, status],
    );
    return result.rows[0];
}

// Not awaited: the response must take the same time whether the account exists or not.
function deliver(send, email, token) {
    send({ email, token }).catch((error) => console.error("Email delivery failed:", error.message));
}

export async function resendVerification(input) {
    const { email } = parse(emailSchema, input);
    const account = await findAccount(email, "pending_verification");

    if (account) {
        const token = generateVerificationToken();
        await withTransaction(async (client) => {
            await client.query(
                `UPDATE email_verification_tokens SET consumed_at = NOW()
                 WHERE user_email_id = $1 AND consumed_at IS NULL`,
                [account.email_id],
            );
            await client.query(
                `INSERT INTO email_verification_tokens (user_email_id, token_hash, expires_at)
                 VALUES ($1, $2, NOW() + $3::interval)`,
                [account.email_id, hashToken(token), LIFETIME],
            );
        });
        deliver(sendVerificationEmail, account.email, token);
    }

    return {
        success: true,
        message: "If that address is waiting for verification, a new link is on its way.",
    };
}

export async function forgotPassword(input) {
    const { email } = parse(emailSchema, input);
    const account = await findAccount(email, "active");

    if (account) {
        const token = generateVerificationToken();
        await withTransaction(async (client) => {
            await client.query(
                `UPDATE password_reset_tokens SET consumed_at = NOW()
                 WHERE user_id = $1 AND consumed_at IS NULL`,
                [account.user_id],
            );
            await client.query(
                `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
                 VALUES ($1, $2, NOW() + $3::interval)`,
                [account.user_id, hashToken(token), LIFETIME],
            );
        });
        deliver(sendPasswordResetEmail, account.email, token);
    }

    return { success: true, message: "If an account uses that address, a reset link is on its way." };
}

export async function resetPassword(input) {
    const { token, password } = parse(resetSchema, input);
    const passwordHash = await hashPassword(password);
    const invalid = () => new AuthError("This reset link is invalid or has expired", 400, "INVALID_RESET_TOKEN");

    const userId = await withTransaction(async (client) => {
        // Consuming the token and checking it is one statement, so it works only once.
        const consumed = await client.query(
            `UPDATE password_reset_tokens SET consumed_at = NOW()
             WHERE token_hash = $1 AND consumed_at IS NULL AND expires_at > NOW()
             RETURNING user_id`,
            [hashToken(token)],
        );
        if (!consumed.rowCount) throw invalid();
        const id = consumed.rows[0].user_id;

        const updated = await client.query(
            `UPDATE users SET password_hash = $2, updated_at = NOW()
             WHERE id = $1 AND status = 'active'`,
            [id, passwordHash],
        );
        if (!updated.rowCount) throw invalid();

        // Sign out everywhere: a thief with an old session loses access.
        await client.query(
            `UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
            [id],
        );
        return id;
    });

    disconnectUserSockets(userId);
    return { success: true, message: "Password changed. Please log in with your new password." };
}
