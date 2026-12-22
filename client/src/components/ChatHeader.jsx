import { ArrowLeft, Phone, Users, Video } from "lucide-react";

export default function ChatHeader({ conversation, calls, socketConnected, onBack, onToggleGroup }) {
  return (
    <header className="chat-header">
      <button
        type="button"
        className="icon-button back-button"
        onClick={() => onBack()}
        aria-label="Back to conversations"
      >
        <ArrowLeft size={21} />
      </button>
      <div className="avatar small" style={{ background: conversation.color }}>
        {conversation.avatar}
      </div>
      <div className="header-info">
        <strong>{conversation.name}</strong>
        <span>
          {conversation.type === "direct"
            ? `@${conversation.username}`
            : `${conversation.participants.length} participants`}
        </span>
      </div>
      <button
        type="button"
        className="icon-button"
        aria-label="Start voice call"
        title="Voice call"
        disabled={!socketConnected || Boolean(calls.call)}
        onClick={() => calls.startCall(conversation.id, "audio")}
      >
        <Phone size={20} />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="Start video call"
        title="Video call"
        disabled={!socketConnected || Boolean(calls.call)}
        onClick={() => calls.startCall(conversation.id, "video")}
      >
        <Video size={21} />
      </button>
      {conversation.type === "group" && (
        <button
          type="button"
          className="icon-button"
          aria-label="Group details"
          title="Group details"
          onClick={onToggleGroup}
        >
          <Users size={20} />
        </button>
      )}
    </header>
  );
}
