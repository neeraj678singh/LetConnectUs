import { FileText, Play } from "lucide-react";
import { attachmentUrl } from "../services/messaging.service.js";

export function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const isViewable = (file) => /^(image|video)\//.test(file?.mimeType ?? "");

// Images and videos open full screen through onOpen; audio plays inline.
function Attachment({ conversationId, messageId, file, onOpen }) {
  const url = attachmentUrl(conversationId, messageId);
  if (file.mimeType.startsWith("image/")) {
    return (
      <button type="button" className="attachment-open" onClick={() => onOpen(messageId)} aria-label={`Open ${file.name}`}>
        <img className="attachment-media" src={url} alt={file.name} loading="lazy" />
      </button>
    );
  }
  if (file.mimeType.startsWith("video/")) {
    return (
      <button type="button" className="attachment-open" onClick={() => onOpen(messageId)} aria-label={`Play ${file.name}`}>
        <video className="attachment-media" src={`${url}#t=0.1`} preload="metadata" muted playsInline />
        <span className="attachment-play"><Play size={26} fill="currentColor" /></span>
      </button>
    );
  }
  if (file.mimeType.startsWith("audio/")) {
    return <audio className="attachment-audio" src={url} controls preload="metadata" />;
  }
  return (
    <a className="attachment-file" href={url} download={file.name}>
      <FileText size={22} />
      <span>{file.name}<small>{formatSize(file.size)}</small></span>
    </a>
  );
}

export default Attachment;
