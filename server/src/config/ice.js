import env from "./env.js";

const CACHE_MS = 60 * 60 * 1000;
let cached = null;
let expiresAt = 0;

// STUN/TURN servers handed to a browser when it joins a call.
export async function getIceServers() {
    const { domain, apiKey } = env.metered;
    if (!domain || !apiKey) return env.iceServers;
    if (cached && Date.now() < expiresAt) return cached;

    try {
        const response = await fetch(
            `https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
            { signal: AbortSignal.timeout(5000) },
        );
        const servers = await response.json();
        if (!response.ok || !Array.isArray(servers)) throw new Error(`HTTP ${response.status}`);
        cached = servers;
        expiresAt = Date.now() + CACHE_MS;
    } catch (error) {
        console.error("Could not fetch TURN credentials:", error.message);
    }
    return cached ?? env.iceServers;
}
