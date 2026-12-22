import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";

import errorHandler from "./middleware/errorHandler.js";
import env from "./config/env.js";

import healthRouter from "./routes/health.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import accountRoutes from "./modules/account/account.routes.js";
import messagingRoutes from "./modules/messaging/messaging.routes.js";
import usersRoutes from "./modules/users/users.routes.js";

import {
    establishCsrfContext,
    doubleCsrfProtection,
} from "./middleware/csrf.middleware.js";
import { apiLimiter } from "./middleware/rate-limit.js";

const app = express();

app.set("trust proxy", env.trustProxy);

// Security headers. Attachments are loaded by the frontend from another origin.
app.use(helmet({
    crossOriginResourcePolicy: {
        policy: env.cookieSameSite === "none" ? "cross-origin" : "same-site",
    },
}));

app.use(cors({
    origin: env.frontendOrigin,
    credentials: true,
}));

app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.use("/api", apiLimiter);
// Messages and account data must never be kept by a browser or proxy cache.
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
app.use("/api", establishCsrfContext);
app.use("/api", doubleCsrfProtection);

app.use((req, res, next) => {
    if (env.nodeEnv !== "test") console.log(`${req.method} ${req.path}`);
    next();
});

app.use("/api/auth", authRoutes);
app.use("/api/health", healthRouter);
app.use("/api/account", accountRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/conversations", messagingRoutes);

app.use((req, res) => {
    res.status(404).json({
        success: false,
        code: "ROUTE_NOT_FOUND",
        message: "Route not found",
    });
});

app.use(errorHandler);

export default app;
