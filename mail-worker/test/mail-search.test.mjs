import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {sql} from 'drizzle-orm';
import {SQLiteSyncDialect} from 'drizzle-orm/sqlite-core';
import {mailSearchCondition, normalizeMailKeyword} from '../src/utils/mail-search.js';
const directory = path.dirname(fileURLToPath(import.meta.url));
const dialect = new SQLiteSyncDialect();

test('fuzzy address search matches senders, recipients and owner email, preserving scope and literal wildcard characters', t => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-mail-search-'));
    t.after(() => { assert(folder.startsWith(path.join(os.tmpdir(), 'cloud-mail-search-'))); fs.rmSync(folder, {recursive:true,force:true}); });
    const file = path.join(folder, 'search.sqlite');
    const run = statements => JSON.parse(execFileSync('python', [path.join(directory, 'sqlite-d1-fixture.py')], {
        input: JSON.stringify({path:file,statements}), encoding:'utf8'
    }));
    run([
        {sql:'CREATE TABLE user(user_id INTEGER PRIMARY KEY,email TEXT)'},
        {sql:'CREATE TABLE email(email_id INTEGER PRIMARY KEY,user_id INTEGER,subject TEXT,name TEXT,send_email TEXT,to_email TEXT,text TEXT,content TEXT)'},
        {sql:"INSERT INTO user VALUES(1,'owner@example.com'),(2,'other@example.com')"},
        {sql:"INSERT INTO email VALUES(1,1,'Quarterly Invoice','Alice','alice@example.net','one@example.com','The verification code is 54321',NULL)"},
        {sql:"INSERT INTO email VALUES(2,1,'HTML only','Bob','bob@example.net','one@example.com','','<p>Shipping reference ZX9</p>')"},
        {sql:"INSERT INTO email VALUES(3,1,'Rate 50% and user_name!','Carol','user_name!50%@example.net','one@example.com','Literal punctuation',NULL)"},
        {sql:"INSERT INTO email VALUES(4,2,'Private Invoice','Secret','secret@example.net','two@example.com','Foreign private body',NULL)"}
    ]);
    function search(text, owner = 1, includeUser = false, cursor = 999) {
        const condition = mailSearchCondition(normalizeMailKeyword(text), includeUser);
        const query = dialect.sqlToQuery(sql`SELECT email.email_id FROM email LEFT JOIN user ON user.user_id=email.user_id
            WHERE ${owner == null ? sql`1=1` : sql`email.user_id=${owner}`} AND email.email_id<${cursor}
            AND ${condition || sql`1=1`} ORDER BY email.email_id DESC LIMIT 11`);
        return run([query])[0].results.map(row => row.email_id);
    }
    assert.deepEqual(search('inVOICE'), []);
    assert.deepEqual(search('Alice'), [1]);
    assert.deepEqual(search('alice@example.net'), [1]);
    assert.deepEqual(search('one@example.com'), [3,2,1]);
    assert.deepEqual(search('54321'), []);
    assert.deepEqual(search('Carol'), []);
    assert.deepEqual(search('ZX9'), []);
    for (const punctuation of ['50%', 'user_name', '!']) assert.deepEqual(search(punctuation), [3]);
    assert.deepEqual(search('secret@example.net'), []);
    assert.deepEqual(search('secret@example.net', null, true), [4]);
    assert.deepEqual(search('other@example.com', null, true), [4]);
    assert.deepEqual(search("' OR 1=1 --"), []);
    assert.deepEqual(search('one@example.com', 1, false, 3), [2,1]);
    assert.deepEqual(search('   '), [3,2,1]);
});

test('search input is normalized and bounded before querying', () => {
    assert.equal(normalizeMailKeyword('  hello  '), 'hello');
    assert.equal(normalizeMailKeyword(undefined), '');
    assert.throws(() => normalizeMailKeyword('x'.repeat(101)), e => e.code === 400);
});
