'use strict';
// REST API «Гнездо».
const { all, get, run, tx, settings } = require('./db');
const L = require('./logic');
const A = require('./auth');

const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, ...opts });
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const needAdmin = u => { if (!L.isAdmin(u)) fail(403, 'Только администратор может это сделать'); };
const canMenu = u => L.isAdmin(u) || !!u.can_edit_menu;
const needMenu = u => { if (!canMenu(u)) fail(403, 'Редактировать меню и покупки разрешает администратор'); };
const publicUser = u => ({ id: u.id, name: u.name, login: u.login, role: u.role, color: u.color, is_student: u.is_student, can_edit_menu: u.can_edit_menu, hide_medical: u.hide_medical });
const ids = s => String(s || '').split(',').map(Number).filter(Boolean);

// ---------- Вход ----------
route('POST', '/api/login', ({ body, ip, setCookie }) => {
  if (!A.loginAllowed(ip)) fail(429, 'Слишком много попыток. Подождите 15 минут.');
  const u = get('SELECT * FROM users WHERE lower(login)=lower(?)', String(body.login || '').trim());
  if (!u || !A.verifyPassword(body.password || '', u.pass_hash)) { A.loginFailed(ip); fail(401, 'Неверный логин или пароль'); }
  setCookie(A.createSession(u.id));
  return { user: publicUser(u) };
}, { public: true });
route('POST', '/api/logout', ({ token, setCookie }) => { A.destroySession(token); setCookie('', 0); return { ok: true }; });

route('GET', '/api/bootstrap', ({ user }) => ({
  me: user,
  users: all('SELECT * FROM users ORDER BY role=\'admin\' DESC, id').map(publicUser),
  settings: settings(),
  stores: all('SELECT * FROM stores ORDER BY name'),
  today: L.today(), now: L.nowTime(),
}));

// ---------- Пользователи ----------
route('POST', '/api/users', ({ user, body }) => {
  needAdmin(user);
  if (all('SELECT id FROM users').length >= 5) fail(400, 'В «Гнезде» не больше 5 участников');
  if (!body.name || !body.login || !body.password) fail(400, 'Нужны имя, логин и пароль');
  if (get('SELECT id FROM users WHERE lower(login)=lower(?)', body.login)) fail(400, 'Такой логин уже есть');
  const r = run('INSERT INTO users(name,login,pass_hash,role,color,is_student,can_edit_menu,hide_medical) VALUES(?,?,?,?,?,?,?,?)',
    body.name, body.login, A.hashPassword(body.password), body.role === 'admin' ? 'admin' : 'member', body.color || '#c27c3a',
    body.is_student ? 1 : 0, body.can_edit_menu ? 1 : 0, body.hide_medical ? 1 : 0);
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/users/:id', ({ user, params, body }) => {
  const id = Number(params.id);
  if (!L.isAdmin(user) && user.id !== id) fail(403, 'Можно менять только свой профиль');
  const u = get('SELECT * FROM users WHERE id=?', id) || fail(404, 'Нет такого пользователя');
  const fields = L.isAdmin(user) ? ['name', 'color', 'role', 'is_student', 'can_edit_menu', 'hide_medical', 'login'] : ['name', 'color'];
  if (L.isAdmin(user) && body.role === 'member' && u.role === 'admin' && all("SELECT id FROM users WHERE role='admin'").length === 1) fail(400, 'Должен остаться хотя бы один администратор');
  for (const f of fields) if (f in body) run(`UPDATE users SET ${f}=? WHERE id=?`, typeof body[f] === 'boolean' ? (body[f] ? 1 : 0) : body[f], id);
  return { ok: true };
});
route('POST', '/api/users/:id/password', ({ user, params, body }) => {
  const id = Number(params.id);
  const u = get('SELECT * FROM users WHERE id=?', id) || fail(404, 'Нет такого пользователя');
  if (L.isAdmin(user) && user.id !== id) { /* сброс пароля админом */ }
  else if (user.id === id) { if (!A.verifyPassword(body.old || '', u.pass_hash)) fail(400, 'Текущий пароль неверный'); }
  else fail(403, 'Нет доступа');
  if (!body.password || String(body.password).length < 6) fail(400, 'Пароль — минимум 6 символов');
  run('UPDATE users SET pass_hash=? WHERE id=?', A.hashPassword(body.password), id);
  if (user.id !== id) run('DELETE FROM sessions WHERE user_id=?', id);
  return { ok: true };
});
route('DELETE', '/api/users/:id', ({ user, params }) => {
  needAdmin(user);
  const id = Number(params.id);
  if (id === user.id) fail(400, 'Нельзя удалить самого себя');
  run('DELETE FROM users WHERE id=?', id);
  return { ok: true };
});
route('PUT', '/api/settings', ({ user, body }) => {
  needAdmin(user);
  const allowed = ['portions', 'budget_food_week', 'budget_food_month', 'budget_study_month', 'budget_study_year', 'notify_morning', 'notify_evening', 'currency'];
  for (const k of allowed) if (k in body) run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(body[k]));
  return settings();
});

