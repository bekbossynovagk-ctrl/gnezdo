// «Гнездо» без сервера: те же маршруты /api/*, что у server/api.js, но данные — в хранилище страницы.
// Хранилище (store) — таблицы строк в памяти; в артефакте каждая строка синхронизируется с общей базой.

// ---------- Даты (Asia/Qyzylorda, UTC+5) ----------
const TZ_OFFSET_MIN = 5 * 60;
const localNow = () => new Date(Date.now() + TZ_OFFSET_MIN * 60000);
export const today = () => localNow().toISOString().slice(0, 10);
const nowTime = () => localNow().toISOString().slice(11, 16);
const parse = d => new Date(d + 'T00:00:00Z');
const fmt = d => d.toISOString().slice(0, 10);
export function addDays(d, n) { const x = parse(d); x.setUTCDate(x.getUTCDate() + n); return fmt(x); }
export function addMonths(d, n) {
  const x = parse(d); const day = x.getUTCDate();
  x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last)); return fmt(x);
}
export const weekday = d => { const w = parse(d).getUTCDay(); return w === 0 ? 7 : w; };
export const weekStart = d => addDays(d, 1 - weekday(d));
const monthStart = d => d.slice(0, 7) + '-01';
const monthEnd = d => addDays(addMonths(monthStart(d), 1), -1);
function isoWeek(d) {
  const x = parse(d); x.setUTCDate(x.getUTCDate() + 4 - weekday(d));
  const y = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return Math.ceil(((x - y) / 86400000 + 1) / 7);
}
function range(from, to) { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }
const localToMs = s => Date.parse(s.replace(' ', 'T') + ':00Z') - TZ_OFFSET_MIN * 60000;
const nowIso = () => new Date().toISOString();
const json = (v, def) => { if (v == null || v === '') return def; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return def; } };
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').trim();
const byStr = k => (a, b) => String(a[k] ?? '').localeCompare(String(b[k] ?? ''));

let lastId = 0;
/** Числовой id, растущий со временем и уникальный между устройствами (влезает в Number). */
export function newId() { let id = Date.now() * 1000 + Math.floor(Math.random() * 1000); if (id <= lastId) id = lastId + 1; lastId = id; return id; }

export const TABLES = ['users', 'links', 'invites', 'settings', 'tasks', 'checks', 'restrictions', 'stores', 'products', 'dishes', 'menu', 'menu_templates',
  'events', 'shopping', 'expenses', 'lessons', 'courses', 'payments', 'visits', 'recommendations', 'files', 'notifications'];

export const DEFAULT_SETTINGS = { portions: '5', budget_food_week: '60000', budget_food_month: '250000', budget_study_month: '120000',
  budget_study_year: '1300000', notify_morning: '08:00', notify_evening: '21:00', currency: '₸' };

