import { pool } from "../../config/database.js";

export async function findUserForLogin(identifier) {
    const result = await pool.query(
        `SELECT
            u.id,
            u.username,
            u.display_name,
            u.password_hash,
            u.status
         FROM users u
         LEFT JOIN user_emails ue
            ON ue.user_id = u.id
            AND ue.is_primary = TRUE
         WHERE
            u.username_normalized = LOWER($1)
            OR ue.email_normalized = LOWER(BTRIM($1))
         LIMIT 1`,
        [identifier]
    );

    return result.rows[0] || null;
}