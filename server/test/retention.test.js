import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { pool } from "../src/config/database.js";
import { purgeExpiredMessages } from "../src/modules/retention/retention.service.js";
import { loggedIn, createUser, startServer } from "./helpers.js";

let app;
let alice;
let bob;
let chat;
before(async () => {
    app = await startServer();
    alice = await createUser("ra");
    bob = await createUser("rb");
    chat = (await (await loggedIn(app.base, alice)).post("/conversations/direct", { userId: bob.id })).data.data.conversation.id;
});
after(async () => { await app.stop(); });

// Backdated rows would be refused by the integrity triggers, so they are switched off for this insert.
async function addMessage(daysOld, type = "text") {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query("SET LOCAL session_replication_role = replica");
        const { rows } = await client.query(
            `INSERT INTO messages (conversation_id, sender_id, client_message_id, message_type, content, created_at)
             VALUES ($1, $2, $3, $4, 'hi', NOW() - ($5 * INTERVAL '1 day')) RETURNING id`,
            [chat, alice.id, randomUUID(), type, daysOld],
        );
        await client.query("INSERT INTO message_receipts (message_id, user_id) VALUES ($1, $2)", [rows[0].id, bob.id]);
        await client.query("COMMIT");
        return rows[0].id;
    } finally {
        client.release();
    }
}
const exists = async (table, column, id) =>
    (await pool.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id])).rowCount === 1;

test("messages older than the limit are deleted; newer ones, accounts and the chat stay", async () => {
    const old = await addMessage(16);
    const oldCall = await addMessage(20, "call");
    const recent = await addMessage(14);

    const result = await purgeExpiredMessages(15);
    assert.ok(result.messages >= 2);

    assert.equal(await exists("messages", "id", old), false);
    assert.equal(await exists("messages", "id", oldCall), false);
    assert.equal(await exists("message_receipts", "message_id", old), false);
    assert.equal(await exists("messages", "id", recent), true);
    assert.equal(await exists("users", "id", alice.id), true);
    assert.equal(await exists("users", "id", bob.id), true);
    assert.equal(await exists("conversations", "id", chat), true);
});

test("the chat list no longer shows a deleted message as the last one", async () => {
    await pool.query("DELETE FROM message_receipts WHERE message_id IN (SELECT id FROM messages WHERE conversation_id = $1)", [chat]);
    await pool.query("DELETE FROM messages WHERE conversation_id = $1", [chat]);
    await addMessage(30);
    await purgeExpiredMessages(15);
    const list = (await (await loggedIn(app.base, alice)).get("/conversations")).data.data.conversations;
    assert.equal(list.find((item) => item.id === chat).last_message_id, null);
});

test("a limit of 0 keeps everything", async () => {
    const old = await addMessage(400);
    assert.deepEqual(await purgeExpiredMessages(0), { messages: 0, files: 0 });
    assert.equal(await exists("messages", "id", old), true);
    await purgeExpiredMessages(15);
});