// ---------- Галочки (общий механизм) ----------
const CHECK_KINDS = ['task', 'homework', 'meal', 'shop', 'payment', 'visit'];
route('POST', '/api/check', ({ user, body }) => {
  const { kind, ref_id, period = 'once', done } = body;
  if (!CHECK_KINDS.includes(kind)) fail(400, 'Неизвестный тип отметки');
  const cur = get('SELECT * FROM checks WHERE kind=? AND ref_id=? AND period=?', kind, ref_id, period);
  if (done) {
    if (kind === 'payment' && !L.isAdmin(user)) {
      const p = get('SELECT c.responsible_id FROM payments p JOIN courses c ON c.id=p.course_id WHERE p.id=?', ref_id);
      if (!p || p.responsible_id !== user.id) fail(403, 'Отметить оплату может админ или ответственный');
    }
    if (!cur) {
      run('INSERT INTO checks(kind,ref_id,period,user_id,at) VALUES(?,?,?,?,?)', kind, ref_id, period, user.id, new Date().toISOString());
      if (kind === 'visit') suggestNextVisit(ref_id);
    }
  } else if (cur) {
    if (cur.user_id !== user.id && !L.isAdmin(user)) fail(403, 'Снять чужую галочку может только администратор');
    run('DELETE FROM checks WHERE kind=? AND ref_id=? AND period=?', kind, ref_id, period);
  }
  return { check: get('SELECT user_id, at FROM checks WHERE kind=? AND ref_id=? AND period=?', kind, ref_id, period) || null };
});
function suggestNextVisit(visitId) {
  const v = get('SELECT * FROM visits WHERE id=?', visitId);
  if (!v) return;
  if (v.suggested) run('UPDATE visits SET suggested=0 WHERE id=?', v.id);
  if (!v.repeat_months || get('SELECT id FROM visits WHERE prev_visit_id=?', v.id)) return;
  const [d, t] = v.datetime.split(' ');
  run(`INSERT INTO visits(user_id,doctor,specialty,clinic,address,datetime,purpose,repeat_months,remind_before,suggested,prev_visit_id)
       VALUES(?,?,?,?,?,?,?,?,?,1,?)`, v.user_id, v.doctor, v.specialty, v.clinic, v.address, `${L.addMonths(d, v.repeat_months)} ${t || '10:00'}`,
    'Плановый осмотр', v.repeat_months, v.remind_before, v.id);
}

