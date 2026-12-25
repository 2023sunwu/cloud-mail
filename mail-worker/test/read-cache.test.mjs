import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedRead } from '../src/utils/read-cache.js';

function namespace(seed = null) {
    const values = new Map(seed ? [['stats', JSON.stringify(seed)]] : []);
    return { reads: 0, writes: 0,
        async get(key) { this.reads++; return values.has(key) ? JSON.parse(values.get(key)) : null; },
        async put(key, value, options) { this.writes++; assert(options.expirationTtl >= 60); values.set(key, value); }
    };
}

test('concurrent dashboard opens share one database query; subsequent opens use KV', async () => {
    const kv = namespace(); let calls = 0;
    const load = async () => { calls++; await new Promise(resolve => setTimeout(resolve, 10)); return { total: 123 }; };
    const responses = await Promise.all(Array.from({ length: 30 }, () => cachedRead(kv, 'stats', load)));
    assert.equal(calls, 1); assert.equal(kv.writes, 1);
    assert(responses.every(response => response.data.total === 123 && !response.stale));
    await cachedRead(kv, 'stats', load); assert.equal(calls, 1);
});

test('expired data refreshes rather than remaining cached forever', async () => {
    const kv = namespace({ version: 1, generatedAt: Date.now() - 3600000, data: { total: 1 } });
    const result = await cachedRead(kv, 'stats', async () => ({ total: 2 }));
    assert.equal(result.data.total, 2); assert.equal(result.stale, false); assert.equal(kv.writes, 1);
});

test('temporary D1 failure can serve a dated previous snapshot, never an indefinitely old one', async () => {
    const load = async () => { throw Error('D1 unavailable'); };
    const recent = namespace({ version: 1, generatedAt: Date.now() - 3600000, data: { total: 1 } });
    assert.equal((await cachedRead(recent, 'stats', load)).stale, true);
    const old = namespace({ version: 1, generatedAt: Date.now() - 90000000, data: { total: 1 } });
    await assert.rejects(cachedRead(old, 'stats', load), /D1 unavailable/);
});

test('failures do not leave refresh locks and bindings never share cached data', async () => {
    const a = namespace(), b = namespace();
    await assert.rejects(cachedRead(a, 'stats', async () => { throw Error('failed'); }));
    const [one, two] = await Promise.all([
        cachedRead(a, 'stats', async () => ({ tenant: 'a' })),
        cachedRead(b, 'stats', async () => ({ tenant: 'b' }))
    ]);
    assert.equal(one.data.tenant, 'a'); assert.equal(two.data.tenant, 'b');
});
