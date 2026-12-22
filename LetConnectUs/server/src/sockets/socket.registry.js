// Everything is addressed through Socket.IO rooms, so with the Redis adapter
// these work across all server instances.
let io = null;

export function bindSocketServer(server) {
    io = server;
}

const userRoom = (userId) => `user:${userId}`;
const sessionRoom = (sessionId) => `session:${sessionId}`;
const conversationRoom = (conversationId) => `conversation:${conversationId}`;

export function registerSocket(socket) {
    socket.join([userRoom(socket.data.auth.userId), sessionRoom(socket.data.auth.sessionId)]);
}

// Reaches every tab and device of one user.
export function emitToUser(userId, eventName, payload) {
    io?.to(userRoom(userId)).emit(eventName, payload);
}

export function emitToSocket(socketId, eventName, payload) {
    io?.to(socketId).emit(eventName, payload);
}

export function disconnectSessionSockets(sessionId) {
    io?.in(sessionRoom(sessionId)).disconnectSockets(true);
}

export function disconnectUserSockets(userId) {
    io?.in(userRoom(userId)).disconnectSockets(true);
}

export function removeUserFromConversationSockets(userId, conversationId) {
    io?.in(userRoom(userId)).socketsLeave(conversationRoom(conversationId));
}

export function removeUsersFromConversationSockets(userIds, conversationId) {
    for (const userId of userIds) {
        removeUserFromConversationSockets(userId, conversationId);
    }
}
