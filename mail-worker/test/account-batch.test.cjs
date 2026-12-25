const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
class BizError extends Error {constructor(message,code){super(message);this.code=code;}}
const source=fs.readFileSync(path.join(__dirname,'../src/service/account-batch-service.js'),'utf8').replace(/^import .*;?\r?\n/gm,'').replace('export default {','return {');
async function fixture(t, options={}) {
 const {batchEmails}=await import('../src/utils/account-batch.js');
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'cloud-mail-batch-'));
 t.after(()=>{assert(folder.startsWith(path.join(os.tmpdir(),'cloud-mail-batch-')));fs.rmSync(folder,{recursive:true,force:true});});
 const file=path.join(folder,'batch.sqlite'),queries=[];
 function run(statements){return JSON.parse(execFileSync('python',[path.join(__dirname,'sqlite-d1-fixture.py')],{input:JSON.stringify({path:file,statements}),encoding:'utf8',stdio:['pipe','pipe','pipe']}));}
 const stmt=(sql,params=[])=>({sql,params});
 run([stmt('CREATE TABLE account(account_id INTEGER PRIMARY KEY,email TEXT,user_id INTEGER,name TEXT,is_del INTEGER DEFAULT 0)'),stmt("INSERT INTO account(email,user_id,name) VALUES('owner@example.com',1,'owner')")]);
 let beforeWrite=null,recordCount=options.recordCount||0,verified=0;
 const db={prepare(sql){return{sql,params:[],bind(...params){this.params=params;return this;},async all(){queries.push(sql);if(sql.startsWith('WITH requested')&&beforeWrite){const hook=beforeWrite;beforeWrite=null;hook();}return run([this])[0];},async first(){return(await this.all()).results[0]||null;},async run(){return this.all();}};}};
 const settings={addEmail:0,manyEmail:0,minEmailPrefix:3,emailPrefixFilter:[],addEmailVerify:options.verifyMode??1,addVerifyCount:options.threshold??1};
 const c={env:{domain:['example.com'],admin:options.admin?'owner@example.com':'admin@example.com',db}};
 const service=new Function('batchEmails','BizError','settingService','userService','roleService','turnstileService','verifyRecordService','settingConst','verifyRecordType','t',source)(
  batchEmails,BizError,{query:async()=>settings},{selectById:async(c,id)=>({userId:id,email:'owner@example.com',status:0,type:1})},
  {selectById:async()=>({accountCount:options.limit??1000,availDomain:''}),hasAvailDomainPerm:()=>options.domainAllowed!==false},
  {verify:async(c,token)=>{verified++;if(token!=='valid')throw new BizError('Verification required',400);}},
  {selectListByIP:async()=>[{type:1,count:recordCount}],increaseAddCount:async(c,amount)=>({count:recordCount+=amount})},
  {addEmail:{OPEN:0},manyEmail:{OPEN:0},addEmailVerify:{OPEN:0,COUNT:2}},{ADD:1},key=>key
 );
 return{service,c,settings,queries,run,stmt,params:{prefix:'team',domain:'@example.com',start:1,count:3,digits:3},
  beforeWrite(hook){beforeWrite=hook;},count(){return run([stmt('SELECT COUNT(*) AS n FROM account')])[0].results[0].n;},record:()=>recordCount,verified:()=>verified};
}

test('number generation validates range, formatting, mailbox length and batch size',async()=>{
 const{batchEmails}=await import('../src/utils/account-batch.js');
 assert.deepEqual(batchEmails({prefix:'evan',domain:'@Example.COM',start:1,count:2,digits:3}).emails,['evan001@example.com','evan002@example.com']);
 for(const change of[{count:201},{start:-1},{count:1.5},{digits:9},{prefix:'bad@name'},{prefix:'a'.repeat(64)}])assert.throws(()=>batchEmails({prefix:'evan',domain:'example.com',start:1,count:2,digits:3,...change}),e=>e.code===422);
});

test('creates at most 200 in one insert and cannot assign mailboxes to a supplied foreign user ID',async t=>{
 const f=await fixture(t);const result=await f.service.add(f.c,{...f.params,count:200,userId:999},1);
 assert.equal(result.created,200);assert.equal(result.skipped,0);assert.equal(f.count(),201);
 assert.equal(f.queries.filter(sql=>sql.startsWith('WITH requested')).length,1);
 assert.equal(f.run([f.stmt('SELECT COUNT(*) AS n FROM account WHERE user_id!=1')])[0].results[0].n,0);
});

