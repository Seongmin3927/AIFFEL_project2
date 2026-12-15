// 화면 코드: DB를 직접 만지지 않고 백엔드 /api/* 에만 요청합니다.
const $ = (sel, root = document) => root.querySelector(sel);

const state = {
  view: 'all',
  status: 'all',
  q: '',
  tag: '',
  editingId: null,
};

// ---------- API ----------

class AuthRequired extends Error {}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth/')) {
    showAuth();
    throw new AuthRequired(data.error || '로그인이 필요합니다.');
  }
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

function report(err) {
  if (!(err instanceof AuthRequired)) alert(err.message);
}

const splitTags = (text) => text.split(',');

// ---------- 로그인 ----------

let authMode = 'login';

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === 'signup';
  $('#auth-title').textContent = signup ? '회원가입' : '로그인';
  $('#auth-submit').textContent = signup ? '가입하고 시작하기' : '로그인';
  $('#auth-switch-text').textContent = signup ? '이미 계정이 있나요?' : '계정이 없나요?';
  $('#auth-switch').textContent = signup ? '로그인' : '회원가입';
  $('#auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  $('#auth-error').hidden = true;
}

function showAuthInfo(message) {
  const info = $('#auth-info');
  info.textContent = message;
  info.hidden = !message;
}

function showAuth() {
  $('#app').hidden = true;
  $('#auth-screen').hidden = false;
  $('#auth-password').value = '';
  $('#auth-email').focus();
}

function showApp(user) {
  $('#auth-screen').hidden = true;
  $('#app').hidden = false;
  showAuthInfo('');
  $('#me-name').textContent = user.email;
  resetFilters();
  loadTags().finally(route);
}

function resetFilters() {
  Object.assign(state, { status: 'all', q: '', tag: '', editingId: null });
  $('#search').value = '';
  $('#status').value = 'all';
  $('#list').replaceChildren();
}

$('#auth-switch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'signup' : 'login'));

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('#auth-error');
  errorEl.hidden = true;
  showAuthInfo('');
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  if (authMode === 'signup' && password.length < 8) {
    errorEl.textContent = '비밀번호는 8자 이상이어야 합니다.';
    errorEl.hidden = false;
    return;
  }
  const submit = $('#auth-submit');
  submit.disabled = true;
  try {
    const result = await api(`/api/auth/${authMode}`, { method: 'POST', body: { email, password } });
    $('#auth-password').value = '';
    if (result.needsConfirmation) {
      // 이메일 인증이 켜진 프로젝트: 메일 확인 후 로그인
      setAuthMode('login');
      showAuthInfo(result.message);
      return;
    }
    showApp(result.user);
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

for (const id of ['#auth-email', '#auth-password']) {
  $(id).addEventListener('input', () => ($('#auth-error').hidden = true));
}

$('#logout').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
  } catch {}
  resetFilters();
  setAuthMode('login');
  showAuth();
});

// ---------- 화면 그리기 ----------

function fmt(date) {
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

function dateBadges(todo, today) {
  const out = [];
  const { start_date: s, due_date: d } = todo;
  if (s && d) out.push(s === d ? fmt(d) : `${fmt(s)} ~ ${fmt(d)}`);
  else if (s) out.push(`${fmt(s)} 시작`);
  else if (d) out.push(`${fmt(d)} 마감`);

  const frag = document.createDocumentFragment();
  for (const text of out) {
    const b = document.createElement('span');
    b.className = 'badge';
    b.textContent = text;
    frag.append(b);
  }
  if (!todo.is_done && d) {
    const b = document.createElement('span');
    if (d < today) {
      b.className = 'badge overdue';
      b.textContent = '기한 지남';
      frag.append(b);
    } else if (d === today) {
      b.className = 'badge due-today';
      b.textContent = '오늘 마감';
      frag.append(b);
    }
  }
  return frag;
}

function renderItem(todo, today) {
  if (state.editingId === todo.id) return renderEditItem(todo);

  const li = $('#item-tpl').content.firstElementChild.cloneNode(true);
  li.classList.toggle('is-done', todo.is_done);

  const check = $('.done', li);
  check.checked = todo.is_done;
  check.setAttribute('aria-label', `${todo.title} 완료 표시`);
  check.addEventListener('change', () => toggleDone(todo.id, check.checked));

  $('.title', li).textContent = todo.title;
  $('.memo', li).textContent = todo.memo || '';

  const meta = $('.meta', li);
  meta.append(dateBadges(todo, today));
  for (const tag of todo.tags) {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'tag';
    t.style.background = tag.color || '#888780';
    t.textContent = `#${tag.name}`;
    t.title = `"${tag.name}" 태그만 보기`;
    t.addEventListener('click', () => {
      state.tag = String(tag.id);
      $('#tag-filter').value = state.tag;
      load();
    });
    meta.append(t);
  }

  const edit = $('.edit', li);
  edit.setAttribute('aria-label', `${todo.title} 수정`);
  edit.addEventListener('click', () => {
    state.editingId = todo.id; // 한 번에 하나만 수정: 다시 그리면 다른 수정 칸은 닫힘
    load();
  });

  const del = $('.del', li);
  del.setAttribute('aria-label', `${todo.title} 삭제`);
  del.addEventListener('click', () => removeTodo(todo));
  return li;
}

function renderEditItem(todo) {
  const li = document.createElement('li');
  li.className = 'item editing';
  const form = $('#edit-tpl').content.firstElementChild.cloneNode(true);
  form.elements.title.value = todo.title;
  form.elements.start_date.value = todo.start_date || '';
  form.elements.due_date.value = todo.due_date || '';
  form.elements.tags.value = todo.tags.map((t) => t.name).join(', ');
  form.elements.memo.value = todo.memo || '';
  const errorEl = $('.error', form);

  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  };
  form.addEventListener('input', () => (errorEl.hidden = true));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements;
    const title = f.title.value.trim();
    if (!title) return showError('제목을 입력해 주세요.');
    if (f.start_date.value && f.due_date.value && f.start_date.value > f.due_date.value) {
      return showError('시작일은 마감일보다 늦을 수 없습니다.');
    }
    try {
      await api(`/api/todos/${todo.id}`, {
        method: 'PATCH',
        body: {
          title,
          memo: f.memo.value,
          start_date: f.start_date.value || null,
          due_date: f.due_date.value || null,
          tags: splitTags(f.tags.value),
        },
      });
      state.editingId = null;
      await loadTags();
      load();
    } catch (err) {
      if (!(err instanceof AuthRequired)) showError(err.message);
    }
  });

  const cancel = () => {
    state.editingId = null;
    load();
  };
  $('.cancel', form).addEventListener('click', cancel);
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancel();
  });

  li.append(form);
  queueMicrotask(() => form.elements.title.focus());
  return li;
}

