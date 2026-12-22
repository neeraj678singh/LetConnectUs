// The server decides the content type. The browser-supplied type is never trusted.
const ascii = (head, start, end) => head.subarray(start, end).toString("latin1");
const startsWith = (head, ...bytes) => bytes.every((byte, index) => head[index] === byte);
const isMp4 = (head) => ascii(head, 4, 8) === "ftyp";
const isWebm = (head) => startsWith(head, 0x1a, 0x45, 0xdf, 0xa3);

// Shown inline in the chat: the extension AND the file signature must agree.
const MEDIA = {
    jpg: ["image/jpeg", "image", (h) => startsWith(h, 0xff, 0xd8, 0xff)],
    jpeg: ["image/jpeg", "image", (h) => startsWith(h, 0xff, 0xd8, 0xff)],
    png: ["image/png", "image", (h) => startsWith(h, 0x89, 0x50, 0x4e, 0x47)],
    gif: ["image/gif", "image", (h) => ascii(h, 0, 4) === "GIF8"],
    webp: ["image/webp", "image", (h) => ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 12) === "WEBP"],
    mp4: ["video/mp4", "video", isMp4],
    mov: ["video/quicktime", "video", isMp4],
    webm: ["video/webm", "video", isWebm],
    mp3: ["audio/mpeg", "audio", (h) => ascii(h, 0, 3) === "ID3" || (h[0] === 0xff && (h[1] & 0xe0) === 0xe0)],
    m4a: ["audio/mp4", "audio", isMp4],
    ogg: ["audio/ogg", "audio", (h) => ascii(h, 0, 4) === "OggS"],
    wav: ["audio/wav", "audio", (h) => ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 12) === "WAVE"],
};

// Always downloaded, never rendered by the browser.
const DOCUMENTS = new Set([
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "odt", "ods", "odp", "rtf", "txt", "csv", "zip",
]);

export function classifyFile(name, head) {
    const extension = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
    if (Object.hasOwn(MEDIA, extension)) {
        const [mimeType, messageType, matches] = MEDIA[extension];
        if (matches(head)) return { mimeType, messageType };
        return null;
    }
    if (DOCUMENTS.has(extension)) return { mimeType: "application/octet-stream", messageType: "file" };
    return null;
}
