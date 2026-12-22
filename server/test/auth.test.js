import test, { after, before } from "node:test";
import assert from "node:assert/strict";

import { pool } from "../src/config/database.js";
import { generateVerificationToken, hashToken } from "../src/modules/auth/token.service.js";
import { Api, PASSWORD, createUser, loggedIn, removeUsers, startServer } from "./helpers.js";

let app;
let user;

before(async () => {
    app = await startServer();
    user = await createUser("auth");
});
after(async () => {
    await removeUsers([user]);
    await app.stop();
});

test("protected routes need a login", async () => {
    assert.equal((await new Api(app.base).get("/account/me")).status, 401);
});

test("security headers are set", async () => {
    const response = await fetch(`${app.base}/api/health`);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-powered-by"), null);
});

test("a POST without a CSRF token is refused", async () => {
    const api = new Api(app.base);
    const result = await api.post("/auth/login", { identifier: user.username, password: PASSWORD });
    assert.equal(result.status, 403);
});

test("wrong password is rejected, right password logs in", async () => {
    assert.equal((await new Api(app.base).login(user, "wrong-password-123")).status, 401);
    const api = await loggedIn(app.base, user);
    assert.equal((await api.get("/account/me")).data.data.user.username, user.username);
});

test("password reset works once and signs out other sessions", async () => {
    const before = await loggedIn(app.base, user);
    const anonymous = new Api(app.base);
    await anonymous.refreshCsrf();

    // The answer must not reveal whether the address has an account.
    const known = await anonymous.post("/auth/forgot-password", { email: user.email });
    const unknown = await anonymous.post("/auth/forgot-password", { email: "nobody@example.test" });
    assert.equal(known.status, 200);
    assert.deepEqual(known.data, unknown.data);

    // Mails are not sent in tests, so plant a token whose value we know.
    const token = generateVerificationToken();
    await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, NOW() + INTERVAL '30 minutes')`,
        [user.id, hashToken(token)],
    );

    const newPassword = "A-brand-new-password-42";
    assert.equal((await anonymous.post("/auth/reset-password", { token, password: newPassword })).status, 200);
    assert.equal((await anonymous.post("/auth/reset-password", { token, password: newPassword })).status, 400, "token works once");
    assert.equal((await before.get("/account/me")).status, 401, "old session is revoked");
    assert.equal((await new Api(app.base).login(user, newPassword)).status, 200);
    assert.equal((await new Api(app.base).login(user)).status, 401, "old password no longer works");
});

test("an expired reset token is refused", async () => {
    const token = generateVerificationToken();
    await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, created_at, expires_at)
         VALUES ($1, $2, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour')`,
        [user.id, hashToken(token)],
    );
    const api = new Api(app.base);
    await api.refreshCsrf();
    assert.equal((await api.post("/auth/reset-password", { token, password: PASSWORD })).status, 400);
});

test("resending verification only works for pending accounts", async () => {
    const pending = await createUser("pend");
    await pool.query("UPDATE users SET status = 'pending_verification' WHERE id = $1", [pending.id]);
    const api = new Api(app.base);
    await api.refreshCsrf();
    assert.equal((await api.post("/auth/resend-verification", { email: pending.email })).status, 200);
    const { rowCount } = await pool.query(
        `SELECT 1 FROM email_verification_tokens t JOIN user_emails e ON e.id = t.user_email_id
         WHERE e.user_id = $1 AND t.consumed_at IS NULL`,
        [pending.id],
    );
    assert.equal(rowCount, 1);
    await pool.query("DELETE FROM users WHERE id = $1", [pending.id]);
});

test("repeated failed logins are rate limited", async () => {
    const api = new Api(app.base);
    await api.refreshCsrf();
    let last;
    for (let attempt = 0; attempt < 12; attempt += 1) {
        last = await api.post("/auth/login", { identifier: user.username, password: "wrong-password-123" });
    }
    assert.equal(last.status, 429);
    assert.equal(last.data.code, "RATE_LIMITED");
});
