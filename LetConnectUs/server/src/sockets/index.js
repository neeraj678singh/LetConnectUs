import { validateSession } from "../modules/auth/session.service.js";
import { SESSION_COOKIE_NAME } from "../modules/auth/auth.cookies.js";
import {
    assertConversationMembership,
    sendMessage,
    markMessageDelivered,
    markConversationRead,
} from "../modules/messaging/messaging.service.js";
import { registerSocket } from "./socket.registry.js";
import { allowMessage } from "../middleware/rate-limit.js";
import { registerCallHandlers } from "./calls.js";
import { broadcastMessage, broadcastRead } from "../modules/messaging/messaging.events.js";

const SESSION_RECHECK_INTERVAL_MS = 30_000;

function readCookie(cookieHeader, cookieName) {
    if (typeof cookieHeader !== "string") return null;
    for (const part of cookieHeader.split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0) continue;
        const name = part.slice(0, separator).trim();
        if (name !== cookieName) continue;
        const value = part.slice(separator + 1).trim();
        try { return decodeURIComponent(value); }
        catch { return null; }
    }
    return null;
}

function acknowledge(callback, payload) {
    if (typeof callback === "function") callback(payload);
}

function roomForConversation(conversationId) {
    return `conversation:${conversationId}`;
}

function roomForUser(userId) {
    return `user:${userId}`;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeSocketError(error) {
    if (Number.isInteger(error?.statusCode) && error.statusCode < 500) {
        return { ok: false, code: error.code ?? "REQUEST_ERROR", error: error.message };
    }
    console.error("Socket messaging operation failed:", error?.message);
    return { ok: false, code: "INTERNAL_SERVER_ERROR", error: "The operation could not be completed" };
}

export default function initializeSocket(io) {
    io.use(async (socket, next) => {
        try {
            const rawToken = readCookie(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);
            if (!rawToken) return next(new Error("Authentication required"));
            const session = await validateSession(rawToken);
            if (!session) return next(new Error("Invalid or expired session"));

            socket.data.auth = {
                rawToken,
                userId: session.userId,
                sessionId: session.id,
                username: session.username,
            };
            return next();
        } catch (error) {
            console.error("Socket authentication failed:", error.message);
            return next(new Error("Authentication could not be verified"));
        }
    });

    io.on("connection", (socket) => {
        registerSocket(socket);

        // Revalidate every incoming event and periodically while the socket is idle.
        socket.use(async (_packet, next) => {
            try {
                const session = await validateSession(socket.data.auth.rawToken);
                if (!session || session.id !== socket.data.auth.sessionId) {
                    socket.disconnect(true);
                    return next(new Error("Session is no longer valid"));
                }
                return next();
            } catch {
                socket.disconnect(true);
                return next(new Error("Session validation failed"));
            }
        });

        const sessionCheck = setInterval(async () => {
            try {
                const session = await validateSession(socket.data.auth.rawToken);
                if (!session || session.id !== socket.data.auth.sessionId) socket.disconnect(true);
            } catch {
                socket.disconnect(true);
            }
        }, SESSION_RECHECK_INTERVAL_MS);
        sessionCheck.unref?.();

        registerCallHandlers(socket);

        socket.on("join_conversation", async (data, callback) => {
            try {
                const conversationId = data?.conversationId;
                if (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId)) {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "A valid conversationId is required" });
                }
                const allowed = await assertConversationMembership(socket.data.auth.userId, conversationId);
                if (!allowed) return acknowledge(callback, { ok: false, code: "NOT_A_PARTICIPANT", error: "Conversation not found" });
                await socket.join(roomForConversation(conversationId));
                // Recheck after joining to close the membership-removal race.
                const stillAllowed = await assertConversationMembership(socket.data.auth.userId, conversationId);
                if (!stillAllowed) {
                    await socket.leave(roomForConversation(conversationId));
                    return acknowledge(callback, { ok: false, code: "NOT_A_PARTICIPANT", error: "Conversation not found" });
                }
                return acknowledge(callback, { ok: true, conversationId });
            } catch (error) {
                return acknowledge(callback, safeSocketError(error));
            }
        });

        socket.on("leave_conversation", async (data, callback) => {
            const conversationId = data?.conversationId;
            if (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId)) {
                return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "A valid conversationId is required" });
            }
            await socket.leave(roomForConversation(conversationId));
            return acknowledge(callback, { ok: true, conversationId });
        });

        socket.on("send_message", async (data, callback) => {
            try {
                const conversationId = data?.conversationId;
                if (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId)) {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "A valid conversationId is required" });
                }
                if (!socket.rooms.has(roomForConversation(conversationId))) {
                    return acknowledge(callback, { ok: false, code: "JOIN_REQUIRED", error: "Join this conversation before sending messages" });
                }
                if (typeof data?.clientMessageId !== "string" || !UUID_PATTERN.test(data.clientMessageId)) {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "clientMessageId is required" });
                }
                if (typeof data?.content !== "string") {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "content is required" });
                }

                if (!(await allowMessage(socket.data.auth.userId))) {
                    return acknowledge(callback, { ok: false, code: "RATE_LIMITED", error: "You are sending messages too quickly" });
                }

                const result = await sendMessage(socket.data.auth.userId, {
                    conversationId,
                    clientMessageId: data.clientMessageId,
                    content: data.content.trim(),
                });

                if (!result.duplicate) {
                    await broadcastMessage(result.message);
                }
                return acknowledge(callback, {
                    ok: true,
                    duplicate: result.duplicate,
                    message: result.message,
                });
            } catch (error) {
                return acknowledge(callback, safeSocketError(error));
            }
        });

        socket.on("message_delivered", async (data, callback) => {
            try {
                const conversationId = data?.conversationId;
                const messageId = data?.messageId;
                if (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId) || typeof messageId !== "string" || !UUID_PATTERN.test(messageId)) {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "conversationId and messageId are required" });
                }
                const receipt = await markMessageDelivered(socket.data.auth.userId, conversationId, messageId);
                io.to(roomForUser(receipt.sender_id)).emit("message_receipt_updated", {
                    conversationId,
                    messageId: receipt.message_id,
                    userId: receipt.user_id,
                    deliveredAt: receipt.delivered_at,
                    readAt: receipt.read_at,
                });
                return acknowledge(callback, { ok: true, deliveredAt: receipt.delivered_at });
            } catch (error) {
                return acknowledge(callback, safeSocketError(error));
            }
        });

        socket.on("mark_read", async (data, callback) => {
            try {
                const conversationId = data?.conversationId;
                const messageId = data?.messageId;
                if (typeof conversationId !== "string" || !UUID_PATTERN.test(conversationId) || typeof messageId !== "string" || !UUID_PATTERN.test(messageId)) {
                    return acknowledge(callback, { ok: false, code: "VALIDATION_ERROR", error: "conversationId and messageId are required" });
                }
                if (!socket.rooms.has(roomForConversation(conversationId))) {
                    return acknowledge(callback, { ok: false, code: "JOIN_REQUIRED", error: "Join this conversation first" });
                }
                const result = await markConversationRead(socket.data.auth.userId, conversationId, messageId);
                await broadcastRead(result);
                return acknowledge(callback, { ok: true, data: result });
            } catch (error) {
                return acknowledge(callback, safeSocketError(error));
            }
        });

        socket.on("disconnect", () => {
            clearInterval(sessionCheck);
        });
    });
}
