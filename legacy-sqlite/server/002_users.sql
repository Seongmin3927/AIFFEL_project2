-- 마이그레이션 2: 로그인(계정) 추가
-- users 표를 만들고, 할 일·태그에 주인(user_id)을 붙입니다.
-- 기존 할 일·태그는 user_id 가 비어(NULL) 있다가, 처음 가입한 계정에게 넘어갑니다.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

ALTER TABLE todos ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX idx_todos_user_id ON todos(user_id);

-- 태그 이름을 "계정마다" 하나씩으로 바꾸려면 표를 다시 만들어야 합니다.
CREATE TABLE tags_new (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL COLLATE NOCASE,
  color      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  UNIQUE (user_id, name)
);
INSERT INTO tags_new (id, name, color, created_at) SELECT id, name, color, created_at FROM tags;
DROP TABLE tags;
ALTER TABLE tags_new RENAME TO tags;
