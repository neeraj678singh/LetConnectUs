import { randomBytes } from "node:crypto";
import { doubleCsrf } from "csrf-csrf";
import env from "../config/env.js";
import { SESSION_COOKIE_NAME } from "../modules/auth/auth.cookies.js";

const isProduction = env.nodeEnv === "production";
const sameSite = env.cookieSameSite === "none" ? "none" : "lax";
const cookieSecure = isProduction || sameSite === "none";

const CSRF_CONTEXT_COOKIE = isProduction
    ? "__Host-connect_us_csrf_context"
    : "connect_us_csrf_context";

const CSRF_COOKIE_NAME = isProduction
    ? "__Host-connect_us_csrf"
    : "connect_us_csrf";

if (!env.csrfSecret || Buffer.byteLength(env.csrfSecret) < 32) {
    throw new Error("CSRF_SECRET must contain at least 32 bytes");
}

const {
    generateCsrfToken,
    doubleCsrfProtection,
} = doubleCsrf({
    getSecret: () => env.csrfSecret,

    getSessionIdentifier: (req) => {
        if (!req.csrfSessionIdentifier) {
            throw new Error("CSRF session identifier is missing");
        }

        return req.csrfSessionIdentifier;
    },

    cookieName: CSRF_COOKIE_NAME,

    cookieOptions: {
        httpOnly: true,
        secure: cookieSecure,
        sameSite,
        path: "/",
    },

    ignoredMethods: ["GET", "HEAD", "OPTIONS"],

    getCsrfTokenFromRequest: (req) =>
        req.headers["x-csrf-token"],
});

export function establishCsrfContext(req, res, next) {
    const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];

    if (sessionToken) {
        req.csrfSessionIdentifier = sessionToken;
        return next();
    }

    let contextId = req.cookies?.[CSRF_CONTEXT_COOKIE];

    if (!contextId) {
        contextId = randomBytes(32).toString("hex");

        res.cookie(CSRF_CONTEXT_COOKIE, contextId, {
            httpOnly: true,
            secure: cookieSecure,
            sameSite,
            path: "/",
            maxAge: 24 * 60 * 60 * 1000,
        });
    }

    req.csrfSessionIdentifier = contextId;

    next();
}

export function switchToAuthenticatedCsrfContext(req, sessionToken) {
    if (!sessionToken) {
        throw new Error("Session token is required for CSRF context");
    }

    req.csrfSessionIdentifier = sessionToken;
}

export {
    generateCsrfToken,
    doubleCsrfProtection,
    CSRF_CONTEXT_COOKIE,
};