test('skips occupied, deleted and case-variant addresses without changing their owner; retries are idempotent',async t=>{
 const f=await fixture(t);
 f.run([f.stmt("INSERT INTO account(email,user_id,name,is_del) VALUES('team002@example.com',2,'taken',0),('team003@example.com',2,'deleted',1),('TEAM004@example.com',2,'case',0)")]);
 const result=await f.service.add(f.c,{...f.params,count:5},1);assert.equal(result.created,2);assert.equal(result.skipped,3);
 assert.equal(f.run([f.stmt('SELECT COUNT(*) AS n FROM account WHERE user_id=2')])[0].results[0].n,3);
 const again=await f.service.add(f.c,{...f.params,count:5},1);assert.equal(again.created,0);assert.equal(again.skipped,5);
});

test('feature/domain restrictions and quota reject the entire request before creation',async t=>{
 const f=await fixture(t,{limit:3});
 await assert.rejects(f.service.add(f.c,f.params,1),e=>e.code===403);assert.equal(f.count(),1);
 await assert.rejects(f.service.add(f.c,{...f.params,domain:'foreign.com'},1),e=>e.code===403);assert.equal(f.count(),1);
 f.settings.manyEmail=1;await assert.rejects(f.service.add(f.c,{...f.params,count:1},1),e=>e.code===403);
 const denied=await fixture(t,{domainAllowed:false});await assert.rejects(denied.service.add(denied.c,denied.params,1),e=>e.code===403);
});

test('quota is rechecked atomically if another request creates a mailbox during preflight',async t=>{
 const f=await fixture(t,{limit:3});
 f.beforeWrite(()=>f.run([f.stmt("INSERT INTO account(email,user_id,name) VALUES('concurrent@example.com',1,'other')")]));
 await assert.rejects(f.service.add(f.c,{...f.params,count:2},1),e=>e.code===403);assert.equal(f.count(),2);
});

test('a competing address creation is skipped instead of reassigned',async t=>{
 const f=await fixture(t);
 f.beforeWrite(()=>f.run([f.stmt("INSERT INTO account(email,user_id,name) VALUES('team001@example.com',2,'other')")]));
 const result=await f.service.add(f.c,{...f.params,count:2},1);assert.equal(result.created,1);assert.equal(result.skipped,1);
 assert.equal(f.run([f.stmt("SELECT user_id FROM account WHERE email='team001@example.com'")])[0].results[0].user_id,2);
});

test('a batch that crosses the free verification allowance requires a challenge before writing',async t=>{
 const f=await fixture(t,{verifyMode:2,threshold:1});
 await assert.rejects(f.service.add(f.c,{...f.params,count:2},1),e=>e.code===400);assert.equal(f.count(),1);
 const result=await f.service.add(f.c,{...f.params,count:2,token:'valid'},1);
 assert.equal(result.created,2);assert.equal(f.record(),2);assert.equal(result.addVerifyOpen,true);
});

test('legacy duplicate records stop creation safely rather than being overwritten',async t=>{
 const f=await fixture(t);f.run([f.stmt("INSERT INTO account(email,user_id,name) VALUES('DUP@example.com',1,'one'),('dup@example.com',2,'two')")]);
 await assert.rejects(f.service.add(f.c,{...f.params,count:1},1),e=>e.code===409);assert.equal(f.count(),3);
});

test('a registration naming race removes only its unbound new user',async t=>{
 const f=await fixture(t);
 f.run([f.stmt('CREATE TABLE user(user_id INTEGER PRIMARY KEY,email TEXT)'),
  f.stmt("INSERT INTO user VALUES(1,'owner@example.com'),(9,'owner@example.com')")]);
 const accountSource=fs.readFileSync(path.join(__dirname,'../src/service/account-service.js'),'utf8');
 const begin=accountSource.indexOf('\tasync insert(c, params) {'),end=accountSource.indexOf('\n\tasync insertList',begin);
 const fn=accountSource.slice(begin,end).replace('async insert(c, params)', 'async function(c, params)').replace(/,\s*$/, '');
 const insert=new Function('orm','account','BizError','t','return ('+fn+');')(
  ()=>({insert(){return this;},values(){return this;},async returning(){throw Error('UNIQUE constraint failed: account.email');}}),{},BizError,key=>key);
 await assert.rejects(insert(f.c,{userId:9,email:'owner@example.com'}));
 const remaining=f.run([f.stmt('SELECT user_id FROM user ORDER BY user_id')])[0].results.map(row=>row.user_id);assert.deepEqual(remaining,[1]);
 await assert.rejects(insert(f.c,{userId:1,email:'owner@example.com'}));
 assert.equal(f.run([f.stmt('SELECT COUNT(*) AS n FROM user')])[0].results[0].n,1);
});
