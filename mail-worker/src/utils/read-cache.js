// Coalesce dashboard refreshes within an isolate. KV shares completed results across isolates.
const pendingByNamespace = new WeakMap();

export async function cachedRead(kv, key, load, ttlSeconds = 1800) {
    let pending = pendingByNamespace.get(kv);
    if (!pending) {
        pending = new Map();
        pendingByNamespace.set(kv, pending);
    }
    if (pending.has(key)) return pending.get(key);
    const task = (async () => {
        const cache = await kv.get(key, { type: 'json' });
        const valid = cache?.version === 1 && Number.isFinite(cache.generatedAt) && cache.data;
        if (valid && Date.now() - cache.generatedAt < ttlSeconds * 1000) {
            return { ...cache, stale: false };
        }
        try {
            const data = await load();
            const result = { version: 1, generatedAt: Date.now(), data };
            await kv.put(key, JSON.stringify(result), { expirationTtl: Math.max(86400, ttlSeconds) });
            return { ...result, stale: false };
        } catch (error) {
            // An existing dashboard can still be viewed while D1 is temporarily unavailable.
            if (valid && Date.now() - cache.generatedAt < 86400000) return { ...cache, stale: true };
            throw error;
        }
    })();
    pending.set(key, task);
    try { return await task; } finally { pending.delete(key); }
}
