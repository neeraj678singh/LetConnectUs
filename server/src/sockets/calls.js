// Signalling for WebRTC calls. Audio and video flow peer to peer; only setup
// messages pass through here. Call state lives in call-store.js.
import { randomUUID } from "node:crypto";

import env from "../config/env.js";
import { pool } from "../config/database.js";
import { getIceServers } from "../config/ice.js";
import { assertConversationMembership, sendMessage } from "../modules/messaging/messaging.service.js";
import { broadcastMessage, getParticipantIds } from "../modules/messaging/messaging.events.js";
import { emitToSocket, emitToUser } from "./socket.registry.js";
import {
    INSTANCE_ID, deadInstances, hasCalls, heartbeat, readCall, readCalls, withCalls,
} from "./call-store.js";

const RING_TIMEOUT_MS = 45_000;
const SWEEP_MS = 30_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const fail = (code, error) => ({ ok: false, code, error });
const peerCount = (call) => Object.keys(call.peers).length;
const isBusy = (calls, userId) => [...calls.values()].some((call) => call.peers[userId]);
const callForConversation = (calls, conversationId) =>
    [...calls.values()].find((call) => call.conversationId === conversationId);
const logError = (label) => (error) => console.error(`${label}:`, error.message);

function summary(call) {
    return {
        callId: call.id,
        conversationId: call.conversationId,
        media: call.media,
        count: peerCount(call),
        startedBy: call.startedBy,
    };
}

function profile(socket) {
    return { userId: socket.data.auth.userId, username: socket.data.auth.username };
}

function peerFor(socket) {
    return { socketId: socket.id, instanceId: INSTANCE_ID, username: socket.data.auth.username };
}

function emitToPeers(call, event, payload, exceptUserId) {
    for (const [userId, peer] of Object.entries(call.peers)) {
        if (userId !== exceptUserId) emitToSocket(peer.socketId, event, payload);
    }
}

// Tells every conversation member, including those not in the call.
function announce(call, event, payload) {
    getParticipantIds(call.conversationId)
        .then((participants) => {
            for (const userId of new Set([...participants, ...Object.keys(call.peers)])) {
                emitToUser(userId, event, payload);
            }
        })
        .catch(logError("Call notify failed"));
}

// Leaves a "Missed voice call" / "Video call 2:31" entry in the conversation.
async function logCall(call, reason) {
    const answered = Boolean(call.answeredAt);
    const status = answered ? "completed" : reason === "declined" ? "declined" : "missed";
    try {
        const { message } = await sendMessage(call.startedBy.userId, {
            conversationId: call.conversationId,
            clientMessageId: randomUUID(),
            messageType: "call",
            content: JSON.stringify({
                status,
                media: call.media,
                group: call.type === "group",
                startedAt: call.startedAt,
                startedBy: call.startedBy,
                joined: call.joined, // everyone who was ever in the call
                durationSec: answered ? Math.round((Date.now() - call.answeredAt) / 1000) : 0,
            }),
        });
        await broadcastMessage(message);
    } catch (error) {
        console.error("Could not record the call:", error.message);
    }
}

// The next two run inside withCalls() and return the notifications to send afterwards.
function endIn(calls, call, reason) {
    if (!calls.delete(call.id)) return null;
    const payload = { callId: call.id, conversationId: call.conversationId, reason };
    return () => {
        announce(call, "call:ended", payload);
        if (reason !== "deleted") logCall(call, reason);
    };
}

function leaveIn(calls, call, userId, reason = "left") {
    if (!call.peers[userId]) return null;
    delete call.peers[userId];
    if (call.type === "direct" || peerCount(call) === 0) return endIn(calls, call, reason);
    return () => {
        emitToPeers(call, "call:peer_left", { callId: call.id, userId });
        announce(call, "call:state", summary(call));
    };
}

export function removeFromCalls(userId, conversationId) {
    return withCalls((calls) => {
        const call = callForConversation(calls, conversationId);
        const peer = call?.peers[userId];
        if (!peer) return null;
        const notify = leaveIn(calls, call, userId);
        return () => {
            emitToSocket(peer.socketId, "call:ended", { callId: call.id, conversationId, reason: "removed" });
            notify?.();
        };
    }).then((notify) => notify?.()).catch(logError("Could not remove caller"));
}

