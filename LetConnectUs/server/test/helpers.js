import { randomUUID } from "node:crypto";
import { io as connect } from "socket.io-client";

import { pool } from "../src/config/database.js";
import { createServer } from "../src/create-server.js";
import { hashPassword } from "../src/modules/auth/password.service.js";

export const PASSWORD = "Correct-Horse-Battery-9";

export async function startServer() {
    const { server, io } = createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const base = `http://localhost:${server.address().port}`;
    return {
        base,
        async stop() {
            await new Promise((resolve) => io.close(resolve));
            await pool.end();
        },
    };
}

// Inserts an active, verified account directly (email delivery is not part of these tests).
export async function createUser(prefix = "t", { daysOld = 0 } = {}) {
    const username = `${prefix}_${randomUUID().slice(0, 8)}`;
    const hash = await hashPassword(PASSWORD);
    const { rows } = await pool.query(
        `INSERT INTO users (username, display_name, password_hash, status, created_at, updated_at)
         VALUES ($1, $1, $2, 'active', NOW() - ($3 * INTERVAL '1 day'), NOW() - ($3 * INTERVAL '1 day'))
         RETURNING id`,
        [username, hash, daysOld],
    );
    const email = `${username}@example.test`;
    await pool.query(
        "INSERT INTO user_emails (user_id, email, is_primary, verified_at) VALUES ($1, $2, TRUE, NOW())",
        [rows[0].id, email],
    );
    return { id: rows[0].id, username, email };
}

export async function removeUsers(users) {
    const ids = users.map((user) => user.id);
    await pool.query("DELETE FROM sessions WHERE user_id = ANY($1)", [ids]);
    await pool.query("DELETE FROM users WHERE id = ANY($1) AND NOT EXISTS (SELECT 1 FROM conversation_participants WHERE user_id = users.id)", [ids]);
}

// A tiny HTTP client that keeps cookies and handles the CSRF token.
export class Api {
    constructor(base) {
        this.base = base;
        this.cookies = new Map();
        this.csrf = null;
    }

    get cookieHeader() {
        return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    }

    async request(method, path, body, headers = {}) {
        const response = await fetch(`${this.base}/api${path}`, {
            method,
            headers: {
                ...(body && { "content-type": "application/json" }),
                ...(this.cookieHeader && { cookie: this.cookieHeader }),
                ...(method !== "GET" && this.csrf && { "x-csrf-token": this.csrf }),
                ...headers,
            },
            body: body && JSON.stringify(body),
        });
        for (const line of response.headers.getSetCookie()) {
            const [pair] = line.split(";");
            const [name, ...rest] = pair.split("=");
            const value = rest.join("=");
            if (value === "" || /expires=thu, 01 jan 1970/i.test(line)) this.cookies.delete(name);
            else this.cookies.set(name, value);
        }
        const data = await response.json().catch(() => null);
        return { status: response.status, data };
    }

    async refreshCsrf() {
        this.csrf = (await this.request("GET", "/auth/csrf-token")).data.data.csrfToken;
    }

    async login(user, password = PASSWORD) {
        await this.refreshCsrf();
        const result = await this.request("POST", "/auth/login", { identifier: user.username, password });
        if (result.status === 200) this.csrf = result.data.data.csrfToken;
        return result;
    }

    get(path) { return this.request("GET", path); }
    post(path, body = {}) { return this.request("POST", path, body); }

    socket() {
        const socket = connect(this.base, {
            transports: ["websocket"],
            extraHeaders: { cookie: this.cookieHeader },
            reconnection: false,
        });
        const wait = (event, predicate = () => true, ms = 5000) => new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), ms);
            const handler = (payload) => {
                if (!predicate(payload)) return;
                clearTimeout(timer);
                socket.off(event, handler);
                resolve(payload);
            };
            socket.on(event, handler);
        });
        const ready = new Promise((resolve, reject) => {
            socket.once("connect", resolve);
            socket.once("connect_error", reject);
        });
        const ask = (event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));
        return { socket, wait, ready, ask };
    }
}

export async function loggedIn(base, user) {
    const api = new Api(base);
    const result = await api.login(user);
    if (result.status !== 200) throw new Error(`Login failed: ${result.status}`);
    return api;
}
