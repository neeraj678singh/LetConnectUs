import { pool } from "../../config/database.js";

export async function searchUsersController(req, res, next) {
  try {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length < 2 || query.length > 24) {
      return res.status(400).json({
        success: false,
        code: "VALIDATION_ERROR",
        message: "Search query must contain between 2 and 24 characters",
      });
    }

    const result = await pool.query(
      `SELECT id, username, display_name
       FROM users
       WHERE status = 'active'
         AND id <> $1
         AND (
           LEFT(LOWER(username), LENGTH(LOWER($2))) = LOWER($2)
           OR LEFT(LOWER(display_name), LENGTH(LOWER($2))) = LOWER($2)
         )
       ORDER BY
         CASE WHEN LOWER(username) = LOWER($2) THEN 0
              WHEN LEFT(LOWER(username), LENGTH(LOWER($2))) = LOWER($2) THEN 1
              ELSE 2
         END,
         username_normalized
       LIMIT 20`,
      [req.user.id, query],
    );

    return res.json({
      success: true,
      data: {
        users: result.rows.map((row) => ({
          id: row.id,
          username: row.username,
          displayName: row.display_name,
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
}
