from pathlib import Path
import sqlite3

sql=Path(__file__).resolve().parent.parent.joinpath('migrations/0001_init.sql').read_text()
con=sqlite3.connect(':memory:')
con.executescript(sql)
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0002_shop.sql').read_text())
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0003_shop_orders.sql').read_text())
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0004_shop_estimated_lua.sql').read_text())
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0005_cards.sql').read_text())
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0006_payout_accounts.sql').read_text())
assert 'estimated_reward_lua' in {row[1] for row in con.execute("PRAGMA table_info('shop_orders')")}

tables={row[0] for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
required={'users','sessions','tasks','task_attempts','task_completions','wallet_entries','checkins','withdrawals','settings','risk_events','login_attempts','shop_products','shop_requests','shop_orders','shop_order_events','card_redemptions','payout_accounts'}
assert required.issubset(tables), required-tables
try:
    con.execute("INSERT INTO wallet_entries(id,user_id,amount,reason,reference_type,reference_id) VALUES('x','u',0,'test','a','b')")
    assert False,'0 Lúa must fail'
except sqlite3.IntegrityError:
    pass
try:
    con.execute("INSERT INTO shop_products(id,title,description,link,category,is_active) VALUES('x','T','', 'https://vt.tiktok.com/test','invalid',1)")
    assert False,'Invalid category must fail'
except sqlite3.IntegrityError:
    pass
print('PASS: old and shopping migrations SQLite, các bảng, điều kiện dữ liệu cơ bản.')


# Read optimization: check the actual migration and planner on synthetic rows.
con.executescript(Path(__file__).resolve().parent.parent.joinpath('migrations/0010_d1_read_indexes.sql').read_text())
con.executemany("INSERT INTO settings(key,value) VALUES(?,?)", [(f'link_source_attempt:{i}', 'x') for i in range(1000)])
con.execute("INSERT INTO settings(key,value) VALUES('link_task_limit:demo','2')")
con.execute("INSERT INTO settings(key,value) VALUES('app_logo:demo','test')")
query="SELECT key,value FROM settings WHERE key GLOB 'link_task_limit:*' OR key GLOB 'app_logo:*'"
assert set(con.execute(query))=={('link_task_limit:demo','2'),('app_logo:demo','test')}
def plan(sql):
    return ' '.join(str(r[3]) for r in con.execute('EXPLAIN QUERY PLAN '+sql))
assert 'SEARCH' in plan(query), plan(query)
for sql, idx in [
    ("SELECT id FROM task_attempts WHERE consumed_by='completion'", 'idx_attempts_consumed_by'),
    ("SELECT id FROM risk_events WHERE user_id='u' AND event_type='link_return_too_fast' AND detail='attempt:a'", 'idx_risk_user_event_detail'),
    ("SELECT task_id FROM task_completions WHERE date(created_at,'+7 hours')=date('now','+7 hours')", 'idx_completions_vn_day'),
    ("SELECT task_id FROM task_attempts WHERE available_at<0 AND date(datetime(-available_at/1000,'unixepoch'),'+7 hours')=date('now','+7 hours')", 'idx_attempts_return_vn_day'),
]:
    assert idx in plan(sql), plan(sql)
print('PASS: D1 read indexes and prefix query plans')
