// Encrypts message text before it is stored (AES-256-GCM).
// The conversation and sender are bound in as "associated data", so a stored
// message copied into another conversation fails to decrypt.
// Rows saved before encryption was added have no prefix and are returned unchanged.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import env from "../../config/env.js";

const PREFIX = "enc1:";

function loadKey() {
    const raw = env.messageEncryptionKey;
    if (!raw) {
        if (env.nodeEnv === "production") {
            throw new Error("MESSAGE_ENCRYPTION_KEY is required in production");
        }
        console.warn("MESSAGE_ENCRYPTION_KEY is not set: messages are stored as plain text.");
        return null;
    }
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("MESSAGE_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
    return key;
}

const key = loadKey();
const aad = (conversationId, senderId) => Buffer.from(`${conversationId}:${senderId}`);

export function encryptContent(text, conversationId, senderId) {
    if (!key || text === "") return text;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(aad(conversationId, senderId));
    const body = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function decryptContent(value, conversationId, senderId) {
    if (typeof value !== "string" || !value.startsWith(PREFIX)) return value;
    if (!key) throw new Error("Encrypted messages exist but MESSAGE_ENCRYPTION_KEY is not set");
    const data = Buffer.from(value.slice(PREFIX.length), "base64");
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(aad(conversationId, senderId));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
}

// A message that cannot be decrypted must not break the whole conversation.
export function safeDecrypt(value, conversationId, senderId) {
    try {
        return decryptContent(value, conversationId, senderId);
    } catch (error) {
        console.error("Could not decrypt a message:", error.message);
        return "[This message could not be decrypted]";
    }
}
