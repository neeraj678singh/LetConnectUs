import { logoutSession } from "./session.service.js";
import {
    SESSION_COOKIE_NAME,
    sessionCookieOptions,
} from "./auth.cookies.js";

const isProduction = process.env.NODE_ENV === "production";

const CSRF_COOKIE_NAME = isProduction
    ? "__Host-connect_us_csrf"
    : "connect_us_csrf";

const CSRF_CONTEXT_COOKIE = isProduction
    ? "__Host-connect_us_csrf_context"
    : "connect_us_csrf_context";

export async function logout(req, res, next) {
    try {
        await logoutSession(req.session.id, req.user.id);

        res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions);

        res.clearCookie(CSRF_COOKIE_NAME, {
            httpOnly: true,
            secure: isProduction,
            sameSite: "lax",
            path: "/",
        });

        res.clearCookie(CSRF_CONTEXT_COOKIE, {
            httpOnly: true,
            secure: isProduction,
            sameSite: "lax",
            path: "/",
        });

        return res.status(200).json({
            success: true,
            message: "Logged out successfully",
        });
    } catch (error) {
        next(error);
    }
}