// 할 일·태그: 로그인한 사용자의 Supabase 클라이언트(sb)로 DB 함수(RPC)를 부릅니다.
// 누가 무엇을 볼 수 있는지는 DB 의 RLS 정책이 정합니다 (supabase/migrations/001_todos_rls.sql).
// 여기서는 입력값을 미리 확인해 알아보기 쉬운 오류를 돌려줍니다.

export class ValidationError extends Error {}
export class UpstreamError extends Error {}

// ---------- 날짜 ----------
// "오늘"은 서버가 도는 컴퓨터의 시간대 기준입니다.

export const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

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
  if (start && due && start > due) throw new ValidationError('시작일은 마감일보다 늦을 수 없습니다.');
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

// ---------- Supabase 호출 ----------

async function rpc(sb, fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (error.code === '23514') {
      throw new ValidationError(
        /date_range/.test(error.message) ? '시작일은 마감일보다 늦을 수 없습니다.' : '입력값이 허용 범위를 벗어났습니다.'
      );
    }
    if (error.code === '22P02' || error.code === '22007' || error.code === '22008') {
      throw new ValidationError('입력값 형식이 올바르지 않습니다.');
    }
    throw new UpstreamError(`${fn}: ${error.code ?? ''} ${error.message}`);
  }
  return data;
}

export function listTodos(sb, { view = 'all', status = 'all', q = '', tagId } = {}) {
  return rpc(sb, 'list_todos', {
    p_view: view,
    p_status: status,
    p_q: q.trim() || null,
    p_tag: tagId ?? null,
    p_today: localToday(),
    p_tz: TIME_ZONE,
  });
}

export function getTodo(sb, id) {
  return rpc(sb, 'get_todo', { p_id: id });
}

export function listTags(sb) {
  return rpc(sb, 'list_tags');
}

export function createTodo(sb, input) {
  const title = normalizeTitle(input.title);
  const memo = normalizeMemo(input.memo) ?? null;
  const start = normalizeDate(input.start_date, '시작일') ?? null;
  const due = normalizeDate(input.due_date, '마감일') ?? null;
  checkRange(start, due);
  const tags = normalizeTags(input.tags) ?? [];
  return rpc(sb, 'create_todo', { p_title: title, p_memo: memo, p_start_date: start, p_due_date: due, p_tags: tags });
}

/** 바꿀 값만 담아 보냅니다. 없거나 남의 할 일이면 null */
export async function updateTodo(sb, id, input) {
  const patch = {};
  if (input.title !== undefined) patch.title = normalizeTitle(input.title);
  const memo = normalizeMemo(input.memo);
  if (memo !== undefined) patch.memo = memo;
  const start = normalizeDate(input.start_date, '시작일');
  const due = normalizeDate(input.due_date, '마감일');
  if (start !== undefined) patch.start_date = start;
  if (due !== undefined) patch.due_date = due;
  if (start !== undefined && due !== undefined) checkRange(start, due); // 한쪽만 바꾸면 DB 가 확인
  if (input.is_done !== undefined) {
    if (typeof input.is_done !== 'boolean') throw new ValidationError('완료 여부는 true/false 여야 합니다.');
    patch.is_done = input.is_done;
  }
  const tags = normalizeTags(input.tags);
  if (tags !== undefined) patch.tags = tags;
  return rpc(sb, 'update_todo', { p_id: id, p_patch: patch });
}

/** 삭제된 행이 있으면 true (남의 할 일은 RLS 때문에 0행 → false) */
export async function deleteTodo(sb, id) {
  const { data, error } = await sb.from('todos').delete().eq('id', id).select('id');
  if (error) throw new UpstreamError(`delete todos: ${error.code ?? ''} ${error.message}`);
  return data.length > 0;
}
