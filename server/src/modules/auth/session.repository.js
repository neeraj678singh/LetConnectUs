import { pool } from "../../config/database.js";

export async function findActiveSession(tokenHash) {
    const result = await pool.query(

        `UPDATE sessions s
        SET last_seen_at = NOW()
        FROM users u, devices d
        WHERE s.token_hash = $1
            AND s.user_id = u.id
            AND s.device_id = d.id
            AND d.user_id = s.user_id
            AND s.revoked_at IS NULL
            AND s.expires_at > NOW()
            AND d.revoked_at IS NULL
            AND u.status = 'active'
        RETURNING
            s.id AS session_id,
            s.user_id,
            s.device_id,
            s.expires_at,
            u.username,
            u.display_name,
            u.status AS user_status;`,
        [tokenHash]
    );

    return result.rows[0] || null;
}

export async function revokeSession(sessionId, userId) {
    const result = await pool.query(
        `UPDATE sessions
         SET revoked_at = NOW()
         WHERE id = $1
           AND user_id = $2
           AND revoked_at IS NULL
         RETURNING id`,
        [sessionId, userId]
    );

    return result.rowCount === 1;
}

export async function revokeAllUserSessions(userId) {
    const result = await pool.query(
        `UPDATE sessions
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND revoked_at IS NULL
           AND expires_at > NOW()
         RETURNING id`,
        [userId]
    );

    return result.rowCount;
}

export async function findUserSessions(userId) {
    const result = await pool.query(
        `SELECT
            s.id AS session_id,
            d.device_name,
            d.platform,
            s.created_at,
            s.last_seen_at,
            s.expires_at
         FROM sessions s
         JOIN devices d
            ON d.id = s.device_id
            AND d.user_id = s.user_id
         WHERE s.user_id = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > NOW()
           AND d.revoked_at IS NULL
         ORDER BY s.last_seen_at DESC`,
        [userId]
    );

    return result.rows;
}

