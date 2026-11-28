// Раздел «Домашняя работа».
import { api, esc, avatar, bar, checkBtn, empty, fmtDate, isAdmin, money, repeatLabel, state, tabsBar, today, userById, userName, weekNav, weekStart, addDays, WD } from '../core.js';
import { HOME_SUBS, taskRow, proposedBlock, rememberTasks } from './tasks.js';

export const SUBS = [...HOME_SUBS, ['schedule', 'Общий график']];

export async function render(sub, params) {
  sub = sub || 'cleaning';
  const body = sub === 'schedule' ? await schedule(params) : await list(sub, params);
  return `<div class="page-head"><h1>Домашняя работа</h1></div>${tabsBar(SUBS, sub, 'home')}${body}`;
}

async function list(sub, params) {
  const week = weekStart(params.week || today());
  const t0 = today();
  const [occ, all] = await Promise.all([
    api(`/api/tasks?from=${week}&to=${addDays(week, 6)}&section=home`),
    api('/api/tasks/all?section=home'),
  ]);
  rememberTasks(all.items);
  const items = occ.items.filter(o => o.subsection === sub);
  const todays = items.filter(o => o.date === t0 || !o.date || (o.overdue && o.date < week));
  const byDay = new Map();
  for (const o of items.filter(o => o.date && o.date >= week && o.date !== t0)) { if (!byDay.has(o.date)) byDay.set(o.date, []); byDay.get(o.date).push(o); }
  const raw = all.items.filter(t => t.subsection === sub && t.status === 'active');
  const label = SUBS.find(s => s[0] === sub)[1];

  let extra = '';
  if (sub === 'cooking') {
    const m = await api(`/api/menu?week=${week}`);
    const dish = id => (m.dishes.find(d => d.id === id) || {}).name || '?';
    extra = `<section class="card"><div class="card-head"><h2>Кто готовит по меню</h2><a class="link" href="#/food/menu?week=${week}">меню →</a></div>
      ${m.items.length ? m.items.sort((a, b) => (a.date + a.meal).localeCompare(b.date + b.meal)).map(x => `<div class="row ${x.check ? 'done' : ''} ${x.date < t0 && !x.check ? 'overdue' : ''}">
        ${checkBtn({ kind: 'meal', ref: x.id, check: x.check, label: 'Приготовлено' })}
        <div class="row-main"><div class="title">${x.meal === 'breakfast' ? 'Завтрак' : 'Ужин'} — ${esc(dish(x.dish_id))}</div><div class="meta">${fmtDate(x.date)}${x.cook_id ? ' · готовит ' + esc(userName(x.cook_id)) : ' · повар не назначен'}</div></div>
        ${avatar(x.cook_id)}</div>`).join('') : empty('Меню на неделю не составлено')}</section>`;
  }
  if (sub === 'shopping') {
    const s = await api(`/api/shopping?week=${week}`);
    const left = s.items.filter(i => !i.check);
    extra = `<section class="card"><div class="card-head"><h2>Список покупок недели</h2><a class="link" href="#/food/shopping?week=${week}">открыть →</a></div>
      <div class="summary"><div><span class="meta">Всего позиций</span><strong>${s.items.length}</strong></div><div><span class="meta">Осталось</span><strong>${left.length}</strong></div><div><span class="meta">Примерно</span><strong>${money(left.reduce((a, i) => a + (i.price || 0), 0))}</strong></div></div>
      ${s.items.length ? bar(s.items.length - left.length, s.items.length) : ''}</section>`;
  }
  const zones = sub === 'cleaning' ? [...new Set(raw.map(t => t.zone || 'Без зоны'))] : [];
  return `${await proposedBlock()}
  ${weekNav(week, `#/home/${sub}?`)}
  <div class="toolbar"><button class="btn primary sm" data-a="task-new" data-section="home" data-sub="${sub}">${isAdmin() ? '+ Задача' : '+ Предложить задачу'}</button></div>
  ${extra}
  <section class="card"><div class="card-head"><h2>${week === weekStart(t0) ? 'Сегодня' : 'Просроченные'}</h2></div>
    ${todays.length ? todays.map(o => taskRow(o)).join('') : empty(week === weekStart(t0) ? `На сегодня задач «${label.toLowerCase()}» нет` : 'Нет')}</section>
  <section class="card"><div class="card-head"><h2>На неделе</h2></div>
    ${byDay.size ? [...byDay].map(([d, list]) => `<h4 class="day-sep">${fmtDate(d, { full: true })}</h4>${list.map(o => taskRow(o)).join('')}`).join('') : empty('Больше задач на этой неделе нет')}</section>
  <section class="card"><details><summary>Все задачи «${esc(label)}» и расписание повторов (${raw.length})</summary>
    ${zones.length ? zones.map(z => `<h4 class="day-sep">${esc(z)}</h4>${raw.filter(t => (t.zone || 'Без зоны') === z).map(rawRow).join('')}`).join('') : raw.map(rawRow).join('') || empty('Задач нет')}
  </details></section>`;
}
const rawRow = t => `<div class="row"><div class="row-main"><div class="title">${esc(t.title)}</div>
  <div class="meta">${esc(repeatLabel(t))}${t.due_time ? ' · до ' + t.due_time : ''}${t.end_date ? ' · до ' + fmtDate(t.end_date, { full: true }) : ''}
  · ${t.rotation.length ? '🔄 ' + t.rotation.map(id => esc(userName(id))).join(' → ') : esc(userName(t.assignee_id))}</div></div>
  ${isAdmin() ? `<button class="btn ghost icon sm" data-a="task-edit" data-id="${t.id}" aria-label="Изменить">✎</button>` : ''}</div>`;

async function schedule(params) {
  const week = weekStart(params.week || today());
  const t0 = today();
  const fu = params.user ? Number(params.user) : null, ft = params.type || '';
  const [occ, stats] = await Promise.all([api(`/api/tasks?from=${week}&to=${addDays(week, 6)}&section=home`), api(`/api/stats?date=${week}`)]);
  const items = occ.items.filter(o => o.date && (!ft || o.subsection === ft));
  const rows = [...state.users.filter(u => !fu || u.id === fu), ...(!fu ? [{ id: 0, name: 'Любой', color: '#999' }] : [])];
  const days = [...Array(7)].map((_, i) => addDays(week, i));
  const q = (k, v) => { const p = { week, user: fu || '', type: ft, [k]: v }; return '#/home/schedule?' + Object.entries(p).filter(([, x]) => x).map(([a, b]) => `${a}=${b}`).join('&'); };
  const cell = (uid, d) => items.filter(o => (o.assignee_id || 0) === uid && o.date === d)
    .map(o => `<div class="mini ${o.check ? 'done' : ''} ${o.overdue ? 'overdue' : ''}" title="${esc(o.title)}">${checkBtn({ kind: 'task', ref: o.id, period: o.period, check: o.check, label: o.title })}<span>${esc(o.title)}</span></div>`).join('');
  const statTable = (list, title) => {
    const total = list.reduce((a, s) => a + s.assigned, 0) || 1;
    return `<section class="card"><h3>${title}</h3><div class="table-wrap"><table><thead><tr><th>Участник</th><th class="num">Назначено</th><th class="num">Выполнено</th><th class="num">%</th><th>Доля нагрузки</th></tr></thead><tbody>
    ${list.map(s => { const u = userById(s.user_id); return u ? `<tr><td>${avatar(u, 'xs')} ${esc(u.name)}</td><td class="num">${s.assigned}</td><td class="num">${s.done}${s.doneTotal > s.done ? ` <span class="muted">+${s.doneTotal - s.done}</span>` : ''}</td>
      <td class="num">${s.assigned ? Math.round(s.done / s.assigned * 100) : 0}%</td><td style="min-width:110px">${bar(s.assigned, total)}<span class="meta">${Math.round(s.assigned / total * 100)}%</span></td></tr>` : ''; }).join('')}
    </tbody></table></div><p class="meta">«+N» — общие задачи («кто первый»), выполненные участником. Учитываются задачи по сегодняшний день.</p></section>`;
  };
  return `${weekNav(week, `#/home/schedule?${fu ? 'user=' + fu + '&' : ''}${ft ? 'type=' + ft + '&' : ''}`)}
  <div class="toolbar filters">
    <label>Участник <select onchange="location.hash=this.value">${[['', 'Все'], ...state.users.map(u => [u.id, u.name])].map(([v, l]) => `<option value="${q('user', v)}" ${String(fu || '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label>Тип работы <select onchange="location.hash=this.value">${[['', 'Все'], ...HOME_SUBS].map(([v, l]) => `<option value="${q('type', v)}" ${ft === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
  </div>
  <div class="table-wrap sched-wrap"><table class="sched"><thead><tr><th></th>${days.map(d => `<th class="${d === t0 ? 'today' : ''}">${WD[(new Date(d + 'T00:00:00Z').getUTCDay() || 7)]}<br><span class="meta">${d.slice(8)}.${d.slice(5, 7)}</span></th>`).join('')}</tr></thead>
  <tbody>${rows.map(u => `<tr><th>${u.id ? avatar(u, 'sm') : ''} ${esc(u.name)}</th>${days.map(d => `<td class="${d === t0 ? 'today' : ''}">${cell(u.id, d)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="grid two">${statTable(stats.week, 'Статистика за неделю')}${statTable(stats.month, 'Статистика за месяц')}</div>`;
}
