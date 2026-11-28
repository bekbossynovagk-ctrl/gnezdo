// Главная: мои задачи на сегодня, меню, ближайшие события, прогресс семьи, бюджет.
import { api, esc, avatar, bar, checkBtn, checkedBy, fmtDate, fmtDateTime, money, state, userById, userName, empty } from '../core.js';
import { taskRow } from './tasks.js';

export async function render() {
  const d = await api('/api/dashboard');
  const mine = d.tasks.filter(t => !t.check || t.check.user_id === state.me.id || t.date === d.today);
  const todo = mine.filter(t => !t.check), done = mine.filter(t => t.check);
  const meal = m => d.menu.find(x => x.meal === m);
  const mealHtml = (key, label) => {
    const m = meal(key);
    if (!m) return `<div class="row"><div class="row-main"><div class="meta">${label}</div><div class="title muted">не запланирован</div></div></div>`;
    const sub = (m.subs || []).find(s => Number(s.user_id) === state.me.id);
    return `<div class="row ${m.check ? 'done' : ''}">${checkBtn({ kind: 'meal', ref: m.id, check: m.check, label: `${label} приготовлен` })}
      <div class="row-main"><div class="meta">${label}${m.cook_id ? ` · готовит ${esc(userName(m.cook_id))}` : ''}</div>
      <div class="title">${esc(m.dish_name || '—')}</div>${sub ? `<div class="meta">для вас: ${esc(sub.dish)}</div>` : ''}${checkedBy(m.check)}</div>
      ${m.cook_id === state.me.id && !m.check ? '<span class="badge accent">вы готовите</span>' : ''}</div>`;
  };
  const upcoming = [
    ...d.payments.map(p => ({ date: p.due_date, html: `<span class="ev-ico">💳</span><div class="row-main"><div class="title">${esc(p.title)} — ${money(p.amount)}</div><div class="meta">${p.overdue ? '<span class="badge red">просрочено</span> ' : ''}оплата ${fmtDate(p.due_date)} · ${esc(userName(p.user_id))}</div></div>`, link: '#/study/payments', cls: p.overdue ? 'overdue' : '' })),
    ...d.visits.map(v => ({ date: v.datetime.slice(0, 10), html: `<span class="ev-ico">🩺</span><div class="row-main"><div class="title">${esc(v.specialty || v.doctor)}${v.suggested ? ' <span class="badge">плановый</span>' : ''}</div><div class="meta">${fmtDateTime(v.datetime)} · ${esc(userName(v.user_id))}${v.clinic ? ' · ' + esc(v.clinic) : ''}</div></div>`, link: '#/doctors/calendar' })),
    ...d.events.map(e => ({ date: e.date, html: `<span class="ev-ico">🎉</span><div class="row-main"><div class="title">${esc(e.title)}</div><div class="meta">${fmtDate(e.date)}${e.guests ? ` · гостей: ${e.guests}` : ''}</div></div>`, link: '#/food/events' })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const maxAssigned = Math.max(1, ...d.stats.map(s => Math.max(s.assigned, s.doneTotal)));
  const b = d.budget;
  const budgetRow = p => `<div class="budget-mini">
      <div class="between"><span>${p.label}</span><strong class="${p.rest < 0 ? 'neg' : ''}">${p.rest < 0 ? 'перерасход ' + money(-p.rest) : 'осталось ' + money(p.rest)}</strong></div>
      ${bar(p.fact, p.limit, p.overFact ? 'red' : p.fact > p.limit * 0.85 ? 'amber' : '')}
      <div class="meta">потрачено ${money(p.fact)} из ${money(p.limit)} · прогноз ${money(p.forecast)}</div></div>`;
  const hour = Number(new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', hour: 'numeric' }).format(new Date()));
  const hello = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';

  return `<div class="page-head"><div><h1>${hello}, ${esc(state.me.name)}!</h1><p class="muted">${fmtDate(d.today, { full: true, year: true })}</p></div></div>
  <div class="grid dash">
    <section class="card span2">
      <div class="card-head"><h2>Мои задачи на сегодня</h2><span class="pill">${done.length} / ${mine.length}</span></div>
      ${todo.length ? todo.map(t => taskRow(t, { showSub: true })).join('') : empty('Все задачи на сегодня выполнены 🎉')}
      ${done.length ? `<details class="done-list"><summary>Выполнено (${done.length})</summary>${done.map(t => taskRow(t, { showSub: true })).join('')}</details>` : ''}
    </section>
    <section class="card">
      <div class="card-head"><h2>Меню на сегодня</h2><a href="#/food/menu" class="link">неделя →</a></div>
      ${mealHtml('breakfast', 'Завтрак')}${mealHtml('dinner', 'Ужин')}
      ${d.shoppingLeft ? `<a class="row link-row" href="#/food/shopping"><span class="ev-ico">🛒</span><div class="row-main"><div class="title">В списке покупок: ${d.shoppingLeft}</div><div class="meta">ещё не куплено на этой неделе</div></div></a>` : ''}
    </section>
    <section class="card">
      <div class="card-head"><h2>Ближайшие 7 дней</h2></div>
      ${upcoming.length ? upcoming.map(u => `<a class="row link-row ${u.cls || ''}" href="${u.link}">${u.html}</a>`).join('') : empty('Ничего не запланировано')}
    </section>
    <section class="card">
      <div class="card-head"><h2>Прогресс семьи за неделю</h2><a href="#/home/schedule" class="link">график →</a></div>
      ${d.stats.map(s => { const u = userById(s.user_id); return u ? `<div class="stat-row">${avatar(u)}<div class="grow"><div class="between"><span>${esc(u.name)}</span><span class="meta">${s.done} из ${s.assigned}${s.doneTotal > s.done ? ` · +${s.doneTotal - s.done} общих` : ''}</span></div>${bar(s.done, s.assigned || maxAssigned)}</div></div>` : ''; }).join('')}
    </section>
    <section class="card">
      <div class="card-head"><h2>Бюджет питания</h2><a href="#/food/budget" class="link">отчёт →</a></div>
      ${budgetRow(b.week)}${budgetRow(b.month)}
    </section>
  </div>`;
}
