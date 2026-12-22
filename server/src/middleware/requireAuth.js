import { validateSession } from "../modules/auth/session.service.js";
import { SESSION_COOKIE_NAME } from "../modules/auth/auth.cookies.js";

export async function requireAuth(req, res, next) {
    try {
        const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];

        const authorization = req.headers.authorization;

        const bearerToken =
            authorization?.startsWith("Bearer ")
                ? authorization.slice(7)
                : null;

        const token = cookieToken || bearerToken;

        if (!token) {
            return res.status(401).json({
                success: false,
                code: "UNAUTHENTICATED",
                message: "Authentication required",
            });
        }

        const session = await validateSession(token);

        if (!session) {
            return res.status(401).json({
                success: false,
                code: "INVALID_SESSION",
                message: "Your session is invalid or expired",
            });
        }

        req.user = {
            id: session.userId,
            username: session.username,
            displayName: session.displayName,
        };

        req.session = {
            id: session.id,
            deviceId: session.deviceId,
        };

        return next();
    } catch (error) {
        return next(error);
    }
}