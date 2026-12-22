import { rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redis } from "../config/redis.js";

const MINUTE = 60 * 1000;

// With Redis the counters are shared by all servers; otherwise they are per process.
function limiter(name, options) {
    return rateLimit({
        standardHeaders: "draft-8",
        legacyHeaders: false,
        passOnStoreError: true, // a Redis hiccup must not take the site down
        ...(redis && {
            store: new RedisStore({
                prefix: `rl:${name}:`,
                sendCommand: (...args) => redis.sendCommand(args),
            }),
        }),
        handler: (req, res) => res.status(429).json({
            success: false,
            code: "RATE_LIMITED",
            message: "Too many attempts. Please wait a few minutes and try again.",
        }),
        ...options,
    });
}

export const apiLimiter = limiter("api", { windowMs: MINUTE, limit: 300 });
// Only failed logins count, so normal users are never locked out.
export const loginLimiter = limiter("login", { windowMs: 15 * MINUTE, limit: 10, skipSuccessfulRequests: true });
export const registerLimiter = limiter("register", { windowMs: 60 * MINUTE, limit: 10 });
export const emailLimiter = limiter("email", { windowMs: 60 * MINUTE, limit: 5 });
export const tokenLimiter = limiter("token", { windowMs: 15 * MINUTE, limit: 20 });
// These two run after requireAuth, so they count per account.
export const uploadLimiter = limiter("upload", { windowMs: MINUTE, limit: 20, keyGenerator: (req) => req.user.id });
export const searchLimiter = limiter("search", { windowMs: MINUTE, limit: 60, keyGenerator: (req) => req.user.id });

// Socket messages do not pass through Express: allow 20 per 10 seconds per user.
const recent = new Map();

export async function allowMessage(userId, limit = 20, windowMs = 10_000) {
    if (redis) {
        const key = `rl:msg:${userId}`;
        const count = await redis.incr(key);
        if (count === 1) await redis.pExpire(key, windowMs);
        return count <= limit;
    }
    const now = Date.now();
    const entry = recent.get(userId);
    if (!entry || now >= entry.resetAt) {
        recent.set(userId, { count: 1, resetAt: now + windowMs });
        return true;
    }
    entry.count += 1;
    return entry.count <= limit;
}
