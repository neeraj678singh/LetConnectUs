import { z } from "zod";
import { revokeOtherSession } from "./session.service.js";

const sessionIdSchema = z.string().uuid();

export async function revokeSessionController(req, res, next) {
    try {
        const result = sessionIdSchema.safeParse(req.params.sessionId);
        if (!result.success) {
            return res.status(400).json({
                success: false,
                code: "INVALID_SESSION_ID",
                message: "Invalid session ID",
            });
        }

        const sessionId = result.data;
        if (sessionId === req.session.id) {
            return res.status(400).json({
                success: false,
                code: "CANNOT_REVOKE_CURRENT_SESSION",
                message: "Use the logout endpoint to revoke your current session",
            });
        }

        const revoked = await revokeOtherSession(sessionId, req.user.id);
        if (!revoked) {
            return res.status(404).json({
                success: false,
                code: "SESSION_NOT_FOUND",
                message: "Session not found or already revoked",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Session revoked successfully",
        });
    } catch (error) {
        return next(error);
    }
}