// ---------- Задачи ----------
const TASK_FIELDS = ['section', 'subsection', 'zone', 'title', 'description', 'assignee_id', 'rotation', 'due_date', 'due_time', 'end_date', 'repeat', 'repeat_days'];
route('GET', '/api/tasks', ({ query }) => {
  const from = query.from || L.today(), to = query.to || from;
  return { items: L.occurrences({ from, to, section: query.section || null }) };
});
route('GET', '/api/tasks/all', ({ query }) => ({
  items: all('SELECT * FROM tasks' + (query.section ? ' WHERE section=?' : '') + ' ORDER BY status DESC, id DESC', ...(query.section ? [query.section] : []))
    .map(t => ({ ...t, rotation: L.json(t.rotation, []) })),
}));
route('POST', '/api/tasks', ({ user, body }) => {
  if (!body.title) fail(400, 'Нужно название');
  const data = pick(body, TASK_FIELDS);
  data.section = data.section || 'home';
  data.repeat = data.repeat || 'none';
  data.status = L.isAdmin(user) ? 'active' : 'proposed';
  // Участник может сам себе добавить задачу по рекомендации врача; остальное — предложение админу
  if (!L.isAdmin(user) && data.section === 'doctors' && (data.assignee_id == null || Number(data.assignee_id) === user.id)) { data.status = 'active'; data.assignee_id = user.id; }
  data.created_by = user.id;
  const id = insert('tasks', data);
  afterTaskSave(id, user);
  if (data.status === 'proposed') L.notify(L.adminIds(), `proposed:${id}`, 'task', `${user.name} предлагает задачу «${data.title}»`, '#/home/schedule');
  return { id, status: data.status };
});
route('PUT', '/api/tasks/:id', ({ user, params, body }) => {
  const t = get('SELECT * FROM tasks WHERE id=?', params.id) || fail(404, 'Задача не найдена');
  if (!L.isAdmin(user) && !(t.status === 'proposed' && t.created_by === user.id)) fail(403, 'Редактирует задачи администратор');
  update('tasks', t.id, pick(body, TASK_FIELDS));
  afterTaskSave(t.id, user);
  return { ok: true };
});
route('POST', '/api/tasks/:id/approve', ({ user, params }) => {
  needAdmin(user);
  run("UPDATE tasks SET status='active' WHERE id=?", params.id);
  afterTaskSave(Number(params.id), user);
  return { ok: true };
});
route('DELETE', '/api/tasks/:id', ({ user, params }) => {
  const t = get('SELECT * FROM tasks WHERE id=?', params.id) || fail(404, 'Задача не найдена');
  if (!L.isAdmin(user) && !(t.status === 'proposed' && t.created_by === user.id) && !(t.section === 'doctors' && t.assignee_id === user.id)) fail(403, 'Удаляет задачи администратор');
  run('DELETE FROM tasks WHERE id=?', t.id);
  run("DELETE FROM checks WHERE kind='task' AND ref_id=?", t.id);
  return { ok: true };
});
function afterTaskSave(id, by) {
  const t = get('SELECT * FROM tasks WHERE id=?', id);
  if (!t || t.status !== 'active') return;
  const targets = [t.assignee_id, ...L.json(t.rotation, [])].filter(x => x && x !== by.id);
  L.notify(targets, `assigned:${id}:${t.assignee_id || 'rot'}`, 'task', `Вам назначена задача «${t.title}»${t.due_date ? ' на ' + t.due_date : ''}`, '#/');
}
route('GET', '/api/stats', ({ query }) => {
  const t0 = L.today();
  const w = L.weekStart(query.date || t0), m = L.monthStart(query.date || t0);
  return { week: L.taskStats(w, L.addDays(w, 6)), month: L.taskStats(m, L.monthEnd(m)) };
});

