import http from "node:http";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";

import initializeSocket from "./sockets/index.js";
import app from "./app.js";
import env from "./config/env.js";
import { redis, subscriber } from "./config/redis.js";
import { bindSocketServer } from "./sockets/socket.registry.js";

// The HTTP + Socket.IO server, not yet listening. Shared by server.js and the tests.
export function createServer() {
  const server = http.createServer(app);

  const io = new Server(server, {
      cors: {
          origin: env.frontendOrigin,
          methods: ["GET", "POST"],
          credentials: true,
      },
      // Socket.IO CORS does not by itself enforce the browser WebSocket Origin.
      allowRequest: (request, callback) => {
          const origin = request.headers.origin;
          if (!origin || origin === env.frontendOrigin) {
              return callback(null, true);
          }
          return callback("Origin not allowed", false);
      },
  });

  // With Redis, an emit on one server reaches sockets connected to any server.
  if (redis) io.adapter(createAdapter(redis, subscriber));
  bindSocketServer(io);
  initializeSocket(io);

  return { server, io };
}
