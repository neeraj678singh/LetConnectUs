import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { pool } from "../src/config/database.js";
import { createUser, loggedIn, startServer } from "./helpers.js";

let app;
let alice;
let bob;
let carol;
let a; // api clients
let b;
let c;
let conversationId;

before(async () => {
    app = await startServer();
    [alice, bob, carol] = await Promise.all([createUser("alice"), createUser("bob"), createUser("carol")]);
    [a, b, c] = await Promise.all([loggedIn(app.base, alice), loggedIn(app.base, bob), loggedIn(app.base, carol)]);
    conversationId = (await a.post("/conversations/direct", { userId: bob.id })).data.data.conversation.id;
});
after(async () => {
    await app.stop();
});

async function connected(api, room = conversationId) {
    const client = api.socket();
    await client.ready;
    if (room) assert.equal((await client.ask("join_conversation", { conversationId: room })).ok, true);
    return client;
}

async function send(client, content) {
    return client.ask("send_message", { conversationId, clientMessageId: randomUUID(), content });
}

test("a message is delivered live and stored encrypted", async () => {
    const sender = await connected(a);
    const receiver = await connected(b);
    const arrived = receiver.wait("new_message");

    const ack = await send(sender, "hello bob");
    assert.equal(ack.ok, true);
    assert.equal((await arrived).content, "hello bob");
    assert.deepEqual(ack.message.receipts.map((receipt) => receipt.userId), [bob.id], "sender gets the receipt list");

    const raw = await pool.query("SELECT content FROM messages WHERE id = $1", [ack.message.id]);
    assert.match(raw.rows[0].content, /^enc1:/);
    assert.ok(!raw.rows[0].content.includes("hello bob"));

    const history = (await b.get(`/conversations/${conversationId}/messages`)).data.data.messages;
    assert.equal(history.at(-1).content, "hello bob");
    sender.socket.close();
    receiver.socket.close();
});

test("sending the same clientMessageId twice stores one message", async () => {
    const sender = await connected(a);
    const payload = { conversationId, clientMessageId: randomUUID(), content: "once" };
    const first = await sender.ask("send_message", payload);
    const second = await sender.ask("send_message", payload);
    assert.equal(second.duplicate, true);
    assert.equal(second.message.id, first.message.id);
    sender.socket.close();
});

test("someone outside the conversation cannot read or join it", async () => {
    assert.equal((await c.get(`/conversations/${conversationId}/messages`)).status, 404);
    const outsider = await connected(c, null);
    assert.equal((await outsider.ask("join_conversation", { conversationId })).ok, false);
    assert.equal((await send(outsider, "let me in")).ok, false);
    outsider.socket.close();
});

test("older messages load page by page", async () => {
    const sender = await connected(a);
    const sent = [];
    for (let index = 0; index < 5; index += 1) sent.push((await send(sender, `page ${index}`)).message.id);
    sender.socket.close();

    const newest = (await a.get(`/conversations/${conversationId}/messages?limit=2`)).data.data.messages;
    assert.deepEqual(newest.map((item) => item.id), sent.slice(-2));
    const older = (await a.get(`/conversations/${conversationId}/messages?limit=2&beforeId=${newest[0].id}`)).data.data.messages;
    assert.deepEqual(older.map((item) => item.id), sent.slice(-4, -2));
});

test("the sender is told, live, when messages are read", async () => {
    const sender = await connected(a);
    const reader = await connected(b);
    const { message } = await send(sender, "did you see this?");
    const told = sender.wait("conversation_read", (event) => event.messageIds.includes(message.id));

    assert.equal((await reader.ask("mark_read", { conversationId, messageId: message.id })).ok, true);
    const event = await told;
    assert.equal(event.userId, bob.id);
    assert.equal(event.conversationId, conversationId);
    sender.socket.close();
    reader.socket.close();
});

test("a declined call leaves a call entry in the chat", async () => {
    const caller = await connected(a);
    const callee = await connected(b);
    const ringing = callee.wait("call:incoming");
    const started = await caller.ask("call:start", { conversationId, media: "video" });
    assert.equal(started.ok, true);
    const { callId } = await ringing;

    const entry = caller.wait("new_message", (message) => message.message_type === "call");
    await callee.ask("call:decline", { callId });
    const logged = await entry;
    const entry2 = JSON.parse(logged.content);
    assert.deepEqual([entry2.status, entry2.media, entry2.group, entry2.durationSec], ["declined", "video", false, 0]);
    assert.deepEqual(entry2.joined, [alice.id]);
    assert.equal(entry2.startedBy.userId, alice.id);
    assert.ok(Math.abs(Date.now() - entry2.startedAt) < 10_000);
    caller.socket.close();
    callee.socket.close();
});

test("an answered call records its length", async () => {
    const caller = await connected(a);
    const callee = await connected(b);
    const ringing = callee.wait("call:incoming");
    await caller.ask("call:start", { conversationId, media: "audio" });
    const { callId } = await ringing;
    assert.equal((await callee.ask("call:join", { callId })).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 1200));

    const entry = callee.wait("new_message", (message) => message.message_type === "call");
    await caller.ask("call:leave", { callId });
    const call = JSON.parse((await entry).content);
    assert.equal(call.status, "completed");
    assert.ok(call.durationSec >= 1);
    assert.deepEqual([...call.joined].sort(), [alice.id, bob.id].sort());
    caller.socket.close();
    callee.socket.close();
});

test("users cannot forge a call entry", async () => {
    const sender = await connected(a);
    const ack = await sender.ask("send_message", {
        conversationId, clientMessageId: randomUUID(), content: "{}", messageType: "call",
    });
    assert.equal(ack.message.message_type, "text");
    sender.socket.close();
});

test("a missed call (nobody answers) is recorded as missed", async () => {
    const caller = await connected(a);
    const callee = await connected(b);
    const ringing = callee.wait("call:incoming");
    await caller.ask("call:start", { conversationId, media: "audio" });
    const { callId } = await ringing;
    const entry = callee.wait("new_message", (message) => message.message_type === "call");
    await caller.ask("call:leave", { callId }); // caller hangs up before anyone answers
    assert.equal(JSON.parse((await entry).content).status, "missed");
    caller.socket.close();
    callee.socket.close();
});
