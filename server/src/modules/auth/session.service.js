import { randomBytes } from "node:crypto";
import { pool } from "../../config/database.js";
import { hashToken } from "./token.service.js";
import {
    findActiveSession,
    revokeSession,
    revokeAllUserSessions,
    findUserSessions,
} from "./session.repository.js";
import {
    disconnectSessionSockets,
    disconnectUserSockets,
} from "../../sockets/socket.registry.js";

const SESSION_DURATION_DAYS = 30;

export async function createSession(userId) {
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const client = await pool.connect();

    try {
        await client.query("BEGIN");
        const deviceResult = await client.query(
            `INSERT INTO devices (user_id, device_name, platform)
             VALUES ($1, $2, $3)
             RETURNING id`,
            [userId, "Web Browser", "web"],
        );
        const deviceId = deviceResult.rows[0].id;

        await client.query(
            `INSERT INTO sessions (user_id, device_id, token_hash, expires_at)
             VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 day'))`,
            [userId, deviceId, tokenHash, SESSION_DURATION_DAYS],
        );

        await client.query("COMMIT");
        return { token: rawToken, expiresInDays: SESSION_DURATION_DAYS };
    } catch (error) {
        try { await client.query("ROLLBACK"); }
        catch (rollbackError) {
            console.error("Session transaction rollback failed:", rollbackError.message);
        }
        throw error;
    } finally {
        client.release();
    }
}

export async function validateSession(rawToken) {
    if (typeof rawToken !== "string" || !/^[a-fA-F0-9]{64}$/.test(rawToken)) return null;
    const tokenHash = hashToken(rawToken);
    const session = await findActiveSession(tokenHash);
    if (!session) return null;

    return {
        id: session.session_id,
        userId: session.user_id,
        deviceId: session.device_id,
        username: session.username,
        displayName: session.display_name,
    };
}

export async function logoutSession(sessionId, userId) {
    const revoked = await revokeSession(sessionId, userId);
    if (revoked) disconnectSessionSockets(sessionId);
    return revoked;
}

export async function revokeOtherSession(sessionId, userId) {
    const revoked = await revokeSession(sessionId, userId);
    if (revoked) disconnectSessionSockets(sessionId);
    return revoked;
}

export async function logoutAllDevices(userId) {
    const revokedCount = await revokeAllUserSessions(userId);
    disconnectUserSockets(userId);
    return revokedCount;
}

export async function getUserSessions(userId) {
    return findUserSessions(userId);
}
