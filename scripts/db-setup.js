// Supabase 에 표·RLS 정책·함수를 만드는 설치 스크립트 (처음 한 번, 그리고 SQL 이 추가될 때)
// 실행: npm run db:setup
//
// DDL(표 만들기)은 로그인 사용자 토큰으로는 할 수 없어서, 여기서만 DATABASE_URL(DB 관리자 접속)을 씁니다.
// 앱 서버(server/)는 DATABASE_URL 을 쓰지 않고, 로그인한 사용자의 토큰으로만 Supabase 를 호출합니다.
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL 이 .env 에 없습니다. Supabase 대시보드 → Connect → Session pooler 주소를 넣어 주세요.');
  process.exit(1);
}

const DIR = new URL('../supabase/migrations/', import.meta.url);
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });

try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('todo_app_setup'))");
  // 적용 기록은 Data API 에 공개되지 않는 별도 스키마에 둡니다.
  await client.query('CREATE SCHEMA IF NOT EXISTS app_private');
  await client.query(`CREATE TABLE IF NOT EXISTS app_private.schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const done = new Set((await client.query('SELECT name FROM app_private.schema_migrations')).rows.map((r) => r.name));

  const files = readdirSync(DIR).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
  let applied = 0;
  for (const file of files) {
    if (done.has(file)) continue;
    await client.query(readFileSync(new URL(file, DIR), 'utf8'));
    await client.query('INSERT INTO app_private.schema_migrations (name) VALUES ($1)', [file]);
    console.log(`적용: ${file}`);
    applied++;
  }
  await client.query('COMMIT');
  console.log(applied ? '설치 완료.' : '이미 최신입니다.');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('설치 실패:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
