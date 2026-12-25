// Non-unique indexes only: no email, user, or attachment records are changed.
export const PERFORMANCE_INDEXES = [
    `CREATE INDEX IF NOT EXISTS idx_email_inbox_cursor ON email(user_id, account_id, type, is_del, email_id DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_email_user_cursor ON email(user_id, type, is_del, email_id DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_email_type_cursor ON email(type, email_id DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_email_type_created ON email(type, create_time);`,
    `CREATE INDEX IF NOT EXISTS idx_email_resend_lookup ON email(resend_email_id) WHERE resend_email_id IS NOT NULL;`,
    `CREATE INDEX IF NOT EXISTS idx_attachments_email_type ON attachments(email_id, type);`,
    `CREATE INDEX IF NOT EXISTS idx_attachments_key ON attachments(key);`,
    `CREATE INDEX IF NOT EXISTS idx_account_email_nocase ON account(email COLLATE NOCASE);`,
    `CREATE INDEX IF NOT EXISTS idx_account_user_list ON account(user_id, is_del, sort DESC, account_id);`,
    `CREATE INDEX IF NOT EXISTS idx_user_email_nocase ON user(email COLLATE NOCASE);`,
    `CREATE INDEX IF NOT EXISTS idx_user_created ON user(create_time);`,
    `CREATE INDEX IF NOT EXISTS idx_star_user_email ON star(user_id, email_id);`,
    `CREATE INDEX IF NOT EXISTS idx_star_email ON star(email_id);`,
    `CREATE INDEX IF NOT EXISTS idx_role_perm_role ON role_perm(role_id, perm_id);`,
    `CREATE INDEX IF NOT EXISTS idx_verify_record_ip_type ON verify_record(ip, type);`,
];

export async function createPerformanceIndexes(c) {
    await c.env.db.batch(PERFORMANCE_INDEXES.map(sql => c.env.db.prepare(sql)));
}