/** Хранилище в памяти. persist(table, id, rowOrNull) — хук записи в общую базу. */
export function memoryStore(persist = () => {}) {
  const t = Object.fromEntries(TABLES.map(n => [n, new Map()]));
  return {
    tables: t,
    list: n => [...t[n].values()],
    get: (n, id) => (id == null ? undefined : t[n].get(String(id))),
    put(n, row) { t[n].set(String(row.id), row); persist(n, row.id, row); return row; },
    insert(n, row) { const r = { ...row, id: row.id ?? newId() }; return this.put(n, r); },
    update(n, id, patch) { const cur = t[n].get(String(id)); if (!cur) return null; const r = { ...cur, ...patch, id: cur.id }; return this.put(n, r); },
    remove(n, id) { if (t[n].delete(String(id))) persist(n, id, null); },
    /** Применить строку, пришедшую из общей базы (без повторной записи). */
    applyRemote(n, id, row) { if (row) t[n].set(String(id), row); else t[n].delete(String(id)); },
  };
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

export function createBackend(store, { getMe, onLogout, assets } = {}) {
  const S = store;
  const settings = () => { const o = { ...DEFAULT_SETTINGS }; for (const r of S.list('settings')) o[r.id] = r.value; return o; };
  const users = () => S.list('users').sort((a, b) => (a.role === 'admin' ? -1 : 0) - (b.role === 'admin' ? -1 : 0) || a.id - b.id);
  const isAdmin = u => u && u.role === 'admin';
  const adminIds = () => S.list('users').filter(u => u.role === 'admin').map(u => u.id);
  const canMenu = u => isAdmin(u) || !!u.can_edit_menu;
  const needAdmin = u => { if (!isAdmin(u)) fail(403, 'Только администратор может это сделать'); };
  const needMenu = u => { if (!canMenu(u)) fail(403, 'Редактировать меню и покупки разрешает администратор'); };
  const publicUser = u => ({ id: u.id, name: u.name, login: u.login || '', role: u.role, color: u.color, is_student: u.is_student ? 1 : 0, can_edit_menu: u.can_edit_menu ? 1 : 0, hide_medical: u.hide_medical ? 1 : 0 });
  const num = v => (v === '' || v == null ? null : Number(v));

  // ---------- Галочки ----------
  const checkKey = (kind, ref, period) => `${kind}~${ref}~${String(period).replace(/[^\w.\-~:@+]/g, '_')}`;
  const getCheck = (kind, ref, period = 'once') => { const c = S.get('checks', checkKey(kind, ref, period)); return c ? { user_id: c.user_id, at: c.at } : null; };

  // ---------- Задачи ----------
  function taskOccursOn(t, d) {
    if (t.status !== 'active') return false;
    const start = t.due_date || (t.created_at || '').slice(0, 10) || d;
    if (t.repeat === 'none') return t.due_date ? t.due_date === d : false;
    if (d < start) return false;
    if (t.end_date && d > t.end_date) return false;
    switch (t.repeat) {
      case 'daily': return true;
      case 'days': return String(t.repeat_days || '').split(',').includes(String(weekday(d)));
      case 'weekly': return weekday(d) === weekday(start);
      case 'monthly': return d.slice(8) === start.slice(8);
      default: return false;
    }
  }
  function assigneeFor(t, d) {
    const rot = json(t.rotation, []);
    if (rot.length) { const w = Math.floor(parse(weekStart(d)).getTime() / (7 * 86400000)); return rot[((w % rot.length) + rot.length) % rot.length]; }
    return t.assignee_id || null;
  }
  function occurrences({ from, to, section, userId, includeUndated = true }) {
    const tasks = S.list('tasks').filter(t => t.status === 'active' && (!section || t.section === section));
    const t0 = today(), tm = nowTime(); const out = [];
    const push = (t, date, period) => {
      const check = getCheck('task', t.id, period);
      const assignee = date ? assigneeFor(t, date) : (t.assignee_id || null);
      if (userId && assignee && assignee !== userId) return;
      const overdue = !check && !!date && (date < t0 || (date === t0 && t.due_time && t.due_time < tm));
      out.push({ ...t, rotation: json(t.rotation, []), date, period, assignee_id: assignee, check, overdue });
    };
    for (const t of tasks) {
      if (t.repeat === 'none') {
        if (!t.due_date) { if (includeUndated) push(t, null, 'once'); continue; }
        if (t.due_date >= from && t.due_date <= to) push(t, t.due_date, 'once');
        else if (t.due_date < from && to >= t0 && !getCheck('task', t.id, 'once')) push(t, t.due_date, 'once');
        continue;
      }
      for (const d of range(from, to)) if (taskOccursOn(t, d)) push(t, d, d);
    }
    return out.sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || (a.due_time || '99').localeCompare(b.due_time || '99'));
  }
  function taskStats(from, to) {
    const occ = occurrences({ from, to: to > today() ? today() : to, includeUndated: false }).filter(o => o.date && o.date >= from);
    const stat = Object.fromEntries(S.list('users').map(u => [u.id, { user_id: u.id, assigned: 0, done: 0, doneTotal: 0 }]));
    for (const o of occ) {
      if (o.assignee_id && stat[o.assignee_id]) { stat[o.assignee_id].assigned++; if (o.check) stat[o.assignee_id].done++; }
      if (o.check && stat[o.check.user_id]) stat[o.check.user_id].doneTotal++;
    }
    return users().map(u => stat[u.id]);
  }

  // ---------- Курсы и оплаты ----------
  function syncPayments(course, reset = false) {
    const t0 = today();
    const mine = () => S.list('payments').filter(p => p.course_id === course.id);
    if (reset) for (const p of mine()) if (p.due_date >= t0 && !getCheck('payment', p.id)) S.remove('payments', p.id);
    if (!course.price || !course.start_date) return;
    const have = new Set(mine().map(p => p.due_date));
    const add = due => { if (!have.has(due)) { have.add(due); S.insert('payments', { course_id: course.id, due_date: due, amount: Number(course.price), note: null }); } };
    if (course.pay_period === 'monthly') {
      const horizon = course.end_date && course.end_date < addMonths(t0, 12) ? course.end_date : addMonths(t0, 12);
      const day = Math.max(1, Math.min(28, Number(course.pay_day) || 1));
      let m = monthStart(course.start_date);
      for (let i = 0; i < 60 && m <= horizon; i++, m = addMonths(m, 1)) {
        const due = m.slice(0, 8) + String(day).padStart(2, '0');
        if (due < course.start_date && i === 0) continue;
        if (course.end_date && due > course.end_date) break;
        add(due);
      }
    } else add(course.start_date);
  }
  function paymentsList(from, to) {
    const courses = new Map(S.list('courses').map(c => [c.id, c]));
    const seen = new Set();
    const t0 = today();
    return S.list('payments').filter(p => p.due_date >= from && p.due_date <= to && courses.has(p.course_id)).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id)
      .filter(p => { const k = p.course_id + '|' + p.due_date; if (seen.has(k)) return false; seen.add(k); return true; })
      .map(p => { const c = courses.get(p.course_id); const check = getCheck('payment', p.id);
        return { ...p, title: c.title, user_id: c.user_id, responsible_id: c.responsible_id, remind_days: c.remind_days, check, overdue: !check && p.due_date < t0 }; });
  }

  // ---------- Меню ----------
  function matches(ingredient, product) {
    const a = norm(ingredient), b = norm(product);
    if (!a || !b) return false;
    return a.includes(b) || b.includes(a) || (b.length > 4 && a.includes(b.slice(0, b.length - 1)));
  }
  function menuWarnings(dish, subs) {
    if (!dish) return [];
    const ingr = json(dish.ingredients, []);
    const subUsers = new Set((subs || []).map(s => Number(s.user_id)));
    const out = [];
    for (const r of S.list('restrictions').filter(r => r.user_id != null && (r.kind === 'forbidden' || r.kind === 'unwanted'))) {
      const u = S.get('users', r.user_id); if (!u) continue;
      const hit = ingr.find(i => matches(i.name, r.product)) || (matches(dish.name, r.product) ? { name: dish.name } : null);
      if (hit) out.push({ user_id: r.user_id, user_name: u.name, product: r.product, ingredient: hit.name, kind: r.kind, resolved: subUsers.has(r.user_id) });
    }
    return out;
  }
  function findProduct(name) {
    const n = norm(name); const ps = S.list('products');
    return ps.find(p => norm(p.name) === n) || ps.find(p => matches(name, p.name)) || null;
  }
  function generateShopping(week) {
    const portions = Number(settings().portions) || 5;
    const auto = S.list('shopping').filter(s => s.week === week && (s.source === 'menu' || s.source === 'event'));
    for (const s of auto) if (!getCheck('shop', s.id)) S.remove('shopping', s.id);
    const bought = auto.filter(s => getCheck('shop', s.id));
    const agg = new Map();
    const add = (ing, factor, source, eventId) => {
      if (!ing || !ing.name) return;
      const key = `${norm(ing.name)}|${norm(ing.unit)}|${eventId || ''}`;
      const cur = agg.get(key) || { name: ing.name.trim(), unit: ing.unit || '', qty: 0, source, event_id: eventId || null };
      cur.qty += (Number(ing.qty) || 0) * factor; agg.set(key, cur);
    };
    for (const d of range(week, addDays(week, 6))) {
      const evs = S.list('events').filter(e => e.date === d);
      const guests = evs.reduce((s, e) => s + (Number(e.guests) || 0), 0);
      const factor = (portions + guests) / portions;
      for (const m of S.list('menu').filter(m => m.date === d)) {
        const dish = S.get('dishes', m.dish_id); if (!dish) continue;
        for (const ing of json(dish.ingredients, [])) add(ing, factor, guests ? 'event' : 'menu', guests ? evs[0].id : null);
      }
      for (const e of evs) {
        const f = (portions + (Number(e.guests) || 0)) / portions;
        for (const id of json(e.dishes, [])) { const dish = S.get('dishes', id); if (dish) for (const ing of json(dish.ingredients, [])) add(ing, f, 'event', e.id); }
      }
    }
    let n = 0;
    for (const it of agg.values()) {
      const already = bought.filter(b => norm(b.name) === norm(it.name) && norm(b.unit) === norm(it.unit) && (b.event_id || null) === it.event_id).reduce((s, b) => s + (Number(b.qty) || 0), 0);
      const qty = Math.round((it.qty - already) * 100) / 100;
      if (qty <= 0) continue;
      const p = findProduct(it.name);
      S.insert('shopping', { week, name: it.name, qty, unit: it.unit || (p && p.unit) || '', category: (p && p.category) || 'Прочее',
        price: p && p.price ? Math.round(p.price * qty) : null, store_id: p ? p.store_id : null, source: it.source, event_id: it.event_id, note: null });
      n++;
    }
    return n;
  }

  // ---------- Бюджеты ----------
  const sumExpenses = (cat, from, to) => S.list('expenses').filter(e => e.category === cat && e.date >= from && e.date <= to).reduce((a, e) => a + Number(e.amount || 0), 0);
  function foodBudget(date) {
    const s = settings();
    const w = weekStart(date), we = addDays(w, 6), ms = monthStart(date), me = monthEnd(date);
    const shop = (fw, tw) => S.list('shopping').filter(x => x.week >= fw && x.week <= tw);
    const forecast = (fw, tw) => shop(fw, tw).reduce((a, x) => a + (Number(x.price) || 0), 0);
    const breakdown = (fw, tw, from, to) => {
      const m = new Map();
      for (const x of shop(fw, tw)) {
        const name = x.source === 'event' ? 'Праздник: ' + ((S.get('events', x.event_id) || {}).title || '') : (x.category || 'Прочее');
        const r = m.get(name) || { name, forecast: 0, fact: 0 }; r.forecast += Number(x.price) || 0; m.set(name, r);
      }
      for (const e of S.list('expenses').filter(e => e.category === 'food' && e.date >= from && e.date <= to)) {
        const name = e.tag || 'Без категории';
        const r = m.get(name) || { name, forecast: 0, fact: 0 }; r.fact += Number(e.amount) || 0; m.set(name, r);
      }
      return [...m.values()].sort((a, b) => (b.forecast + b.fact) - (a.forecast + a.fact));
    };
    const firstWeek = weekStart(ms) < ms ? addDays(weekStart(ms), 7) : ms;
    const mk = (limit, fc, fact, rows, label, from, to) => ({ label, from, to, limit, forecast: fc, fact, rest: limit - fact, rows, overForecast: limit > 0 && fc > limit, overFact: limit > 0 && fact > limit });
    return {
      week: mk(Number(s.budget_food_week) || 0, forecast(w, w), sumExpenses('food', w, we), breakdown(w, w, w, we), 'Неделя', w, we),
      month: mk(Number(s.budget_food_month) || 0, forecast(firstWeek, me), sumExpenses('food', ms, me), breakdown(firstWeek, me, ms, me), 'Месяц', ms, me),
    };
  }
  function studyBudget(date) {
    const s = settings();
    const calc = (from, to, limit, label) => {
      const pays = paymentsList(from, to);
      const extra = S.list('expenses').filter(e => e.category === 'study' && e.date >= from && e.date <= to).sort(byStr('date')).reverse();
      const plan = pays.reduce((a, p) => a + Number(p.amount), 0);
      const paid = pays.filter(p => p.check).reduce((a, p) => a + Number(p.amount), 0);
      const extraSum = extra.reduce((a, e) => a + Number(e.amount), 0);
      const byUser = {}, byCourse = {};
      for (const p of pays) {
        const k = p.user_id || 0;
        byUser[k] = byUser[k] || { user_id: p.user_id, plan: 0, fact: 0 }; byUser[k].plan += p.amount; if (p.check) byUser[k].fact += p.amount;
        byCourse[p.course_id] = byCourse[p.course_id] || { course_id: p.course_id, title: p.title, user_id: p.user_id, plan: 0, fact: 0 };
        byCourse[p.course_id].plan += p.amount; if (p.check) byCourse[p.course_id].fact += p.amount;
      }
      for (const e of extra) { const k = e.for_user_id || 0; byUser[k] = byUser[k] || { user_id: e.for_user_id, plan: 0, fact: 0 }; byUser[k].fact += Number(e.amount); }
      return { label, from, to, limit, plan, paid, extra: extraSum, fact: paid + extraSum, over: limit > 0 && (plan + extraSum) > limit,
        byUser: Object.values(byUser), byCourse: Object.values(byCourse), extraItems: extra };
    };
    const y = date.slice(0, 4);
    return { month: calc(monthStart(date), monthEnd(date), Number(s.budget_study_month) || 0, 'Месяц'), year: calc(`${y}-01-01`, `${y}-12-31`, Number(s.budget_study_year) || 0, 'Год') };
  }

  // ---------- Врачи ----------
  function canSeeMedical(viewer, ownerId) {
    if (isAdmin(viewer) || viewer.id === ownerId) return true;
    const owner = S.get('users', ownerId);
    return !(owner && owner.hide_medical);
  }

  // ---------- Уведомления ----------
  const notifId = (uid, key) => `${uid}~${key}`.replace(/[^\w.\-~:@+]/g, '_').slice(0, 190);
  function notify(userIds, key, type, text, link) {
    for (const uid of new Set(userIds.filter(Boolean))) {
      const id = notifId(uid, key);
      if (S.get('notifications', id)) continue;
      S.put('notifications', { id, n: newId(), user_id: uid, key, type, text, link: link || null, created_at: nowIso(), read: 0 });
    }
  }
  function runNotifications() {
    const s = settings(); const t0 = today(); const tm = nowTime(); const nowMs = Date.now();
    const admins = adminIds(); const us = S.list('users');
    const uname = id => (S.get('users', id) || {}).name || '';
    if (tm >= (s.notify_morning || '08:00')) {
      const occ = occurrences({ from: t0, to: t0, includeUndated: false }).filter(o => o.date === t0 && !o.check);
      for (const u of us) {
        const mine = occ.filter(o => o.assignee_id === u.id);
        if (mine.length) notify([u.id], `today:${t0}`, 'task', `На сегодня у вас задач: ${mine.length} — ${mine.slice(0, 3).map(o => o.title).join(', ')}${mine.length > 3 ? '…' : ''}`, '#/');
      }
    }
    if (tm >= (s.notify_evening || '21:00')) {
      for (const o of occurrences({ from: t0, to: t0, includeUndated: false }).filter(o => o.date === t0 && !o.check && o.assignee_id))
        notify([o.assignee_id, ...admins], `overdue:${o.id}:${o.period}`, 'overdue', `Не выполнено: «${o.title}» (${uname(o.assignee_id)})`, '#/');
    }
    for (const p of paymentsList(addDays(t0, -60), addDays(t0, 31))) {
      if (p.check) continue;
      const to = [...admins, p.responsible_id];
      const days = Math.round((parse(p.due_date) - parse(t0)) / 86400000);
      const rd = p.remind_days == null ? 3 : Number(p.remind_days);
      const amt = `${Math.round(p.amount).toLocaleString('ru-RU')} ${s.currency || '₸'}`;
      if (days < 0) notify(to, `pay:${p.id}:late`, 'payment', `Просрочена оплата: ${p.title} — ${amt} (срок ${p.due_date})`, '#/study/payments');
      else if (days === 0) notify(to, `pay:${p.id}:day`, 'payment', `Сегодня оплата: ${p.title} — ${amt}`, '#/study/payments');
      else if (days <= rd) notify(to, `pay:${p.id}:early`, 'payment', `Через ${days} дн. оплата: ${p.title} — ${amt}`, '#/study/payments');
    }
    for (const v of S.list('visits').filter(v => v.datetime >= addDays(t0, -1))) {
      if (getCheck('visit', v.id)) continue;
      const ms = localToMs(v.datetime) - nowMs; if (ms < 0) continue;
      const who = [v.user_id, ...admins];
      const label = `${v.specialty || v.doctor || 'врач'}${v.clinic ? ', ' + v.clinic : ''} — ${uname(v.user_id)}, ${v.datetime}`;
      if (v.suggested) { if (ms <= 14 * 86400000) notify(who, `checkup:${v.id}`, 'visit', `Подходит срок планового осмотра: ${label}. Подтвердите запись.`, '#/doctors/calendar'); continue; }
      for (const h of String(v.remind_before || '24,2').split(',').map(Number).filter(Boolean).sort((a, b) => b - a))
        if (ms <= h * 3600000) { notify(who, `visit:${v.id}:${h}`, 'visit', `${h >= 24 ? `Через ${Math.round(h / 24)} дн.` : `Через ${h} ч.`} визит: ${label}`, '#/doctors/calendar'); break; }
    }
    for (const e of S.list('events').filter(e => e.date >= t0 && e.date <= addDays(t0, 3))) {
      const buyer = (occurrences({ from: t0, to: t0, section: 'home' }).find(o => o.subsection === 'shopping') || {}).assignee_id;
      notify([...admins, e.responsible_id, buyer], `event:${e.id}`, 'event', `Скоро «${e.title}» (${e.date}${e.guests ? `, гостей: ${e.guests}` : ''}) — проверьте закупку`, '#/food/events');
    }
    const fb = foodBudget(t0);
    for (const p of [fb.week, fb.month]) {
      if (p.overFact) notify(admins, `budget:food:${p.from}:fact`, 'budget', `Траты на питание (${p.label.toLowerCase()}) превысили лимит: ${Math.round(p.fact)} из ${p.limit}`, '#/food/budget');
      else if (p.overForecast) notify(admins, `budget:food:${p.from}:fc`, 'budget', `Прогноз на питание (${p.label.toLowerCase()}) выше лимита: ${Math.round(p.forecast)} из ${p.limit}`, '#/food/budget');
    }
    const sb = studyBudget(t0);
    if (sb.month.over) notify(admins, `budget:study:${sb.month.from}`, 'budget', `Расходы на учёбу за месяц выше лимита: ${Math.round(sb.month.plan + sb.month.extra)} из ${sb.month.limit}`, '#/study/budget');
  }

  // ---------- Маршруты ----------
  const routes = [];
  const route = (method, pattern, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler });
  };
  const pick = (body, fields) => { const o = {}; for (const f of fields) if (f in body) o[f] = body[f] === '' ? null : body[f]; return o; };

  route('POST', '/api/logout', () => { onLogout && onLogout(); return { ok: true }; });
  route('GET', '/api/bootstrap', ({ user }) => ({ me: publicUser(user), users: users().map(publicUser), settings: settings(), stores: S.list('stores').sort(byStr('name')), today: today(), now: nowTime() }));

  // Пользователи
  route('POST', '/api/users', ({ user, body }) => {
    needAdmin(user);
    if (S.list('users').length >= 5) fail(400, 'В «Гнезде» не больше 5 участников');
    if (!body.name) fail(400, 'Нужно имя');
    const r = S.insert('users', { name: body.name, login: body.login || '', role: body.role === 'admin' ? 'admin' : 'member', color: body.color || '#3a7bc2',
      is_student: body.is_student ? 1 : 0, can_edit_menu: body.can_edit_menu ? 1 : 0, hide_medical: body.hide_medical ? 1 : 0 });
    return { id: r.id };
  });
  route('PUT', '/api/users/:id', ({ user, params, body }) => {
    const id = Number(params.id);
    if (!isAdmin(user) && user.id !== id) fail(403, 'Можно менять только свой профиль');
    const u = S.get('users', id) || fail(404, 'Нет такого пользователя');
    const fields = isAdmin(user) ? ['name', 'color', 'role', 'is_student', 'can_edit_menu', 'hide_medical', 'login'] : ['name', 'color'];
    if (isAdmin(user) && body.role === 'member' && u.role === 'admin' && adminIds().length === 1) fail(400, 'Должен остаться хотя бы один администратор');
    const patch = {}; for (const f of fields) if (f in body) patch[f] = typeof body[f] === 'boolean' ? (body[f] ? 1 : 0) : body[f];
    S.update('users', id, patch);
    return { ok: true };
  });
  // Личные ссылки-приглашения: админ сам решает, кто из семьи откроет сайт под каким именем.
  route('GET', '/api/invites', ({ user }) => {
    needAdmin(user);
    return { items: users().map(u => ({ member_id: u.id, code: (S.list('invites').find(i => i.member_id === u.id) || {}).id || null, linked: S.list('links').some(l => l.member_id === u.id) })) };
  });
  route('POST', '/api/invites', ({ user, body }) => {
    needAdmin(user);
    const u = S.get('users', body.member_id) || fail(404, 'Нет такого участника');
    for (const i of S.list('invites').filter(i => i.member_id === u.id)) S.remove('invites', i.id);
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    const rnd = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => abc[b % abc.length]).join('');
    const code = `${String(u.login || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'member'}-${rnd}`;
    S.put('invites', { id: code, member_id: u.id, created_at: nowIso() });
    return { code };
  });
  route('POST', '/api/users/:id/unlink', ({ user, params }) => {
    needAdmin(user);
    for (const l of S.list('links').filter(l => l.member_id === Number(params.id))) S.remove('links', l.id);
    return { ok: true };
  });
  route('DELETE', '/api/users/:id', ({ user, params }) => {
    needAdmin(user);
    const id = Number(params.id);
    if (id === user.id) fail(400, 'Нельзя удалить самого себя');
    S.remove('users', id);
    for (const l of S.list('links').filter(l => l.member_id === id)) S.remove('links', l.id);
    for (const i of S.list('invites').filter(i => i.member_id === id)) S.remove('invites', i.id);
    return { ok: true };
  });
  route('PUT', '/api/settings', ({ user, body }) => {
    needAdmin(user);
    for (const k of Object.keys(DEFAULT_SETTINGS)) if (k in body) S.put('settings', { id: k, value: String(body[k]) });
    return settings();
  });

  // Галочки
  route('POST', '/api/check', ({ user, body }) => {
    const { kind, ref_id, period = 'once', done } = body;
    if (!['task', 'homework', 'meal', 'shop', 'payment', 'visit'].includes(kind)) fail(400, 'Неизвестный тип отметки');
    const key = checkKey(kind, ref_id, period);
    const cur = S.get('checks', key);
    if (done) {
      if (kind === 'payment' && !isAdmin(user)) {
        const p = S.get('payments', ref_id); const c = p && S.get('courses', p.course_id);
        if (!c || c.responsible_id !== user.id) fail(403, 'Отметить оплату может админ или ответственный');
      }
      if (!cur) { S.put('checks', { id: key, kind, ref_id: Number(ref_id), period, user_id: user.id, at: nowIso() }); if (kind === 'visit') suggestNextVisit(Number(ref_id)); }
    } else if (cur) {
      if (cur.user_id !== user.id && !isAdmin(user)) fail(403, 'Снять чужую галочку может только администратор');
      S.remove('checks', key);
    }
    return { check: getCheck(kind, ref_id, period) };
  });
  function suggestNextVisit(visitId) {
    const v = S.get('visits', visitId); if (!v) return;
    if (v.suggested) S.update('visits', v.id, { suggested: 0 });
    if (!v.repeat_months || S.list('visits').some(x => x.prev_visit_id === v.id)) return;
    const [d, t] = v.datetime.split(' ');
    S.insert('visits', { user_id: v.user_id, doctor: v.doctor, specialty: v.specialty, clinic: v.clinic, address: v.address,
      datetime: `${addMonths(d, Number(v.repeat_months))} ${t || '10:00'}`, purpose: 'Плановый осмотр', conclusion: null,
      repeat_months: v.repeat_months, remind_before: v.remind_before, suggested: 1, prev_visit_id: v.id });
  }

  // Задачи
  const TASK_FIELDS = ['section', 'subsection', 'zone', 'title', 'description', 'assignee_id', 'rotation', 'due_date', 'due_time', 'end_date', 'repeat', 'repeat_days'];
  route('GET', '/api/tasks', ({ query }) => { const from = query.from || today(); return { items: occurrences({ from, to: query.to || from, section: query.section || null }) }; });
  route('GET', '/api/tasks/all', ({ query }) => ({
    items: S.list('tasks').filter(t => !query.section || t.section === query.section).sort((a, b) => (b.status || '').localeCompare(a.status || '') || b.id - a.id).map(t => ({ ...t, rotation: json(t.rotation, []) })),
  }));
  function afterTaskSave(id, by) {
    const t = S.get('tasks', id);
    if (!t || t.status !== 'active') return;
    notify([t.assignee_id, ...json(t.rotation, [])].filter(x => x && x !== by.id), `assigned:${id}:${t.assignee_id || 'rot'}`, 'task', `Вам назначена задача «${t.title}»${t.due_date ? ' на ' + t.due_date : ''}`, '#/');
  }
  route('POST', '/api/tasks', ({ user, body }) => {
    if (!body.title) fail(400, 'Нужно название');
    const d = pick(body, TASK_FIELDS);
    d.section = d.section || 'home'; d.repeat = d.repeat || 'none';
    d.status = isAdmin(user) ? 'active' : 'proposed';
    if (!isAdmin(user) && d.section === 'doctors' && (d.assignee_id == null || Number(d.assignee_id) === user.id)) { d.status = 'active'; d.assignee_id = user.id; }
    d.created_by = user.id; d.created_at = nowIso();
    const r = S.insert('tasks', d);
    afterTaskSave(r.id, user);
    if (d.status === 'proposed') notify(adminIds(), `proposed:${r.id}`, 'task', `${user.name} предлагает задачу «${d.title}»`, '#/home/schedule');
    return { id: r.id, status: d.status };
  });
  route('PUT', '/api/tasks/:id', ({ user, params, body }) => {
    const t = S.get('tasks', params.id) || fail(404, 'Задача не найдена');
    if (!isAdmin(user) && !(t.status === 'proposed' && t.created_by === user.id)) fail(403, 'Редактирует задачи администратор');
    S.update('tasks', t.id, pick(body, TASK_FIELDS)); afterTaskSave(t.id, user);
    return { ok: true };
  });
  route('POST', '/api/tasks/:id/approve', ({ user, params }) => { needAdmin(user); S.update('tasks', params.id, { status: 'active' }); afterTaskSave(Number(params.id), user); return { ok: true }; });
  route('DELETE', '/api/tasks/:id', ({ user, params }) => {
    const t = S.get('tasks', params.id) || fail(404, 'Задача не найдена');
    if (!isAdmin(user) && !(t.status === 'proposed' && t.created_by === user.id) && !(t.section === 'doctors' && t.assignee_id === user.id)) fail(403, 'Удаляет задачи администратор');
    S.remove('tasks', t.id);
    for (const c of S.list('checks').filter(c => c.kind === 'task' && c.ref_id === t.id)) S.remove('checks', c.id);
    return { ok: true };
  });
  route('GET', '/api/stats', ({ query }) => {
    const d = query.date || today(); const w = weekStart(d), m = monthStart(d);
    return { week: taskStats(w, addDays(w, 6)), month: taskStats(m, monthEnd(m)) };
  });

  // Общий CRUD
  const own = field => (u, row) => isAdmin(u) || Number(row[field]) === u.id;
  const RES = {
    stores: { fields: ['name', 'address', 'notes'], write: canMenu, sort: (a, b) => byStr('name')(a, b) },
    products: { fields: ['name', 'category', 'unit', 'price', 'store_id'], write: canMenu, sort: (a, b) => byStr('category')(a, b) || byStr('name')(a, b) },
    dishes: { fields: ['name', 'ingredients', 'recipe', 'link'], json: ['ingredients'], write: canMenu, sort: byStr('name') },
    templates: { table: 'menu_templates', fields: ['name', 'data'], json: ['data'], write: canMenu, sort: byStr('name') },
    events: { fields: ['date', 'title', 'kind', 'guests', 'dishes', 'notes', 'responsible_id'], json: ['dishes'], write: isAdmin, sort: byStr('date') },
    shopping: { fields: ['week', 'name', 'qty', 'unit', 'category', 'price', 'store_id', 'source', 'event_id', 'note'], write: canMenu,
      sort: (a, b) => byStr('category')(a, b) || byStr('name')(a, b), filter: q => r => !q.week || r.week === q.week },
    expenses: { fields: ['amount', 'category', 'tag', 'date', 'store_id', 'paid_by', 'for_user_id', 'note'], write: () => true, rowWrite: own('created_by'),
      sort: (a, b) => byStr('date')(b, a) || b.id - a.id,
      filter: q => r => !q.from || (r.date >= q.from && r.date <= (q.to || q.from) && (!q.category || r.category === q.category)),
      before: (u, d, isNew) => { if (isNew) { d.created_by = u.id; d.paid_by = d.paid_by || u.id; d.date = d.date || today(); } } },
    restrictions: { fields: ['user_id', 'product', 'kind', 'note', 'source'], write: () => true,
      rowWrite: (u, r) => isAdmin(u) || Number(r.user_id) === u.id || (r.user_id == null && canMenu(u)), sort: (a, b) => byStr('kind')(a, b) || byStr('product')(a, b) },
    lessons: { fields: ['user_id', 'weekday', 'time_start', 'time_end', 'subject', 'room', 'parity'], write: isAdmin, sort: (a, b) => a.weekday - b.weekday || byStr('time_start')(a, b) },
    courses: { fields: ['user_id', 'title', 'schedule', 'address', 'teacher', 'price', 'pay_period', 'pay_day', 'start_date', 'end_date', 'remind_days', 'responsible_id'],
      json: ['schedule'], write: isAdmin, sort: byStr('title'), after: row => syncPayments(row, true) },
    payments: { fields: ['course_id', 'due_date', 'amount', 'note'], write: isAdmin, sort: byStr('due_date') },
    visits: { fields: ['user_id', 'doctor', 'specialty', 'clinic', 'address', 'datetime', 'purpose', 'conclusion', 'repeat_months', 'remind_before', 'suggested'],
      write: () => true, rowWrite: own('user_id'), sort: (a, b) => byStr('datetime')(b, a), medical: r => r.user_id,
      before: (u, d, isNew) => { if (!isAdmin(u)) d.user_id = u.id; if (isNew && d.suggested == null) d.suggested = 0; } },
    recommendations: { fields: ['visit_id', 'type', 'text', 'days', 'products'], write: () => true, sort: (a, b) => b.id - a.id,
      rowWrite: (u, r) => { const v = S.get('visits', r.visit_id); return isAdmin(u) || (v && v.user_id === u.id); },
      medical: r => (S.get('visits', r.visit_id) || {}).user_id, after: row => applyDiet(row) },
  };
  const NUMERIC = new Set(['user_id', 'store_id', 'paid_by', 'for_user_id', 'course_id', 'visit_id', 'event_id', 'responsible_id', 'weekday', 'guests', 'price', 'amount', 'qty', 'pay_day', 'remind_days', 'repeat_months', 'days', 'suggested', 'assignee_id']);
  const coerce = d => { for (const k of Object.keys(d)) if (NUMERIC.has(k) && d[k] != null) d[k] = Number(d[k]); return d; };
  const decode = (cfg, row) => { if (!row) return row; const r = { ...row }; for (const j of cfg.json || []) r[j] = json(r[j], []); return r; };
  for (const [name, cfg] of Object.entries(RES)) {
    const table = cfg.table || name;
    route('GET', `/api/r/${name}`, ({ user, query }) => {
      const f = cfg.filter ? cfg.filter(query) : () => true;
      return { items: S.list(table).filter(f).filter(r => !cfg.medical || canSeeMedical(user, cfg.medical(r))).sort(cfg.sort || ((a, b) => a.id - b.id)).map(r => decode(cfg, r)) };
    });
    route('POST', `/api/r/${name}`, ({ user, body }) => {
      if (!cfg.write(user)) fail(403, 'Недостаточно прав');
      const d = coerce(pick(body, cfg.fields));
      cfg.before && cfg.before(user, d, true);
      if (cfg.rowWrite && !cfg.rowWrite(user, d)) fail(403, 'Недостаточно прав');
      const row = S.insert(table, d);
      cfg.after && cfg.after(row, user);
      return decode(cfg, row);
    });
    route('PUT', `/api/r/${name}/:id`, ({ user, params, body }) => {
      const row = S.get(table, params.id) || fail(404, 'Не найдено');
      if (!cfg.write(user) || (cfg.rowWrite && !cfg.rowWrite(user, row))) fail(403, 'Недостаточно прав');
      const d = coerce(pick(body, cfg.fields));
      cfg.before && cfg.before(user, d, false);
      const fresh = S.update(table, row.id, d);
      cfg.after && cfg.after(fresh, user);
      return decode(cfg, fresh);
    });
    route('DELETE', `/api/r/${name}/:id`, ({ user, params }) => {
      const row = S.get(table, params.id) || fail(404, 'Не найдено');
      if (!cfg.write(user) || (cfg.rowWrite && !cfg.rowWrite(user, row))) fail(403, 'Недостаточно прав');
      S.remove(table, row.id);
      if (name === 'recommendations') for (const r of S.list('restrictions').filter(r => r.source === `rec:${row.id}`)) S.remove('restrictions', r.id);
      if (name === 'courses') for (const p of S.list('payments').filter(p => p.course_id === row.id)) S.remove('payments', p.id);
      return { ok: true };
    });
  }

  // Питание
  const upsertMenu = (date, meal, dish_id, cook_id, subs) => {
    const cur = S.list('menu').find(m => m.date === date && m.meal === meal);
    if (cur) S.update('menu', cur.id, { dish_id, cook_id, subs }); else S.insert('menu', { date, meal, dish_id, cook_id, subs });
  };
  route('GET', '/api/menu', ({ query }) => {
    const week = weekStart(query.week || today()); const to = addDays(week, 6);
    const rows = S.list('menu').filter(m => m.date >= week && m.date <= to);
    const portions = Number(settings().portions) || 5;
    const events = S.list('events').filter(e => e.date >= week && e.date <= to).map(e => ({ ...e, dishes: json(e.dishes, []) }));
    const items = rows.map(r => {
      const subs = json(r.subs, []);
      const guests = events.filter(e => e.date === r.date).reduce((s, e) => s + (Number(e.guests) || 0), 0);
      return { ...r, subs, check: getCheck('meal', r.id), warnings: menuWarnings(S.get('dishes', r.dish_id), subs), people: portions + guests };
    });
    return { week, items, dishes: S.list('dishes').sort(byStr('name')).map(d => ({ ...d, ingredients: json(d.ingredients, []) })), events,
      eventWarnings: events.map(e => ({ event_id: e.id, warnings: e.dishes.flatMap(id => menuWarnings(S.get('dishes', id), [])) })), portions };
  });
  route('PUT', '/api/menu', ({ user, body }) => {
    needMenu(user);
    const { date, meal } = body;
    if (!date || !['breakfast', 'dinner'].includes(meal)) fail(400, 'Нужны дата и приём пищи');
    if (!body.dish_id) { const cur = S.list('menu').find(m => m.date === date && m.meal === meal); if (cur) S.remove('menu', cur.id); return { ok: true }; }
    upsertMenu(date, meal, Number(body.dish_id), body.cook_id ? Number(body.cook_id) : null, body.subs || []);
    if (body.cook_id && Number(body.cook_id) !== user.id) {
      const d = S.get('dishes', body.dish_id);
      notify([Number(body.cook_id)], `cook:${date}:${meal}:${body.dish_id}`, 'task', `Вы готовите ${meal === 'breakfast' ? 'завтрак' : 'ужин'} ${date}: ${d ? d.name : ''}`, '#/food/menu');
    }
    return { ok: true };
  });
  route('POST', '/api/menu/copy', ({ user, body }) => {
    needMenu(user);
    const week = weekStart(body.week), from = addDays(week, -7), to = addDays(from, 6);
    for (const r of S.list('menu').filter(m => m.date >= from && m.date <= to)) upsertMenu(addDays(r.date, 7), r.meal, r.dish_id, r.cook_id, json(r.subs, []));
    return { ok: true };
  });
  route('POST', '/api/menu/save-template', ({ user, body }) => {
    needMenu(user);
    const week = weekStart(body.week);
    const data = S.list('menu').filter(m => m.date >= week && m.date <= addDays(week, 6)).map(r => ({ weekday: weekday(r.date), meal: r.meal, dish_id: r.dish_id, cook_id: r.cook_id, subs: json(r.subs, []) }));
    return { id: S.insert('menu_templates', { name: body.name || `Шаблон от ${week}`, data }).id };
  });
  route('POST', '/api/menu/apply-template', ({ user, body }) => {
    needMenu(user);
    const tpl = S.get('menu_templates', body.template_id) || fail(404, 'Шаблон не найден');
    const week = weekStart(body.week);
    for (const r of json(tpl.data, [])) upsertMenu(addDays(week, r.weekday - 1), r.meal, r.dish_id, r.cook_id, r.subs || []);
    return { ok: true };
  });
  route('GET', '/api/shopping', ({ query }) => {
    const week = weekStart(query.week || today());
    const items = S.list('shopping').filter(s => s.week === week).sort((a, b) => byStr('category')(a, b) || byStr('name')(a, b))
      .map(s => ({ ...s, event_title: s.event_id ? (S.get('events', s.event_id) || {}).title || null : null, check: getCheck('shop', s.id) }));
    return { week, items, total: items.reduce((a, i) => a + (Number(i.price) || 0), 0) };
  });
  route('POST', '/api/shopping/generate', ({ user, body }) => { needMenu(user); return { added: generateShopping(weekStart(body.week || today())) }; });
  route('GET', '/api/budget/food', ({ query }) => foodBudget(query.date || today()));
  route('GET', '/api/budget/study', ({ query }) => studyBudget(query.date || today()));

  // Учёба
  route('GET', '/api/lessons/week', ({ query }) => {
    const week = weekStart(query.week || today());
    const parity = isoWeek(week) % 2 === 0 ? 'even' : 'odd';
    const lessons = S.list('lessons').sort((a, b) => a.weekday - b.weekday || byStr('time_start')(a, b)).filter(l => !l.parity || l.parity === 'all' || l.parity === parity);
    const courses = S.list('courses').map(c => ({ ...c, schedule: json(c.schedule, []) }));
    return {
      week, parity,
      lessons: lessons.map(l => { const date = addDays(week, l.weekday - 1); return { ...l, date, check: getCheck('homework', l.id, date) }; }),
      courses: courses.flatMap(c => c.schedule.map(s => ({ course_id: c.id, title: c.title, user_id: c.user_id, weekday: Number(s.weekday), time: s.time, address: c.address, date: addDays(week, Number(s.weekday) - 1) }))),
    };
  });
  route('GET', '/api/payments', ({ query }) => { const t0 = today(); return { items: paymentsList(query.from || addDays(t0, -90), query.to || addDays(t0, 120)) }; });

  // Врачи
  route('GET', '/api/visits', ({ user }) => {
    const visits = S.list('visits').filter(v => canSeeMedical(user, v.user_id)).sort(byStr('datetime'));
    const recs = S.list('recommendations').sort((a, b) => a.id - b.id);
    const files = S.list('files').filter(f => f.owner_kind === 'visit');
    return { items: visits.map(v => ({ ...v, check: getCheck('visit', v.id), recommendations: recs.filter(r => r.visit_id === v.id), files: files.filter(f => f.owner_id === v.id) })) };
  });
  route('POST', '/api/recommendations/:id/to-task', ({ user, params, body }) => {
    const r = S.get('recommendations', params.id) || fail(404, 'Рекомендация не найдена');
    const v = S.get('visits', r.visit_id);
    if (!isAdmin(user) && v.user_id !== user.id) fail(403, 'Недостаточно прав');
    const start = body.start || today();
    const t = S.insert('tasks', { section: 'doctors', subsection: 'recs', title: String(r.text).slice(0, 120), description: `По рекомендации: ${v.specialty || v.doctor || 'врач'} (${v.datetime.slice(0, 10)})`,
      assignee_id: v.user_id, due_date: start, due_time: body.time || null, repeat: r.days ? 'daily' : 'none', end_date: r.days ? addDays(start, Number(r.days) - 1) : null,
      status: 'active', created_by: user.id, created_at: nowIso(), source: `rec:${r.id}` });
    S.update('recommendations', r.id, { task_id: t.id });
    afterTaskSave(t.id, user);
    return { id: t.id };
  });
  function applyDiet(rec) {
    for (const x of S.list('restrictions').filter(x => x.source === `rec:${rec.id}`)) S.remove('restrictions', x.id);
    if (rec.type !== 'diet' || !rec.products) return;
    const v = S.get('visits', rec.visit_id); if (!v) return;
    for (const p of String(rec.products).split(/[,;\n]/).map(s => s.trim()).filter(Boolean))
      S.insert('restrictions', { user_id: v.user_id, product: p, kind: 'forbidden', note: `Рекомендация врача: ${v.specialty || v.doctor || ''}`, source: `rec:${rec.id}` });
  }

  // Файлы (в артефакте — хранилище ассетов)
  route('POST', '/api/files', async ({ user, body }) => {
    const { owner_kind, owner_id, name, mime, data } = body;
    if (!['visit', 'expense'].includes(owner_kind)) fail(400, 'Неверный тип');
    if (owner_kind === 'visit') { const v = S.get('visits', owner_id) || fail(404, 'Визит не найден'); if (!isAdmin(user) && v.user_id !== user.id) fail(403, 'Недостаточно прав'); }
    if (!assets) fail(400, 'Загрузка файлов здесь недоступна');
    const bin = Uint8Array.from(atob(String(data || '')), c => c.charCodeAt(0));
    if (!bin.length) fail(400, 'Файл пустой');
    let up;
    try { up = await assets.upload(new Blob([bin], { type: mime || 'application/octet-stream' })); }
    catch (e) { fail(400, e && e.code === 'unsupported_type' ? 'Можно загрузить только фото (PNG, JPG, WebP) или PDF' : e && e.code === 'too_large' ? 'Файл больше 20 МБ' : 'Не удалось загрузить файл'); }
    const r = S.insert('files', { owner_kind, owner_id: Number(owner_id), name: name || 'file', mime: up.contentType, size: up.sizeBytes, asset_id: up.id, url: '/_blob/' + up.id, created_at: nowIso() });
    return { id: r.id };
  });
  route('GET', '/api/files', ({ query }) => ({ items: S.list('files').filter(f => f.owner_kind === query.owner_kind && f.owner_id === Number(query.owner_id)) }));
  route('DELETE', '/api/files/:id', async ({ user, params }) => {
    const f = S.get('files', params.id) || fail(404, 'Файл не найден');
    if (f.owner_kind === 'visit') { const v = S.get('visits', f.owner_id); if (!isAdmin(user) && (!v || v.user_id !== user.id)) fail(403, 'Недостаточно прав'); }
    else if (!isAdmin(user)) { const e = S.get('expenses', f.owner_id); if (!e || e.created_by !== user.id) fail(403, 'Недостаточно прав'); }
    S.remove('files', f.id);
    if (assets && f.asset_id) { try { await assets.delete(f.asset_id); } catch { /* файл уже удалён или чужой */ } }
    return { ok: true };
  });

  // Главная
  route('GET', '/api/dashboard', ({ user }) => {
    const t0 = today(), in7 = addDays(t0, 7);
    const tasks = occurrences({ from: addDays(t0, -3), to: t0 }).filter(o => (o.assignee_id === user.id || !o.assignee_id) && (o.date === t0 || !o.date || o.overdue));
    const menu = S.list('menu').filter(m => m.date === t0).map(m => ({ ...m, dish_name: (S.get('dishes', m.dish_id) || {}).name || null, subs: json(m.subs, []), check: getCheck('meal', m.id) }));
    const w = weekStart(t0);
    const visits = S.list('visits').filter(v => v.datetime >= t0 && v.datetime <= in7 + ' 23:59' && canSeeMedical(user, v.user_id) && !getCheck('visit', v.id)).sort(byStr('datetime'));
    return {
      today: t0, tasks, menu,
      payments: paymentsList(addDays(t0, -60), in7).filter(p => !p.check), visits,
      events: S.list('events').filter(e => e.date >= t0 && e.date <= in7).sort(byStr('date')),
      stats: taskStats(w, addDays(w, 6)), budget: foodBudget(t0),
      shoppingLeft: S.list('shopping').filter(s => s.week === w && !getCheck('shop', s.id)).length,
    };
  });

  // Уведомления
  route('GET', '/api/notifications', ({ user }) => {
    const mine = S.list('notifications').filter(n => n.user_id === user.id).sort((a, b) => b.n - a.n);
    return { items: mine.slice(0, 60), unread: mine.filter(n => !n.read).length };
  });
  route('POST', '/api/notifications/read', ({ user, body }) => {
    for (const n of S.list('notifications').filter(n => n.user_id === user.id && !n.read && (!body.id || String(n.id) === String(body.id)))) S.update('notifications', n.id, { read: 1 });
    return { ok: true };
  });

  async function handle(method, url, body) {
    const u = new URL(url, 'http://local');
    const r = routes.find(x => x.method === method && x.re.test(u.pathname));
    if (!r) fail(404, 'Нет такого адреса API');
    const user = getMe();
    if (!user) fail(401, 'Нужно выбрать участника');
    const m = u.pathname.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const res = await r.handler({ user, params, body: body || {}, query: Object.fromEntries(u.searchParams) });
    return JSON.parse(JSON.stringify(res ?? { ok: true }));
  }

  return {
    handle, runNotifications, settings,
    syncAllPayments: () => { for (const c of S.list('courses')) syncPayments(c); },
    pruneNotifications(days = 60) { const lim = new Date(Date.now() - days * 86400000).toISOString(); for (const n of S.list('notifications')) if (n.read && n.created_at < lim) S.remove('notifications', n.id); },
  };
}
