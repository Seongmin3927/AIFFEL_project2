// 로그인: 직접 암호 처리를 만들지 않고 검증된 라이브러리를 씁니다.
//  - bcryptjs: 비밀번호 해시 (원문은 저장하지 않음)
//  - cookie-session: 서명된 로그인 쿠키 (서명 키는 .env 의 SESSION_SECRET)
//  - express-rate-limit: 로그인·가입 시도 횟수 제한
import express from 'express';
import bcrypt from 'bcryptjs';
import cookieSession from 'cookie-session';
import { rateLimit } from 'express-rate-limit';
import { db, transaction } from './db.js';

const BCRYPT_ROUNDS = 12;
const SESSION_DAYS = 30;

class AuthInputError extends Error {}

// ---------- 세션 쿠키 ----------

export function sessionMiddleware() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    console.error(
      'SESSION_SECRET 이 .env 에 없거나 너무 짧습니다(32자 이상).\n' +
        '만드는 법: node -e "console.log(require(\'node:crypto\').randomBytes(32).toString(\'hex\'))"'
    );
    process.exit(1);
  }
  return cookieSession({
    name: 'todo_session',
    keys: [secret],
    httpOnly: true,
    sameSite: 'strict',
    secure: false, // localhost(http) 전용 앱이라 false
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

// ---------- 사용자 ----------

function normalizeUsername(value) {
  if (typeof value !== 'string') throw new AuthInputError('아이디를 입력해 주세요.');
  const name = value.trim();
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(name)) {
    throw new AuthInputError('아이디는 영문·숫자·_ . - 로 3~30자여야 합니다.');
  }
  return name;
}

function checkPassword(value) {
  if (typeof value !== 'string' || value.length < 8) throw new AuthInputError('비밀번호는 8자 이상이어야 합니다.');
  // bcrypt 는 72바이트까지만 쓰므로 그보다 길면 거부합니다.
  if (Buffer.byteLength(value, 'utf8') > 72) throw new AuthInputError('비밀번호가 너무 깁니다(영문 기준 72자 이하).');
  return value;
}

const findByName = db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?');
const findById = db.prepare('SELECT id, username FROM users WHERE id = ?');

// 없는 아이디로 로그인할 때도 같은 시간이 걸리게 하는 가짜 해시
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

async function signup(username, password) {
  const name = normalizeUsername(username);
  const hash = await bcrypt.hash(checkPassword(password), BCRYPT_ROUNDS);
  return transaction(() => {
    if (findByName.get(name)) throw new AuthInputError('이미 있는 아이디입니다.');
    const { lastInsertRowid: id } = db
      .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)')
      .run(name, hash);
    // 로그인 기능이 생기기 전 데이터(주인 없음)는 처음 가입한 계정이 가져갑니다.
    if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 1) {
      db.prepare('UPDATE todos SET user_id = ? WHERE user_id IS NULL').run(id);
      db.prepare('UPDATE tags SET user_id = ? WHERE user_id IS NULL').run(id);
    }
    return { id, username: name };
  });
}

async function login(username, password) {
  const user = typeof username === 'string' ? findByName.get(username.trim()) : undefined;
  const ok = await bcrypt.compare(typeof password === 'string' ? password : '', user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) return null;
  return { id: user.id, username: user.username };
}

// ---------- 미들웨어 ----------

// 로그인한 사용자를 req.user 에 넣습니다. 계정이 지워졌으면 쿠키도 비웁니다.
export function loadUser(req, res, next) {
  const uid = req.session?.uid;
  if (uid) {
    const user = findById.get(uid);
    if (user) req.user = user;
    else req.session = null;
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  next();
}

// ---------- 라우트: /api/auth/* ----------

export const authRouter = express.Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: '시도가 너무 많습니다. 15분 뒤에 다시 해 주세요.' },
});

authRouter.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다.' });
  res.json({ user: req.user });
});

authRouter.post('/signup', limiter, async (req, res) => {
  try {
    const user = await signup(req.body?.username, req.body?.password);
    req.session = { uid: user.id };
    res.status(201).json({ user });
  } catch (err) {
    if (err instanceof AuthInputError) return res.status(400).json({ error: err.message });
    throw err;
  }
});

authRouter.post('/login', limiter, async (req, res) => {
  const user = await login(req.body?.username, req.body?.password);
  if (!user) return res.status(401).json({ error: '아이디 또는 비밀번호가 맞지 않습니다.' });
  req.session = { uid: user.id };
  res.json({ user });
});

authRouter.post('/logout', (req, res) => {
  req.session = null;
  res.status(204).end();
});
