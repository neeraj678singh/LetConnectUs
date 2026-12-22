import env from "../../config/env.js";

const isProduction = env.nodeEnv === "production";
const sameSite = env.cookieSameSite === "none" ? "none" : "lax";

export const sessionCookieOptions = {
    httpOnly: true,
    secure: isProduction || sameSite === "none",
    sameSite,
    path: "/",
};

export const SESSION_COOKIE_NAME = "connect_us_session";