// ---------- Общий CRUD для простых таблиц ----------
function pick(body, fields) { const o = {}; for (const f of fields) if (f in body) o[f] = body[f] === '' ? null : body[f]; return o; }
function insert(table, data) {
  const k = Object.keys(data);
  return Number(run(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...k.map(x => data[x])).lastInsertRowid);
}
function update(table, id, data) {
  const k = Object.keys(data);
  if (k.length) run(`UPDATE ${table} SET ${k.map(x => x + '=?').join(',')} WHERE id=?`, ...k.map(x => data[x]), id);
}
const own = field => (u, row) => L.isAdmin(u) || Number(row[field]) === u.id;
const RESOURCES = {
  stores: { fields: ['name', 'address', 'notes'], write: canMenu, order: 'name' },
  products: { fields: ['name', 'category', 'unit', 'price', 'store_id'], write: canMenu, order: 'category, name' },
  dishes: { fields: ['name', 'ingredients', 'recipe', 'link'], json: ['ingredients'], write: canMenu, order: 'name' },
  templates: { table: 'menu_templates', fields: ['name', 'data'], json: ['data'], write: canMenu, order: 'name' },
  events: { fields: ['date', 'title', 'kind', 'guests', 'dishes', 'notes', 'responsible_id'], json: ['dishes'], write: L.isAdmin, order: 'date' },
  shopping: { fields: ['week', 'name', 'qty', 'unit', 'category', 'price', 'store_id', 'source', 'event_id', 'note'], write: canMenu, order: 'category, name',
    filter: q => q.week ? ['week=?', [q.week]] : null },
  expenses: { fields: ['amount', 'category', 'tag', 'date', 'store_id', 'paid_by', 'for_user_id', 'note'], write: () => true, rowWrite: own('created_by'), order: 'date DESC, id DESC',
    filter: q => q.from ? ['date BETWEEN ? AND ?' + (q.category ? ' AND category=?' : ''), [q.from, q.to || q.from, ...(q.category ? [q.category] : [])]] : null,
    before: (u, d, isNew) => { if (isNew) { d.created_by = u.id; d.paid_by = d.paid_by || u.id; d.date = d.date || L.today(); } } },
  restrictions: { fields: ['user_id', 'product', 'kind', 'note', 'source'], write: () => true,
    rowWrite: (u, r) => L.isAdmin(u) || Number(r.user_id) === u.id || (r.user_id == null && canMenu(u)), order: 'kind, product' },
  lessons: { fields: ['user_id', 'weekday', 'time_start', 'time_end', 'subject', 'room', 'parity'], write: L.isAdmin, order: 'weekday, time_start' },
  courses: { fields: ['user_id', 'title', 'schedule', 'address', 'teacher', 'price', 'pay_period', 'pay_day', 'start_date', 'end_date', 'remind_days', 'responsible_id'],
    json: ['schedule'], write: L.isAdmin, order: 'title', after: row => L.syncPayments(row, true) },
  payments: { fields: ['course_id', 'due_date', 'amount', 'note'], write: L.isAdmin, order: 'due_date' },
  visits: { fields: ['user_id', 'doctor', 'specialty', 'clinic', 'address', 'datetime', 'purpose', 'conclusion', 'repeat_months', 'remind_before', 'suggested'],
    write: () => true, rowWrite: own('user_id'), order: 'datetime DESC', medical: 'user_id',
    before: (u, d, isNew) => { if (!L.isAdmin(u)) d.user_id = u.id; if (isNew && d.suggested == null) d.suggested = 0; } },
  recommendations: { fields: ['visit_id', 'type', 'text', 'days', 'products'], write: () => true, order: 'id DESC',
    rowWrite: (u, r) => { const v = get('SELECT user_id FROM visits WHERE id=?', r.visit_id); return L.isAdmin(u) || (v && v.user_id === u.id); },
    medicalVia: r => (get('SELECT user_id FROM visits WHERE id=?', r.visit_id) || {}).user_id,
    after: (row, u) => applyDiet(row) },
};
function decode(cfg, row) {
  if (!row) return row;
  for (const j of cfg.json || []) row[j] = L.json(row[j], []);
  return row;
}
function visibleRow(cfg, u, row) {
  if (cfg.medical) return L.canSeeMedical(u, row[cfg.medical]);
  if (cfg.medicalVia) return L.canSeeMedical(u, cfg.medicalVia(row));
  return true;
}
for (const [name, cfg] of Object.entries(RESOURCES)) {
  const table = cfg.table || name;
  route('GET', `/api/r/${name}`, ({ user, query }) => {
    const f = cfg.filter && cfg.filter(query);
    const rows = all(`SELECT * FROM ${table}${f ? ' WHERE ' + f[0] : ''} ORDER BY ${cfg.order || 'id'}`, ...(f ? f[1] : []));
    return { items: rows.filter(r => visibleRow(cfg, user, r)).map(r => decode(cfg, r)) };
  });
  route('POST', `/api/r/${name}`, ({ user, body }) => {
    if (!cfg.write(user)) fail(403, 'Недостаточно прав');
    const d = pick(body, cfg.fields);
    cfg.before && cfg.before(user, d, true);
    if (cfg.rowWrite && !cfg.rowWrite(user, d)) fail(403, 'Недостаточно прав');
    const id = insert(table, d);
    const row = get(`SELECT * FROM ${table} WHERE id=?`, id);
    cfg.after && cfg.after(row, user);
    return decode(cfg, row);
  });
  route('PUT', `/api/r/${name}/:id`, ({ user, params, body }) => {
    const row = get(`SELECT * FROM ${table} WHERE id=?`, params.id) || fail(404, 'Не найдено');
    if (!cfg.write(user) || (cfg.rowWrite && !cfg.rowWrite(user, row))) fail(403, 'Недостаточно прав');
    const d = pick(body, cfg.fields);
    cfg.before && cfg.before(user, d, false);
    update(table, row.id, d);
    const fresh = get(`SELECT * FROM ${table} WHERE id=?`, row.id);
    cfg.after && cfg.after(fresh, user);
    return decode(cfg, fresh);
  });
  route('DELETE', `/api/r/${name}/:id`, ({ user, params }) => {
    const row = get(`SELECT * FROM ${table} WHERE id=?`, params.id) || fail(404, 'Не найдено');
    if (!cfg.write(user) || (cfg.rowWrite && !cfg.rowWrite(user, row))) fail(403, 'Недостаточно прав');
    run(`DELETE FROM ${table} WHERE id=?`, row.id);
    if (name === 'recommendations') run("DELETE FROM restrictions WHERE source=?", `rec:${row.id}`);
    return { ok: true };
  });
}

