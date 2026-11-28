// Раздел «Врачи».
import { api, esc, act, askConfirm, fileUrl, avatar, checkBtn, checkedBy, empty, fmtDate, fmtDateTime, isAdmin, openForm, state, tabsBar, today, userName, userOptions, addDays, rerender, toast } from '../core.js';
import { taskRow } from './tasks.js';

export const SUBS = [['calendar', 'Календарь визитов'], ['reminders', 'Напоминания'], ['recs', 'Рекомендации'], ['history', 'История визитов']];
const REC_TYPES = [['medicine', '💊 Лекарство'], ['procedure', '🩹 Процедура'], ['diet', '🥗 Диета'], ['revisit', '🔁 Повторный визит'], ['other', '📝 Другое']];
const recLabel = t => (REC_TYPES.find(r => r[0] === t) || REC_TYPES[4])[1];
const canEditVisit = v => isAdmin() || v.user_id === state.me.id;

let visits = [];
export async function render(sub, params) {
  sub = sub || 'calendar';
  visits = (await api('/api/visits')).items;
  const body = await ({ calendar, reminders, recs, history }[sub] || calendar)(params);
  return `<div class="page-head"><h1>Врачи</h1></div>${tabsBar(SUBS, sub, 'doctors')}${body}`;
}
const visitTitle = v => `${esc(v.specialty || 'Врач')}${v.doctor ? ` <span class="muted">${esc(v.doctor)}</span>` : ''}`;
function visitRow(v, { past = false } = {}) {
  const t0 = today();
  const missed = !v.check && v.datetime.slice(0, 10) < t0;
  return `<div class="row ${v.check ? 'done' : ''} ${missed && !v.suggested ? 'overdue' : ''} ${v.suggested ? 'suggested' : ''}">
    ${canEditVisit(v) ? checkBtn({ kind: 'visit', ref: v.id, check: v.check, label: 'Визит состоялся' }) : ''}
    <div class="row-main"><div class="title">${visitTitle(v)}${v.suggested ? ' <span class="badge amber">предложено — подтвердите</span>' : ''}</div>
      <div class="meta">${avatar(v.user_id, 'xs')} ${esc(userName(v.user_id))} · ${fmtDateTime(v.datetime)}${v.clinic ? ' · ' + esc(v.clinic) : ''}${v.address ? ', ' + esc(v.address) : ''}</div>
      ${v.purpose ? `<div class="meta">Цель: ${esc(v.purpose)}</div>` : ''}
      ${v.repeat_months ? `<div class="meta">🔁 раз в ${v.repeat_months} мес.</div>` : ''}
      ${past && v.conclusion ? `<div class="meta">Заключение: ${esc(v.conclusion)}</div>` : ''}
      ${v.check ? `<div class="meta">Состоялся ✓ ${checkedBy(v.check)}</div>` : ''}</div>
    <div class="row-side">${v.suggested && canEditVisit(v) ? `<button class="btn sm primary" data-a="visit-confirm" data-id="${v.id}">Подтвердить</button>` : ''}
      ${canEditVisit(v) ? `<button class="btn ghost icon sm" data-a="visit-edit" data-id="${v.id}" aria-label="Изменить">✎</button>` : ''}</div>
  </div>`;
}

async function calendar() {
  const t0 = today();
  const upcoming = visits.filter(v => !v.check && v.datetime.slice(0, 10) >= addDays(t0, -1));
  const missed = visits.filter(v => !v.check && !v.suggested && v.datetime.slice(0, 10) < addDays(t0, -1));
  const months = new Map();
  for (const v of upcoming) { const k = v.datetime.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(v); }
  return `<div class="toolbar"><button class="btn primary sm" data-a="visit-edit">+ Визит</button></div>
  ${missed.length ? `<section class="card danger-card"><h2>Не отмечены</h2><p class="meta">Отметьте, состоялся ли визит, и запишите заключение.</p>${missed.map(v => visitRow(v)).join('')}</section>` : ''}
  ${months.size ? [...months].map(([m, list]) => `<section class="card"><h2>${esc(new Date(m + '-01T00:00:00Z').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }))}</h2>${list.map(v => visitRow(v)).join('')}</section>`).join('')
    : empty('Запланированных визитов нет')}
  <p class="meta">Для плановых визитов (например, «стоматолог раз в 6 месяцев») укажите повтор — после отметки «состоялся» следующая дата предложится автоматически.</p>`;
}

