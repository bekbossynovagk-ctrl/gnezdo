'use strict';
// Бизнес-логика: даты в часовом поясе Asia/Qyzylorda (UTC+5), повторяющиеся задачи,
// оплаты, список покупок, проверка меню, бюджеты, уведомления.
const { all, get, run, tx, settings } = require('./db');

// ---------- Даты ----------
const TZ_OFFSET_MIN = 5 * 60; // Asia/Qyzylorda, UTC+5 круглый год
const localNow = () => new Date(Date.now() + TZ_OFFSET_MIN * 60000); // читать через getUTC*
const today = () => localNow().toISOString().slice(0, 10);
const nowTime = () => localNow().toISOString().slice(11, 16);
const nowLocalStr = () => localNow().toISOString().slice(0, 16).replace('T', ' ');
const parse = d => new Date(d + 'T00:00:00Z');
const fmt = d => d.toISOString().slice(0, 10);
function addDays(d, n) { const x = parse(d); x.setUTCDate(x.getUTCDate() + n); return fmt(x); }
function addMonths(d, n) {
  const x = parse(d); const day = x.getUTCDate();
  x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(day, last)); return fmt(x);
}
const weekday = d => { const w = parse(d).getUTCDay(); return w === 0 ? 7 : w; }; // 1=пн … 7=вс
const weekStart = d => addDays(d, 1 - weekday(d));
const monthStart = d => d.slice(0, 7) + '-01';
const monthEnd = d => addDays(addMonths(monthStart(d), 1), -1);
function isoWeek(d) {
  const x = parse(d); x.setUTCDate(x.getUTCDate() + 4 - weekday(d));
  const y = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return Math.ceil(((x - y) / 86400000 + 1) / 7);
}
function range(from, to) { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }
// Местное "YYYY-MM-DD HH:MM" → миллисекунды UTC
const localToMs = s => Date.parse(s.replace(' ', 'T') + ':00Z') - TZ_OFFSET_MIN * 60000;

const json = (s, def) => { try { return s ? JSON.parse(s) : def; } catch { return def; } };
const isAdmin = u => u && u.role === 'admin';
const adminIds = () => all("SELECT id FROM users WHERE role='admin'").map(r => r.id);

// ---------- Галочки ----------
function checksMap(kind, ids) {
  const m = new Map();
  if (!ids.length) return m;
  const rows = all(`SELECT * FROM checks WHERE kind=? AND ref_id IN (${ids.map(() => '?').join(',')})`, kind, ...ids);
  for (const r of rows) m.set(`${r.ref_id}|${r.period}`, { user_id: r.user_id, at: r.at });
  return m;
}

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
  if (rot.length) {
    const weeks = Math.floor(parse(weekStart(d)).getTime() / (7 * 86400000));
    return rot[((weeks % rot.length) + rot.length) % rot.length];
  }
  return t.assignee_id || null;
}

/** Экземпляры задач в диапазоне дат (с учётом повторов, ротации и отметок). */
function occurrences({ from, to, section, userId, includeUndated = true }) {
  let tasks = all("SELECT * FROM tasks WHERE status='active'" + (section ? ' AND section=?' : ''), ...(section ? [section] : []));
  const checks = checksMap('task', tasks.map(t => t.id));
  const t0 = today(), tm = nowTime();
  const out = [];
  const push = (t, date, period) => {
    const check = checks.get(`${t.id}|${period}`) || null;
    const assignee = date ? assigneeFor(t, date) : (t.assignee_id || null);
    if (userId && assignee && assignee !== userId) return;
    const overdue = !check && !!date && (date < t0 || (date === t0 && t.due_time && t.due_time < tm));
    out.push({ ...t, rotation: json(t.rotation, []), date, period, assignee_id: assignee, check, overdue });
  };
  for (const t of tasks) {
    if (t.repeat === 'none') {
      const period = 'once';
      if (!t.due_date) { if (includeUndated) push(t, null, period); continue; }
      if (t.due_date >= from && t.due_date <= to) push(t, t.due_date, period);
      else if (t.due_date < from && to >= t0 && !checks.get(`${t.id}|once`)) push(t, t.due_date, period); // просроченные разовые
      continue;
    }
    for (const d of range(from, to)) if (taskOccursOn(t, d)) push(t, d, d);
  }
  return out.sort((a, b) => (a.date || '9') .localeCompare(b.date || '9') || (a.due_time || '99').localeCompare(b.due_time || '99'));
}