// ---------- Питание ----------
route('GET', '/api/menu', ({ query }) => {
  const week = L.weekStart(query.week || L.today());
  const to = L.addDays(week, 6);
  const rows = all('SELECT * FROM menu WHERE date BETWEEN ? AND ?', week, to);
  const dishes = all('SELECT * FROM dishes ORDER BY name').map(d => ({ ...d, ingredients: L.json(d.ingredients, []) }));
  const dmap = new Map(all('SELECT * FROM dishes').map(d => [d.id, d]));
  const ch = L.checksMap('meal', rows.map(r => r.id));
  const portions = Number(settings().portions) || 5;
  const events = all('SELECT * FROM events WHERE date BETWEEN ? AND ?', week, to).map(e => ({ ...e, dishes: L.json(e.dishes, []) }));
  const items = rows.map(r => {
    const subs = L.json(r.subs, []);
    const guests = events.filter(e => e.date === r.date).reduce((s, e) => s + (Number(e.guests) || 0), 0);
    return { ...r, subs, check: ch.get(`${r.id}|once`) || null, warnings: L.menuWarnings(dmap.get(r.dish_id), subs), people: portions + guests };
  });
  const eventWarnings = events.map(e => ({ event_id: e.id, warnings: e.dishes.flatMap(id => L.menuWarnings(dmap.get(id), [])) }));
  return { week, items, dishes, events, eventWarnings, portions };
});
route('PUT', '/api/menu', ({ user, body }) => {
  needMenu(user);
  const { date, meal } = body;
  if (!date || !['breakfast', 'dinner'].includes(meal)) fail(400, 'Нужны дата и приём пищи');
  if (!body.dish_id) { run('DELETE FROM menu WHERE date=? AND meal=?', date, meal); return { ok: true }; }
  run(`INSERT INTO menu(date,meal,dish_id,cook_id,subs) VALUES(?,?,?,?,?)
       ON CONFLICT(date,meal) DO UPDATE SET dish_id=excluded.dish_id, cook_id=excluded.cook_id, subs=excluded.subs`,
    date, meal, body.dish_id, body.cook_id || null, body.subs || []);
  if (body.cook_id && body.cook_id !== user.id) {
    const d = get('SELECT name FROM dishes WHERE id=?', body.dish_id);
    L.notify([body.cook_id], `cook:${date}:${meal}:${body.dish_id}`, 'task', `Вы готовите ${meal === 'breakfast' ? 'завтрак' : 'ужин'} ${date}: ${d ? d.name : ''}`, '#/food/menu');
  }
  return { ok: true };
});
route('POST', '/api/menu/copy', ({ user, body }) => {
  needMenu(user);
  const week = L.weekStart(body.week), from = L.addDays(week, -7);
  tx(() => {
    for (const r of all('SELECT * FROM menu WHERE date BETWEEN ? AND ?', from, L.addDays(from, 6)))
      run(`INSERT INTO menu(date,meal,dish_id,cook_id,subs) VALUES(?,?,?,?,?) ON CONFLICT(date,meal) DO UPDATE SET dish_id=excluded.dish_id, cook_id=excluded.cook_id, subs=excluded.subs`,
        L.addDays(r.date, 7), r.meal, r.dish_id, r.cook_id, r.subs);
  });
  return { ok: true };
});
route('POST', '/api/menu/save-template', ({ user, body }) => {
  needMenu(user);
  const week = L.weekStart(body.week);
  const data = all('SELECT * FROM menu WHERE date BETWEEN ? AND ?', week, L.addDays(week, 6))
    .map(r => ({ weekday: L.weekday(r.date), meal: r.meal, dish_id: r.dish_id, cook_id: r.cook_id, subs: L.json(r.subs, []) }));
  return { id: insert('menu_templates', { name: body.name || `Шаблон от ${week}`, data }) };
});
route('POST', '/api/menu/apply-template', ({ user, body }) => {
  needMenu(user);
  const tpl = get('SELECT * FROM menu_templates WHERE id=?', body.template_id) || fail(404, 'Шаблон не найден');
  const week = L.weekStart(body.week);
  tx(() => {
    for (const r of L.json(tpl.data, []))
      run(`INSERT INTO menu(date,meal,dish_id,cook_id,subs) VALUES(?,?,?,?,?) ON CONFLICT(date,meal) DO UPDATE SET dish_id=excluded.dish_id, cook_id=excluded.cook_id, subs=excluded.subs`,
        L.addDays(week, r.weekday - 1), r.meal, r.dish_id, r.cook_id, r.subs || []);
  });
  return { ok: true };
});
route('GET', '/api/shopping', ({ query }) => {
  const week = L.weekStart(query.week || L.today());
  const items = all('SELECT s.*, e.title AS event_title FROM shopping s LEFT JOIN events e ON e.id=s.event_id WHERE s.week=? ORDER BY s.category, s.name', week);
  const ch = L.checksMap('shop', items.map(i => i.id));
  return { week, items: items.map(i => ({ ...i, check: ch.get(`${i.id}|once`) || null })), total: items.reduce((s, i) => s + (i.price || 0), 0) };
});
route('POST', '/api/shopping/generate', ({ user, body }) => {
  needMenu(user);
  return { added: L.generateShopping(L.weekStart(body.week || L.today())) };
});
route('GET', '/api/budget/food', ({ query }) => L.foodBudget(query.date || L.today()));
route('GET', '/api/budget/study', ({ query }) => L.studyBudget(query.date || L.today()));