async function reminders() {
  const t0 = today();
  const now = Date.now();
  const toMs = s => Date.parse(s.replace(' ', 'T') + ':00+05:00');
  const list = [];
  for (const v of visits.filter(v => !v.check && toMs(v.datetime) > now)) {
    if (v.suggested) { list.push({ at: toMs(v.datetime) - 14 * 86400000, text: `Плановый осмотр подходит: ${v.specialty || ''} — ${userName(v.user_id)}`, v }); continue; }
    for (const h of String(v.remind_before || '24,2').split(',').map(Number).filter(Boolean))
      list.push({ at: toMs(v.datetime) - h * 3600000, text: `${h >= 24 ? `За ${Math.round(h / 24)} дн.` : `За ${h} ч.`}: ${v.specialty || v.doctor || 'визит'} — ${userName(v.user_id)}`, v });
  }
  list.sort((a, b) => a.at - b.at);
  const tasks = (await api(`/api/tasks?from=${t0}&to=${t0}&section=doctors`)).items;
  const fmtAt = ms => new Date(ms).toLocaleString('ru-RU', { timeZone: 'Asia/Qyzylorda', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<section class="card"><h2>Лечение и приём лекарств сегодня</h2>${tasks.length ? tasks.map(t => taskRow(t)).join('') : empty('Задач по рекомендациям врачей на сегодня нет')}</section>
  <section class="card"><h2>Запланированные напоминания</h2>
    ${list.length ? list.map(r => `<div class="row ${r.at < now ? 'done' : ''}"><span class="ev-ico">${r.v.suggested ? '📅' : '🔔'}</span><div class="row-main"><div class="title">${esc(r.text)}</div>
      <div class="meta">${r.at < now ? 'отправлено' : 'придёт'} ${esc(fmtAt(r.at))} · визит ${fmtDateTime(r.v.datetime)}</div></div></div>`).join('') : empty('Напоминаний нет')}
    <p class="meta">Время напоминаний (по умолчанию за 24 и за 2 часа) меняется в карточке визита. Напоминания приходят в колокольчик и, если разрешено, уведомлением браузера.</p></section>`;
}

async function recs() {
  const tasks = (await api('/api/tasks/all?section=doctors')).items;
  const users = state.users.filter(u => visits.some(v => v.user_id === u.id));
  return `<div class="grid two">${users.map(u => {
    const vs = visits.filter(v => v.user_id === u.id && v.recommendations.length);
    const recsHtml = vs.flatMap(v => v.recommendations.map(r => {
      const task = tasks.find(t => t.id === r.task_id);
      return `<div class="row"><span class="ev-ico">${recLabel(r.type).split(' ')[0]}</span><div class="row-main"><div class="title">${esc(r.text)}</div>
        <div class="meta">${esc(v.specialty || v.doctor || '')} · ${fmtDate(v.datetime.slice(0, 10), { full: true })}${r.days ? ` · ${r.days} дн.` : ''}${r.type === 'diet' && r.products ? ` · исключить: ${esc(r.products)} (добавлено в ограничения питания)` : ''}</div>
        ${task ? `<div class="meta">✓ Задача создана${task.end_date ? ` (до ${fmtDate(task.end_date, { full: true })})` : ''}</div>` : ''}</div>
        <div class="row-side">${!task && canEditVisit(v) && r.type !== 'diet' ? `<button class="btn sm" data-a="rec-task" data-id="${r.id}" data-days="${r.days || ''}">→ В задачи</button>` : ''}
        ${canEditVisit(v) ? `<button class="btn ghost icon sm" data-a="rec-edit" data-id="${r.id}" data-visit="${v.id}" aria-label="Изменить">✎</button>` : ''}</div></div>`;
    })).join('');
    return `<section class="card"><div class="card-head"><h2>${avatar(u)} ${esc(u.name)}</h2></div>${recsHtml || empty('Рекомендаций нет')}</section>`;
  }).join('') || empty('Визитов пока нет')}</div>
  <p class="meta">Рекомендацию можно превратить в задачу с галочками на каждый день (например, «витамин D, 30 дней»). Диетические рекомендации сразу попадают в список запрещённых продуктов участника и учитываются при проверке меню.</p>`;
}

async function history(params) {
  const people = state.users.filter(u => visits.some(v => v.user_id === u.id));
  const sel = params.user ? Number(params.user) : (people.find(u => u.id === state.me.id) || people[0] || {}).id;
  const t0 = today();
  const list = visits.filter(v => v.user_id === sel && (v.check || v.datetime.slice(0, 10) < t0) && !v.suggested).reverse();
  return `<div class="toolbar"><div class="seg">${people.map(u => `<a href="#/doctors/history?user=${u.id}" class="${u.id === sel ? 'on' : ''}">${esc(u.name)}</a>`).join('')}</div></div>
  <div class="timeline">${list.map(v => `<section class="card tl-item">
    <div class="card-head"><h3>${visitTitle(v)}</h3><span class="meta">${fmtDate(v.datetime.slice(0, 10), { full: true, year: true })}</span></div>
    <div class="meta">${esc(v.clinic || '')}${v.purpose ? ' · ' + esc(v.purpose) : ''}</div>
    ${v.conclusion ? `<p><strong>Заключение:</strong> ${esc(v.conclusion)}</p>` : '<p class="muted">Заключение не записано</p>'}
    ${v.recommendations.length ? `<ul class="recs">${v.recommendations.map(r => `<li>${recLabel(r.type)} — ${esc(r.text)}</li>`).join('')}</ul>` : ''}
    <div class="files">${v.files.map(f => `<span class="tag"><a href="${esc(fileUrl(f))}" target="_blank" rel="noopener">📎 ${esc(f.name)}</a>${canEditVisit(v) ? `<button data-a="file-del" data-id="${f.id}" aria-label="Удалить файл">×</button>` : ''}</span>`).join('')}</div>
    ${canEditVisit(v) ? `<div class="toolbar"><button class="btn sm" data-a="visit-edit" data-id="${v.id}">Заключение</button><button class="btn sm" data-a="rec-edit" data-visit="${v.id}">+ Рекомендация</button><button class="btn sm" data-a="visit-file" data-id="${v.id}">📎 Файл (анализы, фото)</button></div>` : ''}
  </section>`).join('') || empty('История визитов пуста')}</div>`;
}

act({
  'visit-edit'(el) {
    const v = visits.find(x => x.id === Number(el.dataset.id)) || { user_id: state.me.id, remind_before: '24,2', datetime: `${addDays(today(), 7)} 10:00` };
    openForm({
      title: v.id ? 'Визит к врачу' : 'Новый визит', wide: true,
      fields: [
        ...(isAdmin() ? [{ name: 'user_id', label: 'Участник', type: 'select', options: userOptions(false), value: v.user_id }] : []),
        { name: 'specialty', label: 'Специальность', required: true, value: v.specialty, placeholder: 'Стоматолог' },
        { name: 'doctor', label: 'Врач (ФИО)', value: v.doctor },
        { name: 'clinic', label: 'Клиника', value: v.clinic },
        { name: 'address', label: 'Адрес', value: v.address },
        { name: 'date', label: 'Дата', type: 'date', required: true, value: v.datetime.slice(0, 10) },
        { name: 'time', label: 'Время', type: 'time', required: true, value: v.datetime.slice(11, 16) },
        { name: 'purpose', label: 'Цель визита', value: v.purpose },
        { name: 'conclusion', label: 'Заключение (после визита)', type: 'textarea', value: v.conclusion },
        { name: 'repeat_months', label: 'Плановый повтор, раз в N месяцев', type: 'number', min: 0, value: v.repeat_months ?? '' },
        { name: 'remind_before', label: 'Напомнить за (часов, через запятую)', value: v.remind_before || '24,2' },
      ],
      onSubmit: d => {
        const body = { ...d, datetime: `${d.date} ${d.time}`, suggested: 0 };
        delete body.date; delete body.time;
        if (body.user_id) body.user_id = Number(body.user_id);
        return v.id ? api(`/api/r/visits/${v.id}`, { method: 'PUT', body }) : api('/api/r/visits', { method: 'POST', body });
      },
      onDelete: v.id ? () => api(`/api/r/visits/${v.id}`, { method: 'DELETE' }) : null,
    });
  },
  async 'visit-confirm'(el) { await api(`/api/r/visits/${el.dataset.id}`, { method: 'PUT', body: { suggested: 0 } }); toast('Визит подтверждён'); rerender(); },
  'rec-edit'(el) {
    const v = visits.find(x => x.id === Number(el.dataset.visit));
    const r = (v.recommendations || []).find(x => x.id === Number(el.dataset.id)) || { type: 'medicine' };
    openForm({
      title: r.id ? 'Рекомендация' : 'Новая рекомендация',
      fields: [
        { name: 'type', label: 'Тип', type: 'select', options: REC_TYPES, value: r.type },
        { name: 'text', label: 'Текст', type: 'textarea', required: true, value: r.text, placeholder: 'Пить витамин D 1000 МЕ утром' },
        { name: 'days', label: 'Длительность, дней (для задач)', type: 'number', min: 0, value: r.days ?? '' },
        { name: 'products', label: 'Для диеты: исключить продукты (через запятую)', value: r.products, hint: 'Будут добавлены в запрещённые продукты участника' },
      ],
      onSubmit: d => r.id ? api(`/api/r/recommendations/${r.id}`, { method: 'PUT', body: d }) : api('/api/r/recommendations', { method: 'POST', body: { ...d, visit_id: v.id } }),
      onDelete: r.id ? () => api(`/api/r/recommendations/${r.id}`, { method: 'DELETE' }) : null,
    });
  },
  'rec-task'(el) {
    openForm({
      title: 'Создать задачи по рекомендации', submitLabel: 'Создать',
      fields: [
        { name: 'start', label: 'Начать с', type: 'date', value: today() },
        { name: 'time', label: 'Время (необязательно)', type: 'time', value: '09:00' },
        { type: 'info', name: 'i', html: `<p class="meta">${el.dataset.days ? `Ежедневная задача на ${el.dataset.days} дн. с галочкой каждый день.` : 'Разовая задача.'}</p>` },
      ],
      onSubmit: d => api(`/api/recommendations/${el.dataset.id}/to-task`, { method: 'POST', body: d }),
    });
  },
  'visit-file'(el) {
    openForm({
      title: 'Прикрепить файл', submitLabel: 'Загрузить',
      fields: [{ name: 'file', label: 'Файл (до 6 МБ)', type: 'file', accept: 'image/*,application/pdf', required: true }],
      onSubmit: d => api('/api/files', { method: 'POST', body: { owner_kind: 'visit', owner_id: Number(el.dataset.id), ...d.file } }),
    });
  },
  async 'file-del'(el) { if (await askConfirm('Удалить файл?', 'Удалить')) { await api(`/api/files/${el.dataset.id}`, { method: 'DELETE' }); rerender(); } },
});
