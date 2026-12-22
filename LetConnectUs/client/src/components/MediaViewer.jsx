import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { attachmentUrl } from "../services/messaging.service.js";
import { formatSize } from "./Attachment.jsx";

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;

// Full-screen viewer for the images and videos of a conversation.
export default function MediaViewer({ items, startId, onClose }) {
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex((item) => item.id === startId)));
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [downloadError, setDownloadError] = useState("");
  const drag = useRef(null);
  const closeRef = useRef(null);

  const item = items[index];
  const url = item && attachmentUrl(item.conversationId, item.id);
  const isImage = item?.attachment.mimeType.startsWith("image/");

  const go = useCallback((step) => {
    setIndex((current) => Math.min(items.length - 1, Math.max(0, current + step)));
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setDownloadError("");
  }, [items.length]);

  const changeZoom = useCallback((next) => {
    const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    setZoom(value);
    if (value === 1) setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    closeRef.current?.focus();
    const scrollBefore = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // the page behind must not scroll
    function onKey(event) {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "ArrowRight") go(1);
      else if (isImage && (event.key === "+" || event.key === "=")) changeZoom(zoom + 0.5);
      else if (isImage && event.key === "-") changeZoom(zoom - 0.5);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = scrollBefore;
    };
  }, [go, onClose, changeZoom, zoom, isImage]);

  // A download link would be ignored across origins, so fetch the file with the session cookie.
  async function download() {
    setDownloadError("");
    try {
      const response = await fetch(url, { credentials: "include" });
      if (!response.ok) throw new Error("Download failed");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = item.attachment.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch {
      setDownloadError("Could not download this file.");
    }
  }

  function onPointerDown(event) {
    if (zoom === 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX - offset.x, y: event.clientY - offset.y };
  }
  function onPointerMove(event) {
    if (drag.current) setOffset({ x: event.clientX - drag.current.x, y: event.clientY - drag.current.y });
  }

  if (!item) return null;

  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label={item.attachment.name}>
      <div className="viewer-bar">
        <div className="viewer-title">
          <strong>{item.attachment.name}</strong>
          <span>
            {item.senderName} · {item.time} · {formatSize(item.attachment.size)}
            {items.length > 1 && ` · ${index + 1} of ${items.length}`}
          </span>
        </div>
        {isImage && (
          <>
            <button type="button" className="viewer-button" onClick={() => changeZoom(zoom - 0.5)} disabled={zoom <= MIN_ZOOM} aria-label="Zoom out"><ZoomOut size={20} /></button>
            <span className="viewer-zoom">{Math.round(zoom * 100)}%</span>
            <button type="button" className="viewer-button" onClick={() => changeZoom(zoom + 0.5)} disabled={zoom >= MAX_ZOOM} aria-label="Zoom in"><ZoomIn size={20} /></button>
            <button type="button" className="viewer-button" onClick={() => changeZoom(1)} disabled={zoom === 1} aria-label="Reset zoom"><RotateCcw size={19} /></button>
          </>
        )}
        <button type="button" className="viewer-button" onClick={download} aria-label="Download"><Download size={20} /></button>
        <button type="button" className="viewer-button" onClick={onClose} aria-label="Close" ref={closeRef}><X size={22} /></button>
      </div>

      <div
        className="viewer-stage"
        onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
        onWheel={isImage ? (event) => changeZoom(zoom - Math.sign(event.deltaY) * 0.25) : undefined}
      >
        {isImage ? (
          <img
            key={item.id}
            src={url}
            alt={item.attachment.name}
            draggable={false}
            className={`viewer-image ${zoom > 1 ? "zoomed" : ""}`}
            style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
            onDoubleClick={() => changeZoom(zoom === 1 ? 2.5 : 1)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => { drag.current = null; }}
          />
        ) : (
          <video key={item.id} className="viewer-video" src={url} controls autoPlay playsInline />
        )}
        {index > 0 && (
          <button type="button" className="viewer-nav previous" onClick={() => go(-1)} aria-label="Previous"><ChevronLeft size={30} /></button>
        )}
        {index < items.length - 1 && (
          <button type="button" className="viewer-nav next" onClick={() => go(1)} aria-label="Next"><ChevronRight size={30} /></button>
        )}
      </div>
      {downloadError && <p className="viewer-error" role="alert">{downloadError}</p>}
    </div>
  );
}
