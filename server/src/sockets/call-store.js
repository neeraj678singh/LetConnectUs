// Live call state: in memory for one server, in Redis when several servers run.
// All changes go through withCalls(), which runs them one at a time.
import { randomUUID } from "node:crypto";
import { redis } from "../config/redis.js";

export const INSTANCE_ID = randomUUID();

const CALLS_KEY = "calls";
const LOCK_KEY = "calls:lock";
const instanceKey = (id) => `instance:${id}`;
const RELEASE_LOCK = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end return 0`;

const memory = new Map(); // callId -> JSON string
let queue = Promise.resolve();

const parse = (entries) => new Map(entries.map(([id, json]) => [id, JSON.parse(json)]));

export async function readCalls() {
    return parse(redis ? Object.entries(await redis.hGetAll(CALLS_KEY)) : [...memory]);
}

export async function readCall(callId) {
    if (typeof callId !== "string") return null;
    const json = redis ? await redis.hGet(CALLS_KEY, callId) : memory.get(callId);
    return json ? JSON.parse(json) : null;
}

export async function hasCalls() {
    return redis ? (await redis.hLen(CALLS_KEY)) > 0 : memory.size > 0;
}

async function acquireLock() {
    const token = randomUUID();
    for (let attempt = 0; attempt < 200; attempt += 1) {
        if (await redis.set(LOCK_KEY, token, { NX: true, PX: 5000 })) return token;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("Could not lock call state");
}

// `work` receives a Map of calls, may change it, and must not await.
async function run(work) {
    const token = redis ? await acquireLock() : null;
    try {
        const before = redis ? await redis.hGetAll(CALLS_KEY) : Object.fromEntries(memory);
        const calls = parse(Object.entries(before));
        const result = work(calls);

        for (const id of Object.keys(before)) {
            if (calls.has(id)) continue;
            if (redis) await redis.hDel(CALLS_KEY, id);
            else memory.delete(id);
        }
        for (const [id, call] of calls) {
            const json = JSON.stringify(call);
            if (json === before[id]) continue;
            if (redis) await redis.hSet(CALLS_KEY, id, json);
            else memory.set(id, json);
        }
        return result;
    } finally {
        if (token) await redis.eval(RELEASE_LOCK, { keys: [LOCK_KEY], arguments: [token] });
    }
}

export function withCalls(work) {
    const result = queue.then(() => run(work));
    queue = result.catch(() => {});
    return result;
}

export const whenIdle = () => queue;

// Each server says "I am alive" so calls left by a crashed server get cleaned up.
export async function heartbeat() {
    if (redis) await redis.set(instanceKey(INSTANCE_ID), "1", { EX: 90 });
}

export async function deadInstances(ids) {
    const others = [...new Set(ids)].filter((id) => id !== INSTANCE_ID);
    if (!redis || others.length === 0) return new Set();
    const values = await redis.mGet(others.map(instanceKey));
    return new Set(others.filter((_, index) => values[index] === null));
}
