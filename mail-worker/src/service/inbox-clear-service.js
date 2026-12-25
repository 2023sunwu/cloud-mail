import BizError from '../error/biz-error';
import r2Service from './r2-service';
import constant from '../const/constant';
import { emailConst } from '../const/entity-const';

const PREFIX = 'inbox-clear-job:';
const BATCH_SIZE = 20;
const marks = values => values.map(() => '?').join(',');

// Every read and delete is constrained to the authenticated owner, including resumed jobs.
function scope(job) {
    const args = [job.userId, emailConst.type.RECEIVE, emailConst.status.SAVING, job.mailId, job.userId];
    let sql = `e.user_id = ? AND e.type = ? AND e.is_del = 0 AND e.status != ? AND e.email_id <= ?
        AND EXISTS (SELECT 1 FROM account owner WHERE owner.account_id = e.account_id AND owner.user_id = ? AND owner.is_del = 0)`;
    if (!job.allReceive) { sql += ' AND e.account_id = ?'; args.push(job.accountId); }
    // Do not remove a mail that gained attachments after this job's snapshot.
    sql += ' AND NOT EXISTS (SELECT 1 FROM attachments late WHERE late.email_id = e.email_id AND late.att_id > ?)';
    args.push(job.attId);
    return { sql, args };
}

const inboxClearService = {
    async run(c, params, userId) {
        const accountId = Number(params.accountId);
        if (!Number.isSafeInteger(accountId) || accountId < 1) throw new BizError('请选择有效的邮箱', 400);
        const account = await c.env.db.prepare('SELECT account_id, all_receive FROM account WHERE account_id = ? AND user_id = ? AND is_del = 0')
            .bind(accountId, userId).first();
        if (!account) throw new BizError('只能清空自己的邮箱', 403);
        const storageType = await r2Service.storageType(c);
        let jobId = params.jobId, job;
        if (jobId) {
            job = await c.env.kv.get(PREFIX + jobId, { type: 'json' });
            if (!job) throw new BizError('清理任务已过期，请重新发起清理', 400);
            if (job.userId !== userId || job.accountId !== accountId) throw new BizError('不能操作其他用户或邮箱的清理任务', 403);
            if (job.storageType !== storageType) throw new BizError('存储配置已变化，请恢复原配置后重试', 400);
        } else {
            if (Number(params.allReceive) !== account.all_receive) throw new BizError('收件范围已变化，请刷新后重试', 400);
            const mail = await c.env.db.prepare('SELECT COALESCE(MAX(email_id),0) AS id FROM email').first();
            const attachment = await c.env.db.prepare('SELECT COALESCE(MAX(att_id),0) AS id FROM attachments').first();
            jobId = crypto.randomUUID();
            job = { userId, accountId, allReceive: account.all_receive === 1, storageType, mailId: mail.id,
                attId: attachment.id, cursor: mail.id + 1, batch: null, attCursor: 0, deleted: 0, filesDeleted: 0, done: false };
        }
        if (job.done) return { jobId, done: true, deleted: job.deleted, filesDeleted: job.filesDeleted };
        const filter = scope(job);
        if (!job.batch) {
            const rows = await c.env.db.prepare(`SELECT e.email_id FROM email e WHERE ${filter.sql} AND e.email_id < ? ORDER BY e.email_id DESC LIMIT ?`)
                .bind(...filter.args, job.cursor, BATCH_SIZE).all();
            job.batch = rows.results.map(row => row.email_id);
            job.nextCursor = job.batch.at(-1) || job.cursor;
            job.attCursor = 0;
        }
        if (!job.batch.length) {
            job.done = true;
        } else {
            // Revalidate the batch instead of trusting saved IDs if ownership changed meanwhile.
            const owned = await c.env.db.prepare(`SELECT e.email_id FROM email e WHERE ${filter.sql} AND e.email_id IN (${marks(job.batch)})`)
                .bind(...filter.args, ...job.batch).all();
            job.batch = owned.results.map(row => row.email_id);
            let moreAttachments = false;
            if (job.batch.length) {
                const page = await c.env.db.prepare(`SELECT att_id, key FROM attachments WHERE email_id IN (${marks(job.batch)}) AND att_id > ? AND att_id <= ? ORDER BY att_id LIMIT ?`)
                    .bind(...job.batch, job.attCursor, job.attId, BATCH_SIZE + 1).all();
                moreAttachments = page.results.length > BATCH_SIZE;
                const files = page.results.slice(0, BATCH_SIZE);
                let keys = [...new Set(files.map(row => row.key).filter(key => key.startsWith(constant.ATTACHMENT_PREFIX)))];
                if (keys.length) {
                    const references = await c.env.db.prepare(`SELECT DISTINCT key FROM attachments WHERE key IN (${marks(keys)}) AND (email_id NOT IN (${marks(job.batch)}) OR att_id > ?)`)
                        .bind(...keys, ...job.batch, job.attId).all();
                    const shared = new Set(references.results.map(row => row.key));
                    keys = keys.filter(key => !shared.has(key));
                    if (keys.length) await r2Service.delete(c, keys);
                }
                // Retain this batch's metadata on storage failure; deletion is safe to retry.
                job.filesDeleted += keys.length;
                if (files.length) job.attCursor = files.at(-1).att_id;
                if (!moreAttachments) {
                    const mailQuery = `SELECT e.email_id FROM email e WHERE ${filter.sql} AND e.email_id IN (${marks(job.batch)})`;
                    const args = [...filter.args, ...job.batch];
                    const result = await c.env.db.batch([
                        c.env.db.prepare(`DELETE FROM star WHERE email_id IN (${mailQuery})`).bind(...args),
                        c.env.db.prepare(`DELETE FROM attachments WHERE email_id IN (${mailQuery}) AND att_id <= ?`).bind(...args, job.attId),
                        c.env.db.prepare(`DELETE FROM email WHERE email_id IN (${mailQuery})`).bind(...args)
                    ]);
                    job.deleted += result[2].meta.changes;
                }
            }
            if (!moreAttachments) { job.cursor = job.nextCursor; job.batch = null; job.attCursor = 0; }
        }
        await c.env.kv.put(PREFIX + jobId, JSON.stringify(job), { expirationTtl: 86400 });
        return { jobId, done: job.done, deleted: job.deleted, filesDeleted: job.filesDeleted };
    }
};
export default inboxClearService;