export function endCallsForConversation(conversationId) {
    return withCalls((calls) => {
        const call = callForConversation(calls, conversationId);
        return call ? endIn(calls, call, "deleted") : null;
    }).then((notify) => notify?.()).catch(logError("Could not end call"));
}

function scheduleRingTimeout(callId) {
    setTimeout(() => {
        withCalls((calls) => {
            const call = calls.get(callId);
            return call && !call.answered ? endIn(calls, call, "no_answer") : null;
        }).then((notify) => notify?.()).catch(logError("Ring timeout failed"));
    }, RING_TIMEOUT_MS).unref();
}

// Safety net: ends calls whose server crashed or whose ring timer was lost.
async function sweep() {
    await heartbeat();
    if (!(await hasCalls())) return;
    const current = await readCalls();
    const dead = await deadInstances(
        [...current.values()].flatMap((call) => Object.values(call.peers).map((peer) => peer.instanceId)),
    );
    const notifications = await withCalls((calls) => {
        const list = [];
        for (const call of [...calls.values()]) {
            for (const [userId, peer] of Object.entries(call.peers)) {
                if (dead.has(peer.instanceId)) list.push(leaveIn(calls, call, userId, "disconnected"));
            }
            if (calls.has(call.id) && !call.answered && Date.now() > call.ringUntil) {
                list.push(endIn(calls, call, "no_answer"));
            }
        }
        return list;
    });
    for (const notify of notifications) notify?.();
}

export async function startCallMaintenance() {
    await heartbeat();
    setInterval(() => sweep().catch(logError("Call sweep failed")), SWEEP_MS).unref();
}

// Stops the ringing in this user's other tabs, and tells the others who joined.
async function joined(socket, call, others) {
    const me = profile(socket);
    emitToPeers(call, "call:peer_joined", { callId: call.id, peer: me }, me.userId);
    socket.to(`user:${me.userId}`).emit("call:answered_elsewhere", { callId: call.id });
    return { ok: true, ...summary(call), peers: others, iceServers: await getIceServers() };
}

// The tab may have closed while we were working; do not leave a ghost participant.
async function leaveIfDisconnected(socket, callId) {
    if (socket.connected) return;
    const notify = await withCalls((calls) => {
        const call = calls.get(callId);
        const userId = socket.data.auth.userId;
        return call?.peers[userId]?.socketId === socket.id
            ? leaveIn(calls, call, userId, "disconnected")
            : null;
    });
    notify?.();
}

async function joinCall(socket, callId) {
    const { userId } = socket.data.auth;
    const target = await readCall(callId);
    if (!target) return fail("CALL_ENDED", "This call has ended");
    if (!(await assertConversationMembership(userId, target.conversationId))) {
        return fail("NOT_A_PARTICIPANT", "Conversation not found");
    }

    const outcome = await withCalls((calls) => {
        const call = calls.get(callId);
        if (!call) return { error: fail("CALL_ENDED", "This call has ended") };
        if (isBusy(calls, userId)) return { error: fail("BUSY", "You are already in a call") };
        if (peerCount(call) >= env.maxCallParticipants) return { error: fail("CALL_FULL", "This call is full") };

        const others = Object.entries(call.peers).map(([id, peer]) => ({ userId: id, username: peer.username }));
        call.peers[userId] = peerFor(socket);
        if (!call.joined.includes(userId)) call.joined.push(userId);
        if (peerCount(call) > 1) {
            call.answered = true;
            call.answeredAt ??= Date.now();
        }
        return { call, others };
    });
    if (outcome.error) return outcome.error;

    const response = await joined(socket, outcome.call, outcome.others);
    announce(outcome.call, "call:state", summary(outcome.call));
    await leaveIfDisconnected(socket, callId);
    return response;
}

