import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_BASE_URL } from "../services/api.js";
import {
  getConversationMessages,
  getConversations,
  markConversationRead,
  uploadAttachment,
  MAX_UPLOAD_MB,
} from "../services/messaging.service.js";
import { emitWithAck, socket } from "../socket.js";
import { normalizeConversation, normalizeMessage, previewText } from "../utils/chat.js";

const PAGE_SIZE = 50;

// Conversations, messages and everything that arrives over the socket.
export function useChat(user, csrfToken) {
  const [backendStatus, setBackendStatus] = useState("connecting");
  const [socketConnected, setSocketConnected] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [pageError, setPageError] = useState("");
  const [sending, setSending] = useState(false);

  const activeIdRef = useRef(activeId);
  const joinedConversationIdRef = useRef(null);
  const csrfTokenRef = useRef(csrfToken);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    csrfTokenRef.current = csrfToken;
  }, [csrfToken]);

  const clearJoinedRoom = useCallback((conversationId = null) => {
    if (conversationId && joinedConversationIdRef.current !== conversationId) return;
    joinedConversationIdRef.current = null;
  }, []);

  const joinConversationRoom = useCallback(async (conversationId) => {
    const result = await emitWithAck("join_conversation", { conversationId });
    if (result?.ok && result.conversationId === conversationId && activeIdRef.current === conversationId) {
      joinedConversationIdRef.current = conversationId;
      return true;
    }
    if (activeIdRef.current === conversationId) {
      clearJoinedRoom(conversationId);
      setPageError(result?.error || "Could not join this conversation.");
    }
    return false;
  }, [clearJoinedRoom]);

  useEffect(() => {
    if (user) return;
    activeIdRef.current = null;
    setActiveId(null);
    setMessages([]);
    setLoadingMessages(false);
    setPageError("");
  }, [user]);

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeId) || null,
    [conversations, activeId],
  );

  const mergeConversationMessages = useCallback((conversationId, rows) => {
    const loaded = rows.map((row) => normalizeMessage(row, user.id));
    setMessages((previous) => {
      if (activeIdRef.current !== conversationId) return previous;
      const combined = new Map(loaded.map((item) => [item.id, item]));
      for (const item of previous) {
        if (item.conversationId === conversationId) {
          combined.set(item.id, item);
        }
      }
      return [...combined.values()].sort(
        (first, second) => new Date(first.createdAt) - new Date(second.createdAt),
      );
    });
  }, [user]);

  const refreshConversations = useCallback(async (preferredId = null) => {
    setLoadingConversations(true);
    setPageError("");
    try {
      const response = await getConversations();
      const rows = response?.data?.conversations || [];
      const normalized = rows.map((row) => normalizeConversation(row, user.id));
      setConversations(normalized);
      const nextId = preferredId && normalized.some((item) => item.id === preferredId)
        ? preferredId
        : activeIdRef.current && normalized.some((item) => item.id === activeIdRef.current)
          ? activeIdRef.current
          : null;
      setActiveId(nextId);
    } catch (error) {
      setPageError(error.message || "Could not load conversations.");
    } finally {
      setLoadingConversations(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    let mounted = true;
    async function checkBackend() {
      try {
        const response = await fetch(`${API_BASE_URL}/health`, {
          credentials: "include",
        });
        if (!response.ok) throw new Error("Backend unavailable");
        if (mounted) setBackendStatus("connected");
      } catch {
        if (mounted) setBackendStatus("disconnected");
      }
    }
    checkBackend();
    refreshConversations();

    function handleConnect() {
      setSocketConnected(true);
    }
    function handleDisconnect() {
      setSocketConnected(false);
      clearJoinedRoom();
    }
    function handleConversationUpdated() {
      refreshConversations();
    }
    function handleNewMessage(data) {
      if (!data?.id || !data?.conversation_id) return;
      const incoming = normalizeMessage(data, user.id);
      setMessages((previous) => {
        if (activeIdRef.current !== data.conversation_id) return previous;
        if (previous.some((item) => item.id === incoming.id)) return previous;
        return [...previous, incoming];
      });
      setConversations((previous) => previous.map((conversation) => {
        if (conversation.id !== data.conversation_id) return conversation;
        return {
          ...conversation,
          lastMessage: previewText(data.content, data.message_type, Boolean(data.deleted_at), user.id, data.sender_id === user.id),
          lastMessageAt: data.created_at,
          lastMessageSenderId: data.sender_id,
        };
      }));
      if (data.sender_id !== user.id && activeIdRef.current !== data.conversation_id) {
        refreshConversations();
      }
      if (data.sender_id !== user.id) {
        socket.emit("message_delivered", {
          conversationId: data.conversation_id,
          messageId: data.id,
        }, (result) => {
          if (result && !result.ok) console.error("Delivery receipt failed:", result.error);
        });
        if (activeIdRef.current === data.conversation_id) {
          (async () => {
            let result = await emitWithAck("mark_read", {
              conversationId: data.conversation_id,
              messageId: data.id,
            });
            if (result?.code === "JOIN_REQUIRED") {
              const joined = await joinConversationRoom(data.conversation_id);
              if (joined) {
                result = await emitWithAck("mark_read", {
                  conversationId: data.conversation_id,
                  messageId: data.id,
                });
              }
            }
            if (!result?.ok) {
              try {
                const response = await markConversationRead(
                  data.conversation_id,
                  data.id,
                  csrfTokenRef.current,
                );
                if (!response?.success) return;
              } catch (error) {
                console.error("REST read receipt failed:", error);
                return;
              }
            }
            setConversations((previous) => previous.map((conversation) =>
              conversation.id === data.conversation_id
                ? { ...conversation, unreadCount: 0 }
                : conversation,
            ));
          })();
        }
      }
    }
    function handleReceiptUpdated(data) {
      if (data?.conversationId !== activeIdRef.current) return;
      setMessages((previous) => previous.map((item) => item.id === data.messageId
        ? {
          ...item,
          receipts: item.receipts.map((receipt) => receipt.userId === data.userId
            // A late "delivered" event must not undo "read".
            ? { ...receipt, deliveredAt: data.deliveredAt, readAt: data.readAt || receipt.readAt }
            : receipt),
        }
        : item,
      ));
    }

    function handleConversationRead({ conversationId, userId, messageIds, readAt }) {
      if (userId === user.id) {
        // Read in another tab or device: clear the badge here too.
        setConversations((previous) => previous.map((conversation) =>
          conversation.id === conversationId ? { ...conversation, unreadCount: 0 } : conversation,
        ));
        return;
      }
      if (conversationId !== activeIdRef.current) return;
      const read = new Set(messageIds);
      setMessages((previous) => previous.map((item) => (read.has(item.id)
        ? {
          ...item,
          receipts: item.receipts.map((receipt) => (receipt.userId === userId
            ? { ...receipt, deliveredAt: receipt.deliveredAt || readAt, readAt }
            : receipt)),
        }
        : item)));
    }

    socket.on("connect", handleConnect);
    socket.on("conversation_read", handleConversationRead);
    socket.on("disconnect", handleDisconnect);
    socket.on("conversation_updated", handleConversationUpdated);
    socket.on("new_message", handleNewMessage);
    socket.on("message_receipt_updated", handleReceiptUpdated);
    socket.connect();

    return () => {
      mounted = false;
      socket.off("connect", handleConnect);
      socket.off("conversation_read", handleConversationRead);
      socket.off("disconnect", handleDisconnect);
      socket.off("conversation_updated", handleConversationUpdated);
      socket.off("new_message", handleNewMessage);
      socket.off("message_receipt_updated", handleReceiptUpdated);
      socket.disconnect();
    };
  }, [user, refreshConversations, clearJoinedRoom, joinConversationRoom]);

  useEffect(() => {
    if (!user || !activeId) {
      clearJoinedRoom();
      return undefined;
    }
    let cancelled = false;
    const conversationId = activeId;
    async function joinActiveRoom() {
      if (!socketConnected || !socket.connected) return;
      const joined = await joinConversationRoom(conversationId);
      if (cancelled || !joined) return;
    }
    joinActiveRoom();
    return () => {
      cancelled = true;
      if (socket.connected && joinedConversationIdRef.current === conversationId) {
        socket.emit("leave_conversation", { conversationId });
      }
      clearJoinedRoom(conversationId);
    };
  }, [user, activeId, socketConnected, joinConversationRoom, clearJoinedRoom]);

  useEffect(() => {
    if (!user || !activeId) {
      setMessages([]);
      setLoadingMessages(false);
      return undefined;
    }
    let cancelled = false;
    setMessages([]);
    setHasOlder(false);
    setLoadingOlder(false);
    setLoadingMessages(true);
    setPageError("");
    async function loadConversation() {
      try {
        const response = await getConversationMessages(activeId);
        if (cancelled) return;
        const rows = response?.data?.messages || [];
        setHasOlder(rows.length === PAGE_SIZE);
        mergeConversationMessages(activeId, rows);
        const inRoom = joinedConversationIdRef.current === activeId && socket.connected;
        if (inRoom) {
          const undelivered = rows.filter(
            (row) => row.sender_id !== user.id && !row.my_delivered_at,
          );
          for (const row of undelivered) {
            socket.emit("message_delivered", {
              conversationId: activeId,
              messageId: row.id,
            }, (result) => {
              if (result && !result.ok) {
                console.error("Delivery receipt failed:", result.error);
              }
            });
          }
        }
        const loaded = rows.map((row) => normalizeMessage(row, user.id));
        const watermark = loaded.length ? loaded[loaded.length - 1] : null;
        if (watermark) {
          let readSucceeded = false;
          if (joinedConversationIdRef.current === activeId && socket.connected) {
            const readResult = await emitWithAck("mark_read", {
              conversationId: activeId,
              messageId: watermark.id,
            });
            readSucceeded = Boolean(readResult?.ok);
          }
          if (!readSucceeded) {
            const readResponse = await markConversationRead(
              activeId,
              watermark.id,
              csrfTokenRef.current,
            );
            readSucceeded = Boolean(readResponse?.success);
          }
          if (cancelled) return;
          if (readSucceeded) {
            setConversations((previous) => previous.map((conversation) =>
              conversation.id === activeId
                ? { ...conversation, unreadCount: 0 }
                : conversation,
            ));
          }
        }
      } catch (error) {
        if (!cancelled) {
          setPageError(error.message || "Could not load this conversation.");
        }
      } finally {
        if (!cancelled) setLoadingMessages(false);
      }
    }
    loadConversation();
    return () => {
      cancelled = true;
    };
  }, [user, activeId, mergeConversationMessages]);

  // Both return true when sent, so the composer knows to clear itself.
  async function sendText(text) {
    const content = text.trim();
    if (!content || !activeConversation || sending) return false;
    setSending(true);
    const payload = {
      conversationId: activeConversation.id,
      clientMessageId: crypto.randomUUID(),
      content,
    };
    try {
      if (joinedConversationIdRef.current !== activeConversation.id) {
        const joined = await joinConversationRoom(activeConversation.id);
        if (!joined) return false;
      }
      let response = await emitWithAck("send_message", payload);
      if (response?.code === "JOIN_REQUIRED") {
        clearJoinedRoom(activeConversation.id);
        const joined = await joinConversationRoom(activeConversation.id);
        if (!joined) return false;
        response = await emitWithAck("send_message", payload);
      }
      if (!response?.ok) {
        setPageError(response?.error || "The message could not be sent.");
        return false;
      }
      setPageError("");
      const saved = normalizeMessage(response.message, user.id);
      setMessages((previous) => previous.some((item) => item.id === saved.id)
        ? previous
        : [...previous, saved],
      );
      setConversations((previous) => previous.map((conversation) =>
        conversation.id === activeConversation.id
          ? {
            ...conversation,
            lastMessage: saved.text,
            lastMessageAt: saved.createdAt,
            lastMessageSenderId: user.id,
          }
          : conversation,
      ));
      return true;
    } finally {
      setSending(false);
    }
  }

  async function sendFile(file, caption) {
    if (!file || !activeConversation || sending) return false;
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setPageError(`Files can be up to ${MAX_UPLOAD_MB} MB.`);
      return false;
    }
    setSending(true);
    setPageError("");
    const conversationId = activeConversation.id;
    try {
      const response = await uploadAttachment(
        conversationId,
        file,
        { clientMessageId: crypto.randomUUID(), caption: caption.trim().slice(0, 1000) },
        csrfToken,
      );
      const saved = normalizeMessage(response.data.message, user.id);
      setMessages((previous) => (
        activeIdRef.current !== conversationId || previous.some((item) => item.id === saved.id)
          ? previous
          : [...previous, saved]
      ));
      await refreshConversations();
      return true;
    } catch (error) {
      setPageError(error.message || "The file could not be sent.");
      return false;
    } finally {
      setSending(false);
    }
  }

  async function loadOlder() {
    const conversationId = activeId;
    const oldest = messages[0];
    if (!conversationId || !oldest || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const response = await getConversationMessages(conversationId, { beforeId: oldest.id });
      if (activeIdRef.current !== conversationId) return;
      const rows = response?.data?.messages || [];
      mergeConversationMessages(conversationId, rows);
      setHasOlder(rows.length === PAGE_SIZE);
    } catch (error) {
      setPageError(error.message || "Could not load older messages.");
    } finally {
      setLoadingOlder(false);
    }
  }

  return {
    backendStatus, socketConnected, conversations, activeConversation, activeId, setActiveId,
    messages, hasOlder, loadingOlder, loadOlder, loadingConversations, loadingMessages,
    pageError, setPageError, sending, sendText, sendFile, refreshConversations,
  };
}
