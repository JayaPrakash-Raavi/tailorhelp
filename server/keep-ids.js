// Numbers that are never given out twice. A shop's folder, an owner, an order: each is named by its row's id,
// and a link or a supply order made for one must never come to point at another that later got the same
// number. SQLite hands out max(id) + 1 for a plain INTEGER PRIMARY KEY, so after the newest row is removed its
// number comes round again; with AUTOINCREMENT it never does (the highest ever used is kept in sqlite_sequence).
//
// SQLite cannot ALTER a column to AUTOINCREMENT, so a table made before this is rebuilt once: the same CREATE
// statement with AUTOINCREMENT added, every row copied with its id, the old table dropped and the new one
// renamed, all in one transaction (nothing is lost if anything fails). The other tables' foreign keys name the
// table, not its rows, so they point at the new one as before.

const tableSql = (db, table) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)?.sql ?? '';
export const hasAutoincrement = (db, table) => /\bAUTOINCREMENT\b/i.test(tableSql(db, table));

// Rebuilds `table` with AUTOINCREMENT on its id when it has not got it yet. true when it was rebuilt.
export function makeAutoincrement(db, table) {
  const sql = tableSql(db, table);
  if (!sql || hasAutoincrement(db, table)) return false;
  const tmp = `${table}_keep_ids`;
  const made = sql
    .replace(/^\s*CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(["'`]?)\w+\2/i, `CREATE TABLE ${tmp}`)
    .replace(/\bid\s+INTEGER\s+PRIMARY\s+KEY\b/i, 'id INTEGER PRIMARY KEY AUTOINCREMENT');
  if (!/\bAUTOINCREMENT\b/i.test(made) || !made.includes(tmp)) throw new Error(`cannot add AUTOINCREMENT to ${table}`);
  // Foreign keys are switched off while the table is swapped (they cannot be switched inside a transaction),
  // so dropping the old table does not cascade into the rows that point at it.
  const fk = Number(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys ?? 0) === 1;
  if (fk) db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`DROP TABLE IF EXISTS ${tmp}`);
      db.exec(made);
      const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => `"${c.name}"`).join(', ');
      db.exec(`INSERT INTO ${tmp} (${cols}) SELECT ${cols} FROM ${table}`);
      db.exec(`DROP TABLE ${table}`);
      db.exec(`ALTER TABLE ${tmp} RENAME TO ${table}`);
      if (fk && db.prepare('PRAGMA foreign_key_check').all().length) throw new Error(`foreign keys broken rebuilding ${table}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } finally {
    if (fk) db.exec('PRAGMA foreign_keys = ON');
  }
  return true;
}

// The next id handed out in `table` will be above `floor`: numbers once used elsewhere (a removed shop's folder
// still named in a link, an order named in the history) are not given out again. Never lowers it.
export function raiseSequence(db, table, floor) {
  const n = Math.max(0, Math.floor(Number(floor) || 0));
  if (!n || !hasAutoincrement(db, table)) return;
  const row = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get(table);
  if (!row) db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run(table, n);
  else if (Number(row.seq) < n) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(n, table);
}
