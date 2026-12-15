// 할 일·태그를 읽고 쓰는 함수들 (SQL은 모두 여기)
import { db, transaction } from './db.js';

const TAG_COLORS = ['#7F77DD', '#1D9E75', '#D85A30', '#D4537E', '#378ADD', '#639922', '#BA7517', '#888780'];

export class ValidationError extends Error {}

// ---------- 날짜 ----------

export function localToday() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function normalizeDate(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ValidationError(`${field}: YYYY-MM-DD 형식이어야 합니다.`);
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new ValidationError(`${field}: 존재하지 않는 날짜입니다.`);
  }
  return value;
}

function checkRange(start, due) {
  if (start && due && start > due) {
    throw new ValidationError('시작일은 마감일보다 늦을 수 없습니다.');
  }
}

// ---------- 입력값 ----------

function normalizeTitle(value) {
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError('제목을 입력해 주세요.');
  const title = value.trim();
  if (title.length > 200) throw new ValidationError('제목은 200자 이하로 입력해 주세요.');
  return title;
}

function normalizeMemo(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw new ValidationError('메모 형식이 올바르지 않습니다.');
  const memo = value.trim();
  if (memo.length > 2000) throw new ValidationError('메모는 2000자 이하로 입력해 주세요.');
  return memo || null;
}

function normalizeTags(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new ValidationError('태그는 목록이어야 합니다.');
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw new ValidationError('태그 이름은 글자여야 합니다.');
    const name = raw.trim().replace(/^#/, '');
    if (!name) continue;
    if (name.length > 30) throw new ValidationError('태그는 30자 이하로 입력해 주세요.');
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  if (out.length > 10) throw new ValidationError('태그는 10개까지 붙일 수 있습니다.');
  return out;
}

// ---------- 태그 ----------

function setTodoTags(userId, todoId, names) {
  db.prepare('DELETE FROM todo_tags WHERE todo_id = ?').run(todoId);
  const findTag = db.prepare('SELECT id FROM tags WHERE user_id = ? AND name = ?');
  const countTags = db.prepare('SELECT COUNT(*) AS n FROM tags WHERE user_id = ?');
  const insertTag = db.prepare('INSERT INTO tags (user_id, name, color) VALUES (?, ?, ?)');
  const link = db.prepare('INSERT OR IGNORE INTO todo_tags (todo_id, tag_id) VALUES (?, ?)');
  for (const name of names) {
    let tag = findTag.get(userId, name);
    if (!tag) {
      const { n } = countTags.get(userId);
      const { lastInsertRowid } = insertTag.run(userId, name, TAG_COLORS[n % TAG_COLORS.length]);
      tag = { id: lastInsertRowid };
    }
    link.run(todoId, tag.id);
  }
}

export function listTags(userId) {
  return db
    .prepare(
      `SELECT g.id, g.name, g.color, COUNT(tt.todo_id) AS todo_count
         FROM tags g
         JOIN todo_tags tt ON tt.tag_id = g.id
        WHERE g.user_id = ?
        GROUP BY g.id
        ORDER BY g.name COLLATE NOCASE`
    )
    .all(userId);
}

// ---------- 할 일 ----------

const SELECT_TODO = `
  SELECT t.id, t.title, t.memo, t.is_done, t.start_date, t.due_date,
         t.completed_at, t.created_at, t.updated_at,
         (SELECT json_group_array(json_object('id', g.id, 'name', g.name, 'color', g.color))
            FROM todo_tags tt JOIN tags g ON g.id = tt.tag_id
           WHERE tt.todo_id = t.id) AS tags
    FROM todos t`;

function toTodo(row) {
  if (!row) return null;
  const tags = JSON.parse(row.tags || '[]').sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return { ...row, is_done: row.is_done === 1, tags };
}

function escapeLike(s) {
  return s.replace(/[\\%_]/g, (c) => '\\' + c);
}

export function getTodo(userId, id) {
  return toTodo(db.prepare(`${SELECT_TODO} WHERE t.user_id = ? AND t.id = ?`).get(userId, id));
}

/**
 * 목록 조회
 * view: 'all' | 'today'
 * status: 'all' | 'active' | 'done'
 * q: 검색어 (제목·메모·태그 이름)
 * tagId: 태그로 거르기
 */
export function listTodos(userId, { view = 'all', status = 'all', q = '', tagId } = {}) {
  const where = ['t.user_id = ?'];
  const params = [userId];
  const today = localToday();

  if (view === 'today') {
    // 오늘 할 일: 시작일이 오늘 이전(진행 중) / 시작일 없이 마감일이 오늘 이전(오늘 마감·기한 지남)
    // + 오늘 완료한 일은 그대로 보이게 둡니다.
    where.push(`(
      (t.is_done = 0 AND (
        (t.start_date IS NOT NULL AND t.start_date <= ?)
        OR (t.start_date IS NULL AND t.due_date IS NOT NULL AND t.due_date <= ?)
      ))
      OR (t.is_done = 1 AND substr(t.completed_at, 1, 10) = ?)
    )`);
    params.push(today, today, today);
  }

  if (status === 'active') where.push('t.is_done = 0');
  if (status === 'done') where.push('t.is_done = 1');

  if (tagId) {
    where.push('EXISTS (SELECT 1 FROM todo_tags x WHERE x.todo_id = t.id AND x.tag_id = ?)');
    params.push(tagId);
  }

  const query = q.trim();
  if (query) {
    const like = `%${escapeLike(query)}%`;
    where.push(`(
      t.title LIKE ? ESCAPE '\\'
      OR t.memo LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM todo_tags x JOIN tags g ON g.id = x.tag_id
                  WHERE x.todo_id = t.id AND g.name LIKE ? ESCAPE '\\')
    )`);
    params.push(like, like, like);
  }

  const sql = `${SELECT_TODO}
    WHERE ${where.join(' AND ')}
    ORDER BY t.is_done ASC,
             t.due_date IS NULL, t.due_date ASC,
             t.id DESC`;
  return db.prepare(sql).all(...params).map(toTodo);
}

export function createTodo(userId, input) {
  const title = normalizeTitle(input.title);
  const memo = normalizeMemo(input.memo) ?? null;
  const start = normalizeDate(input.start_date, '시작일') ?? null;
  const due = normalizeDate(input.due_date, '마감일') ?? null;
  checkRange(start, due);
  const tags = normalizeTags(input.tags) ?? [];

  return transaction(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO todos (user_id, title, memo, start_date, due_date) VALUES (?, ?, ?, ?, ?)')
      .run(userId, title, memo, start, due);
    setTodoTags(userId, lastInsertRowid, tags);
    return getTodo(userId, lastInsertRowid);
  });
}

