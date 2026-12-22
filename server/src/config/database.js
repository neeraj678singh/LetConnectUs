
import pg from "pg";
import env from "./env.js";

const { Pool } = pg;

const splitConfigValid = Boolean(
  env.database.host &&
  Number.isInteger(env.database.port) &&
  env.database.port >= 1 &&
  env.database.port <= 65535 &&
  env.database.name &&
  env.database.user &&
  env.database.password
);

if (!env.databaseUrl && !splitConfigValid) {
  throw new Error("Invalid or missing database configuration");
}

const poolConfig = {
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  application_name: "connect-us-api",
};

if (env.databaseUrl) {
  poolConfig.connectionString = env.databaseUrl;
  if (env.nodeEnv === "production") {
    poolConfig.ssl = { rejectUnauthorized: false };
  }
} else {
  poolConfig.host = env.database.host;
  poolConfig.port = env.database.port;
  poolConfig.database = env.database.name;
  poolConfig.user = env.database.user;
  poolConfig.password = env.database.password;
}

export const pool = new Pool(poolConfig);

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error);
});

export async function testDatabaseConnection() {
    const result = await pool.query(`
    SELECT
      current_database() AS database,
      current_user AS database_user,
      NOW() AS server_time
  `);

    return result.rows[0];
}