import { API_BASE_URL, apiRequest } from "./api.js";

function csrfHeaders(csrfToken) {
  return { "X-CSRF-Token": csrfToken };
}

export function getConversations() {
  return apiRequest("/conversations", { method: "GET" });
}

export function createDirectConversation(userId, csrfToken) {
  return apiRequest("/conversations/direct", {
    method: "POST",
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ userId }),
  });
}

export function createGroupConversation(name, memberIds, csrfToken) {
  return apiRequest("/conversations/groups", {
    method: "POST",
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ name, memberIds }),
  });
}

export function getConversationMessages(conversationId, { beforeId, limit = 50 } = {}) {
  const query = new URLSearchParams({ limit: String(limit), ...(beforeId && { beforeId }) });
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}/messages?${query}`, {
    method: "GET",
  });
}

export function markConversationRead(conversationId, messageId, csrfToken) {
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ messageId }),
  });
}

export function renameGroupConversation(conversationId, name, csrfToken) {
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: "PATCH",
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ name }),
  });
}

export function addGroupMember(conversationId, userId, csrfToken) {
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}/members`, {
    method: "POST",
    headers: csrfHeaders(csrfToken),
    body: JSON.stringify({ userId }),
  });
}

export function removeGroupMember(conversationId, userId, csrfToken) {
  return apiRequest(
    `/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
      headers: csrfHeaders(csrfToken),
    },
  );
}

export function setGroupMemberRole(conversationId, userId, role, csrfToken) {
  return apiRequest(
    `/conversations/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(userId)}/role`,
    {
      method: "PATCH",
      headers: csrfHeaders(csrfToken),
      body: JSON.stringify({ role }),
    },
  );
}

export function transferGroupOwnership(conversationId, userId, csrfToken) {
  return apiRequest(
    `/conversations/${encodeURIComponent(conversationId)}/transfer-ownership`,
    {
      method: "POST",
      headers: csrfHeaders(csrfToken),
      body: JSON.stringify({ userId }),
    },
  );
}

export function leaveGroup(conversationId, csrfToken) {
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}/leave`, {
    method: "POST",
    headers: csrfHeaders(csrfToken),
  });
}

export function deleteGroup(conversationId, csrfToken) {
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: "DELETE",
    headers: csrfHeaders(csrfToken),
  });
}

export function searchUsers(query) {
  const params = new URLSearchParams({ q: query });
  return apiRequest(`/users/search?${params.toString()}`, { method: "GET" });
}

export const MAX_UPLOAD_MB = 25;

export function attachmentUrl(conversationId, messageId) {
  return `${API_BASE_URL}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/attachment`;
}

export function uploadAttachment(conversationId, file, { clientMessageId, caption }, csrfToken) {
  const meta = { clientMessageId, caption, name: file.name.slice(-200) };
  return apiRequest(`/conversations/${encodeURIComponent(conversationId)}/attachments`, {
    method: "POST",
    headers: {
      ...csrfHeaders(csrfToken),
      "Content-Type": "application/octet-stream",
      "X-File-Meta": encodeURIComponent(JSON.stringify(meta)),
    },
    body: file,
  });
}