async function startCall(socket, { conversationId, media }) {
    const { userId } = socket.data.auth;
    if (!(await assertConversationMembership(userId, conversationId))) {
        return fail("NOT_A_PARTICIPANT", "Conversation not found");
    }
    const memberIds = await getParticipantIds(conversationId);
    const { rows } = await pool.query("SELECT type FROM conversations WHERE id = $1", [conversationId]);
    const type = rows[0]?.type;

    const outcome = await withCalls((calls) => {
        const existing = callForConversation(calls, conversationId);
        if (existing) return { join: existing.id };
        if (isBusy(calls, userId)) return { error: fail("BUSY", "You are already in a call") };
        if (type === "direct" && memberIds.some((id) => id !== userId && isBusy(calls, id))) {
            return { error: fail("PEER_BUSY", "The other person is on another call") };
        }
        const call = {
            id: randomUUID(), conversationId, media, type, startedBy: profile(socket),
            peers: { [userId]: peerFor(socket) }, answered: false, declined: [],
            startedAt: Date.now(), joined: [userId],
            ringUntil: Date.now() + RING_TIMEOUT_MS,
        };
        calls.set(call.id, call);
        return { call };
    });
    if (outcome.error) return outcome.error;
    if (outcome.join) return joinCall(socket, outcome.join);

    const { call } = outcome;
    scheduleRingTimeout(call.id);
    const response = await joined(socket, call, []);
    for (const memberId of memberIds) {
        if (memberId !== userId) emitToUser(memberId, "call:incoming", summary(call));
    }
    await leaveIfDisconnected(socket, call.id);
    return response;
}

export function registerCallHandlers(socket) {
    const { userId } = socket.data.auth;

    function handle(event, work) {
        socket.on(event, async (data, callback) => {
            const reply = typeof callback === "function" ? callback : () => {};
            try {
                reply(await work(data ?? {}));
            } catch (error) {
                console.error(`${event} failed:`, error.message);
                reply(fail("INTERNAL_SERVER_ERROR", "The call operation failed"));
            }
        });
    }

    // True when this socket (this tab) is the one in the call.
    const isMine = (call) => call?.peers[userId]?.socketId === socket.id;

    handle("call:start", async ({ conversationId, media }) => {
        if (!UUID_PATTERN.test(conversationId ?? "") || !["audio", "video"].includes(media)) {
            return fail("VALIDATION_ERROR", "Invalid call request");
        }
        return startCall(socket, { conversationId, media });
    });

    handle("call:join", ({ callId }) => joinCall(socket, callId));

    handle("call:leave", async ({ callId }) => {
        const notify = await withCalls((calls) => {
            const call = calls.get(callId);
            return isMine(call) ? leaveIn(calls, call, userId) : null;
        });
        notify?.();
        return { ok: true };
    });

    handle("call:decline", async ({ callId }) => {
        const target = await readCall(callId);
        if (!target || !(await assertConversationMembership(userId, target.conversationId))) return { ok: true };
        const notify = await withCalls((calls) => {
            const call = calls.get(callId);
            if (!call) return null;
            if (!call.declined.includes(userId)) call.declined.push(userId);
            if (call.type === "direct" && !call.peers[userId]) return endIn(calls, call, "declined");
            return () => socket.to(`user:${userId}`).emit("call:answered_elsewhere", { callId });
        });
        notify?.();
        return { ok: true };
    });

    handle("call:signal", async ({ callId, toUserId, description, candidate }) => {
        const call = await readCall(callId);
        const target = isMine(call) && toUserId !== userId ? call.peers[toUserId] : null;
        if (!target) return fail("NOT_IN_CALL", "That participant is not in this call");
        emitToSocket(target.socketId, "call:signal", { callId, fromUserId: userId, description, candidate });
        return { ok: true };
    });

    // Lets a freshly connected client see calls already in progress.
    handle("call:sync", async () => {
        const visible = [];
        for (const call of (await readCalls()).values()) {
            if (!(await assertConversationMembership(userId, call.conversationId))) continue;
            const ringing = !call.answered && !call.peers[userId] && !call.declined.includes(userId);
            visible.push({ ...summary(call), ringing });
        }
        return { ok: true, calls: visible };
    });

    socket.on("disconnect", () => {
        withCalls((calls) => [...calls.values()]
            .filter(isMine)
            .map((call) => leaveIn(calls, call, userId, "disconnected")))
            .then((notifications) => notifications.forEach((notify) => notify?.()))
            .catch(logError("Call cleanup failed"));
    });
}
