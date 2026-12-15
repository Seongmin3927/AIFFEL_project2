// DB 연결 (로컬 SQLite 파일 하나). DB에 접근하는 코드는 server/ 폴더 안에만 둡니다.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const dbPath = path.resolve(process.env.DB_PATH || './todo.db');

export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

// ---------- 마이그레이션 ----------
// PRAGMA user_version 에 "어디까지 적용했는지" 번호를 적어 둡니다.
const sql = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const MIGRATIONS = [
  sql('./schema.sql'), // 1: todos, tags, todo_tags
  sql('./002_users.sql'), // 2: users, user_id
];

function migrate() {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current >= MIGRATIONS.length) return;

  // 표를 다시 만드는 동안 외래키 연쇄 삭제가 일어나지 않게 잠시 끕니다 (트랜잭션 밖에서만 바꿀 수 있음).
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    for (let v = current; v < MIGRATIONS.length; v++) {
      db.exec('BEGIN');
      try {
        db.exec(MIGRATIONS[v]);
        const broken = db.prepare('PRAGMA foreign_key_check').all();
        if (broken.length) throw new Error(`마이그레이션 ${v + 1} 후 외래키 오류: ${JSON.stringify(broken)}`);
        db.exec(`PRAGMA user_version = ${v + 1}`);
        db.exec('COMMIT');
        console.log(`DB 마이그레이션 ${v + 1} 적용`);
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

migrate();

export function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export { dbPath };
