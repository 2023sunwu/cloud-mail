const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dayjs = require('dayjs');
dayjs.extend(require('dayjs/plugin/utc'));
dayjs.extend(require('dayjs/plugin/timezone'));
const source = fs.readFileSync(path.join(__dirname, '../src/service/analysis-service.js'), 'utf8')
    .replace(/^import .*;?\r?\n/gm, '').replace(/export default\s+analysisService;?/, 'return analysisService;');
class BizError extends Error { constructor(message, code) { super(message); this.code = code; } }
async function fixture(enabled = undefined) {
    const { cachedRead } = await import('../src/utils/read-cache.js');
    const values = new Map(), reads = { summary: 0, names: 0, history: 0 };
    let unavailable = false;
    const touch = type => { reads[type]++; if (unavailable) throw Error('D1 unavailable'); };
    const dao = { numberCount: async () => { touch('summary'); return { receiveTotal: 123 }; } };
    for (const method of ['userDayCount', 'receiveDayCount', 'sendDayCount']) dao[method] = async () => { touch('history'); return []; };
    const orm = () => ({ select() { return this; }, from() { return this; }, where() { return this; },
        groupBy() { return this; }, orderBy() { return this; }, async limit() { touch('names'); return [{ name: 'sender', total: 123 }]; } });
    const c = { env: { analysis_cache: enabled, kv: {
        async get(key, options) { const value = values.get(key); return value == null ? null : options?.type === 'json' ? JSON.parse(value) : value; },
        async put(key, value) { values.set(key, value); }
    } } };
    const service = new Function('analysisDao', 'orm', 'email', 'desc', 'count', 'eq', 'and', 'ne', 'isNotNull',
        'emailConst', 'kvConst', 'dayjs', 'toUtc', 'cachedRead', 'BizError', source)(dao, orm, {}, ...Array(6).fill(() => null),
        { type: { RECEIVE: 0 } }, { ANALYSIS_ECHARTS: 'stats:', SEND_DAY_COUNT: 'sent:' }, dayjs, () => dayjs.utc(), cachedRead, BizError);
    return { service, c, values, reads, fail() { unavailable = true; } };
}

test('repeat/concurrent dashboards and different timezones share expensive global statistics', async () => {
    const f = await fixture();
    const responses = await Promise.all(Array.from({ length: 15 }, () => f.service.echarts(f.c, { timeZone: 'UTC' })));
    assert(responses.every(r => r.numberCount.receiveTotal === 123));
    assert.deepEqual(f.reads, { summary: 1, names: 1, history: 3 });
    await f.service.echarts(f.c, { timeZone: 'Asia/Shanghai' });
    assert.deepEqual(f.reads, { summary: 1, names: 1, history: 6 });
    for (const [key, value] of f.values) {
        if (!key.includes(':history:') && !key.endsWith(':summary')) {
            const data = JSON.parse(value); data.generatedAt -= 3600000; f.values.set(key, JSON.stringify(data));
        }
    }
    await f.service.echarts(f.c, { timeZone: 'UTC' });
    assert.deepEqual(f.reads, { summary: 1, names: 1, history: 6 });
});

test('invalid timezones do not query D1, and explicit cache opt-out still works', async () => {
    const f = await fixture(false);
    await assert.rejects(f.service.echarts(f.c, { timeZone: 'invalid-zone' }), e => e.code === 400);
    assert.equal(f.reads.summary, 0);
    await f.service.echarts(f.c, { timeZone: 'UTC' }); await f.service.echarts(f.c, { timeZone: 'UTC' });
    assert.deepEqual(f.reads, { summary: 2, names: 2, history: 6 });
});

test('fallback from an expired summary remains visibly marked as stale', async () => {
    const f = await fixture(); await f.service.echarts(f.c, { timeZone: 'UTC' });
    for (const [key, value] of f.values) {
        const data = JSON.parse(value); data.generatedAt -= 25200000; f.values.set(key, JSON.stringify(data));
    }
    f.fail();
    const result = await f.service.echarts(f.c, { timeZone: 'UTC' });
    assert.equal(result.cache.stale, true); assert.equal(result.numberCount.receiveTotal, 123);
});