// ---------- Учёба ----------
route('GET', '/api/lessons/week', ({ query }) => {
  const week = L.weekStart(query.week || L.today());
  const parity = L.isoWeek(week) % 2 === 0 ? 'even' : 'odd';
  const lessons = all('SELECT * FROM lessons ORDER BY weekday, time_start').filter(l => !l.parity || l.parity === 'all' || l.parity === parity);
  const hw = all("SELECT * FROM checks WHERE kind='homework' AND period BETWEEN ? AND ?", week, L.addDays(week, 6));
  const hmap = new Map(hw.map(h => [`${h.ref_id}|${h.period}`, { user_id: h.user_id, at: h.at }]));
  const courses = all('SELECT * FROM courses').map(c => ({ ...c, schedule: L.json(c.schedule, []) }));
  return {
    week, parity,
    lessons: lessons.map(l => { const date = L.addDays(week, l.weekday - 1); return { ...l, date, check: hmap.get(`${l.id}|${date}`) || null }; }),
    courses: courses.flatMap(c => c.schedule.map(s => ({ course_id: c.id, title: c.title, user_id: c.user_id, weekday: Number(s.weekday), time: s.time, address: c.address, date: L.addDays(week, Number(s.weekday) - 1) }))),
  };
});
route('GET', '/api/payments', ({ query }) => {
  const t0 = L.today();
  return { items: L.paymentsList(query.from || L.addDays(t0, -90), query.to || L.addDays(t0, 120)) };
});

