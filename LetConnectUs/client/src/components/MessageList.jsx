import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, CheckCheck, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from "lucide-react";
import Attachment, { isViewable } from "./Attachment.jsx";
import MediaViewer from "./MediaViewer.jsx";
import { dayKey, formatDayLabel, getColor, getReceiptState } from "../utils/chat.js";

function callIcon(call) {
  if (call.tone === "missed") return <PhoneMissed size={16} />;
  if (call.media === "video") return <Video size={16} />;
  if (call.direction === "out") return <PhoneOutgoing size={16} />;
  if (call.direction === "in") return <PhoneIncoming size={16} />;
  return <Phone size={16} />;
}

function CallEntry({ item }) {
  const { call } = item;
  return (
    <div className="system-row">
      <div className={`call-entry ${call.tone}`}>
        <span className="call-entry-icon">{callIcon(call)}</span>
        <span className="call-entry-text">
          <strong>{call.title}</strong>
          {call.detail && <small>{call.detail}</small>}
        </span>
        <time>{item.time}</time>
      </div>
    </div>
  );
}

export default function MessageList({ conversation, chat }) {
  const { messages, loadingMessages, hasOlder, loadingOlder, loadOlder } = chat;
  const [viewerId, setViewerId] = useState(null);
  const listRef = useRef(null);
  const endRef = useRef(null);
  const distanceFromBottom = useRef(null);
  const firstId = messages[0]?.id;
  const lastId = messages[messages.length - 1]?.id;
  const memberIds = new Set(conversation.participants.map((participant) => participant.userId));

  // Scroll down only for a new latest message, not when history or ticks change.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lastId]);

  // After older messages are added on top, keep the reader where they were.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && distanceFromBottom.current !== null) {
      list.scrollTop = list.scrollHeight - distanceFromBottom.current;
      distanceFromBottom.current = null;
    }
  }, [firstId]);

  const gallery = messages.filter((item) => !item.deleted && isViewable(item.attachment));

  function handleLoadOlder() {
    const list = listRef.current;
    distanceFromBottom.current = list.scrollHeight - list.scrollTop;
    loadOlder();
  }

  return (
    <section className="messages" ref={listRef}>
      {loadingMessages && <p className="empty-search">Loading messages...</p>}
      {!loadingMessages && messages.length === 0 && (
        <p className="empty-search">No messages yet. Send the first message.</p>
      )}
      {!loadingMessages && hasOlder && (
        <button type="button" className="load-older" onClick={handleLoadOlder} disabled={loadingOlder}>
          {loadingOlder ? "Loading..." : "Load older messages"}
        </button>
      )}
      {messages.map((item, position) => {
        const newDay = position === 0 || dayKey(messages[position - 1].createdAt) !== dayKey(item.createdAt);
        const receiptState = item.sender === "me" && !item.call ? getReceiptState(item.receipts, memberIds) : null;
        return (
          <div key={item.id} className="message-group">
            {newDay && (
              <div className="day-separator" role="separator">
                <span>{formatDayLabel(item.createdAt)}</span>
              </div>
            )}
            {item.call ? <CallEntry item={item} /> : (
              <div className={`message-row ${item.sender === "me" ? "sent" : "received"}`}>
                <div className="message-bubble">
                  {conversation.type === "group" && item.sender !== "me" && (
                    <span className="sender-name" style={{ color: getColor(item.senderId) }}>
                      {item.senderName}
                    </span>
                  )}
                  {item.attachment && !item.deleted && (
                    <Attachment
                      conversationId={item.conversationId}
                      messageId={item.id}
                      file={item.attachment}
                      onOpen={setViewerId}
                    />
                  )}
                  {item.text && <p>{item.text}</p>}
                  <span className="message-meta">
                    {item.time}
                    {receiptState === "read" && <CheckCheck size={14} className="tick-read" aria-label="Read" />}
                    {receiptState === "delivered" && <CheckCheck size={14} style={{ opacity: 0.65 }} aria-label="Delivered" />}
                    {receiptState === "sent" && <Check size={14} style={{ opacity: 0.65 }} aria-label="Sent" />}
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <div ref={endRef} />
      {viewerId && (
        <MediaViewer items={gallery} startId={viewerId} onClose={() => setViewerId(null)} />
      )}
    </section>
  );
}