export function updateTodo(userId, id, input) {
  const current = getTodo(userId, id);
  if (!current) return null;

  const sets = [];
  const params = [];

  if (input.title !== undefined) {
    sets.push('title = ?');
    params.push(normalizeTitle(input.title));
  }
  const memo = normalizeMemo(input.memo);
  if (memo !== undefined) {
    sets.push('memo = ?');
    params.push(memo);
  }
  const start = normalizeDate(input.start_date, '시작일');
  const due = normalizeDate(input.due_date, '마감일');
  checkRange(start === undefined ? current.start_date : start, due === undefined ? current.due_date : due);
  if (start !== undefined) {
    sets.push('start_date = ?');
    params.push(start);
  }
  if (due !== undefined) {
    sets.push('due_date = ?');
    params.push(due);
  }
  if (input.is_done !== undefined) {
    if (typeof input.is_done !== 'boolean') throw new ValidationError('완료 여부는 true/false 여야 합니다.');
    if (input.is_done !== current.is_done) {
      sets.push('is_done = ?', input.is_done ? "completed_at = datetime('now', 'localtime')" : 'completed_at = NULL');
      params.push(input.is_done ? 1 : 0);
    }
  }
  const tags = normalizeTags(input.tags);

  return transaction(() => {
    if (sets.length || tags !== undefined) {
      sets.push("updated_at = datetime('now', 'localtime')");
      db.prepare(`UPDATE todos SET ${sets.join(', ')} WHERE user_id = ? AND id = ?`).run(...params, userId, id);
    }
    if (tags !== undefined) setTodoTags(userId, id, tags);
    return getTodo(userId, id);
  });
}

export function deleteTodo(userId, id) {
  return db.prepare('DELETE FROM todos WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
}
