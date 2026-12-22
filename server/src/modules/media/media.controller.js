import { z } from "zod";

import env from "../../config/env.js";
import { MessagingError } from "../messaging/messaging.errors.js";
import { broadcastMessage } from "../messaging/messaging.events.js";
import { createAttachmentMessage, findAttachmentForUser } from "./media.service.js";
import * as storage from "./storage.js";

const uuid = z.string().uuid();

const metaSchema = z.object({
    clientMessageId: uuid,
    name: z.string().trim().min(1).max(200),
    caption: z.string().trim().max(1000).default(""),
}).strict();

function invalid() {
    return new MessagingError("Invalid request data", 400, "VALIDATION_ERROR");
}

// The body is the raw file. Metadata travels in a header so captions stay out of URL logs.
function readMeta(req) {
    try {
        return metaSchema.parse(JSON.parse(decodeURIComponent(req.get("x-file-meta") ?? "")));
    } catch {
        throw invalid();
    }
}

export async function postAttachment(req, res, next) {
    try {
        const conversationId = uuid.safeParse(req.params.conversationId);
        if (!conversationId.success || !req.is("application/octet-stream")) throw invalid();
        const meta = readMeta(req);
        if (Number(req.get("content-length")) > env.maxUploadBytes) {
            res.set("Connection", "close");
            throw new MessagingError("The file is too large", 413, "FILE_TOO_LARGE");
        }

        const result = await createAttachmentMessage(req.user.id, conversationId.data, req, meta);
        if (!result.duplicate) await broadcastMessage(result.message);

        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            data: { message: result.message },
        });
    } catch (error) {
        return next(error);
    }
}

export async function getAttachment(req, res, next) {
    try {
        const conversationId = uuid.safeParse(req.params.conversationId);
        const messageId = uuid.safeParse(req.params.messageId);
        if (!conversationId.success || !messageId.success) throw invalid();

        const file = await findAttachmentForUser(req.user.id, conversationId.data, messageId.data);
        const inline = file.mime_type !== "application/octet-stream";

        res.attachment(file.original_name); // sets a safely encoded filename
        if (inline) {
            res.set("Content-Disposition", res.get("Content-Disposition").replace(/^attachment/, "inline"));
        }
        res.set({
            "Content-Type": file.mime_type,
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, no-cache",
        });
        return storage.send(res, file.storage_key, next);
    } catch (error) {
        return next(error);
    }
}
