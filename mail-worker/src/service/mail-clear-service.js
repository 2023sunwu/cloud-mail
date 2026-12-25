import BizError from '../error/biz-error';
import constant from '../const/constant';
import r2Service from './r2-service';
import s3Service from './s3-service';

const JOB_PREFIX = 'mail-clear-job:';
const PAGE_SIZE = 50;

async function listFiles(c, type, cursor) {
    if (type === 'R2') {
        const page = await c.env.r2.list({ prefix: constant.ATTACHMENT_PREFIX, limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) });
        return { files: page.objects.map(item => ({ key: item.key, uploaded: item.uploaded })), cursor: page.truncated ? page.cursor : null };
    }
    if (type === 'S3') return s3Service.listAttachments(c, cursor, PAGE_SIZE);
    const page = await c.env.kv.list({ prefix: constant.ATTACHMENT_PREFIX, limit: PAGE_SIZE, ...(cursor ? { cursor } : {}) });
    return { files: page.keys.map(item => ({ key: item.name })), cursor: page.list_complete ? null : page.cursor };
}

const mailClearService = {
    async run(c, jobId) {
        const type = await r2Service.storageType(c);
        let job;
        if (jobId) {
            job = await c.env.kv.get(JOB_PREFIX + jobId, { type: 'json' });
            if (!job) throw new BizError('清理任务已过期，请重新发起清理', 400);
            if (job.storageType !== type) throw new BizError('存储配置已变化，请恢复原配置后重试', 400);
        } else {
            const mail = await c.env.db.prepare('SELECT COALESCE(MAX(email_id),0) AS id FROM email').first();
            const attachment = await c.env.db.prepare('SELECT COALESCE(MAX(att_id),0) AS id FROM attachments').first();
            jobId = crypto.randomUUID();
            job = { mailId: mail.id, attId: attachment.id, started: Date.now(), storageType: type, cursor: null, filesDeleted: 0, done: false };
        }
        if (job.done) return { ...job.result, jobId, done: true };
        const page = await listFiles(c, type, job.cursor);
        const candidates = page.files.filter(file => file.key.startsWith(constant.ATTACHMENT_PREFIX) &&
            (!file.uploaded || new Date(file.uploaded).getTime() <= job.started));
        let keys = candidates.map(file => file.key);
        if (keys.length) {
            const placeholders = keys.map(() => '?').join(',');
            const referenced = await c.env.db.prepare(
                'SELECT DISTINCT key FROM attachments WHERE key IN (' + placeholders + ') AND (email_id > ? OR att_id > ?)'
            ).bind(...keys, job.mailId, job.attId).all();
            const protectedKeys = new Set(referenced.results.map(row => row.key));
            keys = keys.filter(key => !protectedKeys.has(key));
            if (keys.length) await r2Service.delete(c, keys);
        }
        // Keep database records until all file deletions succeed, allowing safe retries.
        job.filesDeleted += keys.length;
        job.cursor = page.cursor;
        if (!page.cursor) {
            const results = await c.env.db.batch([
                c.env.db.prepare('DELETE FROM star WHERE email_id <= ?').bind(job.mailId),
                c.env.db.prepare('DELETE FROM attachments WHERE att_id <= ? AND email_id <= ?').bind(job.attId, job.mailId),
                c.env.db.prepare('DELETE FROM email WHERE email_id <= ?').bind(job.mailId)
            ]);
            job.done = true;
            job.result = { deleted: results[2].meta.changes, filesDeleted: job.filesDeleted };
        }
        await c.env.kv.put(JOB_PREFIX + jobId, JSON.stringify(job), { expirationTtl: 86400 });
        return { jobId, done: job.done, filesDeleted: job.filesDeleted, ...(job.result || {}) };
    }
};
export default mailClearService;
