// Раздел «Учёба».
import { api, esc, act, avatar, bar, checkBtn, checkedBy, empty, fmtDate, isAdmin, money, openForm, state, tabsBar, today, userById, userName, userOptions, weekNav, weekStart, addDays, addMonths, WD, WD_FULL } from '../core.js';
import { expenseList, setExpenseCache } from './food.js';

export const SUBS = [['lessons', 'Расписание'], ['courses', 'Курсы и кружки'], ['payments', 'График оплат'], ['budget', 'Бюджет учёбы']];
const PERIOD = [['monthly', 'Ежемесячно'], ['course', 'За курс'], ['once', 'Разово']];

export async function render(sub, params) {
  sub = sub || 'lessons';
  const body = await ({ lessons, courses, payments, budget }[sub] || lessons)(params);
  return `<div class="page-head"><h1>Учёба</h1></div>${tabsBar(SUBS, sub, 'study')}${body}`;
}

// ---------- 3.1 Расписание уроков (+ курсы в общем календаре) ----------
let lessonCache = [];
async function lessons(params) {
  const week = weekStart(params.week || today());
  const d = await api(`/api/lessons/week?week=${week}`);
  lessonCache = d.lessons;
  const students = state.users.filter(u => u.is_student || d.lessons.some(l => l.user_id === u.id) || d.courses.some(c => c.user_id === u.id))
    .sort((a, b) => (b.is_student - a.is_student));
  const sel = params.user ? Number(params.user) : (students.find(u => u.id === state.me.id) || students[0] || {}).id;
  const t0 = today();
  const days = [1, 2, 3, 4, 5, 6, 7].filter(wd => wd <= 5 || d.lessons.some(l => l.weekday === wd && l.user_id === sel) || d.courses.some(c => c.weekday === wd && c.user_id === sel));
  const canHw = l => isAdmin() || l.user_id === state.me.id || !state.me.is_student;
  return `${weekNav(week, `#/study/lessons?user=${sel || ''}&`)}
  <div class="toolbar"><div class="seg">${students.map(u => `<a href="#/study/lessons?user=${u.id}&week=${week}" class="${u.id === sel ? 'on' : ''}">${esc(u.name)}</a>`).join('')}</div>
    <span class="grow"></span><span class="badge">${d.parity === 'even' ? 'чётная' : 'нечётная'} неделя</span>
    ${isAdmin() ? `<button class="btn primary sm" data-a="lesson-edit" data-user="${sel || ''}">+ Урок</button>` : ''}</div>
  ${!students.length ? empty('Отметьте учащихся в настройках профиля участников') : `<div class="week-cols">${days.map(wd => {
    const date = addDays(week, wd - 1);
    const ls = d.lessons.filter(l => l.user_id === sel && l.weekday === wd);
    const cs = d.courses.filter(c => c.user_id === sel && c.weekday === wd);
    const items = [...ls.map(l => ({ t: l.time_start, html: `<div class="lesson ${l.check ? 'done' : ''}">
        ${canHw(l) ? checkBtn({ kind: 'homework', ref: l.id, period: date, check: l.check, label: `Домашнее задание: ${l.subject}` }) : ''}
        <div class="grow"><div class="title">${esc(l.subject)}</div><div class="meta">${esc(l.time_start || '')}${l.time_end ? '–' + esc(l.time_end) : ''}${l.room ? ' · ' + (l.room.startsWith('http') ? `<a href="${esc(l.room)}" target="_blank" rel="noopener">ссылка</a>` : 'каб. ' + esc(l.room)) : ''}${l.parity !== 'all' ? ` · ${l.parity === 'even' ? 'чёт' : 'нечёт'}` : ''}</div>
        ${l.check ? `<div class="meta">ДЗ ✓ ${checkedBy(l.check)}</div>` : ''}</div>
        ${isAdmin() ? `<button class="btn ghost icon sm" data-a="lesson-edit" data-id="${l.id}" aria-label="Изменить">✎</button>` : ''}</div>` })),
      ...cs.map(c => ({ t: c.time, html: `<div class="lesson course"><span class="ev-ico">🎯</span><div class="grow"><div class="title">${esc(c.title)}</div><div class="meta">${esc(c.time)}${c.address ? ' · ' + esc(c.address) : ''}</div></div></div>` }))]
      .sort((a, b) => String(a.t).localeCompare(String(b.t)));
    return `<div class="day-col ${date === t0 ? 'today' : ''}"><div class="day-head"><strong>${WD_FULL[wd]}</strong> <span class="muted">${date.slice(8)}.${date.slice(5, 7)}</span></div>${items.map(i => i.html).join('') || '<p class="muted">Нет занятий</p>'}</div>`;
  }).join('')}</div>`}
  <p class="meta">Галочка у урока — «домашнее задание сделано». 🎯 — курсы и кружки.</p>`;
}
act({
  'lesson-edit'(el) {
    const l = lessonCache.find(x => x.id === Number(el.dataset.id)) || { user_id: Number(el.dataset.user) || '', weekday: 1, parity: 'all' };
    openForm({
      title: l.id ? 'Урок' : 'Новый урок',
      fields: [
        { name: 'user_id', label: 'Ученик', type: 'select', options: userOptions(false), value: l.user_id },
        { name: 'subject', label: 'Предмет', required: true, value: l.subject },
        { name: 'weekday', label: 'День недели', type: 'select', options: [1, 2, 3, 4, 5, 6, 7].map(i => [i, WD_FULL[i]]), value: l.weekday },
        { name: 'time_start', label: 'Начало', type: 'time', value: l.time_start },
        { name: 'time_end', label: 'Конец', type: 'time', value: l.time_end },
        { name: 'room', label: 'Кабинет или ссылка', value: l.room },
        { name: 'parity', label: 'Неделя', type: 'select', options: [['all', 'Каждую неделю'], ['even', 'Только чётные'], ['odd', 'Только нечётные']], value: l.parity || 'all' },
      ],
      onSubmit: d => { d.user_id = Number(d.user_id); d.weekday = Number(d.weekday); return l.id ? api(`/api/r/lessons/${l.id}`, { method: 'PUT', body: d }) : api('/api/r/lessons', { method: 'POST', body: d }); },
      onDelete: l.id ? () => api(`/api/r/lessons/${l.id}`, { method: 'DELETE' }) : null,
    });
  },
});

// ---------- 3.2 Курсы и кружки ----------
let courseCache = [];
async function courses() {
  const c = (await api('/api/r/courses')).items;
  courseCache = c;
  return `${isAdmin() ? '<div class="toolbar"><button class="btn primary sm" data-a="course-edit">+ Курс / кружок</button></div>' : ''}
  <div class="grid three">${c.map(x => `<section class="card">
    <div class="card-head"><h3>${esc(x.title)}</h3>${isAdmin() ? `<button class="btn ghost icon sm" data-a="course-edit" data-id="${x.id}" aria-label="Изменить">✎</button>` : ''}</div>
    <div class="row-flat">${avatar(x.user_id, 'sm')} ${esc(userName(x.user_id))}</div>
    <dl class="kv">
      <dt>Занятия</dt><dd>${(x.schedule || []).map(s => `${WD[s.weekday]} ${esc(s.time)}`).join(', ') || '—'}</dd>
      ${x.address ? `<dt>Где</dt><dd>${x.address.startsWith('http') ? `<a href="${esc(x.address)}" target="_blank" rel="noopener">ссылка</a>` : esc(x.address)}</dd>` : ''}
      ${x.teacher ? `<dt>Преподаватель</dt><dd>${esc(x.teacher)}</dd>` : ''}
      <dt>Стоимость</dt><dd>${money(x.price)} · ${esc((PERIOD.find(p => p[0] === x.pay_period) || [, ''])[1].toLowerCase())}${x.pay_period === 'monthly' ? `, ${x.pay_day}-го числа` : ''}</dd>
      <dt>Напоминание</dt><dd>за ${x.remind_days ?? 3} дн. и в день оплаты${x.responsible_id ? ' · ' + esc(userName(x.responsible_id)) : ''}</dd>
    </dl></section>`).join('') || empty('Курсов пока нет')}</div>`;
}
act({
  'course-edit'(el) {
    const x = courseCache.find(c => c.id === Number(el.dataset.id)) || { pay_period: 'monthly', pay_day: 1, remind_days: 3, start_date: today() };
    openForm({
      title: x.id ? x.title : 'Новый курс', wide: true,
      fields: [
        { name: 'title', label: 'Название', required: true, value: x.title },
        { name: 'user_id', label: 'Участник', type: 'select', options: userOptions(false), value: x.user_id },
        { name: 'schedule', label: 'Дни и время (каждое с новой строки: «Вт 16:00»)', type: 'schedule', rows: 3, value: x.schedule || [], placeholder: 'Пн 17:30\nСр 17:30' },
        { name: 'address', label: 'Адрес или ссылка', value: x.address },
        { name: 'teacher', label: 'Преподаватель', value: x.teacher },
        { name: 'price', label: 'Стоимость, ₸', type: 'number', value: x.price },
        { name: 'pay_period', label: 'Периодичность оплаты', type: 'select', options: PERIOD, value: x.pay_period },
        { name: 'pay_day', label: 'День оплаты в месяце (для ежемесячной, 1–28)', type: 'number', min: 1, value: x.pay_day },
        { name: 'start_date', label: 'Начало (для разовой — дата оплаты)', type: 'date', value: x.start_date },
        { name: 'end_date', label: 'Окончание (необязательно)', type: 'date', value: x.end_date },
        { name: 'remind_days', label: 'Напоминать за, дней', type: 'number', min: 0, value: x.remind_days },
        { name: 'responsible_id', label: 'Ответственный за оплату', type: 'select', options: [['', '—'], ...userOptions(false)], value: x.responsible_id || '' },
      ],
      onSubmit: d => { d.user_id = Number(d.user_id); d.responsible_id = d.responsible_id ? Number(d.responsible_id) : null; return x.id ? api(`/api/r/courses/${x.id}`, { method: 'PUT', body: d }) : api('/api/r/courses', { method: 'POST', body: d }); },
      onDelete: x.id ? () => api(`/api/r/courses/${x.id}`, { method: 'DELETE' }) : null,
    });
  },
});

// ---------- 3.3 График оплат ----------
let payCache = [];
async function payments() {
  const t0 = today();
  const p = (await api(`/api/payments?from=${addMonths(t0, -3)}&to=${addMonths(t0, 4)}`)).items;
  payCache = p;
  const late = p.filter(x => x.overdue), soon = p.filter(x => !x.check && !x.overdue), paid = p.filter(x => x.check).reverse();
  const canPay = x => isAdmin() || x.responsible_id === state.me.id;
  const row = x => {
    const days = Math.round((new Date(x.due_date) - new Date(t0)) / 86400000);
    return `<div class="row ${x.overdue ? 'overdue' : ''} ${x.check ? 'done' : ''}">
    ${canPay(x) ? checkBtn({ kind: 'payment', ref: x.id, check: x.check, label: 'Оплачено' }) : `<span class="chk-ph">${x.check ? '✓' : ''}</span>`}
    <div class="row-main"><div class="title">${esc(x.title)} — ${money(x.amount)}</div>
      <div class="meta">${avatar(x.user_id, 'xs')} ${esc(userName(x.user_id))} · срок ${fmtDate(x.due_date)}${!x.check && days > 0 && days <= (x.remind_days ?? 3) ? ' · <span class="badge amber">скоро</span>' : ''}${x.overdue ? ' · <span class="badge red">просрочено</span>' : ''}</div>
      ${x.check ? `<div class="meta">Оплатил(а): ${checkedBy(x.check)}</div>` : ''}</div>
    ${isAdmin() ? `<button class="btn ghost icon sm" data-a="pay-edit" data-id="${x.id}" aria-label="Изменить">✎</button>` : ''}</div>`;
  };
  return `<p class="muted">Платежи создаются автоматически из карточек курсов. Напоминание приходит заранее (по умолчанию за 3 дня) и в день оплаты. Отметить оплату могут администратор и ответственный.</p>
  ${late.length ? `<section class="card danger-card"><h2>Просрочено</h2>${late.map(row).join('')}</section>` : ''}
  <section class="card"><h2>Предстоящие</h2>${soon.length ? soon.map(row).join('') : empty('Нет предстоящих оплат')}</section>
  <section class="card"><details><summary>Оплачено (${paid.length})</summary>${paid.map(row).join('')}</details></section>`;
}
act({
  'pay-edit'(el) {
    const x = payCache.find(p => p.id === Number(el.dataset.id));
    openForm({
      title: `Оплата: ${x.title}`,
      fields: [{ name: 'due_date', label: 'Дата', type: 'date', value: x.due_date }, { name: 'amount', label: 'Сумма', type: 'number', value: x.amount }, { name: 'note', label: 'Заметка', value: x.note }],
      onSubmit: d => api(`/api/r/payments/${x.id}`, { method: 'PUT', body: d }),
      onDelete: () => api(`/api/r/payments/${x.id}`, { method: 'DELETE' }),
    });
  },
});

// ---------- 3.4 Бюджет учёбы ----------
async function budget(params) {
  const date = params.date || today();
  const b = await api(`/api/budget/study?date=${date}`);
  setExpenseCache(b.year.extraItems);
  const block = p => `<section class="card">
    <div class="card-head"><h2>${p.label}${p.label === 'Месяц' ? ': ' + esc(new Date(p.from + 'T00:00:00Z').toLocaleDateString('ru-RU', { month: 'long', timeZone: 'UTC' })) : ': ' + p.from.slice(0, 4)}</h2>${p.over ? '<span class="badge red">выше лимита</span>' : ''}</div>
    <div class="summary"><div><span class="meta">Лимит</span><strong>${money(p.limit)}</strong></div><div><span class="meta">План (курсы + разовые)</span><strong>${money(p.plan + p.extra)}</strong></div>
      <div><span class="meta">Факт (оплачено)</span><strong>${money(p.fact)}</strong></div><div><span class="meta">Осталось оплатить</span><strong>${money(p.plan - p.paid)}</strong></div></div>
    ${bar(p.fact, p.plan + p.extra || p.limit)}
    <h4>По участникам</h4><div class="table-wrap"><table><thead><tr><th>Участник</th><th class="num">План</th><th class="num">Факт</th></tr></thead><tbody>
      ${p.byUser.map(u => `<tr><td>${esc(userName(u.user_id))}</td><td class="num">${money(u.plan)}</td><td class="num">${money(u.fact)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">—</td></tr>'}</tbody></table></div>
    <h4>По курсам</h4><div class="table-wrap"><table><thead><tr><th>Курс</th><th class="num">План</th><th class="num">Факт</th></tr></thead><tbody>
      ${p.byCourse.map(c => `<tr><td>${esc(c.title)} <span class="muted">${esc(userName(c.user_id))}</span></td><td class="num">${money(c.plan)}</td><td class="num">${money(c.fact)}</td></tr>`).join('')}
      ${p.extra ? `<tr><td>Разовые расходы</td><td class="num">${money(p.extra)}</td><td class="num">${money(p.extra)}</td></tr>` : ''}</tbody></table></div>
  </section>`;
  return `<div class="weeknav"><a class="btn ghost sm" href="#/study/budget?date=${addMonths(date, -1)}">‹</a><span>${esc(new Date(b.month.from + 'T00:00:00Z').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }))}</span><a class="btn ghost sm" href="#/study/budget?date=${addMonths(date, 1)}">›</a></div>
  <div class="toolbar"><button class="btn primary sm" data-a="exp-edit" data-cat="study">+ Разовый расход (учебники, форма…)</button>${isAdmin() ? '<button class="btn sm" data-a="limits-edit">Лимиты</button>' : ''}</div>
  <div class="grid two">${block(b.month)}${block(b.year)}</div>
  <section class="card"><h2>Разовые расходы за год</h2>${expenseList(b.year.extraItems)}</section>`;
}
void bar; void userById;
