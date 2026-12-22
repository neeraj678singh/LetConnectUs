import { useState } from "react";
import { Search, UserPlus, X } from "lucide-react";
import { useUserSearch } from "../hooks/useUserSearch.js";
import { createDirectConversation, createGroupConversation } from "../services/messaging.service.js";
import { getColor, getInitial } from "../utils/chat.js";

export default function NewChatDialog({ csrfToken, onClose, onCreated }) {
  const [composerMode, setComposerMode] = useState("direct");
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState([]);
  const [creatingConversation, setCreatingConversation] = useState(false);
  const [createError, setCreateError] = useState("");
  const search = useUserSearch();
  const shownError = createError || search.error;

  async function create(request, failureMessage) {
    setCreatingConversation(true);
    setCreateError("");
    try {
      const response = await request();
      const conversationId = response?.data?.conversation?.id;
      if (!conversationId) throw new Error("The server did not return a conversation ID.");
      await onCreated(conversationId);
    } catch (error) {
      setCreateError(error.message || failureMessage);
      setCreatingConversation(false);
    }
  }

  function handleStartDirectChat(target) {
    create(() => createDirectConversation(target.id, csrfToken), "Could not start the conversation.");
  }

  function handleStartGroupChat() {
    const name = groupName.trim();
    if (!name || groupMembers.length < 1) {
      setCreateError("A group needs a name and at least one other member.");
      return;
    }
    create(
      () => createGroupConversation(name, groupMembers.map((member) => member.id), csrfToken),
      "Could not create the group.",
    );
  }

  function toggleGroupMember(result) {
    setGroupMembers((previous) => (previous.some((member) => member.id === result.id)
      ? previous.filter((member) => member.id !== result.id)
      : [...previous, result]));
  }

  return (
    <div
      className="new-chat-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="new-chat-dialog" role="dialog" aria-modal="true" aria-labelledby="new-chat-title">
        <header className="new-chat-header">
          <div>
            <h2 id="new-chat-title">Start a conversation</h2>
            <p>Search by username or display name, or create a group.</p>
          </div>
          <button type="button" className="icon-button" onClick={() => onClose()} aria-label="Close">
            <X size={20} />
          </button>
        </header>
        <div className="composer-tabs">
          <button
            type="button"
            className={composerMode === "direct" ? "active" : ""}
            onClick={() => setComposerMode("direct")}
          >
            Direct
          </button>
          <button
            type="button"
            className={composerMode === "group" ? "active" : ""}
            onClick={() => setComposerMode("group")}
          >
            Group
          </button>
        </div>
        {composerMode === "group" && (
          <div className="group-create-fields">
            <input
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="Group name"
              maxLength={100}
              aria-label="Group name"
            />
            {groupMembers.length > 0 && (
              <div className="group-chips">
                {groupMembers.map((member) => (
                  <button
                    type="button"
                    key={member.id}
                    onClick={() => toggleGroupMember(member)}
                  >
                    {member.displayName} ×
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="create-group-button"
              disabled={creatingConversation}
              onClick={handleStartGroupChat}
            >
              Create group
            </button>
          </div>
        )}
        <div className="new-chat-search">
          <Search size={18} />
          <input
            autoFocus
            value={search.query}
            onChange={(event) => search.setQuery(event.target.value)}
            placeholder="Enter at least 2 characters..."
          />
        </div>
        {shownError && <p className="page-error">{shownError}</p>}
        <div className="user-search-results">
          {search.searching && <p className="empty-search">Searching...</p>}
          {!search.searching && search.query.trim().length < 2 && (
            <p className="empty-search">Type at least 2 characters to search.</p>
          )}
          {!search.searching && search.query.trim().length >= 2 && search.results.length === 0 && !shownError && (
            <p className="empty-search">No active accounts found.</p>
          )}
          {search.results.map((result) => (
            <button
              className="user-result"
              key={result.id}
              disabled={creatingConversation}
              onClick={() => (composerMode === "group"
                ? toggleGroupMember(result)
                : handleStartDirectChat(result))}
            >
              <div className="avatar" style={{ background: getColor(result.username) }}>
                {getInitial(result.displayName || result.username)}
              </div>
              <div>
                <strong>{result.displayName}</strong>
                <p>@{result.username}</p>
              </div>
              <UserPlus size={18} />
            </button>
          ))}
        </div>
        {creatingConversation && <p className="empty-search">Opening conversation...</p>}
      </section>
    </div>
  );
}
