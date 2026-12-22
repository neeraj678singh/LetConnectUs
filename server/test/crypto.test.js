import test from "node:test";
import assert from "node:assert/strict";
import { decryptContent, encryptContent, safeDecrypt } from "../src/modules/messaging/message-crypto.js";

const chat = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const sender = "33333333-3333-4333-8333-333333333333";

test("encrypts and decrypts, with a different result each time", () => {
    const a = encryptContent("hello 👋", chat, sender);
    const b = encryptContent("hello 👋", chat, sender);
    assert.match(a, /^enc1:/);
    assert.notEqual(a, b);
    assert.equal(decryptContent(a, chat, sender), "hello 👋");
});

test("a message copied into another conversation cannot be read", () => {
    const stored = encryptContent("secret", chat, sender);
    assert.throws(() => decryptContent(stored, other, sender));
    assert.equal(safeDecrypt(stored, other, sender), "[This message could not be decrypted]");
});

test("a modified message is rejected", () => {
    const stored = encryptContent("secret", chat, sender);
    const tampered = stored.slice(0, -4) + (stored.endsWith("AAAA") ? "BBBB" : "AAAA");
    assert.throws(() => decryptContent(tampered, chat, sender));
});

test("messages saved before encryption are returned unchanged", () => {
    assert.equal(decryptContent("old plain text", chat, sender), "old plain text");
});
