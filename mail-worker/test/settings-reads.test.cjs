const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/service/setting-service.js'), 'utf8')
    .replace(/^import .*;?\r?\n/gm, '').replace(/export default\s+settingService;?/, 'return settingService;');
test('site config skips unused per-IP database reads and masks a copy of settings', async () => {
    let queries = 0;
    const original = { registerVerify: 1, addEmailVerify: 1, siteKey: 'public-site-key', secretKey: 'private-secret-key',
        resendTokens: { example: 'private-send-token' }, s3AccessKey: 'private-access-key', s3SecretKey: 'private-storage-key' };
    const service = new Function('verifyRecordType', 'settingConst', 'verifyRecordService', 'r2Service', source)(
        { REG: 0, ADD: 1 }, { registerVerify: { COUNT: 2 }, addEmailVerify: { COUNT: 2 } },
        { selectListByIP: async () => { queries++; return []; } },
        { storageType: async () => { assert.equal(original.s3SecretKey, 'private-storage-key'); return 'S3'; } }
    );
    const c = { get: key => key === 'setting' ? original : null, env: {} };
    const masked = await service.get(c);
    assert.equal(queries, 0); assert(masked.secretKey.includes('******'));
    assert.equal(original.secretKey, 'private-secret-key'); assert.equal(original.resendTokens.example, 'private-send-token');
    original.registerVerify = 2; await service.get(c); assert.equal(queries, 1);
});
