// Runs before every test file. Tests use their own database and never your real one.
const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) {
    console.error("Set TEST_DATABASE_URL to a database whose name contains 'test' (see test/README.md).");
    process.exit(1);
}
for (const name of ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_PASSWORD", "REDIS_URL", "METERED_API_KEY"]) {
    delete process.env[name];
}
Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: url,
    CSRF_SECRET: "test_secret_test_secret_test_secret_123",
    MESSAGE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    FRONTEND_ORIGIN: "http://localhost:5173",
    // The storage client is created but never contacted by these tests.
    B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com",
    B2_BUCKET: "test",
    B2_KEY_ID: "test",
    B2_APP_KEY: "test",
});
