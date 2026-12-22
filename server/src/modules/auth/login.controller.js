
import { loginUser } from "./login.service.js";
import {
    SESSION_COOKIE_NAME,
    sessionCookieOptions,
} from "./auth.cookies.js";
import {
    generateCsrfToken,
    switchToAuthenticatedCsrfContext,
    CSRF_CONTEXT_COOKIE,
} from "../../middleware/csrf.middleware.js";

export async function login(req, res, next) {
    try {
        const result = await loginUser(req.body);

        const maxAge =
            result.session.expiresInDays * 24 * 60 * 60 * 1000;

        res.cookie(
            SESSION_COOKIE_NAME,
            result.session.token,
            {
                ...sessionCookieOptions,
                maxAge,
            }
        );

        // Switch from anonymous to authenticated CSRF context.
        switchToAuthenticatedCsrfContext(req, result.session.token);

        // Generate a CSRF token for the authenticated session.
        const csrfToken = generateCsrfToken(req, res, {
            overwrite: true,
        });

        // Remove the old anonymous context cookie.
        res.clearCookie(CSRF_CONTEXT_COOKIE, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            path: "/",
        });

        return res.status(200).json({
            success: true,
            message: "Login successful",
            data: {
                user: result.user,
                csrfToken,
            },
        });
    } catch (error) {
        next(error);
    }
}
