// Backblaze B2 storage, using its S3-compatible API. The bucket stays private.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import env from "../../config/env.js";
import { MessagingError } from "../messaging/messaging.errors.js";

const { endpoint, bucket, keyId, appKey } = env.b2;

if (!endpoint || !bucket || !keyId || !appKey) {
    throw new Error("Missing Backblaze configuration: check the B2_* values in .env");
}

const client = new S3Client({
    region: new URL(endpoint).hostname.split(".")[1], // e.g. us-west-004
    endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: keyId, secretAccessKey: appKey },
    // Newer AWS SDKs add checksums that S3-compatible services may reject.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
});

function tooLarge() {
    return new MessagingError("The file is too large", 413, "FILE_TOO_LARGE");
}

// Streams to a temporary file first (to enforce the size limit), then to B2.
export async function save(stream, maxBytes) {
    const key = randomUUID();
    const tempPath = path.join(os.tmpdir(), `upload-${key}`);
    const handle = await fs.open(tempPath, "wx");
    const headParts = [];
    let headLength = 0;
    let size = 0;

    try {
        for await (const chunk of stream) {
            size += chunk.length;
            if (size > maxBytes * 2) throw tooLarge(); // give up and drop the connection
            if (size > maxBytes) continue; // drain so the client can read the 413
            if (headLength < 16) {
                headParts.push(chunk.subarray(0, 16 - headLength));
                headLength += headParts.at(-1).length;
            }
            await handle.writeFile(chunk);
        }
        if (size > maxBytes) throw tooLarge();
        if (size === 0) throw new MessagingError("The file is empty", 400, "EMPTY_FILE");

        const body = createReadStream(tempPath);
        try {
            await client.send(new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: body,
                ContentLength: size,
            }));
        } finally {
            body.destroy();
        }

        return { key, size, head: Buffer.concat(headParts) };
    } finally {
        await handle.close();
        await fs.rm(tempPath, { force: true });
    }
}

export async function remove(key) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

// Passes Range requests through, which video and audio seeking need.
export async function send(res, key, next) {
    const requested = res.req.headers.range ?? "";
    const range = /^bytes=(\d+-\d*|-\d+)$/.test(requested) ? requested : undefined;
    const abort = new AbortController();
    res.once("close", () => abort.abort()); // the viewer left: stop downloading

    try {
        const object = await client.send(
            new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }),
            { abortSignal: abort.signal },
        );
        res.status(object.ContentRange ? 206 : 200);
        res.set({ "Accept-Ranges": "bytes", "Content-Length": String(object.ContentLength) });
        if (object.ContentRange) res.set("Content-Range", object.ContentRange);
        await pipeline(object.Body, res);
    } catch (error) {
        if (res.headersSent || res.destroyed) return res.destroy();
        if (error.name === "InvalidRange") return res.status(416).end();

        res.removeHeader("Content-Disposition");
        res.removeHeader("Content-Type");
        if (error.name === "NoSuchKey") {
            return next(new MessagingError("File not found", 404, "NOT_FOUND"));
        }
        return next(error);
    }
}