async function loadTags() {
  try {
    const tags = await api('/api/tags');
    const sel = $('#tag-filter');
    sel.replaceChildren(new Option('모든 태그', ''));
    for (const t of tags) sel.append(new Option(`#${t.name} (${t.todo_count})`, String(t.id)));
    if (state.tag && !tags.some((t) => String(t.id) === state.tag)) state.tag = '';
    sel.value = state.tag;
  } catch (err) {
    if (!(err instanceof AuthRequired)) console.error(err);
  }
}

async function load() {
  const params = new URLSearchParams({ view: state.view, status: state.status });
  if (state.q) params.set('q', state.q);
  if (state.tag) params.set('tag', state.tag);

  try {
    const { today, todos } = await api(`/api/todos?${params}`);
    $('#list').replaceChildren(...todos.map((t) => renderItem(t, today)));

    const left = todos.filter((t) => !t.is_done).length;
    $('#summary').textContent =
      (state.view === 'today' ? `오늘(${fmt(today)}) · ` : '') + `${todos.length}개 중 ${left}개 남음`;

    const empty = $('#empty');
    empty.hidden = todos.length > 0;
    empty.textContent =
      state.q || state.tag || state.status !== 'all'
        ? '조건에 맞는 할 일이 없습니다.'
        : state.view === 'today'
          ? '오늘 할 일이 없습니다.'
          : '아직 할 일이 없습니다. 위에서 추가해 보세요.';
  } catch (err) {
    if (!(err instanceof AuthRequired)) $('#summary').textContent = `불러오기 실패: ${err.message}`;
  }
}

// ---------- 동작 ----------

async function toggleDone(id, isDone) {
  try {
    await api(`/api/todos/${id}`, { method: 'PATCH', body: { is_done: isDone } });
  } catch (err) {
    report(err);
  }
  load();
}

async function removeTodo(todo) {
  if (!confirm(`"${todo.title}"을(를) 삭제할까요?`)) return;
  try {
    await api(`/api/todos/${todo.id}`, { method: 'DELETE' });
  } catch (err) {
    report(err);
  }
  await loadTags();
  load();
}

$('#add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errorEl = $('#form-error');
  errorEl.hidden = true;
  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  };

  const title = $('#title').value.trim();
  const start = $('#start').value;
  const due = $('#due').value;
  if (!title) return showError('제목을 입력해 주세요.');
  if (start && due && start > due) return showError('시작일은 마감일보다 늦을 수 없습니다.');

  try {
    await api('/api/todos', {
      method: 'POST',
      body: {
        title,
        memo: $('#memo').value,
        start_date: start || null,
        due_date: due || null,
        tags: splitTags($('#tags').value),
      },
    });
    e.target.reset();
    $('#title').focus();
    await loadTags();
    load();
  } catch (err) {
    if (!(err instanceof AuthRequired)) showError(err.message);
  }
});

for (const id of ['#title', '#start', '#due']) {
  $(id).addEventListener('input', () => ($('#form-error').hidden = true));
}

let searchTimer;
$('#search').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = e.target.value.trim();
    load();
  }, 250);
});
$('#status').addEventListener('change', (e) => {
  state.status = e.target.value;
  load();
});
$('#tag-filter').addEventListener('change', (e) => {
  state.tag = e.target.value;
  load();
});

// ---------- 페이지(전체 / 오늘 할 일) ----------

function route() {
  state.view = location.hash === '#/today' ? 'today' : 'all';
  document.querySelectorAll('.tabs a').forEach((a) => {
    const on = a.dataset.view === state.view;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (!$('#app').hidden) load();
}

window.addEventListener('hashchange', route);

// ---------- 시작 ----------

(async () => {
  setAuthMode('login');
  try {
    const { user } = await api('/api/auth/me');
    showApp(user);
  } catch {
    showAuth();
  }
})();
