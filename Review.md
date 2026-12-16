# AIFFEL Campus Agent Code Review Templete
- 개발자 : 김성민
- 리뷰어 : 장재연

> 리뷰 대상: `main` 브랜치 커밋 `5212985` (Todo 앱 — 로컬 SQLite → Supabase 전환)
> 리뷰 방법: 소스 코드·SQL 마이그레이션·README·PRD·스크린샷을 읽고 확인했고, `npm audit` 를 돌렸습니다.
> 로컬 SQLite 버전(`legacy-sqlite/`)은 리뷰어가 직접 실행해 확인했습니다. Supabase 버전은 프로젝트 키가 없어 실행하지 못했고, 개발자의 캡처와 코드로 확인했습니다.

# ART(Agent Review Template)
[x]  **1. 원하는 기능이 의도한 대로 동작하나요?**
- 요청(프롬프트)한 기능이 정상적으로 구현되었는지?
  - PRD 의 기본 CRUD(추가·목록·완료·삭제)와 추가 기능 4가지가 모두 구현되어 있습니다.
    - 시작일·마감일: 둘 다 선택 입력이고, 시작일 > 마감일은 서버(`server/todos.js` `checkRange`)와 DB 제약(`todos_date_range`)에서 두 번 막습니다. `2026-02-30` 같은 없는 날짜도 거부합니다.
    - 태그: 쉼표로 여러 개, 대소문자 구분 없이 중복 제거, 최대 10개·30자. 태그를 누르면 그 태그만 보입니다.
    - 오늘 할 일(`#/today`): 시작일 ≤ 오늘인 안 끝난 일, 시작일 없이 마감일이 지난 일, 오늘 완료한 일.
    - 검색: 제목·메모·태그 이름, 대소문자 무시. `%`, `_` 같은 특수문자를 escape 해서 그대로 검색됩니다.
  - "껐다 켜도 남기" 조건: 처음에는 SQLite(`legacy-sqlite/`), 지금은 Supabase PostgreSQL 에 저장합니다.
  - "로그인은 검증된 라이브러리로" 조건: SQLite 버전은 bcryptjs, Supabase 버전은 Supabase Auth 를 써서 비밀번호를 직접 다루지 않습니다.
- 실제 실행 화면/결과물을 캡처하여 근거로 첨부
  - **리뷰어 직접 실행 (로컬 SQLite 버전, 2026-12-16)**: `legacy-sqlite/` 를 `npm ci` 후 실행하고, 테스트 계정으로 가입해 아래를 확인했습니다.

    | 확인한 것 | 결과 | 캡처 |
    | --- | --- | --- |
    | 할 일 3개 추가 (기간·태그·메모 포함) | 목록에 표시, "오늘 마감" 배지와 태그 색상 정상 | [review-1](review-screenshots/review-1-add-and-validation.jpg) |
    | 시작일(12/20) > 마감일(12/18) 입력 | "시작일은 마감일보다 늦을 수 없습니다." 로 거부됨 | [review-1](review-screenshots/review-1-add-and-validation.jpg) |
    | "과제" 검색 | 태그가 "과제"인 2개만 표시 | [review-2](review-screenshots/review-2-search.jpg) |
    | 오늘 할 일 (오늘 = 12/16) | 진행 중인 일 + 오늘 완료한 일만 표시, 12/21 시작 일정은 빠짐 | [review-3](review-screenshots/review-3-today.jpg) |
    | 완료 표시·삭제 | 체크 시 취소선, 삭제 전 확인창이 뜨고 목록에서 사라짐 | [review-4](review-screenshots/review-4-done-and-delete.jpg) |
    | 서버를 껐다 켠 뒤 | 할 일·완료 상태·태그가 그대로 남음 | [review-5](review-screenshots/review-5-after-restart.jpg) |
    | 로그인 없이 `/api/todos` 호출 | 401 "로그인이 필요합니다." | — |
    | 다른 사이트(Origin)에서 POST | 403 "허용되지 않은 요청입니다." | — |

  - **Supabase 버전 (개발자 캡처로 확인)**: `screenshots/` 에 로컬·Supabase 버전 각각 "추가·완료 → 서버 재시작 후 유지 → 삭제" 3장씩, 모두 6장이 있고 README 에 표로 붙어 있습니다. 예: `screenshots/supabase-1-add-and-done.jpg` 에서 할 일 5개, 기한 지남/오늘 마감 배지, 태그 색상, 완료 취소선이 보입니다. 이메일은 가려져 있습니다.

