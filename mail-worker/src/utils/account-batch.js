import BizError from '../error/biz-error.js';
import verifyUtils from './verify-utils.js';

export function batchEmails(params) {
    const prefix = String(params.prefix ?? '').trim();
    const domain = String(params.domain ?? '').trim().replace(/^@/, '').toLowerCase();
    const start = Number(params.start), count = Number(params.count), digits = Number(params.digits);
    if (!prefix || !verifyUtils.isDomain(domain)) throw new BizError('请填写有效的邮箱前缀和域名', 422);
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count) || count < 1 || count > 200
        || start + count - 1 > 99999999 || !Number.isSafeInteger(digits) || digits < 0 || digits > 8) {
        throw new BizError('起始编号须为非负整数，单次创建1–200个，编号最多8位', 422);
    }
    const emails = Array.from({length: count}, (_, index) => prefix + String(start + index).padStart(digits, '0') + '@' + domain);
    if (emails.some(email => email.slice(0, email.indexOf('@')).length > 64 || !verifyUtils.isEmail(email))) {
        throw new BizError('邮箱格式不正确，编号后的邮箱前缀不能超过64个字符', 422);
    }
    return { emails, domain };
}
