// Optional Redis. Without REDIS_URL everything stays in this process's memory.
import { createClient } from "redis";
import env from "./env.js";

let redis = null;
let subscriber = null; // pub/sub needs its own connection

if (env.redisUrl) {
    redis = createClient({ url: env.redisUrl });
    subscriber = redis.duplicate();
    for (const client of [redis, subscriber]) {
        client.on("error", (error) => console.error("Redis error:", error.message));
    }
    await Promise.all([redis.connect(), subscriber.connect()]);
    console.log("Redis connected");
}

export { redis, subscriber };
