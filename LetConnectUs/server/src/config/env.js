import dotenv from "dotenv";

dotenv.config();

const env = {
  // Server configuration
  port: Number(process.env.PORT) || 3000,
  frontendOrigin:
    process.env.FRONTEND_ORIGIN || "http://localhost:5173",

  // Backblaze B2 file storage
  b2: {
    endpoint: process.env.B2_ENDPOINT,
    bucket: process.env.B2_BUCKET,
    keyId: process.env.B2_KEY_ID,
    appKey: process.env.B2_APP_KEY,
  },

  // Email configuration
  brevoApiKey: process.env.BREVO_API_KEY,
  emailFrom: process.env.EMAIL_FROM,

  // Database configuration (Render provides DATABASE_URL)
  databaseUrl: process.env.DATABASE_URL,
  database: {
    host: process.env.DB_HOST || "localhost",
    port: Number(process.env.DB_PORT) || 5432,
    name: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },
  nodeEnv: process.env.NODE_ENV || "development",
  cookieSameSite: (process.env.COOKIE_SAMESITE || "lax").toLowerCase(),

  // File uploads
  uploadDir: process.env.UPLOAD_DIR || "uploads",
  maxUploadBytes: (Number(process.env.MAX_UPLOAD_MB) || 25) * 1024 * 1024,

  // WebRTC calls. ICE_SERVERS is a JSON array; add a TURN server for production.
  iceServers: process.env.ICE_SERVERS
    ? JSON.parse(process.env.ICE_SERVERS)
    : [{ urls: "stun:stun.l.google.com:19302" }],
  maxCallParticipants: Number(process.env.MAX_CALL_PARTICIPANTS) || 6,

  // Optional short-lived TURN credentials from metered.ca (used instead of ICE_SERVERS).
  metered: {
    domain: process.env.METERED_DOMAIN, // e.g. yourapp.metered.live
    apiKey: process.env.METERED_API_KEY,
  },

  // Set REDIS_URL to run more than one server instance. Empty = single server.
  redisUrl: process.env.REDIS_URL,

  // Number of proxies in front of the app (used to find the real client IP).
  trustProxy: Number(process.env.TRUST_PROXY ?? 1),

  // Messages, files and call entries older than this many days are deleted. Accounts are kept. 0 = keep forever.
  messageRetentionDays: Number(process.env.MESSAGE_RETENTION_DAYS ?? 15),

  // 32-byte key, base64. Message text is stored encrypted with it (AES-256-GCM).
  messageEncryptionKey: process.env.MESSAGE_ENCRYPTION_KEY,

  // CSRF configuration
  csrfSecret: process.env.CSRF_SECRET,
};

export default env;