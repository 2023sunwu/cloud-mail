import { batchEmails } from '../utils/account-batch';
import BizError from '../error/biz-error';
import settingService from './setting-service';
import userService from './user-service';
import roleService from './role-service';
import turnstileService from './turnstile-service';
import verifyRecordService from './verify-record-service';
import { settingConst, verifyRecordType } from '../const/entity-const';
import { t } from '../i18n/i18n';

const occupiedSql = 'SELECT email FROM account WHERE email COLLATE NOCASE IN (SELECT value FROM json_each(?))';

export default {
    async add(c, params, userId) {
        const { emails, domain } = batchEmails(params);
        const settings = await settingService.query(c);
        if (settings.addEmail !== settingConst.addEmail.OPEN || settings.manyEmail !== settingConst.manyEmail.OPEN) {
            throw new BizError(t('addAccountDisabled'), 403);
        }
        const domains = typeof c.env.domain === 'string' ? JSON.parse(c.env.domain) : c.env.domain;
        if (!Array.isArray(domains) || !domains.some(item => String(item).toLowerCase() === domain)) {
            throw new BizError(t('notExistDomain'), 403);
        }
        if (emails.some(email => email.indexOf('@') < settings.minEmailPrefix)) throw new BizError(t('minEmailPrefix', {msg:settings.minEmailPrefix}), 422);
        if (emails.some(email => settings.emailPrefixFilter.some(word => email.slice(0,email.indexOf('@')).includes(word)))) {
            throw new BizError(t('banEmailPrefix'), 403);
        }
        const user = await userService.selectById(c, userId);
        if (!user || user.status !== 0) throw new BizError(t('unauthorized'), 403);
        let limit = 0;
        if (user.email !== c.env.admin) {
            const role = await roleService.selectById(c, user.type);
            if (!role || !roleService.hasAvailDomainPerm(role.availDomain, emails[0])) throw new BizError(t('noDomainPermAdd'), 403);
            limit = Math.max(0, Number(role.accountCount) || 0);
        }
        const payload = JSON.stringify(emails);
        const occupied = await c.env.db.prepare(occupiedSql).bind(payload).all();
        const existing = new Set(occupied.results.map(row => row.email.toLowerCase()));
        const requested = emails.filter(email => !existing.has(email.toLowerCase()));
        let addVerifyOpen = false, recordCount = 0;
        if (settings.addEmailVerify === settingConst.addEmailVerify.COUNT) {
            const records = await verifyRecordService.selectListByIP(c);
            recordCount = Math.max(0, ...records.filter(row => row.type === verifyRecordType.ADD).map(row => Number(row.count) || 0));
            addVerifyOpen = recordCount >= settings.addVerifyCount;
        }
        if (!requested.length) return {created:0, skipped:emails.length, skippedEmails:emails, addVerifyOpen};
        if (limit > 0) {
            const current = await c.env.db.prepare('SELECT COUNT(*) AS total FROM account WHERE user_id = ? AND is_del = 0').bind(userId).first();
            if (current.total + requested.length > limit) throw new BizError(t('accountLimit'), 403);
        }
        const verifyNeeded = settings.addEmailVerify === settingConst.addEmailVerify.OPEN
            || (settings.addEmailVerify === settingConst.addEmailVerify.COUNT
                && recordCount + requested.length > settings.addVerifyCount);
        if (verifyNeeded) await turnstileService.verify(c, params.token);
        // Add the integrity guard once. Existing conflicting records are never removed or reassigned.
        try {
            await c.env.db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_account_email_unique ON account(email COLLATE NOCASE)').run();
        } catch (error) {
            if (/unique constraint/i.test(error.message)) throw new BizError('现有数据存在重复邮箱地址，暂时无法安全批量创建，请联系管理员检查', 409);
            throw error;
        }
        // One atomic insert, regardless of batch size. Recheck quota and duplicates inside the write.
        const result = await c.env.db.prepare(`WITH requested(email) AS (SELECT value FROM json_each(?)),
            eligible(email) AS (SELECT r.email FROM requested r WHERE NOT EXISTS
                (SELECT 1 FROM account a WHERE a.email = r.email COLLATE NOCASE))
            INSERT INTO account(email, user_id, name)
            SELECT email, ?, substr(email, 1, instr(email, '@') - 1) FROM eligible
            WHERE ? = 0 OR (SELECT COUNT(*) FROM account WHERE user_id = ? AND is_del = 0) + (SELECT COUNT(*) FROM eligible) <= ?
            ON CONFLICT DO NOTHING RETURNING email`).bind(payload, userId, limit, userId, limit).all();
        const created = result.results.map(row => row.email);
        if (!created.length) {
            const after = await c.env.db.prepare(occupiedSql).bind(payload).all();
            if (after.results.length !== emails.length) throw new BizError(t('accountLimit'), 403);
        }
        if (created.length && settings.addEmailVerify === settingConst.addEmailVerify.COUNT) {
            const record = await verifyRecordService.increaseAddCount(c, created.length);
            addVerifyOpen = record.count >= settings.addVerifyCount;
        }
        const createdSet = new Set(created.map(email => email.toLowerCase()));
        return {created:created.length, skipped:emails.length-created.length,
            skippedEmails:emails.filter(email => !createdSet.has(email.toLowerCase())), addVerifyOpen};
    }
};
