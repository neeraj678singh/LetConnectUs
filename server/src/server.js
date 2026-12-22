
import { createServer } from "./create-server.js";
import env from "./config/env.js";
import { redis, subscriber } from "./config/redis.js";
import { pool, testDatabaseConnection } from "./config/database.js";
import { startCallMaintenance } from "./sockets/calls.js";
import { startRetentionJob } from "./modules/retention/retention.service.js";
import { whenIdle } from "./sockets/call-store.js";

const { server, io } = createServer();

let isShuttingDown = false;

async function gracefulShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`${signal} received. Starting graceful shutdown...`);

    try {
        await new Promise((resolve) => io.close(resolve)); // also closes the HTTP server
        await whenIdle(); // let call cleanup from those disconnects finish
        await Promise.all([redis?.quit(), subscriber?.quit()]);
        await pool.end();
        console.log("Graceful shutdown completed.");
        process.exit(0);
    } catch (error) {
        console.error("Shutdown failed:", error);
        process.exit(1);
    }
}

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

async function startServer() {
    try {
        const database = await testDatabaseConnection();
        console.log("PostgreSQL connected successfully:", {
            database: database.database,
            user: database.database_user,
        });

        await startCallMaintenance();

        startRetentionJob();

        server.listen(env.port, () => {
            console.log(`Server running on port ${env.port}`);
        });
    } catch (error) {
        console.error("Server startup failed:", error.message);
        process.exit(1);
    }
}

startServer();
