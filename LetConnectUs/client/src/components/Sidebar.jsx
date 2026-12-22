import { useState } from "react";
import { LogOut, MessageCircle, Moon, Phone, Plus, Search, Sun, Video, X } from "lucide-react";
import { formatTime, getInitial } from "../utils/chat.js";

export default function Sidebar({
  user, chat, calls, theme, onToggleTheme, onSelect, onNewChat, onLogout, hidden,
}) {
  const [search, setSearch] = useState("");
  const { conversations, activeId, loadingConversations, backendStatus } = chat;
  const query = search.trim().toLowerCase();
  const filtered = query
    ? conversations.filter((item) => `${item.name} ${item.username}`.toLowerCase().includes(query))
    : conversations;

  return (
    <aside className={`sidebar ${hidden ? "mobile-hidden" : ""}`}>
      <div className="sidebar-header">
        <div className="brand">
          <div className="brand-badge">
            <MessageCircle size={22} />
          </div>
          <h2>LetConnectUs</h2>
        </div>
        <div className="sidebar-header-actions">
          <button
            type="button"
            className="icon-button"
            onClick={onToggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="New conversation"
            title="Start a conversation"
            onClick={onNewChat}
          >
            <Plus size={21} />
          </button>
        </div>
      </div>

      <div className="search-box">
        <Search size={18} />
        <input
          placeholder="Search conversations..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search && (
          <button type="button" className="clear-input-btn" onClick={() => setSearch("")} aria-label="Clear search">
            <X size={15} />
          </button>
        )}
      </div>

      <div className="chat-heading">MESSAGES</div>
      <div className="chat-list">
        {loadingConversations && conversations.length === 0 && (
          <p className="empty-search">Loading conversations...</p>
        )}
        {filtered.map((conversation) => {
          const ringing = calls.call ? null : calls.incomingCalls[conversation.id];
          return (
            <button
              type="button"
              key={conversation.id}
              className={`chat-item ${activeId === conversation.id ? "selected" : ""}`}
              onClick={() => onSelect(conversation.id)}
            >
              <div className="avatar" style={{ background: conversation.color }}>
                {conversation.avatar}
              </div>
              <div className="chat-details">
                <div className="chat-top">
                  <strong>{conversation.name}</strong>
                  <span>{formatTime(conversation.lastMessageAt)}</span>
                </div>
                <p>
                  {conversation.type === "direct" && conversation.username
                    ? `@${conversation.username} · `
                    : ""}
                  {conversation.lastMessage}
                </p>
                {ringing && (
                  <span className="ringing-pill">
                    {ringing.callType === "video" ? <Video size={13} /> : <Phone size={13} />}
                    Incoming call...
                  </span>
                )}
              </div>
              {conversation.unreadCount > 0 && (
                <span className="unread-count">{conversation.unreadCount}</span>
              )}
            </button>
          );
        })}
        {!loadingConversations && filtered.length === 0 && (
          <p className="empty-search">
            {search ? "No matching conversations." : "No conversations yet. Use + to find someone."}
          </p>
        )}
      </div>

      <div className="sidebar-footer">
        <div className="profile-avatar">{getInitial(user.displayName || user.username)}</div>
        <div className="profile-details">
          <strong>{user.displayName}</strong>
          <p>@{user.username}</p>
          <div className={`backend-status ${backendStatus}`}>
            <span className="status-dot" />
            {backendStatus === "connecting" && "Connecting to server..."}
            {backendStatus === "connected" && "Server connected"}
            {backendStatus === "disconnected" && "Server unavailable"}
          </div>
        </div>
        <button type="button" className="icon-button" onClick={onLogout} aria-label="Log out" title="Log out">
          <LogOut size={20} />
        </button>
      </div>
    </aside>
  );
}
