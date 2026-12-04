import { execFileSync } from 'node:child_process';

let nodeSqlitePromise = null;

async function getNodeSqlite() {
  if (nodeSqlitePromise === null) {
    nodeSqlitePromise = import('node:sqlite').catch(() => null);
  }
  return nodeSqlitePromise;
}

/**
 * Queries a local SQLite database strictly in read-only mode.
 * Prefers Node's built-in node:sqlite (Node >= 22.5), falling back to python3's stdlib sqlite3.
 * Binary columns are returned as Buffer instances.
 */
export async function querySqliteReadOnly(dbPath, sql, blobColumns = []) {
  const nodeSqlite = await getNodeSqlite();
  if (nodeSqlite && nodeSqlite.DatabaseSync) {
    const db = new nodeSqlite.DatabaseSync(dbPath, { readOnly: true, timeout: 2000 });
    try {
      const stmt = db.prepare(sql);
      const rows = stmt.all();
      return rows.map((row) => {
        const out = { ...row };
        for (const col of blobColumns) {
          if (out[col] instanceof Uint8Array) {
            out[col] = Buffer.from(out[col].buffer, out[col].byteOffset, out[col].byteLength);
          }
        }
        return out;
      });
    } finally {
      db.close();
    }
  }

  // Fallback for Node 18 / 20: use python3 stdlib sqlite3 in URI read-only mode.
  const pyScript = [
    'import base64, json, sqlite3, sys',
    'db_path, sql = sys.argv[1], sys.argv[2]',
    'blob_cols = set(json.loads(sys.argv[3]))',
    'con = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2.0)',
    'con.row_factory = sqlite3.Row',
    'cur = con.cursor()',
    'rows = []',
    'for r in cur.execute(sql):',
    '  obj = {}',
    '  for k in r.keys():',
    '    v = r[k]',
    '    if k in blob_cols and isinstance(v, (bytes, bytearray, memoryview)):',
    '      obj[k] = base64.b64encode(bytes(v)).decode("ascii")',
    '    else:',
    '      obj[k] = v',
    '  rows.append(obj)',
    'con.close()',
    'sys.stdout.write(json.dumps(rows))',
  ].join('\n');

  const stdout = execFileSync('python3', ['-c', pyScript, dbPath, sql, JSON.stringify(blobColumns)], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const parsed = JSON.parse(stdout || '[]');
  return parsed.map((row) => {
    for (const col of blobColumns) {
      if (typeof row[col] === 'string') {
        row[col] = Buffer.from(row[col], 'base64');
      }
    }
    return row;
  });
}
