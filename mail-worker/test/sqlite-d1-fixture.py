"""Small SQLite-backed D1 adapter for isolated service regression tests."""
import json
import sqlite3
import sys
request = json.load(sys.stdin)
db = sqlite3.connect(request['path'])
db.row_factory = sqlite3.Row
results = []
try:
    for statement in request['statements']:
        before = db.total_changes
        cursor = db.execute(statement['sql'], statement.get('params', []))
        rows = [dict(row) for row in cursor.fetchall()] if cursor.description else []
        results.append({'results': rows, 'meta': {'changes': db.total_changes - before}})
    db.commit()
    print(json.dumps(results))
finally:
    db.close()