// ---------- Врачи ----------
route('GET', '/api/visits', ({ user }) => {
  const visits = all('SELECT * FROM visits ORDER BY datetime').filter(v => L.canSeeMedical(user, v.user_id));
  const ch = L.checksMap('visit', visits.map(v => v.id));
  const recs = all('SELECT * FROM recommendations ORDER BY id');
  const files = all('SELECT id, owner_id, name, mime, size, created_at FROM files WHERE owner_kind=\'visit\'');
  return {
    items: visits.map(v => ({ ...v, check: ch.get(`${v.id}|once`) || null,
      recommendations: recs.filter(r => r.visit_id === v.id), files: files.filter(f => f.owner_id === v.id) })),
  };
});
route('POST', '/api/recommendations/:id/to-task', ({ user, params, body }) => {
  const r = get('SELECT * FROM recommendations WHERE id=?', params.id) || fail(404, 'Рекомендация не найдена');
  const v = get('SELECT * FROM visits WHERE id=?', r.visit_id);
  if (!L.isAdmin(user) && v.user_id !== user.id) fail(403, 'Недостаточно прав');
  const start = body.start || L.today();
  const id = insert('tasks', {
    section: 'doctors', subsection: 'recs', title: r.text.slice(0, 120), description: `По рекомендации: ${v.specialty || v.doctor || 'врач'} (${v.datetime.slice(0, 10)})`,
    assignee_id: v.user_id, due_date: start, due_time: body.time || null, repeat: r.days ? 'daily' : 'none',
    end_date: r.days ? L.addDays(start, Number(r.days) - 1) : null, status: 'active', created_by: user.id, source: `rec:${r.id}`,
  });
  run('UPDATE recommendations SET task_id=? WHERE id=?', id, r.id);
  afterTaskSave(id, user);
  return { id };
});
function applyDiet(rec) {
  run('DELETE FROM restrictions WHERE source=?', `rec:${rec.id}`);
  if (rec.type !== 'diet' || !rec.products) return;
  const v = get('SELECT * FROM visits WHERE id=?', rec.visit_id);
  for (const p of String(rec.products).split(/[,;\n]/).map(s => s.trim()).filter(Boolean))
    run('INSERT INTO restrictions(user_id,product,kind,note,source) VALUES(?,?,?,?,?)', v.user_id, p, 'forbidden', `Рекомендация врача: ${v.specialty || v.doctor || ''}`, `rec:${rec.id}`);
}