function taskStats(from, to) {
  const occ = occurrences({ from, to: to > today() ? today() : to, includeUndated: false })
    .filter(o => o.date && o.date >= from);
  const users = all('SELECT id, name FROM users');
  const stat = Object.fromEntries(users.map(u => [u.id, { user_id: u.id, assigned: 0, done: 0, doneTotal: 0 }]));
  for (const o of occ) {
    if (o.assignee_id && stat[o.assignee_id]) { stat[o.assignee_id].assigned++; if (o.check) stat[o.assignee_id].done++; }
    if (o.check && stat[o.check.user_id]) stat[o.check.user_id].doneTotal++;
  }
  return Object.values(stat);
}

// ---------- Курсы и оплаты ----------
// reset=true — курс изменили: пересоздаём будущие неоплаченные платежи.
function syncPayments(course, reset = false) {
  const t0 = today();
  if (reset) {
    const unpaidFuture = all('SELECT p.id FROM payments p LEFT JOIN checks c ON c.kind=\'payment\' AND c.ref_id=p.id WHERE p.course_id=? AND p.due_date>=? AND c.ref_id IS NULL', course.id, t0);
    for (const p of unpaidFuture) run('DELETE FROM payments WHERE id=?', p.id);
  }
  if (!course.price || !course.start_date) return;
  if (course.pay_period === 'monthly') {
    const horizon = course.end_date && course.end_date < addMonths(t0, 12) ? course.end_date : addMonths(t0, 12);
    let m = monthStart(course.start_date);
    const day = Math.max(1, Math.min(28, Number(course.pay_day) || 1));
    for (let i = 0; i < 60 && m <= horizon; i++, m = addMonths(m, 1)) {
      const due = m.slice(0, 8) + String(day).padStart(2, '0');
      if (due < course.start_date && i === 0) continue;
      if (course.end_date && due > course.end_date) break;
      run('INSERT OR IGNORE INTO payments(course_id,due_date,amount) VALUES(?,?,?)', course.id, due, course.price);
    }
  } else {
    run('INSERT OR IGNORE INTO payments(course_id,due_date,amount) VALUES(?,?,?)', course.id, course.start_date, course.price);
  }
}
function syncAllPayments() { for (const c of all('SELECT * FROM courses')) syncPayments(c); }

function paymentsList(from, to) {
  const rows = all(`SELECT p.*, c.title, c.user_id, c.responsible_id, c.remind_days FROM payments p JOIN courses c ON c.id=p.course_id
    WHERE p.due_date BETWEEN ? AND ? ORDER BY p.due_date`, from, to);
  const ch = checksMap('payment', rows.map(r => r.id));
  const t0 = today();
  return rows.map(r => { const check = ch.get(`${r.id}|once`) || null; return { ...r, check, overdue: !check && r.due_date < t0 }; });
}

