import { logoutAllDevices } from "./session.service.js";
import {
    SESSION_COOKIE_NAME,
    sessionCookieOptions,
} from "./auth.cookies.js";
import {
    CSRF_CONTEXT_COOKIE,
} from "../../middleware/csrf.middleware.js";

const isProduction = process.env.NODE_ENV === "production";

const csrfCookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
};

const CSRF_COOKIE_NAME = isProduction
    ? "__Host-connect_us_csrf"
    : "connect_us_csrf";

export async function logoutAll(req, res, next) {
    try {
        const revokedCount = await logoutAllDevices(req.user.id);

        res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions);
        res.clearCookie(CSRF_COOKIE_NAME, csrfCookieOptions);
        res.clearCookie(CSRF_CONTEXT_COOKIE, csrfCookieOptions);

        return res.status(200).json({
            success: true,
            message: "Logged out from all devices successfully",
            data: {
                revokedSessions: revokedCount,
            },
        });
    } catch (error) {
        next(error);
    }
}