// ---------- Файлы (анализы, заключения, чеки) ----------
route('POST', '/api/files', ({ user, body }) => {
  const { owner_kind, owner_id, name, mime, data } = body;
  if (!['visit', 'expense'].includes(owner_kind)) fail(400, 'Неверный тип');
  if (owner_kind === 'visit') {
    const v = get('SELECT * FROM visits WHERE id=?', owner_id) || fail(404, 'Визит не найден');
    if (!L.isAdmin(user) && v.user_id !== user.id) fail(403, 'Недостаточно прав');
  }
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length || buf.length > 6 * 1024 * 1024) fail(400, 'Файл пустой или больше 6 МБ');
  const r = run('INSERT INTO files(owner_kind,owner_id,name,mime,size,data) VALUES(?,?,?,?,?,?)', owner_kind, owner_id, name || 'file', mime || 'application/octet-stream', buf.length, buf);
  return { id: Number(r.lastInsertRowid) };
});
route('GET', '/api/files/:id', ({ user, params, raw }) => {
  const f = get('SELECT * FROM files WHERE id=?', params.id) || fail(404, 'Файл не найден');
  if (f.owner_kind === 'visit') {
    const v = get('SELECT user_id FROM visits WHERE id=?', f.owner_id);
    if (!v || !L.canSeeMedical(user, v.user_id)) fail(403, 'Нет доступа');
  }
  raw(200, { 'Content-Type': f.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}` }, Buffer.from(f.data));
});
route('GET', '/api/files', ({ query }) => ({
  items: all('SELECT id, owner_kind, owner_id, name, mime, size, created_at FROM files WHERE owner_kind=? AND owner_id=?', query.owner_kind, query.owner_id),
}));
route('DELETE', '/api/files/:id', ({ user, params }) => {
  const f = get('SELECT * FROM files WHERE id=?', params.id) || fail(404, 'Файл не найден');
  if (f.owner_kind === 'visit') {
    const v = get('SELECT user_id FROM visits WHERE id=?', f.owner_id);
    if (!L.isAdmin(user) && (!v || v.user_id !== user.id)) fail(403, 'Недостаточно прав');
  } else if (!L.isAdmin(user)) {
    const e = get('SELECT created_by FROM expenses WHERE id=?', f.owner_id);
    if (!e || e.created_by !== user.id) fail(403, 'Недостаточно прав');
  }
  run('DELETE FROM files WHERE id=?', f.id);
  return { ok: true };
});

// ---------- Главная ----------
route('GET', '/api/dashboard', ({ user }) => {
  const t0 = L.today(), in7 = L.addDays(t0, 7);
  const tasks = L.occurrences({ from: L.addDays(t0, -3), to: t0 })
    .filter(o => (o.assignee_id === user.id || !o.assignee_id) && (o.date === t0 || !o.date || (o.overdue)));
  const menuRows = all('SELECT m.*, d.name AS dish_name FROM menu m LEFT JOIN dishes d ON d.id=m.dish_id WHERE m.date=?', t0);
  const mch = L.checksMap('meal', menuRows.map(r => r.id));
  const shopTasks = all('SELECT COUNT(*) AS n FROM shopping s LEFT JOIN checks c ON c.kind=\'shop\' AND c.ref_id=s.id WHERE s.week=? AND c.ref_id IS NULL', L.weekStart(t0)).n || 0;
  const visits = all('SELECT * FROM visits WHERE datetime BETWEEN ? AND ? ORDER BY datetime', t0, in7 + ' 23:59').filter(v => L.canSeeMedical(user, v.user_id));
  const vch = L.checksMap('visit', visits.map(v => v.id));
  return {
    today: t0,
    tasks,
    menu: menuRows.map(r => ({ ...r, subs: L.json(r.subs, []), check: mch.get(`${r.id}|once`) || null })),
    payments: L.paymentsList(L.addDays(t0, -60), in7).filter(p => !p.check),
    visits: visits.filter(v => !vch.get(`${v.id}|once`)),
    events: all('SELECT * FROM events WHERE date BETWEEN ? AND ? ORDER BY date', t0, in7),
    stats: L.taskStats(L.weekStart(t0), L.addDays(L.weekStart(t0), 6)),
    budget: L.foodBudget(t0),
    shoppingLeft: shopTasks,
  };
});

// ---------- Уведомления ----------
route('GET', '/api/notifications', ({ user }) => ({
  items: all('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 60', user.id),
  unread: get('SELECT COUNT(*) AS n FROM notifications WHERE user_id=? AND read=0', user.id).n,
}));
route('POST', '/api/notifications/read', ({ user, body }) => {
  if (body.id) run('UPDATE notifications SET read=1 WHERE id=? AND user_id=?', body.id, user.id);
  else run('UPDATE notifications SET read=1 WHERE user_id=?', user.id);
  return { ok: true };
});

module.exports = { routes, HttpError };
