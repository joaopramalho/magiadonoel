import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
export function orders(path = resolve('../.noel-data/orders.db')) {
  if (path !== ':memory:')
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, method TEXT NOT NULL, amount INTEGER NOT NULL,
      details TEXT, session TEXT UNIQUE, response TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      created INTEGER NOT NULL, paid INTEGER
    );
    CREATE INDEX IF NOT EXISTS recent ON orders(created);
  `)
  const stmt = (sql) => db.prepare(sql)
  function purge() {
    stmt(
      'UPDATE orders SET details=NULL,response=NULL WHERE created < ? AND (details IS NOT NULL OR response IS NOT NULL)',
    ).run(Date.now() - 7 * 86400000)
  }
  purge()
  const timer = setInterval(purge, 3600000).unref()
  return {
    close() {
      clearInterval(timer)
      db.close()
    },
    get: (id) => stmt('SELECT * FROM orders WHERE id=?').get(id),
    bySession: (id) => stmt('SELECT * FROM orders WHERE session=?').get(id),
    reserve(id, method, amount, details) {
      return stmt(
        'INSERT OR IGNORE INTO orders(id,method,amount,details,created) VALUES(?,?,?,?,?)',
      ).run(id, method, amount, details, Date.now()).changes
    },
    attach(id, response) {
      stmt(
        'UPDATE orders SET session=?,response=? WHERE id=? AND session IS NULL',
      ).run(response.id, JSON.stringify(response), id)
    },
    update(id, status) {
      if (status === 'paid')
        stmt(
          "UPDATE orders SET status='paid',response=NULL,paid=? WHERE id=? AND paid IS NULL",
        ).run(Date.now(), id)
      if (status === 'expired')
        stmt(
          "UPDATE orders SET status='expired' WHERE id=? AND paid IS NULL",
        ).run(id)
    },
    dashboard() {
      return {
        totals: stmt(
          'SELECT count(*) total,count(paid) paid,coalesce(sum(CASE WHEN paid IS NOT NULL THEN amount END),0) revenue FROM orders',
        ).get(),
        rows: stmt(
          'SELECT id,method,amount,status,created,paid FROM orders ORDER BY created DESC LIMIT 200',
        ).all(),
      }
    },
  }
}
