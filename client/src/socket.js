import { io } from "socket.io-client";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:3000/api";
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL
  || API_BASE_URL.replace(/\/api\/?$/, "")
  || "http://localhost:3000";

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  withCredentials: true,
  transports: ["websocket", "polling"],
});

export function emitWithAck(eventName, payload, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, code: "NOT_CONNECTED", error: "Socket is not connected" });
      return;
    }

    socket.timeout(timeoutMs).emit(eventName, payload, (timeoutError, result) => {
      if (timeoutError) {
        resolve({
          ok: false,
          code: "TIMEOUT",
          error: "The server did not acknowledge the request",
        });
        return;
      }
      resolve(result || { ok: false, error: "Empty acknowledgment" });
    });
  });
}
