const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const dayjs = require('dayjs');
class BizError extends Error { constructor(message, code) { super(message); this.code = code; } }
const source = fs.readFileSync(path.join(__dirname, '../src/security/security.js'), 'utf8').replace(/^import .*;?\r?\n/gm, '');
function fixture(email, allowed = true, validToken = true, route = '/allEmail/list') {
    let middleware, queries = 0, passed = 0;
    const info = { tokens: ['valid'], refreshTime: new Date().toISOString(), user: { userId: 2, email } };
    const context = { req: { path: route, header: () => 'jwt' }, env: {
        admin: 'admin@example.com', kv: { get: async () => info }
    }, set() {} };
    new Function('BizError', 'constant', 'jwtUtils', 'KvConst', 'dayjs', 'userService', 'permService', 't', 'app', source)(
        BizError, { TOKEN_HEADER: 'Authorization' }, { verifyToken: async () => validToken ? { userId: 2, token: 'valid' } : null },
        { AUTH_INFO: 'auth:' }, dayjs, {}, { userPermKeys: async () => { queries++; return allowed ? ['all-email:query', 'email:delete', 'account:add'] : []; } }, x => x,
        { use: (route, handler) => { middleware = handler; } }
    );
    return { run: () => middleware(context, async () => { passed++; }), queries: () => queries, passed: () => passed };
}

test('configured admin avoids unused D1 permission joins but still authenticates', async () => {
    const admin = fixture('admin@example.com'); await admin.run();
    assert.equal(admin.queries(), 0); assert.equal(admin.passed(), 1);
    await assert.rejects(fixture('admin@example.com', true, false).run(), error => error.code === 401);
});

test('ordinary users retain live permission checks on every request', async () => {
    const user = fixture('member@example.com'); await user.run(); await user.run();
    assert.equal(user.queries(), 2); assert.equal(user.passed(), 2);
    const denied = fixture('another-admin@example.com', false);
    await assert.rejects(denied.run(), error => error.code === 403);
    assert.equal(denied.queries(), 1); assert.equal(denied.passed(), 0);
});

test('inbox clear requires delete permission and does not grant all-mail clear', async () => {
    const owner = fixture('member@example.com', true, true, '/email/clear'); await owner.run();
    const denied = fixture('member@example.com', false, true, '/email/clear');
    await assert.rejects(denied.run(), e => e.code === 403);
    await assert.rejects(fixture('member@example.com', true, true, '/allEmail/clear').run(), e => e.code === 403);
});

test('batch mailbox creation requires the same permission as single creation', async () => {
    await fixture('member@example.com', true, true, '/account/addBatch').run();
    await assert.rejects(fixture('member@example.com', false, true, '/account/addBatch').run(), e => e.code === 403);
});
