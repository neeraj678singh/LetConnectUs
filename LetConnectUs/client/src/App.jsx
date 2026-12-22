import { useEffect, useState } from "react";
import { useAuth } from "./context/AuthContext.jsx";
import AuthPage from "./components/AuthPage.jsx";
import CallOverlay from "./components/CallOverlay.jsx";
import ChatPanel from "./components/ChatPanel.jsx";
import IncomingCallBanner from "./components/IncomingCallBanner.jsx";
import NewChatDialog from "./components/NewChatDialog.jsx";
import Sidebar from "./components/Sidebar.jsx";
import { useCall } from "./hooks/useCall.js";
import { useChat } from "./hooks/useChat.js";
import { useTheme } from "./hooks/useTheme.js";
import { socket } from "./socket.js";
import "./App.css";

const EMAIL_LINK_PATHS = ["/verify-email", "/reset-password"];

function App() {
  const { user, authLoading, authError, checkSession, logout, csrfToken } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const chat = useChat(user, csrfToken);
  const calls = useCall(Boolean(user));
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);

  useEffect(() => {
    if (user) return;
    setMobileChatOpen(false);
    setNewChatOpen(false);
    setGroupPanelOpen(false);
  }, [user]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== "Escape") return;
      if (newChatOpen) setNewChatOpen(false);
      else if (groupPanelOpen) setGroupPanelOpen(false);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [newChatOpen, groupPanelOpen]);

  function openConversation(conversationId) {
    setGroupPanelOpen(false);
    chat.setActiveId(conversationId);
    setMobileChatOpen(true);
  }

  async function handleCreated(conversationId) {
    setNewChatOpen(false);
    await chat.refreshConversations(conversationId);
    openConversation(conversationId);
  }

  async function handleLogout() {
    try {
      if (chat.activeId && socket.connected) {
        socket.emit("leave_conversation", { conversationId: chat.activeId });
      }
      await logout();
      socket.disconnect();
    } catch (error) {
      chat.setPageError(error.message || "Could not log out.");
    }
  }

  const authPage = <AuthPage theme={theme} onToggleTheme={toggleTheme} />;
  if (EMAIL_LINK_PATHS.includes(window.location.pathname)) return authPage;
  if (authLoading) return <p className="empty-search">Checking your session...</p>;
  if (authError) {
    return (
      <div className="auth-error-screen">
        <h2>Unable to connect</h2>
        <p>We couldn't verify your session.</p>
        <button type="button" className="welcome-cta" onClick={checkSession}>Retry</button>
      </div>
    );
  }
  if (!user) return authPage;

  return (
    <div className="app">
      <Sidebar
        user={user}
        chat={chat}
        calls={calls}
        theme={theme}
        onToggleTheme={toggleTheme}
        onSelect={openConversation}
        onNewChat={() => setNewChatOpen(true)}
        onLogout={handleLogout}
        hidden={mobileChatOpen}
      />
      <ChatPanel
        user={user}
        csrfToken={csrfToken}
        chat={chat}
        calls={calls}
        mobileVisible={mobileChatOpen}
        onBack={() => setMobileChatOpen(false)}
        onNewChat={() => setNewChatOpen(true)}
        groupPanelOpen={groupPanelOpen}
        setGroupPanelOpen={setGroupPanelOpen}
      />
      <CallOverlay calls={calls} conversations={chat.conversations} />
      <IncomingCallBanner calls={calls} conversations={chat.conversations} onOpen={openConversation} />
      {newChatOpen && (
        <NewChatDialog csrfToken={csrfToken} onClose={() => setNewChatOpen(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}

export default App;
