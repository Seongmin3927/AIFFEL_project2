// 예전 로그인(아이디) 시절의 할 일을 Supabase Auth 계정으로 옮기는 일회용 스크립트.
// 실행: npm run db:import-legacy -- <예전 아이디> <Supabase Auth 이메일>
//
// - 예전 데이터(todo_app 스키마)는 DB 관리자 접속(DATABASE_URL)으로 "읽기만" 합니다.
// - 새 표(public)에 "쓰는" 건 그 이메일 사용자로 역할을 바꿔서(authenticated + 그 사용자 id) 합니다.
//   → 앱과 똑같이 RLS 정책을 통과해야만 들어갑니다. secret(service_role) 키는 쓰지 않습니다.
// - 그 사용자에게 이미 할 일이 있으면 중복을 막으려고 멈춥니다.
import pg from 'pg';

const [legacyUsername, email] = process.argv.slice(2);
if (!legacyUsername || !email) {
  console.error('사용법: npm run db:import-legacy -- <예전 아이디> <Supabase Auth 이메일>');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL 이 .env 에 없습니다.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

try {
  await client.connect();
  await client.query('BEGIN');

  // 1) 읽기 (관리자)
  const legacyUser = (
    await client.query('SELECT id, username FROM todo_app.users WHERE lower(username) = lower($1)', [legacyUsername])
  ).rows[0];
  if (!legacyUser) throw new Error(`예전 아이디 "${legacyUsername}" 를 찾지 못했습니다.`);

  const target = (await client.query('SELECT id, email FROM auth.users WHERE lower(email) = lower($1)', [email])).rows[0];
  if (!target) throw new Error(`Supabase Auth 에 "${email}" 사용자가 없습니다. 앱에서 먼저 회원가입해 주세요.`);

  const todos = (
    await client.query(
      `SELECT t.title, t.memo, t.is_done, t.start_date::text, t.due_date::text,
              coalesce(array_agg(g.name ORDER BY g.name) FILTER (WHERE g.name IS NOT NULL), '{}') AS tags
         FROM todo_app.todos t
         LEFT JOIN todo_app.todo_tags tt ON tt.todo_id = t.id
         LEFT JOIN todo_app.tags g ON g.id = tt.tag_id
        WHERE t.user_id = $1
        GROUP BY t.id ORDER BY t.id`,
      [legacyUser.id]
    )
  ).rows;
  console.log(`예전 아이디 ${legacyUser.username}: 할 일 ${todos.length}개 → ${target.email}`);

  // 2) 쓰기 (그 사용자 권한으로, RLS 적용)
  await client.query("SELECT set_config('request.jwt.claims', $1, true)", [
    JSON.stringify({ sub: target.id, role: 'authenticated', email: target.email }),
  ]);
  await client.query('SET LOCAL ROLE authenticated');

  const existing = (await client.query('SELECT count(*)::int AS n FROM public.todos')).rows[0].n;
  if (existing > 0) throw new Error(`${target.email} 에게 이미 할 일이 ${existing}개 있습니다. 중복을 막으려고 멈췄습니다.`);

  for (const t of todos) {
    const created = (
      await client.query('SELECT public.create_todo($1, $2, $3::date, $4::date, $5::text[]) AS j', [
        t.title,
        t.memo,
        t.start_date,
        t.due_date,
        t.tags,
      ])
    ).rows[0].j;
    if (t.is_done) await client.query(`SELECT public.update_todo($1, '{"is_done": true}')`, [created.id]);
  }

  await client.query('COMMIT');
  console.log('옮기기 완료. (완료한 일의 완료 시각은 지금 시각으로 기록됩니다)');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('옮기기 실패:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
