// Formatting and data-shaping helpers for conversations and messages.
const AVATAR_COLORS = ["#bc4f4f", "#b0561f", "#94594d", "#464858", "#7d3b4a"];

export function getInitial(value) {
  return (value || "?").trim().charAt(0).toUpperCase() || "?";
}

export function getColor(value) {
  const input = value || "user";
  let hash = 0;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 31 + input.charCodeAt(index)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function formatTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function formatMessageTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const ATTACHMENT_LABELS = { image: "Photo", video: "Video", audio: "Audio", file: "Document" };

// Call entries are stored as JSON: { status, media, group, startedAt, startedBy, joined, durationSec }.
export function parseCall(content) {
  try {
    const call = JSON.parse(content);
    return {
      status: call.status,
      media: call.media === "video" ? "video" : "audio",
      group: Boolean(call.group),
      startedAt: call.startedAt || null,
      startedBy: call.startedBy || null,
      joined: Array.isArray(call.joined) ? call.joined : null,
      durationSec: call.durationSec || 0,
    };
  } catch {
    return { status: "missed", media: "audio", group: false, startedAt: null, startedBy: null, joined: null, durationSec: 0 };
  }
}

function formatDuration(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

// What this viewer should read about the call. Everyone sees the same stored call,
// but only people who were in it see "Incoming/Outgoing" and the duration.
// tone: "ok" (answered), "missed" (red), "neutral". direction: "in" | "out" | "none".
export function describeCall(call, viewerId, sentByMe = false) {
  const kind = `${call.group ? "group " : ""}${call.media === "video" ? "video" : "voice"} call`;
  const label = kind.charAt(0).toUpperCase() + kind.slice(1);
  const caller = call.startedBy ? call.startedBy.userId === viewerId : sentByMe;
  const joined = call.joined ? call.joined.includes(viewerId) : caller || call.status === "completed";
  const from = !caller && call.group && call.startedBy ? `From ${call.startedBy.username}` : "";

  if (call.status === "completed" && joined) {
    const duration = formatDuration(call.durationSec);
    return {
      title: label, detail: `${caller ? "Outgoing" : "Incoming"} · ${duration}`, preview: `${label} · ${duration}`,
      tone: "ok", direction: caller ? "out" : "in",
    };
  }
  if (call.status === "declined") {
    return caller
      ? { title: label, detail: "Declined", preview: `${label} declined`, tone: "neutral", direction: "out" }
      : { title: `Declined ${kind}`, detail: "", preview: `Declined ${kind}`, tone: "neutral", direction: "none" };
  }
  if (caller) {
    return { title: label, detail: "No answer", preview: `${label} · no answer`, tone: "neutral", direction: "out" };
  }
  return { title: `Missed ${kind}`, detail: from, preview: `Missed ${kind}`, tone: "missed", direction: "none" };
}

export function previewText(content, type, deleted, viewerId, sentByMe = false) {
  if (deleted) return "Message deleted";
  if (type === "call") return describeCall(parseCall(content), viewerId, sentByMe).preview;
  return content || ATTACHMENT_LABELS[type] || "";
}

export function normalizeConversation(row, currentUserId) {
  const participants = Array.isArray(row.participants) ? row.participants : [];
  const otherParticipants = participants.filter((participant) => participant.userId !== currentUserId);
  const isGroup = row.type === "group";
  const displayName = isGroup
    ? row.name || "Group conversation"
    : otherParticipants[0]?.displayName || otherParticipants[0]?.username || "Unknown user";
  const username = isGroup ? "" : otherParticipants[0]?.username || "";
  return {
    id: row.id,
    type: row.type,
    name: displayName,
    username,
    avatar: isGroup ? getInitial(displayName) : getInitial(displayName || username),
    color: getColor(isGroup ? row.id : otherParticipants[0]?.username || displayName),
    participants,
    myRole: row.my_role,
    lastMessage: row.last_message_id
      ? previewText(row.last_message_content, row.last_message_type, row.last_message_content === null, currentUserId, row.last_message_sender_id === currentUserId)
      : "No messages yet",
    lastMessageAt: row.last_message_created_at,
    lastMessageSenderId: row.last_message_sender_id,
    unreadCount: Number(row.unread_count || 0),
  };
}

export function normalizeMessage(row, currentUserId) {
  const parsed = row.message_type === "call" && row.content ? parseCall(row.content) : null;
  const callEntry = parsed && { ...parsed, ...describeCall(parsed, currentUserId, row.sender_id === currentUserId) };
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    sender: row.sender_id === currentUserId ? "me" : "them",
    text: row.message_type === "call" ? "" : row.content ?? "This message was deleted",
    call: callEntry,
    type: row.message_type,
    attachment: row.attachment || null,
    senderName: row.sender_display_name || row.sender_username,
    createdAt: row.created_at,
    // A call is shown at the time it arrived (the entry itself is saved when it ends).
    time: formatMessageTime(parsed?.startedAt ?? row.created_at),
    deleted: Boolean(row.deleted_at),
    receipts: row.receipts || [],
    deliveredAt: row.my_delivered_at,
    readAt: row.my_read_at,
  };
}

// Ticks turn "read" only when every current member has read (same for "delivered").
export function getReceiptState(receipts, memberIds) {
  const relevant = (receipts || []).filter((receipt) => memberIds.has(receipt.userId));
  if (relevant.length === 0) return "sent";
  if (relevant.every((receipt) => receipt.readAt)) return "read";
  if (relevant.every((receipt) => receipt.deliveredAt)) return "delivered";
  return "sent";
}

// "Today", "Yesterday", a weekday for the last week, otherwise the full date.
export function formatDayLabel(value) {
  const date = new Date(value);
  const startOfDay = (item) => new Date(item.getFullYear(), item.getMonth(), item.getDate());
  const days = Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days > 1 && days < 7) return date.toLocaleDateString([], { weekday: "long" });
  return date.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}

export const dayKey = (value) => new Date(value).toDateString();