// ---------- Ограничения в питании и проверка меню ----------
function norm(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').trim(); }
function matches(ingredient, product) {
  const a = norm(ingredient), b = norm(product);
  if (!a || !b) return false;
  return a.includes(b) || b.includes(a) || (b.length > 4 && a.includes(b.slice(0, b.length - 1)));
}
function menuWarnings(dish, subs) {
  if (!dish) return [];
  const ingr = json(dish.ingredients, []);
  const restr = all("SELECT r.*, u.name AS user_name FROM restrictions r JOIN users u ON u.id=r.user_id WHERE r.kind IN ('forbidden','unwanted')");
  const subUsers = new Set((subs || []).map(s => Number(s.user_id)));
  const out = [];
  for (const r of restr) {
    const hit = ingr.find(i => matches(i.name, r.product)) || (matches(dish.name, r.product) ? { name: dish.name } : null);
    if (hit) out.push({ user_id: r.user_id, user_name: r.user_name, product: r.product, ingredient: hit.name, kind: r.kind, resolved: subUsers.has(r.user_id) });
  }
  return out;
}

// ---------- Список покупок ----------
function findProduct(name) {
  const n = norm(name);
  return all('SELECT * FROM products').find(p => norm(p.name) === n) || all('SELECT * FROM products').find(p => matches(name, p.name)) || null;
}
function generateShopping(week) {
  const portions = Number(settings().portions) || 5;
  return tx(() => {
    const auto = all("SELECT s.* , c.ref_id AS bought FROM shopping s LEFT JOIN checks c ON c.kind='shop' AND c.ref_id=s.id WHERE s.week=? AND s.source IN ('menu','event')", week);
    for (const s of auto) if (!s.bought) run('DELETE FROM shopping WHERE id=?', s.id);
    const bought = auto.filter(s => s.bought);
    const agg = new Map();
    const add = (ing, factor, source, eventId) => {
      if (!ing || !ing.name) return;
      const key = `${norm(ing.name)}|${norm(ing.unit)}|${eventId || ''}`;
      const cur = agg.get(key) || { name: ing.name.trim(), unit: ing.unit || '', qty: 0, source, event_id: eventId || null };
      cur.qty += (Number(ing.qty) || 0) * factor;
      agg.set(key, cur);
    };
    for (const d of range(week, addDays(week, 6))) {
      const evs = all('SELECT * FROM events WHERE date=?', d);
      const guests = evs.reduce((s, e) => s + (Number(e.guests) || 0), 0);
      const factor = (portions + guests) / portions;
      const mainEvent = evs[0];
      for (const m of all('SELECT d.* FROM menu m JOIN dishes d ON d.id=m.dish_id WHERE m.date=?', d))
        for (const ing of json(m.ingredients, [])) add(ing, factor, guests ? 'event' : 'menu', guests ? mainEvent.id : null);
      for (const e of evs) {
        const ids = json(e.dishes, []);
        const f = (portions + (Number(e.guests) || 0)) / portions;
        for (const id of ids) { const dish = get('SELECT * FROM dishes WHERE id=?', id); if (dish) for (const ing of json(dish.ingredients, [])) add(ing, f, 'event', e.id); }
      }
    }
    let n = 0;
    for (const it of agg.values()) {
      const already = bought.filter(b => norm(b.name) === norm(it.name) && norm(b.unit) === norm(it.unit) && (b.event_id || null) === it.event_id)
        .reduce((s, b) => s + (Number(b.qty) || 0), 0);
      const qty = Math.round((it.qty - already) * 100) / 100;
      if (qty <= 0) continue;
      const p = findProduct(it.name);
      const price = p && p.price ? Math.round(p.price * qty) : null;
      run('INSERT INTO shopping(week,name,qty,unit,category,price,store_id,source,event_id) VALUES(?,?,?,?,?,?,?,?,?)',
        week, it.name, qty, it.unit || (p && p.unit) || '', (p && p.category) || 'Прочее', price, p ? p.store_id : null, it.source, it.event_id);
      n++;
    }
    return n;
  });
}

// ---------- Бюджеты ----------
function sumExpenses(category, from, to) {
  return get('SELECT COALESCE(SUM(amount),0) AS s FROM expenses WHERE category=? AND date BETWEEN ? AND ?', category, from, to).s;
}
function foodBudget(date) {
  const s = settings();
  const w = weekStart(date), we = addDays(w, 6), ms = monthStart(date), me = monthEnd(date);
  const forecast = (fromW, toW) => get('SELECT COALESCE(SUM(price),0) AS s FROM shopping WHERE week BETWEEN ? AND ?', fromW, toW).s;
  const breakdown = (fromW, toW, from, to) => {
    const fc = all(`SELECT CASE WHEN s.source='event' THEN 'Праздник: ' || COALESCE(e.title,'') ELSE COALESCE(s.category,'Прочее') END AS name,
      SUM(COALESCE(s.price,0)) AS forecast FROM shopping s LEFT JOIN events e ON e.id=s.event_id WHERE s.week BETWEEN ? AND ? GROUP BY name`, fromW, toW);
    const fa = all("SELECT COALESCE(NULLIF(tag,''),'Без категории') AS name, SUM(amount) AS fact FROM expenses WHERE category='food' AND date BETWEEN ? AND ? GROUP BY name", from, to);
    const m = new Map();
    for (const r of fc) m.set(r.name, { name: r.name, forecast: r.forecast, fact: 0 });
    for (const r of fa) m.set(r.name, { ...(m.get(r.name) || { name: r.name, forecast: 0 }), fact: r.fact });
    return [...m.values()].sort((a, b) => (b.forecast + b.fact) - (a.forecast + a.fact));
  };
  const firstWeek = weekStart(ms) < ms ? addDays(weekStart(ms), 7) : ms; // недели, начинающиеся в этом месяце
  const mk = (limit, fc, fact, rows, label, from, to) => ({ label, from, to, limit, forecast: fc, fact, rest: limit - fact, rows,
    overForecast: limit > 0 && fc > limit, overFact: limit > 0 && fact > limit });
  return {
    week: mk(Number(s.budget_food_week) || 0, forecast(w, w), sumExpenses('food', w, we), breakdown(w, w, w, we), 'Неделя', w, we),
    month: mk(Number(s.budget_food_month) || 0, forecast(firstWeek, me), sumExpenses('food', ms, me), breakdown(firstWeek, me, ms, me), 'Месяц', ms, me),
  };
}
function studyBudget(date) {
  const s = settings();
  const calc = (from, to, limit, label) => {
    const pays = paymentsList(from, to);
    const extra = all("SELECT * FROM expenses WHERE category='study' AND date BETWEEN ? AND ?", from, to);
    const plan = pays.reduce((a, p) => a + p.amount, 0);
    const paid = pays.filter(p => p.check).reduce((a, p) => a + p.amount, 0);
    const extraSum = extra.reduce((a, e) => a + e.amount, 0);
    const byUser = {}, byCourse = {};
    for (const p of pays) {
      const k = p.user_id || 0;
      byUser[k] = byUser[k] || { user_id: p.user_id, plan: 0, fact: 0 };
      byUser[k].plan += p.amount; if (p.check) byUser[k].fact += p.amount;
      byCourse[p.course_id] = byCourse[p.course_id] || { course_id: p.course_id, title: p.title, user_id: p.user_id, plan: 0, fact: 0 };
      byCourse[p.course_id].plan += p.amount; if (p.check) byCourse[p.course_id].fact += p.amount;
    }
    for (const e of extra) {
      const k = e.for_user_id || 0;
      byUser[k] = byUser[k] || { user_id: e.for_user_id, plan: 0, fact: 0 };
      byUser[k].fact += e.amount;
    }
    const fact = paid + extraSum;
    return { label, from, to, limit, plan, paid, extra: extraSum, fact, over: limit > 0 && (plan + extraSum) > limit,
      byUser: Object.values(byUser), byCourse: Object.values(byCourse), extraItems: extra };
  };
  const y = date.slice(0, 4);
  return {
    month: calc(monthStart(date), monthEnd(date), Number(s.budget_study_month) || 0, 'Месяц'),
    year: calc(`${y}-01-01`, `${y}-12-31`, Number(s.budget_study_year) || 0, 'Год'),
  };
}

// ---------- Врачи: видимость ----------
function canSeeMedical(viewer, ownerId) {
  if (isAdmin(viewer) || viewer.id === ownerId) return true;
  const owner = get('SELECT hide_medical FROM users WHERE id=?', ownerId);
  return !(owner && owner.hide_medical);
}

// ---------- Уведомления ----------
function notify(userIds, key, type, text, link) {
  for (const uid of new Set(userIds.filter(Boolean)))
    run('INSERT OR IGNORE INTO notifications(user_id,key,type,text,link) VALUES(?,?,?,?,?)', uid, key, type, text, link || null);
}

function runNotifications() {
  const s = settings(); const t0 = today(); const tm = nowTime(); const nowMs = Date.now();
  const admins = adminIds();
  const users = all('SELECT id, name FROM users');
  const uname = id => (users.find(u => u.id === id) || {}).name || '';
  // Задачи на сегодня — утром
  if (tm >= (s.notify_morning || '08:00')) {
    const occ = occurrences({ from: t0, to: t0, includeUndated: false }).filter(o => o.date === t0 && !o.check);
    for (const u of users) {
      const mine = occ.filter(o => o.assignee_id === u.id);
      if (mine.length) notify([u.id], `today:${t0}`, 'task', `На сегодня у вас задач: ${mine.length} — ${mine.slice(0, 3).map(o => o.title).join(', ')}${mine.length > 3 ? '…' : ''}`, '#/');
    }
  }
  // Просроченные — вечером
  if (tm >= (s.notify_evening || '21:00')) {
    const occ = occurrences({ from: t0, to: t0, includeUndated: false }).filter(o => o.date === t0 && !o.check && o.assignee_id);
    for (const o of occ) notify([o.assignee_id, ...admins], `overdue:${o.id}:${o.period}`, 'overdue', `Не выполнено: «${o.title}» (${uname(o.assignee_id)})`, '#/');
  }
  // Оплаты курсов
  for (const p of paymentsList(addDays(t0, -60), addDays(t0, 31))) {
    if (p.check) continue;
    const to = [...admins, p.responsible_id];
    const days = Math.round((parse(p.due_date) - parse(t0)) / 86400000);
    const rd = p.remind_days == null ? 3 : p.remind_days;
    const amt = `${Math.round(p.amount).toLocaleString('ru-RU')} ${s.currency || '₸'}`;
    if (days < 0) notify(to, `pay:${p.id}:late`, 'payment', `Просрочена оплата: ${p.title} — ${amt} (срок ${p.due_date})`, '#/study/payments');
    else if (days === 0) notify(to, `pay:${p.id}:day`, 'payment', `Сегодня оплата: ${p.title} — ${amt}`, '#/study/payments');
    else if (days <= rd) notify(to, `pay:${p.id}:early`, 'payment', `Через ${days} дн. оплата: ${p.title} — ${amt}`, '#/study/payments');
  }
  // Визиты к врачам
  const visits = all('SELECT * FROM visits WHERE datetime >= ?', addDays(t0, -1));
  const visitChecks = checksMap('visit', visits.map(v => v.id));
  for (const v of visits) {
    if (visitChecks.get(`${v.id}|once`)) continue;
    const ms = localToMs(v.datetime) - nowMs;
    if (ms < 0) continue;
    const who = [v.user_id, ...admins];
    const label = `${v.specialty || v.doctor || 'врач'}${v.clinic ? ', ' + v.clinic : ''} — ${uname(v.user_id)}, ${v.datetime}`;
    if (v.suggested) { if (ms <= 14 * 86400000) notify(who, `checkup:${v.id}`, 'visit', `Подходит срок планового осмотра: ${label}. Подтвердите запись.`, '#/doctors/calendar'); continue; }
    for (const h of String(v.remind_before || '24,2').split(',').map(Number).filter(Boolean).sort((a, b) => b - a)) {
      if (ms <= h * 3600000) { notify(who, `visit:${v.id}:${h}`, 'visit', `${h >= 24 ? `Через ${Math.round(h / 24)} дн.` : `Через ${h} ч.`} визит: ${label}`, '#/doctors/calendar'); break; }
    }
  }
  // Праздники и гости — за 3 дня
  for (const e of all('SELECT * FROM events WHERE date BETWEEN ? AND ?', t0, addDays(t0, 3))) {
    const buyer = (occurrences({ from: t0, to: t0, section: 'home' }).find(o => o.subsection === 'shopping') || {}).assignee_id;
    notify([...admins, e.responsible_id, buyer], `event:${e.id}`, 'event', `Скоро «${e.title}» (${e.date}${e.guests ? `, гостей: ${e.guests}` : ''}) — проверьте закупку`, '#/food/events');
  }
  // Превышение бюджета
  const fb = foodBudget(t0);
  for (const p of [fb.week, fb.month]) {
    if (p.overFact) notify(admins, `budget:food:${p.from}:fact`, 'budget', `Траты на питание (${p.label.toLowerCase()}) превысили лимит: ${Math.round(p.fact)} из ${p.limit}`, '#/food/budget');
    else if (p.overForecast) notify(admins, `budget:food:${p.from}:fc`, 'budget', `Прогноз на питание (${p.label.toLowerCase()}) выше лимита: ${Math.round(p.forecast)} из ${p.limit}`, '#/food/budget');
  }
  const sb = studyBudget(t0);
  if (sb.month.over) notify(admins, `budget:study:${sb.month.from}`, 'budget', `Расходы на учёбу за месяц выше лимита: ${Math.round(sb.month.plan + sb.month.extra)} из ${sb.month.limit}`, '#/study/budget');
}

module.exports = {
  today, nowTime, nowLocalStr, addDays, addMonths, weekday, weekStart, monthStart, monthEnd, isoWeek, range, localToMs, json,
  isAdmin, adminIds, checksMap, occurrences, taskStats, syncPayments, syncAllPayments, paymentsList,
  menuWarnings, generateShopping, foodBudget, studyBudget, canSeeMedical, notify, runNotifications, norm,
};
