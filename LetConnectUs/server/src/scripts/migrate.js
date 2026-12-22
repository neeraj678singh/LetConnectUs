
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { pool } from "../config/database.js";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

const migrationsDirectory = path.resolve(
    currentDirectory,
    "../../migrations"
);

// A fixed lock ID prevents two migration processes
// from applying migrations simultaneously.
const MIGRATION_LOCK_ID = 74012026;

async function runMigrations() {
    const client = await pool.connect();
    let lockAcquired = false;

    try {
        await client.query(
            "SELECT pg_advisory_lock($1)",
            [MIGRATION_LOCK_ID]
        );

        lockAcquired = true;

        const files = await fs.readdir(migrationsDirectory);

        const migrationFiles = files
            .filter((file) => /^\d{3}_[a-z0-9_]+\.sql$/.test(file))
            .sort();

        const seenVersions = new Set();

        for (const file of migrationFiles) {
            const version = file.replace(/\.sql$/, "");

            if (seenVersions.has(version)) {
                throw new Error(`Duplicate migration version: ${version}`);
            }

            seenVersions.add(version);
        }

        for (const file of migrationFiles) {
            const version = file.replace(/\.sql$/, "");

            // On an empty database the tracking table does not exist until 000 runs.
            const tracking = await client.query("SELECT to_regclass('schema_migrations') AS name");
            const alreadyApplied = tracking.rows[0].name
                ? await client.query("SELECT 1 FROM schema_migrations WHERE version = $1", [version])
                : { rowCount: 0 };

            if (alreadyApplied.rowCount > 0) {
                console.log(`Skipping ${version}`);
                continue;
            }

            const filePath = path.join(migrationsDirectory, file);
            const sql = await fs.readFile(filePath, "utf8");

            console.log(`Applying ${version}...`);

            await client.query("BEGIN");

            try {
                await client.query(sql);

                await client.query(
                    `INSERT INTO schema_migrations (version)
           VALUES ($1)`,
                    [version]
                );

                await client.query("COMMIT");

                console.log(`Applied ${version}`);
            } catch (error) {
                await client.query("ROLLBACK");
                console.error("Full PostgreSQL error:", error);
                console.error("Error properties:", {
                    message: error.message,
                    position: error.position,
                    internalPosition: error.internalPosition,
                    internalQuery: error.internalQuery,
                    where: error.where,
                    file: error.file,
                    line: error.line,
                    routine: error.routine,
                });
                throw error;
            }
        }

        console.log("Migration process completed.");
    } finally {
        if (lockAcquired) {
            await client.query(
                "SELECT pg_advisory_unlock($1)",
                [MIGRATION_LOCK_ID]
            );
        }

        client.release();
    }
}

try {
    await runMigrations();
} catch (error) {
    console.error("Migration failed:", error.message);
    console.error("Error position:", error.position);
    console.error("Internal position:", error.internalPosition);
    console.error("Where:", error.where);
    console.error("Detail:", error.detail);
    process.exitCode = 1;
} finally {
    await pool.end();
}