[x]  **2. 보안 검토를 수행했나요?**
- API 키, 비밀번호 등 민감 정보가 코드에 하드코딩되지 않았는지
  - 비밀값은 모두 `.env` 에서 읽고, `.env` 는 `.gitignore` 에 들어 있습니다. `.env.example` 에는 빈 값과 자리표시자만 있습니다.
  - git 기록 전체에서 Supabase secret 키, JWT, 비밀번호가 들어간 DB 주소, 세션 키 패턴을 찾아봤지만 나오지 않았습니다.
  - `SUPABASE_PUBLISHABLE_KEY` 자리에 secret(service_role) 키를 넣으면 서버가 켜지지 않게 막아 두었습니다(`server/supabase.js:18`). `SESSION_SECRET` 이 32자보다 짧아도 켜지지 않습니다.
- 사용자 입력값 검증 등 기본 보안 사항 확인
  - 서버: 제목·메모·날짜·태그·완료 여부의 타입과 길이를 확인하고(`server/todos.js`), id 는 양의 정수만 받습니다. 요청 본문은 50kb 로 제한합니다.
  - DB: 같은 조건을 CHECK 제약으로 한 번 더 확인합니다. 쿼리는 모두 파라미터 바인딩이라 SQL 인젝션 위험이 없습니다.
  - 권한(RLS): `todos`, `tags`, `todo_tags` 세 표에 RLS 를 켜고 `auth.uid() = user_id` 정책을 걸었습니다. `anon` 은 권한이 없고, DB 함수는 security invoker 라 RLS 가 그대로 적용됩니다. `todo_tags` 는 "내 할 일 + 내 태그"끼리만 연결되게 막았습니다. README 에 두 계정으로 서로의 할 일이 안 보이는 것을 확인했다고 적혀 있습니다.
  - XSS: 화면(`public/app.js`)은 `innerHTML` 을 쓰지 않고 `textContent`/`createElement` 로만 그립니다.
  - CSRF·세션: 쿠키는 HttpOnly + SameSite=strict 이고, `/api` 의 GET 이 아닌 요청은 Origin 이 다르면 403 입니다. 가입·로그인은 15분에 20번으로 제한합니다(express-rate-limit).
  - 서버는 기본적으로 `127.0.0.1` 에만 열립니다.
- 외부 데이터/의존성 사용 시 출처와 위험 검토했는지
  - 의존성은 `@supabase/supabase-js`, `express`, `cookie-session`, `express-rate-limit`, `pg` 다섯 개로 모두 널리 쓰이는 공식·유명 패키지입니다.
  - `npm audit --package-lock-only` 결과: **found 0 vulnerabilities**.
  - 화면은 외부 CDN 스크립트 없이 자체 `app.js` 만 불러옵니다.

[ ]  **3. 에러가 난 부분을 디버깅하여 "문제를 해결한 기록"을 남겼나요?**
- 에이전트가 만든 코드의 오류를 어떻게 발견하고 수정했는지
  - 저장소에는 완성본 커밋 1개(`5212985`)만 있어, 리뷰어가 볼 수 있는 디버깅 과정(오류 → 원인 → 수정)이 없습니다.
  - README 의 "문제 해결"은 사용자를 위한 안내이고, 개발 중 겪은 오류의 기록은 아닙니다.
- 새로운 시도 및 추가 실험이 기록되어 있는지
  - 시도의 흔적은 보입니다. 코드로 볼 때 ① 로컬 SQLite → ② Supabase DB + 직접 만든 아이디 로그인 → ③ Supabase Auth + RLS 순서로 발전시켰습니다(`legacy-sqlite/`, `scripts/import-legacy.js`).
  - README "확인 기록"에 서버 재시작 후 데이터 유지, 두 계정 RLS 확인 결과가 남아 있습니다.
  - 코드 주석에서도 시행착오가 보입니다. 예: `server/index.js:121` "Express 5 는 서버를 못 켰을 때도 이 콜백을 부르므로 err 를 꼭 확인합니다".
- 개발자에게 요청
  - 단계를 왜 바꿨는지(예: ②에서 ③으로 넘어간 이유)와, 진행 중 만난 오류 2~3개를 "증상 → 원인 → 수정" 형식으로 README 나 `DEBUG_LOG.md` 에 적어 주세요.
  - 앞으로는 작업 단위로 커밋을 나누면 기록이 자연스럽게 남습니다.


