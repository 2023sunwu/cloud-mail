const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
class BizError extends Error { constructor(message, code) { super(message); this.code = code; } }
const source = fs.readFileSync(path.join(__dirname, '../src/service/inbox-clear-service.js'), 'utf8')
    .replace(/^import .*;?\r?\n/gm, '').replace('export default inboxClearService;', 'return inboxClearService;');
function fixture(t, extraAttachments = 0) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-mail-inbox-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    const file = path.join(folder, 'local.sqlite');
    function run(statements) {
        return JSON.parse(execFileSync('python', [path.join(__dirname, 'sqlite-d1-fixture.py')], {
            input: JSON.stringify({path: file, statements}), encoding: 'utf8'
        }));
    }
    const stmt = (sql, params = []) => ({sql, params});
    const db = {
        prepare(sql) { return { sql, params: [], bind(...params) { this.params = params; return this; },
            async all() { return run([this])[0]; }, async first() { return run([this])[0].results[0] ?? null; } }; },
        async batch(statements) { return run(statements); }
    };
    run([
        stmt('CREATE TABLE account(account_id INTEGER PRIMARY KEY,user_id INTEGER,all_receive INTEGER,is_del INTEGER DEFAULT 0,email TEXT)'),
        stmt('CREATE TABLE email(email_id INTEGER PRIMARY KEY,user_id INTEGER,account_id INTEGER,type INTEGER DEFAULT 0,status INTEGER DEFAULT 0,is_del INTEGER DEFAULT 0)'),
        stmt('CREATE TABLE attachments(att_id INTEGER PRIMARY KEY,email_id INTEGER,key TEXT)'),
        stmt('CREATE TABLE star(star_id INTEGER PRIMARY KEY,email_id INTEGER,user_id INTEGER)'),
        stmt("INSERT INTO account VALUES(1,1,0,0,'one@example.com'),(2,2,0,0,'two@example.com'),(3,1,1,0,'other@example.com')"),
        ...Array.from({length:30},(_,i)=>stmt('INSERT INTO email(email_id,user_id,account_id) VALUES(?,1,1)',[i+1])),
        stmt('INSERT INTO email(email_id,user_id,account_id,type,is_del) VALUES(500,2,2,0,0),(600,1,3,0,0),(1000,1,1,1,0),(1001,1,1,0,1)'),
        stmt("INSERT INTO attachments VALUES(1,1,'attachments/one'),(2,2,'attachments/shared'),(3,500,'attachments/shared'),(4,3,'attachments/own-shared'),(5,4,'attachments/own-shared'),(6,1,'static/background/keep'),(7,1000,'attachments/sent'),(8,30,'attachments/thirty')"),
        ...Array.from({length:extraAttachments},(_,i)=>stmt('INSERT INTO attachments VALUES(?,30,?)',[100+i,`attachments/extra-${i}`])),
        stmt('INSERT INTO star VALUES(1,1,1),(2,500,2)')
    ]);
    const values = new Map(), removed = [];
    let failNext = false;
    const c = {env:{db, kv:{async get(key) {return values.has(key)?JSON.parse(values.get(key)):null;},async put(key,value) {values.set(key,value);}}}};
    const storage = {storageType:async()=> 'R2', delete:async(c,keys)=>{if(failNext){failNext=false;throw Error('storage failed');}removed.push(...keys);}};
    const service = new Function('BizError','r2Service','constant','emailConst',source)(BizError,storage,{ATTACHMENT_PREFIX:'attachments/'},{type:{RECEIVE:0},status:{SAVING:6}});
    const params = {accountId:1,allReceive:0};
    const ids = () => run([stmt('SELECT email_id FROM email ORDER BY email_id')])[0].results.map(row=>row.email_id);
    async function finish(progress) { for(let i=0;i<30&&!progress?.done;i++)progress=await service.run(c,{...params,jobId:progress?.jobId},1);assert(progress.done);return progress; }
    return {service,c,params,run,stmt,removed,ids,finish,fail(){failNext=true;}};
}

test('ordinary users cannot clear another account or resume another user job', async t => {
    const f=fixture(t);
    await assert.rejects(f.service.run(f.c,{accountId:2,allReceive:0,userId:2},1),e=>e.code===403);
    await assert.rejects(f.service.run(f.c,{accountId:1,allReceive:1},1),e=>e.code===400);
    const progress=await f.service.run(f.c,f.params,1);
    await assert.rejects(f.service.run(f.c,{accountId:2,allReceive:0,jobId:progress.jobId},2),e=>e.code===403);
    assert(f.ids().includes(500));
});

test('clears the selected inbox, preserves sent/deleted/other-user/new mail and shared files', async t => {
    const f=fixture(t);
    const start=await f.service.run(f.c,f.params,1);
    f.run([f.stmt('INSERT INTO email(email_id,user_id,account_id) VALUES(2000,1,1)')]);
    const result=await f.finish(start);
    assert.equal(result.deleted,30);
    assert.deepEqual(f.ids(),[500,600,1000,1001,2000]);
    assert(f.removed.includes('attachments/one'));assert(f.removed.includes('attachments/own-shared'));
    assert(!f.removed.includes('attachments/shared'));assert(!f.removed.includes('attachments/sent'));assert(!f.removed.includes('static/background/keep'));
    const again=await f.service.run(f.c,{...f.params,jobId:result.jobId},1);assert.equal(again.deleted,30);
});

test('storage failures keep batch metadata for a safe retry', async t => {
    const f=fixture(t);const start=await f.service.run(f.c,f.params,1);f.fail();
    const before=f.ids();
    await assert.rejects(f.service.run(f.c,{...f.params,jobId:start.jobId},1),/storage failed/);
    assert.deepEqual(f.ids(),before);
    const done=await f.finish(start);assert.equal(done.deleted,30);
});

test('attachment pages are bounded and aggregate inbox still cannot touch other users', async t => {
    const f=fixture(t,25);
    const first=await f.service.run(f.c,f.params,1);assert.equal(first.done,false);assert(f.ids().includes(30));
    await f.finish(first);
    const remaining=await f.service.run(f.c,{accountId:3,allReceive:1},1);
    let result=remaining;
    while(!result.done)result=await f.service.run(f.c,{accountId:3,allReceive:1,jobId:result.jobId},1);
    assert.deepEqual(f.ids(),[500,1000,1001]);
});
