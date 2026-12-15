# Todo 앱 — 로컬 SQLite 버전 (Supabase 전환 전)

처음 만든 버전입니다. 데이터는 내 컴퓨터의 SQLite 파일 하나(`todo.db`)에 저장되고, 서버를 껐다 켜도 남습니다.
지금 쓰는 앱은 상위 폴더의 Supabase 버전이고, 이 폴더는 "로컬 DB로 만든 뒤 클라우드로 전환"한 기록으로 남겨 둔 것입니다.

- DB: Node 내장 `node:sqlite` (따로 설치할 DB 없음)
- 로그인: 아이디 + 비밀번호. `bcryptjs`로 해시 저장, `cookie-session` 서명 쿠키, `express-rate-limit`로 시도 제한
- DB에 접근하는 코드는 `server/`에만 있고, 화면(`public/`)은 `/api/*`에만 요청합니다.

## 실행

필요한 것: Node.js 22.13 이상

```powershell
cd legacy-sqlite
npm install
copy .env.example .env
```

`.env`의 `SESSION_SECRET=` 뒤에 32자 이상 무작위 값을 넣습니다(만드는 명령은 `.env.example`에 있습니다). 그다음:

```powershell
npm start
```

http://localhost:3001 을 열고 회원가입합니다. 처음 실행하면 이 폴더에 `todo.db`가 생깁니다(git에는 올라가지 않음).

## 파일

```
server/
  schema.sql     표: todos, tags, todo_tags (마이그레이션 1)
  002_users.sql  표: users, 할 일·태그에 user_id (마이그레이션 2)
  db.js          SQLite 연결 + 마이그레이션 (PRAGMA user_version)
  auth.js        가입·로그인·로그아웃
  todos.js       할 일 CRUD, 오늘 할 일, 검색, 태그
  index.js       API 라우트 + 화면 파일 제공
public/          화면 (index.html, style.css, app.js)
```
