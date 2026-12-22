import { useRef, useState } from "react";
import { MessageCircle, Plus } from "lucide-react";
import CallBanner from "./CallBanner.jsx";
import ChatHeader from "./ChatHeader.jsx";
import GroupPanel from "./GroupPanel.jsx";
import MessageForm from "./MessageForm.jsx";
import MessageList from "./MessageList.jsx";

export default function ChatPanel({
  user, csrfToken, chat, calls, mobileVisible, onBack, onNewChat, groupPanelOpen, setGroupPanelOpen,
}) {
  const [draft, setDraft] = useState("");
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const conversation = chat.activeConversation;

  async function sendText() {
    if (await chat.sendText(draft)) setDraft("");
  }

  async function sendFile(file) {
    if (await chat.sendFile(file, draft)) setDraft("");
  }

  function handleDragEnter(event) {
    if (!conversation) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFile(true);
  }

  function handleDragLeave(event) {
    if (!conversation) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDraggingFile(false);
  }

  function handleDragOver(event) {
    if (conversation) event.preventDefault();
  }

  async function handleDrop(event) {
    if (!conversation) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) await sendFile(file);
  }

  return (
    <main
      className={`chat-panel ${mobileVisible ? "mobile-visible" : ""} ${isDraggingFile ? "dragging" : ""}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {conversation ? (
        <>
          <ChatHeader
            conversation={conversation}
            calls={calls}
            socketConnected={chat.socketConnected}
            onBack={onBack}
            onToggleGroup={() => setGroupPanelOpen((open) => !open)}
          />
          <CallBanner calls={calls} conversationId={conversation.id} />
          {groupPanelOpen && conversation.type === "group" && (
            <GroupPanel
              key={`group-${conversation.id}`}
              conversation={conversation}
              user={user}
              csrfToken={csrfToken}
              onChanged={() => chat.refreshConversations(chat.activeId)}
              onClosed={() => {
                setGroupPanelOpen(false);
                chat.setActiveId(null);
              }}
            />
          )}
          <MessageList key={`messages-${conversation.id}`} conversation={conversation} chat={chat} />
          {chat.pageError && <p className="page-error">{chat.pageError}</p>}
          <MessageForm
            text={draft}
            setText={setDraft}
            onSend={sendText}
            onFile={sendFile}
            sending={chat.sending}
            socketConnected={chat.socketConnected}
          />
        </>
      ) : (
        <div className="welcome">
          <div className="welcome-icon">
            <MessageCircle size={38} />
          </div>
          <h2>Welcome to LetConnectUs</h2>
          <p>Select a conversation from the sidebar or start a new direct or group chat.</p>
          <button type="button" className="welcome-cta" onClick={onNewChat}>
            <Plus size={18} />
            New conversation
          </button>
          {chat.pageError && <p className="page-error">{chat.pageError}</p>}
        </div>
      )}
    </main>
  );
}
