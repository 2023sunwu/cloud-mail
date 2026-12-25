"""Run with: python test/query-plans.test.py (standard library only)."""
import re
import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

class QueryPlanTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.executescript('''
            CREATE TABLE email(email_id INTEGER PRIMARY KEY, user_id INTEGER, account_id INTEGER,
                type INTEGER, is_del INTEGER, create_time TEXT, resend_email_id TEXT, status INTEGER);
            CREATE TABLE attachments(att_id INTEGER PRIMARY KEY, email_id INTEGER, type INTEGER, key TEXT);
            CREATE TABLE account(account_id INTEGER PRIMARY KEY, user_id INTEGER, is_del INTEGER, sort INTEGER, email TEXT);
            CREATE TABLE user(user_id INTEGER PRIMARY KEY, email TEXT, create_time TEXT);
            CREATE TABLE star(star_id INTEGER PRIMARY KEY, user_id INTEGER, email_id INTEGER);
            CREATE TABLE role_perm(id INTEGER PRIMARY KEY, role_id INTEGER, perm_id INTEGER);
            CREATE TABLE verify_record(vr_id INTEGER PRIMARY KEY, ip TEXT, type INTEGER);
        ''')
        for day in range(400):
            self.db.execute("INSERT INTO email VALUES (?, 1, 1, ?, 0, datetime('now', ?, '+30 minutes'), NULL, 0)",
                            (day + 1, day % 2, f'-{day} days'))
            self.db.execute("INSERT INTO user VALUES (?, ?, datetime('now', ?))", (day + 1, f'{day}@example.com', f'-{day} days'))

    def tearDown(self):
        self.db.close()

    def apply_indexes(self):
        self.db.executescript((ROOT / 'sql/performance-indexes.sql').read_text(encoding='utf-8'))

    def production_query(self, method, offset):
        source = (ROOT / 'src/dao/analysis-dao.js').read_text(encoding='utf-8')
        match = re.search(r'async ' + method + r'\(.*?prepare\(`(.*?)`\)', source, re.S)
        return match.group(1).replace('${-diffHours}', str(-offset)).replace('${diffHours}', str(offset))

    def test_day_windows_match_local_calendar_and_use_indexes(self):
        self.apply_indexes()
        for method, table, kind, index in [('userDayCount', 'user', None, 'idx_user_created'),
                ('receiveDayCount', 'email', 0, 'idx_email_type_created'),
                ('sendDayCount', 'email', 1, 'idx_email_type_created')]:
            for offset in [0, 8, 5.5, -5, -3.5]:
                query = self.production_query(method, offset)
                reference = f"""SELECT DATE(create_time, '{offset} hours'), COUNT(*) FROM {table}
                    WHERE DATE(create_time, '{offset} hours') BETWEEN DATE('now', '-15 days', '{offset} hours')
                    AND DATE('now', '-1 day', '{offset} hours')
                    {'AND type = ' + str(kind) if kind is not None else ''}
                    GROUP BY DATE(create_time, '{offset} hours') ORDER BY 1"""
                self.assertEqual(self.db.execute(query).fetchall(), self.db.execute(reference).fetchall())
                plan = str(self.db.execute('EXPLAIN QUERY PLAN ' + query).fetchall())
                self.assertIn(index, plan)
                self.assertIn('create_time>? AND create_time<?', plan)

    def test_common_lookup_queries_use_indexes(self):
        before = self.db.execute('SELECT COUNT(*) FROM email').fetchone()[0]
        self.apply_indexes()
        self.apply_indexes()  # Existing databases can safely rerun the script.
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM email').fetchone()[0], before)
        cases = [
            ('SELECT * FROM email WHERE user_id=1 AND account_id=1 AND type=0 AND is_del=0 AND email_id<300 ORDER BY email_id DESC LIMIT 11', 'idx_email_inbox_cursor'),
            ('SELECT * FROM attachments WHERE email_id IN (1,2) AND type=0', 'idx_attachments_email_type'),
            ("SELECT * FROM account WHERE email COLLATE NOCASE='A@EXAMPLE.COM'", 'idx_account_email_nocase'),
            ("SELECT * FROM user WHERE email COLLATE NOCASE='A@EXAMPLE.COM'", 'idx_user_email_nocase'),
            ("SELECT * FROM attachments WHERE key='attachments/shared'", 'idx_attachments_key'),
            ("SELECT * FROM email WHERE resend_email_id='remote-id'", 'idx_email_resend_lookup'),
        ]
        for query, index in cases:
            self.assertIn(index, str(self.db.execute('EXPLAIN QUERY PLAN ' + query).fetchall()))

    def test_attachment_cleanup_preserves_shared_references(self):
        self.apply_indexes()
        self.db.executemany('INSERT INTO attachments VALUES (?, ?, 0, ?)',
                            [(1,1,'unique'),(2,1,'shared'),(3,2,'shared'),(4,3,'unrelated')])
        source = (ROOT / 'src/service/att-service.js').read_text(encoding='utf-8')
        query = re.search(r'`(SELECT a.key, a.att_id.*?)`', source, re.S).group(1).replace('${fieldName}', 'email_id')
        self.assertEqual(self.db.execute(query, (1,)).fetchall(), [('unique', 1)])
        self.db.execute('DELETE FROM attachments WHERE email_id=1')
        self.assertEqual(self.db.execute(query, (2,)).fetchall(), [('shared', 3)])
        self.assertEqual(self.db.execute('SELECT key FROM attachments WHERE email_id=3').fetchone()[0], 'unrelated')
        plan = str(self.db.execute('EXPLAIN QUERY PLAN ' + query, (2,)).fetchall())
        self.assertIn('idx_attachments_email_type', plan)
        self.assertIn('idx_attachments_key', plan)

    def test_js_index_definitions_match_existing_database_script(self):
        script = (ROOT / 'sql/performance-indexes.sql').read_text(encoding='utf-8')
        initializer = (ROOT / 'src/init/performance-indexes.js').read_text(encoding='utf-8')
        self.assertEqual(re.findall(r'CREATE INDEX[^;]+;', script), re.findall(r'CREATE INDEX[^;]+;', initializer))

if __name__ == '__main__':
    unittest.main(verbosity=2)
