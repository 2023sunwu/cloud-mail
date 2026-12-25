import { or, sql } from 'drizzle-orm';
import email from '../entity/email.js';
import user from '../entity/user.js';
import BizError from '../error/biz-error.js';

export function normalizeMailKeyword(value) {
    const keyword = String(value ?? '').trim();
    if (keyword.length > 100) throw new BizError('搜索内容不能超过100个字符', 400);
    return keyword;
}

export function mailSearchCondition(keyword, includeUser = false) {
    if (!keyword) return undefined;
    // Wildcard characters typed by the user are literal text, never SQL or a match-all pattern.
    const pattern = '%' + keyword.replace(/[!%_]/g, '!$&') + '%';
    const fields = [email.subject, email.name, email.sendEmail, email.toEmail,
        sql`COALESCE(NULLIF(${email.text}, ''), ${email.content})`];
    if (includeUser) fields.push(user.email);
    return or(...fields.map(field => sql`${field} LIKE ${pattern} ESCAPE '!'`));
}