# 참고 링크 및 코드 개선

## 1.리뷰 시 참고한 링크가 있다면 링크와 간략한 설명을 첨부합니다.
- [Supabase — Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security): RLS 정책 작성법, `(select auth.uid())` 로 감싸 성능을 높이는 방법
- [Supabase — API keys](https://supabase.com/docs/guides/api/api-keys): publishable 키와 secret 키의 차이(secret 키는 RLS 우회)
- [Express 5 — Error handling](https://expressjs.com/en/guide/error-handling.html): Express 5 에서는 async 라우트의 오류가 오류 처리 미들웨어로 자동 전달됨
- [cookie-session (npm)](https://www.npmjs.com/package/cookie-session): 쿠키는 서명만 하고 암호화하지 않는다는 점 확인
- [node-postgres — SSL](https://node-postgres.com/features/ssl): `rejectUnauthorized` 옵션의 의미

## 2.리뷰를 통해 개선을 제안할 부분이 있다면 내용과 간략한 설명을 첨부합니다.
1. **설치 스크립트의 DB 접속 보안 (`scripts/db-setup.js:16`, `scripts/import-legacy.js:20`)**
   `ssl: { rejectUnauthorized: false }` 는 접속한 서버가 진짜 Supabase 인지 확인하지 않는 설정입니다. 이 스크립트는 DB 관리자 비밀번호로 접속하므로, Supabase 대시보드에서 받은 인증서로 확인하도록(`ssl: { ca: ... }`) 바꾸는 것을 권합니다. 앱 서버는 이 접속을 쓰지 않아 영향은 설치 스크립트에만 있습니다.
2. **자동 테스트 추가**
   지금은 테스트 코드가 없어 확인을 모두 손으로 해야 합니다. 날짜·태그 입력 검사와 "계정 B 가 A 의 할 일을 못 본다"는 RLS 확인을 테스트로 만들어 두면, 나중에 코드를 고쳐도 기능이 깨지지 않았는지 바로 알 수 있습니다.
3. **나중에 배포한다면 주의할 점**
   지금은 내 컴퓨터(localhost)에서만 쓰는 앱이라 괜찮지만, 인터넷에 올린다면 두 가지를 손봐야 합니다.
   - 로그인 쿠키: 서명만 되고 암호화되지 않습니다. HTTPS(`secure: true`)를 켜고 쿠키 암호화나 서버 쪽 세션 저장을 고려하세요. (`server/auth.js:25`)
   - "오늘" 기준: 서버 컴퓨터의 시간대를 써서, 다른 시간대 서버에서는 "오늘 할 일"이 어긋날 수 있습니다. (`server/todos.js:11`)


# 총평
| ART 항목 | 결과 |
| --- | --- |
| 1. 기능 동작 | ✅ 충족 |
| 2. 보안 검토 | ✅ 충족 |
| 3. 디버깅 기록 | ❌ 보완 필요 |

**잘한 점**
PRD 에 적은 기능(추가·목록·완료·삭제 + 기간·태그·오늘 할 일·검색)을 모두 구현했습니다. 리뷰어가 로컬 SQLite 버전을 직접 실행해 확인한 8가지도 모두 정상이었습니다. 특히 보안을 꼼꼼히 챙긴 점이 돋보입니다. 비밀값은 `.env` 로만 관리하고, Supabase 버전은 "자기 할 일만 보이게" 하는 규칙(RLS)을 DB 에 걸었으며, 위험한 키를 실수로 넣으면 서버가 아예 켜지지 않게 막았습니다. README 도 설치부터 문제 해결까지 친절하게 정리되어 있습니다.

**아쉬운 점**
에이전트가 만든 코드에서 어떤 오류가 났고 어떻게 고쳤는지 기록이 없습니다. SQLite → Supabase 로 발전시킨 흔적은 분명히 보이니, 그 과정에서 겪은 문제와 해결 방법을 남겨 주면 좋겠습니다.

**리뷰하며 느낀 점**
AI 로 참 많은 것을 할 수 있다는 것을 느꼈습니다. 그래서인지 오히려 내가 지금 제대로 학습하고 있는 것인지 모르겠다는 생각도 들었습니다.
